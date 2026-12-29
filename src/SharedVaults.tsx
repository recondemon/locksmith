import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ChevronRight, CirclePlus, Copy, Download, FileKey2, KeyRound,
  Plus, RefreshCw, Search, Settings2, Trash2, Upload, Users
} from 'lucide-react'
import { Grant } from './AgentGrant.tsx'
import { CopyButton, emptySecret, Fields, messageFor, Modal, Problem } from './controls.tsx'
import { Detail } from './Detail.tsx'
import { draft, ImportForm } from './Import.tsx'
import { Members, roleName } from './Members.tsx'
import { reusedPasswords } from './quality.ts'
import type { Space } from './space.ts'
import type * as Store from './store.ts'
import { identity, type Keys, type Header, type Entry } from './vault.ts'
import './shared.css'

type Props = { store: typeof Store, keys: Keys, header: Header, personal: Entry[], active: boolean }
type Dialog = 'new' | 'code' | 'members' | 'edit' | 'copy' | 'remove' | 'actions' | 'rename' | 'delete' | 'import' | 'grant'
const titles: Record<Dialog, string> = {
  new: 'New shared vault', code: 'My member code', members: 'Members', edit: 'Shared secret',
  copy: 'Copy from personal vault', remove: 'Delete shared secret?', actions: 'Vault actions',
  rename: 'Rename shared vault', delete: 'Delete shared vault?', import: 'Import to shared vault', grant: 'Grant agent access'
}

export function SharedVaults({ store, keys, header, personal, active }: Props) {
  const [spaces, setSpaces] = useState<Space[]>([])
  const [unreadable, setUnreadable] = useState(0)
  const [opened, setOpened] = useState('')
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState('')
  const [dialog, setDialog] = useState<Dialog>()
  const [editing, setEditing] = useState<Entry>(draft(emptySecret))
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  // An empty ID means a new entry. The dialog may open while a read is pending.
  const editId = useRef<string | undefined>(undefined)
  const writing = useRef(false)
  const sequence = useRef(0)
  const uid = store.auth.currentUser!.uid
  const space = spaces.find(s => s.id === opened)
  const role = space?.members.find(person => person.uid === uid)?.role
  const owner = role === 'owner'
  const writable = owner || role === 'editor'

  function close() {
    editId.current = undefined
    setDialog(undefined)
    setError('')
    setEditing(draft(emptySecret))
  }

  function navigate(id = '') {
    sequence.current++
    setRefreshing(false)
    close()
    setOpened(id)
    setFilter('')
    setSelected('')
    setMessage('')
  }

  async function refresh() {
    if (writing.current) return
    const current = ++sequence.current
    setRefreshing(true)
    try {
      const next = await store.listSpaces(keys, header)
      if (current !== sequence.current) return
      const latest = next.spaces.find(s => s.id === opened)
      if (space && !latest) {
        navigate()
        setMessage('This vault is no longer available to your account.')
      } else if (space && latest && space.rev !== latest.rev) {
        const id = editId.current
        const original = space.entries.find(e => e.id === id)
        const unchanged = id === '' || (original && JSON.stringify(original) ===
          JSON.stringify(latest.entries.find(e => e.id === id)))
        if (writable && unchanged && space.name === latest.name &&
            JSON.stringify(space.members) === JSON.stringify(latest.members)) {
          setError('Another entry changed. Your draft is still open. Review it before saving.')
        } else {
          close()
          setMessage('The shared vault changed. Review the latest version.')
        }
      } else if (!dialog && editId.current === undefined) setError('')
      setSpaces(next.spaces)
      setUnreadable(next.unreadable)
      setLoaded(true)
    } catch (err) {
      if (current !== sequence.current) return
      navigate()
      setSpaces([])
      setLoaded(false)
      setError(messageFor(err, 'Could not verify shared access. Check your connection and refresh.'))
    } finally { if (current === sequence.current) setRefreshing(false) }
  }

  useEffect(() => {
    if (!active) return
    void refresh()
    return () => { sequence.current++ }
  }, [active, header])
  useEffect(() => {
    if (!active) return
    const check = () => { if (!document.hidden) void refresh() }
    window.addEventListener('focus', check)
    const timer = opened ? setInterval(check, 60000) : undefined
    return () => { clearInterval(timer); window.removeEventListener('focus', check) }
  }, [active, header, space, dialog])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 5500)
    return () => clearTimeout(timer)
  }, [message])

  async function run(work: () => Promise<void>) {
    if (writing.current) return
    writing.current = true
    setRefreshing(false)
    sequence.current++
    setBusy(true)
    setError('')
    setMessage('')
    try { await work() }
    catch (err) {
      const reason = messageFor(err)
      if (err instanceof store.SharedAccessChanged) {
        writing.current = false
        setError(reason)
        await refresh()
      } else setError(reason)
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function update(patch: Partial<Pick<Space, 'entries' | 'members' | 'name'>>, notice: string, focus?: string) {
    if (!space || !writable) return Promise.resolve()
    return run(async () => {
      const next = await store.updateSpace(keys, header, { ...space, ...patch })
      setSpaces(list => list.map(s => s.id === next.id ? next : s))
      if (focus !== undefined) { setSelected(focus); setFilter('') }
      close()
      setMessage(notice)
    })
  }

  function save(rows: Entry[]) {
    if (!space) return Promise.resolve()
    const entries = rows.map(item => ({
      ...item, id: item.id || store.newEntryId(), rev: item.rev + 1, updated: Date.now()
    }))
    const ids = new Set(entries.map(entry => entry.id))
    return update({ entries: [...entries, ...space.entries.filter(item => !ids.has(item.id))] },
      rows.length === 1 ? 'Shared secret saved' : 'Shared secrets imported', entries[0].id)
  }
  function edit(item: Entry) {
    editId.current = item.id
    setEditing(item)
    setDialog('edit')
  }
  const entries = space?.entries ?? []
  const visible = entries.filter(entry => [entry.name, entry.service, entry.environment, entry.account, entry.kind]
    .join(' ').toLowerCase().includes(filter.toLowerCase().trim())).sort((a, b) => a.name.localeCompare(b.name))
  const current = visible.find(entry => entry.id === selected) ?? visible[0]
  const known = new Set(entries.map(identity))
  const code = dialog === 'code' ? store.sharingCode(keys) : ''
  const reload = <button className="icon" aria-label="Refresh shared vaults" disabled={busy || refreshing} onClick={() => void refresh()}><RefreshCw /></button>
  const newSecret = <button className="primary" onClick={() => edit(draft(emptySecret))} disabled={busy}><Plus />Add secret</button>

  return <section className="content shared">
    {!dialog && <Problem message={error} />}
    {message && <span className="toast" role="status">{message}</span>}
    {!space ? <>
      <div className="row heading shared-head"><h1>Shared vaults</h1>
        <div className="actions">{reload}
          <button className="secondary" onClick={() => setDialog('code')}><KeyRound />My member code</button>
          <button className="primary" disabled={!loaded || busy} onClick={() => setDialog('new')}><Plus />New vault</button>
        </div>
      </div>
      {unreadable > 0 && <p className="warn">Could not open {unreadable} shared {unreadable === 1 ? 'vault' : 'vaults'}. Ask the owner to confirm your member code.</p>}
      {!loaded && !error && <p>Checking shared access…</p>}
      {loaded && !spaces.length && <div className="empty"><Users /><h2>Work together in a separate vault</h2>
        <p>Create a vault for a team or send your member code to a vault owner. Personal entries stay private unless you copy them.</p>
      </div>}
      <div className="space-grid">
        {spaces.map(item => {
          const creator = item.members.find(person => person.role === 'owner')!
          const access = item.members.find(person => person.uid === uid)!.role
          return <button className="space-card" key={item.id} onClick={() => navigate(item.id)}>
            <span className="row"><span className="tile"><Users /></span><span className="access">{roleName[access]}</span></span>
            <strong><bdi>{item.name}</bdi></strong>
            <small>Owner · <bdi>{creator.name}</bdi></small>
            <small>Vault ID · {item.id}</small>
            <span className="row"><span>{item.entries.length} {item.entries.length === 1 ? 'entry' : 'entries'} · {item.members.length} {item.members.length === 1 ? 'member' : 'members'}</span><ChevronRight /></span>
          </button>
        })}
      </div>
    </> : <>
      <div className="row shared-crumb">
        <button className="link" disabled={busy} onClick={() => navigate()}><ArrowLeft />Shared vaults</button>
        <div className="actions">{reload}
          <button className="secondary" disabled={busy} onClick={() => setDialog('members')}><Users />Members</button>
          <button className="icon" aria-label="Vault actions" disabled={busy} onClick={() => setDialog('actions')}><Settings2 /></button>
        </div>
      </div>
      <div className="row heading shared-head"><div><h1><bdi>{space.name}</bdi></h1>
        <small>{roleName[role!]} · {space.members.length} {space.members.length === 1 ? 'member' : 'members'} · Updated by <bdi>{space.members.find(m => m.uid === space.by)?.name}</bdi></small></div>
        {writable && <div className="actions">
          <button className="secondary" disabled={busy || !personal.length} onClick={() => setDialog('copy')}><Copy />Copy personal entry</button>
          {newSecret}
        </div>}
      </div>
      <label className="search"><Search /><input type="search" aria-label="Search shared secrets" autoComplete="off"
        placeholder="Search shared secrets" value={filter} onChange={e => { setSelected(''); setFilter(e.target.value) }} /></label>
      {current ? <div className={'panes' + (selected === current.id ? ' opened' : '')}>
        <div className="list">{visible.map(entry =>
          <button key={entry.id} aria-current={current.id === entry.id} onClick={() => setSelected(entry.id)}>
            <span className="tile"><FileKey2 /></span><span className="entry-label"><bdi>{entry.name}</bdi>
              <small>{entry.service} · {entry.environment}{entry.account && ' · ' + entry.account}</small></span><ChevronRight />
          </button>)}</div>
        <Detail key={current.id + ':' + space.rev} entry={current} reused={reusedPasswords(entries).has(current.id)}
          back={() => setSelected('')} busy={busy}
          grant={owner ? () => { setEditing(current); setDialog('grant') } : undefined}
          edit={writable ? () => edit(current) : undefined}
          remove={writable ? () => { setEditing(current); setDialog('remove') } : undefined} />
      </div> : <div className="empty"><FileKey2 /><h2>{entries.length ? 'No matching secrets' : 'No shared secrets yet'}</h2>
        <p>{entries.length ? 'Try another name or service.' : writable
          ? 'Add a new secret or copy an entry from your personal vault.' : 'The owner or an editor can add secrets here.'}</p></div>}
    </>}
    {dialog && <Modal title={titles[dialog]} close={() => { if (!busy) close() }}>
      {dialog === 'code' && <div className="stack">
        <p>Give this code to a vault owner through a trusted channel. It identifies your account and public key on this deployment.</p>
        <label>Member code<textarea aria-label="Member code" className="mono" readOnly rows={4} value={code} onFocus={e => e.currentTarget.select()} /></label>
        <CopyButton caption text={code} label="Copy member code" />
        <code className="identity">{uid}<br/>{store.decodeMember(code).publicKey}</code>
        <p className="hint">Compare the account ID and public key above with the owner before joining. Never send your passphrase.</p>
      </div>}
      {(dialog === 'new' || dialog === 'rename') && <form className="stack" onSubmit={e => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name')).trim()
        if (!name) return setError('Enter a vault name.')
        if (space) return void update({ name }, 'Vault renamed')
        void run(async () => {
          const created = await store.createSpace(keys, header, name)
          setSpaces(list => [created, ...list])
          navigate(created.id)
        })
      }}>
        <label>Vault name<input name="name" required defaultValue={space?.name} maxLength={80} autoComplete="off" placeholder="Product team" /></label>
        {!space && <p>Only you can access this vault until you add members.</p>}
        <button className="primary" disabled={busy}>{space ? 'Save name' : 'Create shared vault'}</button>
      </form>}
      {space && <>
        {dialog === 'members' && <Members space={space} uid={uid} busy={busy} decode={store.decodeMember}
          save={(members, notice) => void update({ members }, notice)} />}
        {dialog === 'actions' && <div className="stack">
          <p><bdi>{space.name}</bdi> · Revision {space.rev}<br />Vault ID · {space.id}</p>
          {owner && <button className="secondary" onClick={() => setDialog('rename')}>Rename vault</button>}
          {writable && <button className="secondary" onClick={() => setDialog('import')}><Upload />Import shared entries</button>}
          <button className="secondary" disabled={busy || !entries.length} onClick={() => void run(async () => {
            await store.backupSpace(keys, header, space)
            close()
            setMessage('Shared backup downloaded')
          })}><Download />Download encrypted backup</button>
          <p className="hint">This export contains only this vault’s entries. Use your own vault passphrase to restore. Membership is excluded.</p>
          {owner && <button className="link danger" disabled={busy} onClick={() => setDialog('delete')}><Trash2 />Delete shared vault</button>}
        </div>}
        {dialog === 'copy' && writable && <div className="stack">
          <p>Choose a personal entry to review before sharing a separate copy. Future edits will stay separate.</p>
          <div className="preview">{personal.map(entry =>
            <button className="member row" disabled={known.has(identity(entry))} key={entry.id}
              onClick={() => edit(draft(entry))}><span><bdi>{entry.name}</bdi>
                <small>{entry.service} · {entry.environment} · {entry.account}{known.has(identity(entry)) && ' · Already shared'}</small></span>
              <ChevronRight /></button>)}</div>
        </div>}
        {dialog === 'grant' && owner && <Grant entry={editing} />}
        {dialog === 'import' && writable && <>
          <p className="warn">Everyone in <bdi>{space.name}</bdi> can read all imported entries.</p>
          <ImportForm entries={entries} busy={busy} save={save} /></>}
        {dialog === 'edit' && writable && <form className="stack" autoComplete="off" spellCheck={false}
          onSubmit={event => { event.preventDefault(); void save([editing]) }}>
          <p className="warn">Everyone in <bdi>{space.name}</bdi> can read this entry, including its notes.</p>
          <Fields secret={editing} update={next => setEditing({ ...editing, ...next })} />
          <button className="primary" disabled={busy}><CirclePlus />Save shared secret</button>
        </form>}
        {dialog === 'remove' && writable && <div className="stack">
          <p>Delete <bdi>{editing.name}</bdi> from <bdi>{space.name}</bdi> for everyone? Existing backups and provider credentials will remain valid.</p>
          <button className="destructive" disabled={busy} onClick={() =>
            void update({entries: entries.filter(e => e.id !== editing.id)}, 'Shared entry deleted', '')}>Delete for everyone</button>
        </div>}
        {dialog === 'delete' && owner && <form className="stack" onSubmit={event => {
          event.preventDefault()
          if (new FormData(event.currentTarget).get('confirm') !== space.name) return setError('Enter the exact vault name.')
          void run(async () => {
            await store.removeSpace(keys, header, space)
            setSpaces(list => list.filter(item => item.id !== space.id))
            navigate()
            setMessage('Shared vault deleted')
          })
        }}>
          <p>Permanently remove this vault and all its entries for everyone. Existing copies, provider credentials and active grants remain valid.</p>
          <label>Type <bdi>{space.name}</bdi> to confirm<input name="confirm" required autoComplete="off" /></label>
          <button className="destructive" disabled={busy}>Delete permanently</button>
        </form>}
      </>}
      <Problem message={error} />
    </Modal>}
  </section>
}

import { WorkspacePicker } from './WorkspacePicker.tsx'
import { OrganizationDesk } from './OrganizationDesk.tsx'
import type { Organization } from './organization.ts'
import { Building2, ChevronsUpDown, UserRound } from 'lucide-react'
import { Detail } from './Detail.tsx'
import { SharedVaults } from './SharedVaults.tsx'
import { demoEntries } from './demo.ts'
import { reusedPasswords } from './quality.ts'
import { handleExtension } from './extension.ts'
import { Grant } from './AgentGrant.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Archive, Users, ArrowRight, ChevronRight, CirclePlus, Download, FileKey2, FolderKey,
  Inbox, KeyRound, Link2, LockKeyhole, LogOut, Plus, RefreshCw, Search, Send,
  Puzzle, Settings2, Star, Trash2, Upload
} from 'lucide-react'
import { Brand, CopyButton, emptySecret, Fields, messageFor, Modal, PassphraseForm, Problem } from './controls.tsx'
import { draft, ImportForm } from './Import.tsx'
import {
  clearKeys, identity, kinds, Notice, unlock, type Entry, type Header, type Keys
} from './vault.ts'
import type * as Store from './store.ts'
import type { RequestRow } from './store.ts'

type Dialog = 'workspace' | 'grant' | 'edit' | 'delete' | 'import' | 'link' | 'revoke' | 'settings' | 'change'
type View = 'All secrets' | 'Favorites' | 'Handoffs' | 'Shared'

const date = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const lockAfter = 5 * 60000

function extensionPage() {
  return window.top === window && location.href === location.origin + '/' &&
    (location.protocol === 'https:' || (import.meta.env.MODE === 'emulator'
      && ['127.0.0.1', 'localhost'].includes(location.hostname)))
}

export function Dashboard({ store, keys, header, setHeader, lock }: {
  store: typeof Store, keys: Keys, header: Header, setHeader: (next: Header) => void, lock: () => void
}) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [links, setLinks] = useState<RequestRow[]>([])
  const [selected, setSelected] = useState('')
  const [mode, setMode] = useState<View>('All secrets')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [modal, setModal] = useState<Dialog>()
  const [request, setRequest] = useState<RequestRow>()
  const [editing, setEditing] = useState<Entry>(draft(emptySecret))
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [extensionSession, setExtensionSession] = useState('')
  const [organization, setOrganization] = useState<Organization>()
  const client = useMemo(() => store.organizationClient(keys, header), [store, keys, header])
  const active = useRef(false)
  const lastAction = useRef(Date.now())
  const loading = useRef(0)

  useEffect(() => {
    function check() {
      if (Date.now() - lastAction.current >= lockAfter) {
        lock()
        return false
      }
      return true
    }
    function touch() { if (check()) lastAction.current = Date.now() }
    const timer = setInterval(check, 3000)
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove']
    events.forEach(name => window.addEventListener(name, touch, true))
    window.addEventListener('pagehide', lock)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      events.forEach(name => window.removeEventListener(name, touch, true))
      window.removeEventListener('pagehide', lock)
      document.removeEventListener('visibilitychange', check)
    }
  }, [lock])

  useLayoutEffect(() => {
    if (!extensionSession || !loaded || !extensionPage()) return
    const uid = store.auth.currentUser?.uid
    function blocked() {
      if (window.locksmithExtension !== bridge || !extensionPage() || !uid ||
          uid !== store.auth.currentUser?.uid || !keys.root.some(Boolean)) return 'locked'
      // Background tabs may throttle the inactivity timer.
      if (Date.now() - lastAction.current >= lockAfter) {
        lock()
        return 'locked'
      }
      if (document.querySelector('dialog[open]')) return 'busy'
    }
    async function bridge(input: unknown): ReturnType<typeof handleExtension> {
      if (active.current) return { status: 'busy' }
      const denied = blocked()
      if (denied) return { status: denied }
      active.current = true
      setBusy(true)
      try {
        const work = client.extension(() => !blocked())
        return await handleExtension(input, {
          session: extensionSession, origin: location.origin, blocked,
          destinations: work.destinations,
          read: (id, dest, rev, filling) => dest ? work.read(id, dest, rev, filling) : store.extensionEntries(keys, header, id),
          save: async (entry, dest, rev) => {
            if (dest) return work.save(entry, dest, rev)
            loading.current++
            const [saved] = await store.saveEntries(keys, header, [entry], undefined, () => !blocked())
            if (blocked()) return
            setEntries(list => [saved, ...list.filter(item => item.id !== saved.id)])
            setStatus('Login saved from the browser extension')
          }
        })
      } finally {
        active.current = false
        setBusy(false)
      }
    }
    window.locksmithExtension = bridge
    return () => {
      if (window.locksmithExtension === bridge) delete window.locksmithExtension
    }
  }, [extensionSession, loaded, store, keys, header, lock, client])

  async function refresh() {
    const sequence = ++loading.current
    try {
      const next = await store.fetchVault(keys, header)
      if (sequence !== loading.current) return
      setEntries(next.entries)
      setLinks(next.links)
      setLoaded(true)
      setError('')
    } catch (err) {
      if (sequence === loading.current) setError(messageFor(err, 'Refresh failed. Check your connection and try again.'))
    }
  }
  useEffect(() => {
    void refresh()
    function onFocus() { if (!active.current) void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { loading.current++; window.removeEventListener('focus', onFocus) }
  }, [header])
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 3200)
    return () => clearTimeout(timer)
  }, [status])

  function close() {
    setError('')
    setModal(undefined)
    setRequest(undefined)
    setEditing(draft(emptySecret))
    setUrl('')
  }
  function switchView(view: View) {
    setMode(view)
    setSearch('')
    setKind('')
    setSelected('')
  }
  async function act(work: () => Promise<void>) {
    if (active.current) return
    active.current = true
    loading.current++
    setBusy(true)
    setError('')
    setStatus('')
    try { await work() }
    catch (err) { setError(messageFor(err)) }
    finally { active.current = false; setBusy(false) }
  }

  function save(changes: Entry[], source?: RequestRow) {
    return act(async () => {
      const seen = new Set(entries.map(identity))
      for (const change of changes) {
        const key = identity(change)
        if (seen.has(key) && !entries.some(item => item.id === change.id && identity(item) === key)) {
          throw new Notice('There is already a matching secret. Edit the existing entry or use a different account.')
        }
        seen.add(key)
      }
      const saved = await store.saveEntries(keys, header, changes, source)
      const ids = new Set(saved.map(entry => entry.id))
      setEntries(current => [...saved, ...current.filter(entry => !ids.has(entry.id))])
      if (source) setLinks(current => current.filter(link => link.id !== source.id))
      if (modal) {
        switchView('All secrets')
        setSelected(saved[0].id)
      }
      close()
      setStatus(saved.length === 1 ? 'Secret saved' : saved.length + ' secrets imported')
    })
  }
  function edit(entry: Entry, source?: RequestRow) {
    setEditing(entry)
    setRequest(source)
    setError('')
    setModal('edit')
  }
  function confirmRemove(entry?: Entry, link?: RequestRow) {
    if (entry) setEditing(entry)
    setRequest(link)
    setModal(link ? 'revoke' : 'delete')
  }
  function createLink() {
    void act(async () => {
      const link = await store.newLink(keys)
      setUrl(link)
      setModal('link')
      await refresh()
    })
  }
  const reuse = useMemo(() => reusedPasswords(entries), [entries])
  const visible = entries.filter(entry => {
    if (mode === 'Favorites' && !entry.favorite) return false
    if (kind === 'reuse' ? !reuse.has(entry.id) : kind && kind !== entry.kind) return false
    return [entry.service, entry.name, entry.account, entry.environment, entry.kind].join(' ')
      .toLowerCase().includes(search.trim().toLowerCase())
  }).sort((a, b) => a.name.localeCompare(b.name))
  const current = visible.find(entry => entry.id === selected) ?? visible[0]
  const count = links.filter(link => link.packet).length
  const match = request?.secret && entries.find(item => identity(item) === identity(editing))
  function chooseOrg(org?: Organization) {
    setOrganization(org)
    switchView('All secrets')
    setStatus('')
    close()
  }
  const titles = {
    workspace: 'Switch workspace',
    grant: 'Grant agent access',
    edit: request ? 'Review handoff' : editing.id ? 'Edit secret' : 'Add secret',
    delete: 'Delete secret?', import: 'Import secrets', link: 'Handoff link',
    revoke: request?.packet ? 'Discard submission?' : 'Revoke link?', settings: 'Vault settings', change: 'Change passphrase'
  }

  return <main className="vault">
    <header><Brand /><div className="actions">
      <button className={'workspace-toggle' + (organization ? ' company' : '')} aria-label="Switch workspace"
        disabled={busy} onClick={() => { setError(''); setModal('workspace') }}>
        {organization ? <Building2 /> : <UserRound />}<bdi>{organization?.name ?? 'Personal'}</bdi><ChevronsUpDown />
      </button>
      <button className="icon" aria-label="Vault settings" onClick={() => setModal('settings')}><Settings2 /></button>
      <button className="secondary" onClick={lock}><LockKeyhole />Lock vault</button>
    </div></header>
    {import.meta.env.MODE === 'emulator' && <div className="banner">Local demo · Use test data only · Changes are lost when the emulators stop.</div>}
    {organization ? <OrganizationDesk key={organization.id} org={organization} client={client} setOrg={setOrganization}
      uid={store.auth.currentUser!.uid} decode={store.decodeMember} newId={store.newEntryId} active={!modal} />
    : <div className="workspace">
      <nav>
        <div>
          <button aria-current={mode === 'All secrets'} onClick={() => switchView('All secrets')}><FolderKey />All secrets</button>
          <button aria-current={mode === 'Favorites'} onClick={() => switchView('Favorites')}><Star />Favorites</button>
          <button aria-current={mode === 'Shared'} onClick={() => switchView('Shared')}><Users />Shared</button>
          <button aria-current={mode === 'Handoffs'} onClick={() => { switchView('Handoffs'); void refresh() }}>
            <Inbox />Handoffs{count > 0 && <strong>{count}</strong>}</button>
        </div>
        <button disabled={!loaded || busy} title="Import into your personal vault"
          onClick={() => { switchView('All secrets'); setModal('import') }}><Upload />Import</button>
      </nav>
      {mode === 'Shared' ? <SharedVaults store={store} keys={keys} header={header}
        personal={entries} active={!modal} /> : <section className="content">
        <div className="row heading"><h1>{mode}</h1>
          <div className="actions">
            <button className="icon" onClick={() => { setStatus('Refreshing…'); void refresh() }} disabled={busy} aria-label="Refresh"><RefreshCw /></button>
            {mode === 'Handoffs'
              ? <button className="primary" onClick={createLink} disabled={busy || !loaded}><Link2 />Create link</button>
              : <button className="primary" onClick={() => edit(draft(emptySecret))} disabled={busy || !loaded}><Plus />Add secret</button>}
          </div>
        </div>
        {!modal && <Problem message={error} />}
        {status && <span className="toast" role="status">{status}</span>}
        {!loaded ? <p>{error ? 'Refresh to reload your vault.' : 'Loading your vault…'}</p> :
        mode === 'Handoffs' ? <>
          <p>Send a private, one-use link to collect a secret. Links expire after 24 hours.</p>
          {!links.length && <div className="empty"><Send /><h2>No handoffs yet</h2>
            <p>Create a link when someone needs to send you a new password, key or token.</p></div>}
          {links.map(link => <div key={link.id} className="request row">
            <div><h3>{link.secret ? link.secret.name : link.packet ? 'Unreadable submission'
              : Date.now() >= link.created + 86400000 ? 'Expired' : 'Awaiting submission'}</h3>
              <small>{link.secret && link.secret.service + ' · ' + link.secret.environment + ' · '}
                {link.submitted ? 'Received ' + date(link.submitted) : 'Created ' + date(link.created)}</small></div>
            <div className="actions">
              {link.secret && <button className="secondary" onClick={() => edit(draft(link.secret!), link)}>Review<ArrowRight /></button>}
              <button className="icon danger" aria-label={link.packet ? 'Discard submission' : 'Revoke link'} onClick={() => confirmRemove(undefined, link)}><Trash2 /></button>
            </div>
          </div>)}
        </> : <>
          <div className="filters">
            <label className="search"><Search /><input type="search" aria-label="Search secrets" autoComplete="off"
              placeholder="Search secrets" value={search} onChange={event => { setSearch(event.target.value); setSelected('') }} /></label>
            <select aria-label="Filter by type" value={kind} onChange={event => { setKind(event.target.value); setSelected('') }}>
              <option value="">All types</option>{kinds.map(type => <option key={type}>{type}</option>)}
              <option value="reuse">Reused passwords ({reuse.size})</option>
            </select>
          </div>
          {current ? <div className={'panes' + (current.id === selected ? ' opened' : '')}>
            <div className="list">{visible.map(entry => <button key={entry.id} aria-current={current.id === entry.id} onClick={() => setSelected(entry.id)}>
              <span className="tile"><FileKey2 /></span><span className="entry-label">{entry.name}
                <small>{entry.service} · {entry.environment}{entry.account && ' · ' + entry.account}</small></span>
              {entry.favorite && <Star className="favorite" />}<ChevronRight /></button>)}</div>
            <Detail key={current.id + current.rev} entry={current} edit={() => edit(current)} busy={busy}
              grant={() => { setEditing(current); setModal('grant') }}
              reused={reuse.has(current.id)}
              toggle={() => save([{ ...current, favorite: !current.favorite }])}
              remove={() => confirmRemove(current)} back={() => setSelected('')} />
          </div> : <div className="empty">
            <Archive /><h2>{entries.length ? 'No matching secrets' : 'Your vault is ready'}</h2>
            {entries.length ? <button className="link" onClick={() => switchView('All secrets')}>Show all secrets</button>
              : <><p>Add your first secret or choose a local file to import.</p>
                <button className="secondary" onClick={() => setModal('import')}><Upload />Import secrets</button>
                {import.meta.env.MODE === 'emulator' && <button className="link" disabled={busy}
                  onClick={() => save(demoEntries())}>Load sample entries</button>}</>}
          </div>}
        </>}
      </section>}
    </div>}
    {modal && <Modal title={titles[modal]} close={() => { if (!busy || modal === 'link') close() }}>
      {modal === 'workspace' && <WorkspacePicker client={client} choose={chooseOrg} current={organization}
        code={store.sharingCode(keys)} publicKey={store.decodeMember(store.sharingCode(keys)).publicKey}
        uid={store.auth.currentUser!.uid} busy={busy} create={name => void act(async () => chooseOrg(await client.create(name)))} />}
      {modal === 'grant' && <Grant entry={editing} />}
      {modal === 'edit' && <form className="stack" autoComplete="off" spellCheck={false} onSubmit={event => {
        event.preventDefault()
        const item = match ? { ...editing, id: match.id, rev: match.rev, favorite: match.favorite } : editing
        void save([item], request)
      }}>
        {request && <p>Verify the sender and service before saving. A link can be used by anyone who receives it.</p>}
        <Fields secret={editing} update={secret => setEditing({ ...editing, ...secret })} />
        {match && <p className="warn">This replaces the existing value and notes for {match.name} in {match.environment}.</p>}
        <button disabled={busy} className="primary"><CirclePlus />{match ? 'Replace existing secret' : request ? 'Save to vault' : 'Save secret'}</button>
      </form>}
      {modal === 'import' && <ImportForm entries={entries} busy={busy} save={save} />}
      {modal === 'link' && <div className="stack">
        <p>Share this link privately with the intended sender. It accepts one encrypted submission within 24 hours. Copy it before closing.</p>
        <input aria-label="Handoff link" readOnly value={url} onFocus={event => event.currentTarget.select()} />
        <CopyButton text={url} label="Copy link" caption />
      </div>}
      {(modal === 'delete' || modal === 'revoke') && <div className="stack">
        <p>{request ? request.packet ? 'This permanently removes the pending secret.' : 'This link will stop accepting submissions.'
          : 'This permanently removes ' + editing.name + ' from ' + editing.service + ' · ' + editing.environment + '.'}</p>
        <div className="actions"><button className="secondary" onClick={close} disabled={busy}>Cancel</button>
          <button className="destructive" disabled={busy} onClick={() => act(async () => {
            if (request) {
              await store.removeLink(request)
              setLinks(links.filter(row => row.id !== request.id))
            } else {
              await store.removeEntry(editing, header)
              setEntries(entries.filter(item => item.id !== editing.id))
              setSelected('')
            }
            close()
          })}>{request ? request.packet ? 'Discard' : 'Revoke' : 'Delete permanently'}</button></div>
      </div>}
      {modal === 'settings' && <div className="stack">
        <p>{store.auth.currentUser?.email}<br />Auto-lock after 5 minutes of inactivity.</p>
        {extensionPage() && <>
          <button className="secondary" disabled={busy || !loaded} onClick={() => {
            setExtensionSession(extensionSession ? '' : crypto.randomUUID())
            close()
            setStatus(extensionSession ? 'Browser extension disabled' : 'Browser extension enabled until lock')
          }}><Puzzle />{extensionSession ? 'Disable browser extension' : 'Enable browser extension'}</button>
          <p className="hint">Allow the extension to fill and save passwords in your personal and authorized work vaults until lock.
            Use the exact HTTPS origin, such as https://example.org, as the Service. Keep this tab open.</p>
        </>}
        <button className="secondary" disabled={busy} onClick={() => setModal('change')}><KeyRound />Change passphrase</button>
        {!organization && <><button className="secondary" disabled={busy} onClick={() => act(async () => {
          await store.backup(keys, header)
          close()
          setStatus('Encrypted backup downloaded')
        })}><Download />Download encrypted backup</button>
        <p className="hint">This backup includes personal entries only. Export each shared vault from its own menu. Restore through Import using the passphrase in effect when you downloaded the backup.</p></>}
        <button className="secondary" onClick={() => { lock(); void store.leave() }}><LogOut />Sign out</button>
      </div>}
      {modal === 'change' && <PassphraseForm change setup submit={async (password, current) => {
        const verified = unlock(header, current)
        clearKeys(verified)
        await act(async () => {
          setHeader(await store.setPassphrase(keys, password, header))
          close()
          setStatus('Passphrase changed')
        })
      }} />}
      <Problem message={error} />
    </Modal>}
  </main>
}

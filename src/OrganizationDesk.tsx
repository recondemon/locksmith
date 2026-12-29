import { useEffect, useRef, useState } from 'react'
import {
  Activity as History, Archive, ArrowUpRight, Building2, ChevronRight, CircleCheck,
  FileKey2, FolderKey, Inbox, Plus, RefreshCw, Search, Send, Users
} from 'lucide-react'
import { Detail } from './Detail.tsx'
import { emptySecret, Fields, messageFor, Modal, Problem } from './controls.tsx'
import { draft } from './Import.tsx'
import { OrgAccess } from './OrgAccess.tsx'
import { OrgRecovery } from './OrgRecovery.tsx'
import { Grant } from './AgentGrant.tsx'
import { AskForCheck, ReviewCheck } from './WorkCheck.tsx'
import { checks } from './grant.ts'
import { roleFor, type Organization } from './organization.ts'
import {
  isOwner, WorkChanged, type Activity, type OrgStore, type WorkRequest, type WorkResult
} from './orgStore.ts'
import { reusedPasswords } from './quality.ts'
import type { Member, Space } from './space.ts'
import type { Entry } from './vault.ts'
import './work.css'

type Desk = { org: Organization, setOrg:(org: Organization) => void, uid:string, client:OrgStore,
  active:boolean, newId:()=>string, decode:(code:string)=>Member }
type View = 'vault' | 'inbox' | 'results' | 'activity'
const titles = {
  members: 'Organization members', add: 'New work vault', edit: 'Work secret', remove: 'Delete work secret?',
  deposit: 'Submit a secret', use: 'Request a status check', review: 'Review request',
  backup: 'Work backup', grant: 'Grant agent access'
}
const labels = { owner:'Owner', editor:'Editor', viewer:'Viewer', use:'Use only', deposit:'Deposit only' }
const actionNames: Record<string, string> = {
  created: 'Organization created', membership: 'Member access changed', 'vault-added': 'Vault added',
  'vault-access': 'Vault access changed', 'vault-created': 'Vault created', 'vault-rekeyed': 'Vault keys rotated',
  'entries-saved': 'Entries saved', 'entries-deleted': 'Entry deleted', 'login-saved': 'Login saved from extension',
  'login-filled': 'Extension fill requested', backup: 'Backup requested', 'deposit-sent': 'Secret submitted',
  'use-requested': 'Status requested', 'deposit-accepted': 'Submission accepted', 'request-closed': 'Request closed',
  'result-posted': 'Status shared', 'grant-issued': 'Broker grant requested'
}
const date = (time: number) => new Date(time).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'})

export function OrganizationDesk({ org, setOrg, uid, client, active, newId, decode }: Desk) {
  const owner = isOwner(org, uid)
  const options = org.vaults.filter(v => roleFor(org, v, uid))
  const [view, setView] = useState<View>('vault')
  const [vaultId, setVaultId] = useState(options[0]?.id ?? '')
  const [space, setSpace] = useState<Space>()
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState('')
  const [draftEntry, setDraft] = useState<Entry>(draft(emptySecret))
  const [dialog, setDialog] = useState<keyof typeof titles>()
  const [events, setEvents] = useState<Activity[]>([])
  const [requests, setRequests] = useState<WorkRequest[]>([])
  const [results, setResults] = useState<WorkResult[]>([])
  // Resource names stay in this mounted workspace. Server results carry just
  // a request ID and the bounded status returned to the requester.
  const [sent, setSent] = useState<{id:string, target:string}[]>([])
  const [review, setReview] = useState<WorkRequest>()
  const [pending, setPending] = useState(false)
  const [loading, setLoading] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const serial = useRef(0)
  const working = useRef(false)
  const policy = options.find(v => v.id === vaultId)
  const role = policy && roleFor(org, policy, uid)
  const canWrite = role === 'owner' || role === 'editor'
  const readable = canWrite || role === 'viewer'
  const rows = space?.id === vaultId && readable ? space.entries : []
  const matches = rows.filter(e => [e.name,e.account,e.service,e.environment,e.kind].join(' ')
    .toLowerCase().includes(filter.trim().toLowerCase())).sort((a,b) => a.name.localeCompare(b.name))
  const current = matches.find(e => e.id === selected) ?? matches[0]
  const person = (id: string) => org.members.find(m => m.uid === id)?.name ?? id
  const name = (id: string) => org.vaults.find(v => v.id === id)?.name ?? org.name
  const reviewer = review && org.vaults.find(v => v.id === review.vault)
  const validRequest = review && reviewer && review.secret && roleFor(org, reviewer, review.by) === review.kind

  function close() {
    setError('')
    setDialog(undefined)
    setReview(undefined)
    setDraft(draft(emptySecret))
    if (view === 'inbox') setSpace(undefined)
  }
  function clear() {
    close()
    setSpace(undefined)
    setSelected('')
    setFilter('')
    setRequests([])
    setEvents([])
    setResults([])
  }

  async function refresh(nextView = view, id = vaultId) {
    if (working.current) return
    const run = ++serial.current
    setLoading(true)
    try {
      const latest = (await client.list()).organizations.find(o => o.id === org.id)
      if (run !== serial.current) return
      if (!latest) throw new WorkChanged()
      const admin = isOwner(latest, uid)
      if (!admin && (nextView === 'activity' || nextView === 'inbox')) nextView = 'vault'
      const available = latest.vaults.filter(v => roleFor(latest, v, uid))
      const chosen = available.find(v => v.id === id) ?? available[0]
      const access = chosen && roleFor(latest, chosen, uid)
      let opened: Space | undefined
      if (nextView === 'vault' && chosen && (access === 'owner' || access === 'viewer' || access === 'editor')) {
        opened = await client.read(latest, chosen.id)
      }
      const inbox = nextView === 'inbox' ? await client.inbox(latest) : []
      const history = nextView === 'activity' ? await client.activity(latest) : []
      const outputs = nextView === 'results' ? await client.results(latest) : []
      if (run !== serial.current) return
      if (latest.rev !== org.rev || (space && opened && space.rev !== opened.rev)) {
        clear()
        setNotice('Workspace updated. Review the current access and entries.')
      }
      setOrg(latest)
      setView(nextView)
      setVaultId(chosen?.id ?? '')
      setSpace(opened)
      setRequests(inbox)
      setEvents(history)
      setResults(outputs)
      setUnavailable(false)
    } catch (err) {
      if (run !== serial.current) return
      clear()
      setUnavailable(true)
      setError(messageFor(err, 'Could not verify workspace access. Refresh or check with an owner.'))
    } finally { if (run === serial.current) setLoading(false) }
  }
  function visit(next: View, id = vaultId) {
    if (working.current) return
    clear()
    setView(next)
    setVaultId(id)
    setNotice('')
    void refresh(next, id)
  }
  useEffect(() => {
    if (!active) return
    void refresh()
    return () => { serial.current++ }
  }, [active, client])
  useEffect(() => {
    if (!active) return
    function check() {
      if (document.hidden || working.current) return
      if (!dialog) return void refresh()
      // Recheck permission without moving the destination of an open form.
      const run = serial.current
      void client.list().then(({organizations}) => {
        if (run !== serial.current) return
        const fresh = organizations.find(o => o.id === org.id)
        if (!fresh || fresh.rev !== org.rev) void refresh()
      }).catch(() => { if (run === serial.current) void refresh() })
    }
    window.addEventListener('focus', check)
    const timer = setInterval(check, 60000)
    return () => { window.removeEventListener('focus', check); clearInterval(timer) }
  }, [active, client, org, view, vaultId, space, dialog])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4300)
    return () => clearTimeout(timer)
  }, [notice])

  async function run(work: () => Promise<void>, message = '') {
    if (working.current) return
    working.current = true
    serial.current++
    setLoading(false)
    setPending(true)
    setError('')
    setNotice('')
    try {
      await work()
      if (message) { close(); setNotice(message) }
    } catch (err) {
      if (err instanceof WorkChanged) {
        working.current = false
        close()
        await refresh()
      }
      setError(messageFor(err))
    } finally {
      working.current = false
      setPending(false)
    }
  }
  function save(entries: Entry[], remove?: string) {
    return run(async () => {
      if (!space) throw new WorkChanged()
      const updated = await client.edit(org, space, entries, remove, review)
      setSpace(updated)
      setFilter('')
      setSelected(remove ? '' : updated.entries[0]?.id ?? '')
      if (review) setRequests(list => list.filter(item => item.id !== review.id))
    }, review ? 'Deposit accepted' : remove ? 'Work secret deleted' : 'Work vault saved')
  }
  function edit(entry: Entry) { setDraft(entry); setDialog('edit') }
  function openReview(item: WorkRequest) {
    void run(async () => {
      const original = org.vaults.find(v => v.id === item.vault)
      if (item.secret && original && roleFor(org, original, item.by) === item.kind) {
        setSpace(await client.read(org, item.vault))
        setDraft(draft(item.secret))
      }
      setReview(item)
      setDialog('review')
    })
  }
  async function verifyGrant(entry: Entry) {
    if (!space) throw new WorkChanged()
    const fresh = await client.read(org, space.id, 'grant-issued')
    if (!fresh.entries.some(e => e.id === entry.id && e.rev === entry.rev) || fresh.rev !== space.rev) throw new WorkChanged()
  }
  const reload = <button aria-label="Refresh organization" className="icon" disabled={pending || loading}
    onClick={() => void refresh()}><RefreshCw /></button>
  const add = <button className="primary" disabled={pending} onClick={() => edit(draft(emptySecret))}><Plus />Add secret</button>

  if (unavailable) return <div className="workspace work"><section className="content empty">
    <Building2 /><h1>Workspace unavailable</h1><Problem message={error} />
    <p>Choose another workspace or refresh to check access.</p>{reload}
  </section></div>
  return <div className="workspace work">
    <nav>
      <div className="work-identity"><span className="tile"><Building2 /></span>
        <div><bdi>{org.name}</bdi><small>{owner ? 'Owner' : 'Member'}</small></div>
      </div>
      <div className="work-folders">
        {options.map(v => <button key={v.id} disabled={pending} aria-label={v.name}
          aria-current={view === 'vault' && vaultId === v.id} onClick={() => visit('vault',v.id)}>
          <FolderKey /><bdi>{v.name}</bdi></button>)}
        {owner && org.vaults.length < 5 && <button disabled={pending} onClick={() => setDialog('add')}><Plus />New vault</button>}
      </div>
      <div className="work-menu">
        <button disabled={pending} onClick={() => setDialog('members')}><Users />Members</button>
        {owner && <button disabled={pending} aria-current={view === 'inbox'} onClick={() => visit('inbox')}><Inbox />Inbox</button>}
        <button disabled={pending} aria-current={view === 'results'} onClick={() => visit('results')}><CircleCheck />Results</button>
        {owner && <button disabled={pending} aria-current={view === 'activity'} onClick={() => visit('activity')}><History />Activity</button>}
      </div>
    </nav>
    <section className="content shared">
      <div className="work-label row"><span>Organization · <bdi>{org.name}</bdi> · {org.id}</span>{reload}</div>
      {!dialog && <Problem message={error} />}
      {notice && <span className="toast" role="status">{notice}</span>}
      {view === 'vault' && (!policy ? <div className="empty">
        <Building2 /><h1>{org.name}</h1>
        <p>{owner ? 'Create a work vault for a team or a single employee. All owners can recover the contents.'
          : 'Ask an owner to assign you to a vault.'}</p>
      </div> : <>
        <div className="row heading shared-head">
          <div><h1><bdi>{policy.name}</bdi></h1><small>{role && labels[role]}
            {space && readable && ' · ' + space.members.length + (space.members.length === 1 ? ' reader' : ' readers')}</small></div>
          <div className="actions">
            {owner && space && <button className="secondary" disabled={pending} onClick={() => setDialog('backup')}><Archive />Work backup</button>}
            {canWrite && space && add}
          </div>
        </div>
        {readable && space?.id === policy.id ? <>
          <label className="search"><Search /><input type="search" aria-label="Search work secrets" autoComplete="off"
            placeholder="Search this vault" value={filter} onChange={e => { setFilter(e.target.value); setSelected('') }} /></label>
          {current ? <div className={'panes' + (selected === current.id ? ' opened' : '')}>
            <div className="list">{matches.map(item =>
              <button key={item.id} aria-current={item.id === current.id} onClick={() => setSelected(item.id)}>
                <span className="tile"><FileKey2 /></span><span className="entry-label"><bdi>{item.name}</bdi>
                  <small>{item.service} · {item.environment}{item.account && ' · ' + item.account}</small></span><ChevronRight />
              </button>)}</div>
            <Detail key={current.id + ':' + space.rev} entry={current} busy={pending} reused={reusedPasswords(rows).has(current.id)}
              back={() => setSelected('')} edit={canWrite ? () => edit(current) : undefined}
              remove={canWrite ? () => { setDraft(current); setDialog('remove') } : undefined}
              grant={owner ? () => { setDraft(current); setDialog('grant') } : undefined} />
          </div> : <div className="empty"><FileKey2 /><h2>{rows.length ? 'No matching entries' : 'This work vault is empty'}</h2>
            <p>{rows.length ? 'Try another name or service.' : 'Work entries stay separate from personal logins.'}</p></div>}
        </> : role === 'use' ? <div className="empty"><ArrowUpRight /><h2>Request a read-only check</h2>
          <p>An owner can run a check for you. Only the status or count appears in Results.</p>
          <button className="primary" onClick={() => setDialog('use')}>Request check</button>
        </div> : role === 'deposit' ? <div className="empty"><Send /><h2>Submit a secret for review</h2>
          <p>Only owners can open pending deposits. After approval, readers of this vault can see the entry.</p>
          <button className="primary" onClick={() => { setDraft(draft(emptySecret)); setDialog('deposit') }}>Submit secret</button>
        </div> : <p>Loading work entries…</p>}
      </>)}
      {view === 'activity' && owner && <>
        <h1>Activity</h1><p className="hint">Up to 100 recent events. Reads and copies are outside this history.</p>
        {events.map(event => <div className="request row" key={event.id}><div>
          <h3>{actionNames[event.action]} · <bdi>{name(event.target)}</bdi></h3>
          <small><bdi>{person(event.by)}</bdi> · {event.by}</small></div><small>{date(event.time)}</small></div>)}
      </>}
      {view === 'results' && <>
        <h1>Results</h1>
        {!loading && !results.length && <p>No results yet. Refresh after the owner runs your check.</p>}
        {sent.filter(row => !results.some(result => result.id === row.id)).map(row =>
          <div className="request row" key={row.id}><div><h3><bdi>{row.target}</bdi></h3>
            <small>Request {row.id}</small></div><span>Sent this session</span></div>)}
        {results.map(result => <div className="request row" key={result.id}><div>
          <h3>{checks[result.operation].title}</h3>
          <bdi>{sent.find(row => row.id === result.id)?.target}</bdi>
          <small>{name(result.vault)} · {date(result.time)} · Request {result.id}</small></div>
          <strong>{result.state === 'count' ? result.count + (result.more ? '+' : '') : result.state}</strong></div>)}
      </>}
      {view === 'inbox' && owner && <>
        <h1>Inbox</h1>
        {!loading && !requests.length && <p>No pending requests.</p>}
        {requests.map(item => <div className="request row" key={item.id}><div>
          <h3>{item.kind === 'use' ? 'Status check' : 'Secret deposit'} · <bdi>{name(item.vault)}</bdi></h3>
          <small><bdi>{person(item.by)}</bdi> · {date(item.time)}</small></div>
          <button className="secondary" disabled={pending} onClick={() => openReview(item)}>Review</button></div>)}
      </>}
      {dialog && <Modal title={titles[dialog]} close={() => { if (!pending) close() }}>
        {dialog === 'members' && <OrgAccess org={org} uid={uid} busy={pending} decode={decode}
          save={(members, vaults) => void run(async () => {
            const next = await client.configure(org, members, vaults, 'membership')
            if (view === 'vault' && policy) setSpace(await client.read(next, policy.id))
            setOrg(next)
          }, 'Member access updated')} />}
        {dialog === 'add' && owner && <form className="stack" onSubmit={e => {
          e.preventDefault()
          const policy = { id: newId(), name: String(new FormData(e.currentTarget).get('name')).trim(), roles: {} }
          void run(async () => {
            const next = await client.configure(org, org.members, [...org.vaults, policy], 'vault-added')
            clear()
            setOrg(next)
            setView('vault')
            setVaultId(policy.id)
            setSpace(await client.read(next, policy.id))
          }, 'Work vault created')
        }}>
          <label>Vault name<input name="name" required maxLength={80} autoComplete="off" placeholder="Engineering" /></label>
          <p>Owners have access from the start. Use Members to assign other people to this vault.</p>
          <button className="primary" disabled={pending}>Create work vault</button>
        </form>}
        {dialog === 'backup' && owner && space && <OrgRecovery space={space} busy={pending}
          read={() => client.read(org, space.id, 'backup')} restore={save} done={() => { close(); setNotice('Work backup downloaded') }} />}
        {dialog === 'grant' && owner && <Grant entry={draftEntry} approve={verifyGrant} />}
        {dialog === 'use' && role === 'use' && <AskForCheck busy={pending} send={secret => void run(async () => {
          const id = await client.send(org, vaultId, 'use', secret)
          setSent(list => [{ id, target: secret.value }, ...list])
          close()
          setNotice('Check requested. See Results for the request ID.')
        })} />}
        {dialog === 'remove' && canWrite && <div className="stack">
          <p>Delete <bdi>{draftEntry.name}</bdi> from <bdi>{policy?.name}</bdi> for everyone? Provider credentials and existing copies remain valid.</p>
          <button className="destructive" disabled={pending} onClick={() => void save([], draftEntry.id)}>Delete for everyone</button>
        </div>}
        {dialog === 'review' && owner && review && <div className="stack">
          <p><bdi>{person(review.by)}</bdi> · {review.by}<br />Destination · <bdi>{name(review.vault)}</bdi></p>
          {!validRequest && <p className="warn">Cannot confirm the current permission or open the request. Ask the sender to resubmit.</p>}
          {validRequest && review.kind === 'use' && space && <ReviewCheck secret={review.secret!} entries={space.entries}
            approve={verifyGrant} busy={pending} share={result => void run(async () => {
              await client.finish(org, review, result)
              setRequests(list => list.filter(item => item.id !== review.id))
            }, 'Status shared')} />}
          <button className="link danger" disabled={pending} onClick={() => void run(async () => {
            await client.finish(org, review)
            setRequests(list => list.filter(item => item.id !== review.id))
          }, 'Request closed')}>Dismiss request</button>
        </div>}
        {((dialog === 'edit' && canWrite) || (dialog === 'deposit' && role === 'deposit') ||
          (dialog === 'review' && owner && validRequest && review?.kind === 'deposit')) &&
          <form className="stack" autoComplete="off" spellCheck={false} onSubmit={e => {
            e.preventDefault()
            if (dialog !== 'deposit') return void save([draftEntry])
            void run(async () => { await client.send(org, vaultId, 'deposit', draftEntry) }, 'Deposit sent for review')
          }}>
            <p className="warn">{dialog === 'deposit' ? 'Owners can review this submission. After approval, readers of this vault can see it.'
              : <>All readers of <bdi>{space?.name}</bdi> in <bdi>{org.name}</bdi> can see this secret and its notes.</>}</p>
            <Fields secret={draftEntry} update={next => setDraft({ ...draftEntry, ...next })} />
            <button className="primary" disabled={pending}>{dialog === 'deposit' ? 'Send deposit' : review ? 'Accept deposit' : 'Save work secret'}</button>
          </form>}
        <Problem message={error} />
      </Modal>}
    </section>
  </div>
}

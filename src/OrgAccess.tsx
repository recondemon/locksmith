import { useState } from 'react'
import { ArrowLeft, ChevronRight, UserPlus, Users } from 'lucide-react'
import { messageFor, Problem } from './controls.tsx'
import type { Organization, Role, VaultPolicy } from './organization.ts'
import type { Member } from './space.ts'

type Props = {
  org: Organization
  uid: string
  busy: boolean
  decode: (code: string) => Member
  save: (members: Member[], vaults: VaultPolicy[]) => void
}

const owner = (member: Member) => member.role === 'owner' || member.role === 'editor'
const options: Record<Role, string> = {
  viewer: 'Viewer', editor: 'Editor', use: 'Use only', deposit: 'Deposit only'
}

export function OrgAccess(props: Props) {
  const { org, uid, busy } = props
  const [selection, select] = useState<Member | 'add'>()
  const manage = org.members.some(person => person.uid === uid && owner(person))
  const existing = selection && selection !== 'add' ? org.members.find(m => m.uid === selection.uid) : undefined
  if (manage && (selection === 'add' || existing)) return <AccessForm key={org.rev} {...props}
    existing={existing} back={() => select(undefined)} />

  return <div className="stack">
    <p>Everyone in <bdi>{org.name}</bdi> can see the member list and vault names. Owners manage every vault. Other members receive access per vault.</p>
    {manage && (org.members.length < 20
      ? <button className="primary" disabled={busy} onClick={() => select('add')}><UserPlus />Add member</button>
      : <p className="hint">This organization has reached its 20-member limit.</p>)}
    <div className="members">{org.members.map(person => {
      const self = person.uid === uid
      const label = <><span><strong><bdi>{person.name}</bdi>{self && ' (you)'}</strong>
        <small>{person.uid}</small></span><span className="access">{owner(person) ? 'Owner' : 'Member'}</span></>
      return manage && !self
        ? <button key={person.uid} className="row member" aria-label={'Manage ' + person.name} disabled={busy}
          onClick={() => select(person)}>{label}<ChevronRight /></button>
        : <div key={person.uid} className="row member">{label}</div>
    })}</div>
    <p className="hint">Check account IDs with the people involved. Display names are supplied by members.
      {manage && ' Only another owner can change your access.'}</p>
  </div>
}

function AccessForm({ org, uid, busy, decode, save, existing, back }: Props & { existing?: Member, back: () => void }) {
  const [member, setMember] = useState(existing)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const wasOwner = !!existing && owner(existing)
  const [all, setAll] = useState(wasOwner)
  const [confirmed, setConfirmed] = useState(false)
  const [roles, setRoles] = useState<Record<string, Role | ''>>(() => Object.fromEntries(
    org.vaults.map(v => [v.id, existing ? v.roles[existing.uid] ?? '' : ''])
  ))
  const changed = !existing || all !== wasOwner ||
    (!all && org.vaults.some(v => roles[v.id] !== (v.roles[existing.uid] ?? '')))
  const ready = !busy && member && changed && (existing || verified) && (all === wasOwner || confirmed)

  function preview(text: string) {
    setVerified(false)
    setConfirmed(false)
    setAll(false)
    setRoles({})
    setError('')
    setMember(undefined)
    if (!text.trim()) return
    try {
      const next = decode(text)
      if (org.members.some(m => m.uid === next.uid || m.publicKey === next.publicKey)) {
        setError('This account or public key already belongs to the organization.')
      } else setMember(next)
    } catch (err) { setError(messageFor(err, 'Check the member code.')) }
  }

  function apply(remove = false) {
    if (!member || member.uid === uid || busy || (remove ? !existing : !ready)) return
    const role = all ? (existing?.role === 'owner' ? 'owner' : 'editor') : 'viewer'
    const next: Member = { ...member, role }
    const members = existing ? org.members.filter(m => !remove || m.uid !== member.uid).map(m => {
      // Keep a primary recipient when another owner offboards the founder.
      if (m.uid === uid && existing.role === 'owner' && (remove || !all)) return { ...m, role: 'owner' as const }
      return m.uid === member.uid ? next : m
    }) : [...org.members, next]
    const vaults = org.vaults.map(vault => {
      const updated = { ...vault.roles }
      const assigned = roles[vault.id]
      if (remove || all || !assigned) delete updated[member.uid]
      else updated[member.uid] = assigned
      return { ...vault, roles: updated }
    })
    save(members, vaults)
  }

  if (removing && existing) return <div className="stack">
    <h3>Remove <bdi>{existing.name}</bdi> from <bdi>{org.name}</bdi>?</h3>
    <code className="identity">{existing.uid}</code>
    <p>This ends membership and access to future vault revisions. They may still have copies. Rotate credentials they could read and stop active broker sessions.</p>
    <div className="actions">
      <button className="secondary" disabled={busy} onClick={() => setRemoving(false)}>Cancel</button>
      <button className="destructive" disabled={busy} onClick={() => apply(true)}>Confirm removal</button>
    </div>
  </div>

  return <form className="stack" autoComplete="off" onSubmit={event => { event.preventDefault(); apply() }}>
    <button type="button" className="link" disabled={busy} onClick={back}><ArrowLeft />Members</button>
    {!existing && <>
      <p>Ask the person for their member code from this deployment.</p>
      <label>Member code<textarea aria-label="Member code" className="mono" rows={3} maxLength={2048}
        required disabled={busy} autoCapitalize="none" spellCheck={false} placeholder="ls1.…"
        onChange={e => preview(e.target.value)} /></label>
      <Problem message={error} />
    </>}
    {member && <>
      <div className="identity">
        <strong><bdi>{member.name}</bdi></strong>
        <small>Account ID</small><code>{member.uid}</code>
        <small>Public key</small><code>{member.publicKey}</code>
      </div>
      <label className="check-row"><input type="checkbox" checked={all} disabled={busy}
        onChange={e => { setAll(e.target.checked); setConfirmed(false) }} />Organization owner</label>
      {all ? <p className="warn">Owners can read all current and future vaults, manage members and remove other owners.</p>
        : <>
          {org.vaults.map(v => <label key={v.id}><bdi>{v.name}</bdi>
            <select aria-label={v.name} disabled={busy} value={roles[v.id] ?? ''}
              onChange={e => setRoles({ ...roles, [v.id]: e.target.value as Role | '' })}>
              <option value="">No access</option>
              {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>)}
          <p className="hint">{org.vaults.length
            ? 'Viewers and editors can read and copy every entry. Editors can also change or delete entries. Use only allows status requests. Deposit only allows submissions for owner review.'
            : 'This member can see the directory. Assign access after creating a vault.'}</p>
        </>}
      {existing && changed && <p className="hint">When reducing access, rotate any exposed credentials and stop affected broker sessions.</p>}
      {!existing && <label className="check-row"><input type="checkbox" checked={verified} required disabled={busy}
        onChange={e => setVerified(e.target.checked)} />I verified this account ID and public key with the person through another channel.</label>}
      {all !== wasOwner && <label className="check-row"><input type="checkbox" checked={confirmed} required disabled={busy}
        onChange={e => setConfirmed(e.target.checked)} />I confirm this owner change for the entire organization.</label>}
    </>}
    <button className="primary" disabled={!ready}><Users />{existing ? 'Save access' : 'Grant access'}</button>
    {existing && <button type="button" className="link danger" disabled={busy} onClick={() => setRemoving(true)}>Remove access</button>}
  </form>
}

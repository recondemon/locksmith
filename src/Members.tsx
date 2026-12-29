import { useState } from 'react'
import { ChevronRight, UserPlus, Users } from 'lucide-react'
import type { Member, Space } from './space.ts'
import { messageFor, Problem } from './controls.tsx'

type Role = Member['role']
type Props = {
  space: Space
  uid: string
  busy: boolean
  decode: (text: string) => Member
  save: (members: Member[], notice: string) => void
}

export const roleName = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' }

function Identity({ member }: { member: Member }) {
  return <div className="identity">
    <strong><bdi>{member.name}</bdi></strong>
    <small>Account ID</small><code>{member.uid}</code>
    <small>Public key</small><code>{member.publicKey}</code>
  </div>
}

export function Members({ space, uid, busy, decode, save }: Props) {
  const [screen, setScreen] = useState<'people' | 'add' | 'manage' | 'remove'>('people')
  const [member, setMember] = useState<Member>()
  const [role, setRole] = useState<Role>('viewer')
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState('')
  const owner = space.members.find(m => m.role === 'owner')!
  const manage = owner.uid === uid
  if (screen === 'people') return <div className="stack">
    <p>Everyone in <bdi>{space.name}</bdi> can read and export its secrets. Editors can also add, edit and delete entries.</p>
    <div className="members">{space.members.map(person => {
      const label = <><span><strong><bdi>{person.name}</bdi>{person.uid === uid && ' (you)'}</strong>
        <small>{person.uid}</small></span><span className="access">{roleName[person.role]}</span></>
      return manage && person.uid !== uid
        ? <button key={person.uid} className="row member" aria-label={'Manage ' + person.name}
          onClick={() => { setMember(person); setRole(person.role); setScreen('manage') }}>
          {label}<ChevronRight /></button>
        : <div key={person.uid} className="row member">{label}</div>
    })}</div>
    {manage && (space.members.length < 20
      ? <button className="primary" onClick={() => setScreen('add')}><UserPlus />Add member</button>
      : <p className="hint">This vault has reached its 20-member limit.</p>)}
    <p className="hint">Confirm the owner’s account ID through a trusted channel before adding secrets. Names are labels provided by members.</p>
  </div>

  if (screen === 'remove' && member) return <div className="stack">
    <h3>Remove <bdi>{member.name}</bdi> from <bdi>{space.name}</bdi>?</h3>
    <p>Access to new revisions ends immediately. They may still have copies of existing secrets. Rotate those credentials with their providers and stop any active grants.</p>
    <div className="actions"><button className="secondary" disabled={busy} onClick={() => setScreen('manage')}>Cancel</button>
      <button className="destructive" disabled={busy} onClick={() =>
        save(space.members.filter(m => m.uid !== member.uid), 'Access removed. Rotate previously shared credentials.')}>Confirm removal</button>
    </div>
  </div>

  const adding = screen === 'add'
  function preview(input: string) {
    setVerified(false)
    setError('')
    setMember(undefined)
    if (!input.trim()) return
    try {
      const next = decode(input)
      if (space.members.some(m => m.uid === next.uid || m.publicKey === next.publicKey)) {
        setError('This account or key already belongs to this vault.')
      } else setMember(next)
    } catch (err) { setError(messageFor(err, 'Check the member code.')) }
  }
  return <form className="stack" autoComplete="off" onSubmit={event => {
    event.preventDefault()
    if (!member || role === 'owner' || (adding && !verified)) return
    save(adding ? [...space.members, { ...member, role }]
      : space.members.map(m => m.uid === member.uid ? { ...m, role } : m),
    adding ? 'Member added' : 'Role updated')
  }}>
    {adding && <>
      <p>Ask the person to open <strong>Shared → My member code</strong> on this deployment.</p>
      <label>Member code<textarea aria-label="Member code" className="mono" maxLength={2048} spellCheck={false} autoCapitalize="none"
        placeholder="ls1.…" rows={3} required onChange={event => preview(event.target.value)} /></label>
    </>}
    <Problem message={error} />
    {member && <Identity member={member} />}
    <label>Role<select value={role} onChange={event => { setRole(event.target.value as Role); setVerified(false) }}>
      <option value="viewer">Viewer</option>
      <option value="editor">Editor</option>
    </select></label>
    <p className="hint">{role === 'editor' ? 'An editor' : 'A viewer'} can read and export every current and future entry in <bdi>{space.name}</bdi>.
      {role === 'editor' && ' An editor can also change or delete entries.'}</p>
    {adding && <label className="check-row"><input type="checkbox" required disabled={!member} checked={verified}
      onChange={e => setVerified(e.target.checked)} />I verified this account ID and public key with the person through another channel.</label>}
    <button className="primary" disabled={busy || !member || (adding ? !verified : member.role === role)}>
      <Users />{adding ? 'Grant access' : 'Save role'}</button>
    {!adding && <button className="link danger" type="button" disabled={busy} onClick={() => setScreen('remove')}>Remove access</button>}
  </form>
}

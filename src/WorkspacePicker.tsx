import { useEffect, useState } from 'react'
import { ArrowLeft, Building2, Check, KeyRound, Plus, UserRound } from 'lucide-react'
import { CopyButton, messageFor, Problem } from './controls.tsx'
import type { Organization } from './organization.ts'
import { isOwner, type OrgStore } from './orgStore.ts'

export function WorkspacePicker({ client, choose, current, code, uid, publicKey, create, busy }: {
  client: OrgStore, choose: (org?: Organization) => void, current?: Organization, uid: string,
  code: string, publicKey: string, busy: boolean, create: (name: string) => void
}) {
  const [view, setView] = useState<'list'|'new'|'code'>('list')
  const [items, setItems] = useState<Organization[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    client.list().then(({ organizations, unreadable }) => {
      if (!active) return
      setItems(organizations)
      if (unreadable) setError('Some organizations could not be opened. Confirm your member code with their owners.')
    }).catch(err => { if (active) setError(messageFor(err, 'Could not load organizations. Check the deployment rules and connection.')) })
    return () => { active = false }
  }, [client])
  const back = <button className="link" disabled={busy} onClick={() => setView('list')}><ArrowLeft />Workspaces</button>
  if (view === 'code') return <div className="stack">
    {back}<p>Send this code to an organization owner on this deployment. Check the account ID and public key together through a separate channel.</p>
    <label>Member code<textarea aria-label="Member code" readOnly rows={4} className="mono" value={code} onFocus={e => e.target.select()} /></label>
    <CopyButton caption label="Copy member code" text={code} />
    <code className="identity">{uid}<br />{publicKey}</code>
  </div>
  if (view === 'new') return <div className="stack">
    {back}
    <form className="stack" onSubmit={e => {
      e.preventDefault()
      create(String(new FormData(e.currentTarget).get('org')).trim())
    }}>
      <label>Organization name<input name="org" placeholder="Example Studio" autoComplete="off" maxLength={80} required /></label>
      <p>Start as the first owner. Add a second trusted owner for continuity. Each owner can read every vault in the organization.</p>
      <button className="primary" disabled={busy}><Building2 />Create organization</button>
    </form>
  </div>
  return <div className="stack">
    <button className="workspace-option row" aria-label="Personal" onClick={() => choose()}>
      <span className="tile"><UserRound /></span><span>Personal<small>My secrets, handoffs and shared vaults</small></span>{!current && <Check />}
    </button>
    <div className="row"><h3>Organizations</h3><button className="link" onClick={() => setView('code')}><KeyRound />My member code</button></div>
    <Problem message={error} />
    {!items && !error && <p>Loading organizations…</p>}
    {items?.length === 0 && <p className="hint">Create a workspace for a team or send your member code to an owner to join one.</p>}
    {items?.map(org => <button key={org.id} className="workspace-option row" onClick={() => choose(org)}>
      <span className="tile"><Building2 /></span><span><bdi>{org.name}</bdi>
        <small>{isOwner(org, uid) ? 'Owner' : 'Member'} · {org.id}</small></span>
      {org.id === current?.id && <Check />}
    </button>)}
    <button className="primary" onClick={() => setView('new')}><Plus />New organization</button>
  </div>
}

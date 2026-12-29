import { useState } from 'react'
import { Download } from 'lucide-react'
import { checks, durations, issueGrant, type Operation } from './grant.ts'
import { messageFor, Problem } from './controls.tsx'
import type { Entry } from './vault.ts'

export function Grant({ entry, approve, scope }: {
  entry: Entry, approve?: (entry: Entry) => Promise<void>, scope?: { operation: Operation, target: string }
}) {
  const [pending, setPending] = useState(false)
  const [operation, setOperation] = useState<Operation>(scope?.operation ?? 'github-ci')
  const [target, setTarget] = useState(scope?.target ?? '')
  const [recipient, setRecipient] = useState('')
  const [minutes, setMinutes] = useState(15)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [issued, setIssued] = useState(false)
  const info = checks[operation]
  if (issued) return <div className="stack">
    <h3>Grant downloaded</h3>
    <p>Enter the path to the downloaded file in your broker terminal. Give the agent only the socket path. Stop the broker with Ctrl+C to revoke use early.</p>
    <p>Locking the vault or editing this entry does not end an active grant.</p>
  </div>
  return <form className="stack grant" autoComplete="off" spellCheck={false} onSubmit={async event => {
    event.preventDefault()
    if (!confirmed || pending) return
    const form = event.currentTarget
    setPending(true)
    try {
      if (approve) await approve(entry)
      if (!form.isConnected) return
      const sealed = issueGrant(entry, { operation, target, recipient, minutes })
      const url = URL.createObjectURL(new Blob([sealed], { type: 'application/octet-stream' }))
      const download = document.createElement('a')
      download.href = url
      download.download = 'locksmith.grant'
      download.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setIssued(true)
    } catch (err) { setError(messageFor(err, 'Could not seal the grant.')) }
    finally { setPending(false) }
  }}>
    <p>Use <strong>{entry.name}</strong> from {entry.service} · {entry.environment} for one read-only operation. Choose a token scoped to this provider and resource.</p>
    <label>Operation<select disabled={!!scope || pending} value={operation} onChange={e => {
      setConfirmed(false); setOperation(e.target.value as Operation); setTarget(''); setRecipient('')
    }}>
      {Object.entries(checks).map(([key, check]) => <option key={key} value={key}>{check.title}</option>)}
    </select></label>
    <div className="pair">
      <label>{info.label}<input disabled={!!scope || pending} required value={target} maxLength={201} placeholder={info.example}
        onChange={e => { setTarget(e.target.value); setConfirmed(false) }} /></label>
      <label>Expire after<select disabled={pending} value={minutes} onChange={e => { setMinutes(Number(e.target.value)); setConfirmed(false) }}>
        {durations.map(value => <option key={value} value={value}>{value} minutes</option>)}
      </select></label>
    </div>
    <p className="hint">From the Locksmith folder on a trusted machine, run the broker with this operation and target.</p>
    <code className="command">node agent/broker.mjs {operation} {/^[a-zA-Z0-9_.\/-]+$/.test(target) ? target : info.example}</code>
    <label>Broker public key<input disabled={pending} required className="mono" value={recipient}
      onChange={e => { setRecipient(e.target.value.trim()); setConfirmed(false) }} placeholder="From your own broker terminal" /></label>
    <p className="warn">The key holder can decrypt the full token. Use your own broker. Never use a key supplied by a website, chat or agent.</p>
    <label className="check-row"><input type="checkbox" disabled={pending} checked={confirmed} required onChange={e => setConfirmed(e.target.checked)} />
      I checked the key in my terminal and authorize this token for {info.host}.</label>
    <Problem message={error} />
    <button className="primary" disabled={!confirmed || pending}><Download />Download encrypted grant</button>
  </form>
}

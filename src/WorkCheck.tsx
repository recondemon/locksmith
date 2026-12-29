import { useState } from 'react'
import { Send } from 'lucide-react'
import { Grant } from './AgentGrant.tsx'
import { checks, type Operation } from './grant.ts'
import { brokerReply, checkRequest, type Status } from './workChecks.ts'
import { messageFor, Problem } from './controls.tsx'
import type { Entry, Secret } from './vault.ts'

export function AskForCheck({ busy, send }: { busy:boolean, send:(secret:Secret)=>void }) {
  const [operation, setOperation] = useState<Operation>('github-ci')
  const [error, setError] = useState('')
  const info = checks[operation]
  return <form className="stack" autoComplete="off" onSubmit={e => {
    e.preventDefault()
    try { send(checkRequest(operation, String(new FormData(e.currentTarget).get('target')).trim())) }
    catch (err) { setError(messageFor(err)) }
  }}>
    <p>An owner reviews the exact resource, runs a read-only check on their broker and shares the status in Results.</p>
    <label>Operation<select value={operation} onChange={e => setOperation(e.target.value as Operation)}>
      {Object.entries(checks).map(([key, detail]) => <option value={key} key={key}>{detail.title}</option>)}
    </select></label>
    <label>{info.label}<input key={operation} required name="target" maxLength={201} placeholder={info.example} /></label>
    <Problem message={error} />
    <button className="primary" disabled={busy}><Send />Send request</button>
  </form>
}

export function ReviewCheck({ secret, entries, approve, busy, share }: {
  secret: Secret, entries: Entry[], approve: (entry:Entry)=>Promise<void>, busy:boolean, share:(result:Status)=>void
}) {
  const [id, setId] = useState('')
  const [error, setError] = useState('')
  const operation = secret.service as Operation
  const options = entries.filter(entry => ['Token','API key'].includes(entry.kind))
  const selected = options.find(entry => entry.id === id)
  return <div className="stack">
    <p><strong>{checks[operation].title}</strong><br /><code>{secret.value}</code></p>
    <p>Confirm the member and target independently. Use your own local broker, then run the status client and share its limited output.</p>
    <details>
      <summary>Prepare a broker grant</summary>
      <div className="stack">
        <label>Service credential<select value={id} onChange={e => setId(e.target.value)}>
          <option value="">Choose a token or API key</option>
          {options.map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {entry.environment}</option>)}
        </select></label>
        {!options.length && <p className="hint">Save a scoped token in this vault before starting a broker.</p>}
        {selected && <Grant key={selected.id} entry={selected} approve={approve} scope={{operation, target: secret.value}} />}
        <code className="command">node agent/client.mjs check /path/to/status.sock</code>
      </div>
    </details>
    <form className="stack" autoComplete="off" onSubmit={e => {
      e.preventDefault()
      try { share(brokerReply(String(new FormData(e.currentTarget).get('output')), operation)) }
      catch (err) { setError(messageFor(err)) }
    }}>
      <label>Broker result<textarea required rows={2} name="output" maxLength={256} spellCheck={false} placeholder="Paste the client's JSON output" /></label>
      <p className="hint">The requester receives only the operation and status or count. You attest that this output matches the request.</p>
      <Problem message={error} />
      <button className="primary" disabled={busy}><Send />Share result</button>
    </form>
  </div>
}

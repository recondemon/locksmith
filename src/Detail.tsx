import { useEffect, useState } from 'react'
import { ArrowLeft, Cable, KeyRound, Pencil, Star, Trash2 } from 'lucide-react'
import { CopyButton, Reveal } from './controls.tsx'
import type { Entry } from './vault.ts'

const date = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Value({ value }: { value: string }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setShown(false), 20000)
    function hide() { if (document.hidden) setShown(false) }
    document.addEventListener('visibilitychange', hide)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hide) }
  }, [shown])
  return <div className="value row"><code>{shown ? value : '••••••••••••'}</code>
    <Reveal shown={shown} toggle={() => setShown(!shown)} /><CopyButton text={value} /></div>
}

export function Detail({ entry, reused, grant, edit, toggle, remove, back, busy }: {
  entry: Entry, reused: boolean, grant?: () => void, edit?: () => void, toggle?: () => void, remove?: () => void, back: () => void, busy: boolean
}) {
  return <section className="detail">
    <button className="link back" onClick={back}><ArrowLeft />Back</button>
    <div className="row">
      <span className="tile"><KeyRound /></span>
      <div className="actions">
        {toggle && <button className="icon" disabled={busy} onClick={toggle} aria-label={entry.favorite ? 'Remove favorite' : 'Add favorite'}>
          <Star className={entry.favorite ? 'favorite' : ''} /></button>}
        {edit && <button className="secondary" onClick={edit}><Pencil />Edit</button>}
      </div>
    </div>
    <h2>{entry.name}</h2><p>{entry.service} · {entry.environment}</p>
    {entry.account && <><h3>Account</h3><div className="row account">{entry.account}<CopyButton label="Copy account" text={entry.account} /></div></>}
    <h3>{entry.kind}</h3><Value value={entry.value} />
    {grant && ['Token', 'API key'].includes(entry.kind) && <button className="secondary grant-button" disabled={busy}
      onClick={grant}><Cable />Grant agent access</button>}
    {reused && <p className="warn reuse">Another sign-in uses this password. Change it at each service and update the saved entries.</p>}
    {entry.notes && <><h3>Notes</h3><div className="notes">{entry.notes}</div></>}
    <div className="row detail-foot"><small>Updated {date(entry.updated)}</small>
      {remove && <button className="icon danger" aria-label="Delete secret" onClick={remove}><Trash2 /></button>}
    </div>
  </section>
}

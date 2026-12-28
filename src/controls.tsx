import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Eye, EyeOff, KeyRound, LockKeyhole, RefreshCw, X } from 'lucide-react'
import { generatePassword, kinds, Notice, type Secret } from './vault.ts'

export function Brand() {
  return <div className="brand"><img width="40" height="40" src="/vault.svg" alt="" />Locksmith</div>
}

export function Problem({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null
}

export function messageFor(error: unknown, fallback = 'Could not save. Check your connection and try again.') {
  return error instanceof Notice ? error.message : fallback
}

export function CopyButton({ text, label = 'Copy value', caption = false }:
  { text: string, label?: string, caption?: boolean }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(''), 2300)
    return () => clearTimeout(timer)
  }, [result])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('Copied')
    } catch { setResult('Copy failed') }
  }
  return <button type="button" className={caption ? 'secondary' : 'icon'} title={label} aria-label={label} onClick={copy}>
    {result === 'Copied' ? <Check /> : <Copy />}
    <span role="status" className={caption || !result ? '' : 'tip'}>{result || (caption ? label : '')}</span>
  </button>
}

export function Reveal({ shown, toggle }: { shown: boolean, toggle: () => void }) {
  return <button type="button" className="icon" aria-label={shown ? 'Hide value' : 'Show value'}
    onClick={toggle}>{shown ? <EyeOff /> : <Eye />}</button>
}

export function Modal({ title, children, close }: { title: string, children: ReactNode, close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); close() }} aria-label={title}>
    <div className="modal-head"><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={close}><X /></button></div>
    {children}
  </dialog>
}

export const emptySecret: Secret = {
  name: '', service: '', environment: '', kind: 'Password', account: '', value: '', notes: ''
}

export function Fields({ secret, update }: { secret: Secret, update: (secret: Secret) => void }) {
  const [shown, setShown] = useState(false)
  function field(name: keyof Secret) {
    return { value: secret[name], onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      update({ ...secret, [name]: event.target.value }) }
  }
  return <>
    <label>Name or variable<input {...field('name')} placeholder="e.g. BOARD_PASSWORD" required maxLength={256} /></label>
    <div className="pair">
      <label>Service<input {...field('service')} required maxLength={256} placeholder="Example Cloud" /></label>
      <label>Environment<input {...field('environment')} required maxLength={256} placeholder="Production" /></label>
    </div>
    <div className="pair">
      <label>Type<select {...field('kind')}>{kinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
      <label>Account<input {...field('account')} placeholder="Optional" maxLength={256} /></label>
    </div>
    <div>
      <div className="row"><label htmlFor="secret-value">Secret value</label>
        {secret.kind === 'Password' && <button type="button" className="link" onClick={() => update({ ...secret, value: generatePassword() })}>
          <RefreshCw />Generate</button>}
      </div>
      <div className="input-button">
        <textarea id="secret-value" className={shown ? 'mono' : 'mono masked'} {...field('value')} placeholder=" "
          required rows={3} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        <Reveal shown={shown} toggle={() => setShown(!shown)} />
      </div>
    </div>
    <label>Notes<textarea rows={2} {...field('notes')} maxLength={4096} placeholder="Optional" /></label>
  </>
}

export function PassphraseForm({ setup, change, submit }: {
  setup: boolean, change?: boolean, submit: (password: string, current: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(false)
  return <form className="stack" autoComplete="off" onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const pass = String(fields.get('pass'))
    if (setup && pass !== fields.get('repeat')) return setError('The passphrases do not match.')
    setBusy(true)
    setError('')
    try { await submit(pass, String(fields.get('current') || '')) }
    catch (err) { setError(messageFor(err, 'Could not open the vault. Check your connection and try again.')) }
    finally { setBusy(false) }
  }}>
    {change && <label>Current passphrase<input name="current" type="password" autoComplete="current-password" required /></label>}
    <div>
      <label htmlFor="pass">{setup ? 'New passphrase' : 'Vault passphrase'}</label>
      <div className="input-button">
        <input type={shown ? 'text' : 'password'} id="pass" required name="pass" autoCapitalize="none"
          spellCheck={false} autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 16 : 1} maxLength={1024} />
        <Reveal shown={shown} toggle={() => setShown(!shown)} />
      </div>
    </div>
    {setup && <>
      <label>Confirm passphrase<input type="password" name="repeat" autoComplete="new-password" required maxLength={1024} /></label>
      <p className="hint">Use at least 16 characters. Keep a copy in a safe place. Losing this passphrase locks you out of your encrypted data.</p>
    </>}
    <Problem message={error} />
    <button className="primary" disabled={busy}>{setup ? <KeyRound /> : <LockKeyhole />}
      {busy ? 'Working…' : change ? 'Change passphrase' : setup ? 'Create vault' : 'Unlock vault'}</button>
  </form>
}

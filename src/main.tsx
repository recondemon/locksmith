import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, CheckCircle2, KeyRound, LockKeyhole, Send, ShieldCheck } from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import { Dial } from './Dial.tsx'
import { Brand, emptySecret, Fields, messageFor, PassphraseForm, Problem } from './controls.tsx'
import { clearKeys, createKeys, ready, unlock, type Header, type Invitation, type Keys } from './vault.ts'
import type { User } from 'firebase/auth'
import type * as Store from './store.ts'
import { Dashboard } from './Dashboard.tsx'

const fragment = location.hash
if (fragment) history.replaceState(null, '', location.pathname)
const root = createRoot(document.getElementById('root')!)

function Gate({ children }: { children: ReactNode }) {
  return <main className="gate">
    <aside className="photo"><Brand /><Dial /></aside>
    <section className="gate-content"><div className="gate-form">
      {import.meta.env.MODE === 'emulator' && <div className="demo">Local demo · Use test data only</div>}{children}</div></section>
  </main>
}

function SignIn({ store }: { store: typeof Store }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function login(demo?: 'Alice' | 'Bob') {
    setBusy(true)
    setProblem('')
    try { await store.signIn(demo) }
    catch {
      setBusy(false)
      setProblem(demo ? 'Start the local emulators and try again.' : 'Sign-in did not finish. Allow pop-ups for this site and try again.')
    }
  }
  return <Gate>
    <span className="hero-icon"><LockKeyhole /></span>
    <h1>Open your vault</h1>
    {import.meta.env.MODE === 'emulator' ? <>
      <p>Choose a test account to try private vaults and one-time handoffs on this computer.</p>
      <div className="stack">
        <button className="primary" disabled={busy} onClick={() => login('Alice')}>Continue as Alice<ArrowRight /></button>
        <button className="secondary" disabled={busy} onClick={() => login('Bob')}>Continue as Bob<ArrowRight /></button>
      </div>
    </> : <>
    <p>Sign in with Google, then unlock your passwords and keys with your private passphrase.</p>
    <button className="primary google" disabled={busy} onClick={() => login()}>
      {busy ? 'Signing in…' : 'Continue with Google'}<ArrowRight />
    </button>
    </>}
    <Problem message={problem} />
    <div className="security"><ShieldCheck /><span>Only your passphrase unlocks your vault. Keep a recovery copy somewhere safe.</span></div>
  </Gate>
}

function Owner({ store, user }: { store: typeof Store, user: User }) {
  const [header, setHeader] = useState<Header>()
  const [status, setStatus] = useState<'checking' | 'pending' | 'denied' | 'error'>('checking')
  const [keys, setKeys] = useState<Keys>()
  useEffect(() => {
    store.getHeader().then(value => { setHeader(value); setStatus('pending') })
      .catch(error => setStatus(error.code === 'permission-denied' ? 'denied' : 'error'))
  }, [store])
  if (status === 'checking') return <Gate><p>Checking access…</p></Gate>
  if (status !== 'pending') return <Gate>
    <h1>{status === 'denied' ? 'Access unavailable' : 'Vault unavailable'}</h1>
    <p>{status === 'denied' ? 'Choose a verified Google account allowed by this deployment.' : 'Check your connection and try again.'}</p>
    <button className="secondary" onClick={store.leave}>Return to sign-in</button>
  </Gate>

  async function open(passphrase: string) {
    if (header) {
      const latest = await store.getHeader()
      if (!latest) throw new Error()
      setHeader(latest)
      setKeys(unlock(latest, passphrase))
      return
    }
    const fresh = createKeys()
    try {
      const created = await store.setPassphrase(fresh, passphrase)
      setHeader(created)
      setKeys(fresh)
    } catch (error) {
      clearKeys(fresh)
      throw error
    }
  }
  if (keys && header) return <Dashboard keys={keys} header={header} setHeader={setHeader}
    store={store} lock={() => { clearKeys(keys); setKeys(undefined) }} />
  return <Gate>
    <span className="hero-icon"><KeyRound /></span>
    <h1>{header ? 'Unlock your vault' : 'Create your vault'}</h1>
    <p>{user.email}</p>
    <PassphraseForm setup={!header} submit={open} />
    <button className="link signout" onClick={store.leave}>Sign out</button>
  </Gate>
}

function Sender({ store, invitation }: { store: typeof Store, invitation: Invitation }) {
  const [secret, setSecret] = useState(emptySecret)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  if (sent) return <Gate>
    <span className="hero-icon"><CheckCircle2 /></span><h1>Secret delivered</h1>
    <p>The encrypted submission is waiting for the owner’s review. This link has been used. You can close this tab.</p>
  </Gate>
  return <Gate>
    <h1>Send a secret</h1>
    <p>Only the vault owner can open this submission. Each link works once.</p>
    <form className="stack" autoComplete="off" spellCheck={false} onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      setBusy(true)
      try { await store.deposit(invitation, secret); setSecret(emptySecret); setSent(true) }
      catch (err) { setError(messageFor(err, 'Delivery unconfirmed. Check your connection or ask the owner to verify this link. It may have expired or been used.')) }
      finally { setBusy(false) }
    }}>
      <Fields secret={secret} update={setSecret} />
      <Problem message={error} />
      <button className="primary" disabled={busy}><Send />{busy ? 'Sending…' : 'Encrypt and send'}</button>
    </form>
  </Gate>
}

async function start() {
  const store = await import('./store.ts')
  await ready
  if (fragment) {
    const match = /^#send\/([\w-]{43})\/([\w-]{43})$/.exec(fragment)
    if (match) root.render(<Sender store={store} invitation={{ id: match[1], key: match[2] }} />)
    else root.render(<Gate><h1>Invalid link</h1><a href="/">Go to sign-in</a></Gate>)
    return
  }
  await store.auth.authStateReady()
  const user = store.auth.currentUser
  root.render(user ? <Owner store={store} user={user} /> : <SignIn store={store} />)
}
root.render(<Gate><p>Opening Vault…</p></Gate>)
start().catch(() => root.render(<Gate><h1>Vault unavailable</h1>
  <p>Check your connection and reopen the original link.</p></Gate>))
window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })

import { initializeApp } from 'firebase/app'
import {
  browserPopupRedirectResolver, browserSessionPersistence, connectAuthEmulator, GoogleAuthProvider,
  initializeAuth, signInWithPopup, signOut
} from 'firebase/auth'
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, runTransaction,
  serverTimestamp, setDoc, setLogLevel, updateDoc, where, type Timestamp, type Transaction
} from 'firebase/firestore/lite'
import {
  createInvitation, Notice, readEntry, readHandoff, sealEntry, sealHandoff, wrap,
  type Entry, type Header, type Invitation, type Keys, type RecordBox, type Secret
} from './vault.ts'
import { serializeBackup } from './backup.ts'

const emulate = import.meta.env.MODE === 'emulator'
async function config() {
  if (emulate) return { projectId: 'demo-locksmith', apiKey: 'demo', authDomain: 'localhost' }
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
  if (!projectId) throw new Error('Missing Firebase project ID')
  const response = await fetch('/__/firebase/init.json', { cache: 'no-store', redirect: 'error' })
  if (!response.ok) throw new Error('Firebase Hosting configuration unavailable')
  const options = await response.json()
  if (options.projectId !== projectId) throw new Error('Unexpected project')
  return options
}

const app = initializeApp(await config())
export const auth = initializeAuth(app, { persistence: browserSessionPersistence })
const db = getFirestore(app)
setLogLevel('silent')
if (emulate) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9198', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8187)
}

// A page owns at most one account. Never retarget an unlocked vault or a
// transaction retry to another UID after an auth state change.
await auth.authStateReady()
const initialUid = auth.currentUser?.uid
if (initialUid) auth.onAuthStateChanged(user => {
  if (user?.uid !== initialUid) location.replace('/')
})

const handoffs = collection(db, 'handoffs')

function account() {
  if (!initialUid || initialUid.includes('/') || auth.currentUser?.uid !== initialUid) {
    throw new Notice('The signed-in account changed. Please reopen the vault.')
  }
  const vault = doc(db, 'vaults', initialUid)
  return { uid: initialUid, vault, items: collection(vault, 'items') }
}

export type RequestRow = {
  id: string, created: number, packet?: string, submitted?: number, secret?: Secret
}

export async function signIn(demo?: 'Alice' | 'Bob') {
  if (import.meta.env.MODE === 'emulator') {
    if (!demo || !['Alice', 'Bob'].includes(demo) || app.options.projectId !== 'demo-locksmith' || !auth.emulatorConfig) {
      throw new Error('Start the local demo emulators first.')
    }
    const { signInWithCredential } = await import('firebase/auth')
    const profile = { sub: 'demo-' + demo, email: demo.toLowerCase() + '@example.test', email_verified: true }
    await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(profile)))
    location.reload()
    return
  }
  if (demo) throw new Error('Demo profiles require the local emulator.')
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  await signInWithPopup(auth, provider, browserPopupRedirectResolver)
  // Restart without the Google popup helper before showing the passphrase field.
  location.reload()
}

export async function leave() {
  try { await signOut(auth) } finally { location.replace('/') }
}

export async function getHeader(): Promise<Header | undefined> {
  return (await getDoc(account().vault)).data() as Header | undefined
}

function changed() {
  return new Notice('The vault changed on another device. Refresh before trying again.')
}

function sameHeader(current: Header | undefined, previous: Header | undefined) {
  if (!current || !previous) return current === previous
  return current.box === previous.box && current.salt === previous.salt && current.version === previous.version
}

export async function setPassphrase(keys: Keys, passphrase: string, previous?: Header) {
  const { vault } = account()
  const next = wrap(keys.root, passphrase)
  await runTransaction(db, async tx => {
    const current = await tx.get(vault)
    if (!sameHeader(current.data() as Header | undefined, previous)) throw changed()
    tx.set(vault, next)
  })
  return next
}

async function checkHeader(tx: Transaction, header: Header) {
  const current = await tx.get(account().vault)
  if (!sameHeader(current.data() as Header | undefined, header)) throw changed()
}

async function loadBoxes() {
  const snapshot = await getDocs(account().items)
  return snapshot.docs.map(row => ({ id: row.id, ...row.data() as RecordBox }))
}

export async function fetchVault(keys: Keys, header: Header) {
  const ownedLinks = query(handoffs, where('owner', '==', account().uid))
  const [current, records, requests] = await Promise.all([getHeader(), loadBoxes(), getDocs(ownedLinks)])
  if (!sameHeader(current, header)) throw new Notice('The passphrase changed. Lock and sign in again.')
  const entries = records.map(record => readEntry(keys, record.id, record))
  const links: RequestRow[] = requests.docs.map(row => {
    const data = row.data() as { createdAt: Timestamp, submittedAt?: Timestamp, packet?: string }
    const link: RequestRow = {
      id: row.id, created: data.createdAt.toMillis(), submitted: data.submittedAt?.toMillis(), packet: data.packet
    }
    if (link.packet) {
      try { link.secret = readHandoff(keys, link.id, link.packet) }
      catch { /* Corrupt submissions stay isolated so they can be discarded. */ }
    }
    return link
  })
  links.sort((a, b) => (b.submitted ?? b.created) - (a.submitted ?? a.created))
  return { entries, links }
}

async function checkRequest(tx: Transaction, request: RequestRow) {
  const ref = doc(handoffs, request.id)
  const current = await tx.get(ref)
  if (!current.exists() || current.data().owner !== account().uid || current.data().packet !== request.packet) {
    throw changed()
  }
  return ref
}

export async function saveEntries(keys: Keys, header: Header, drafts: Entry[], request?: RequestRow) {
  if (!drafts.length || drafts.length > 200) throw new Notice('Select between 1 and 200 entries.')
  const { items } = account()
  const updates = drafts.map(entry => {
    const ref = entry.id ? doc(items, entry.id) : doc(items)
    const next = { ...entry, id: ref.id, rev: entry.rev + 1, updated: Date.now() }
    return { ref, next, record: sealEntry(keys, next) }
  })
  if (updates.reduce((size, change) => size + change.record.box.length, 0) > 8000000) {
    throw new Notice('Select fewer items so this save fits in one transaction.')
  }
  await runTransaction(db, async tx => {
    await checkHeader(tx, header)
    const accepted = request ? await checkRequest(tx, request) : undefined
    for (const { ref, next } of updates) {
      if (next.rev > 1 && (await tx.get(ref)).data()?.rev !== next.rev - 1) throw changed()
    }
    for (const { ref, record } of updates) tx.set(ref, record)
    if (accepted) tx.set(accepted, { closed: true })
  })
  return updates.map(change => change.next)
}

export async function removeEntry(entry: Entry, header: Header) {
  await runTransaction(db, async tx => {
    await checkHeader(tx, header)
    const ref = doc(account().items, entry.id)
    if ((await tx.get(ref)).data()?.rev !== entry.rev) throw changed()
    tx.delete(ref)
  })
}

export async function newLink(keys: Keys) {
  const { id, key } = createInvitation(keys)
  await setDoc(doc(handoffs, id), { owner: account().uid, createdAt: serverTimestamp() })
  return location.origin + '/#send/' + id + '/' + key
}

export async function removeLink(link: RequestRow) {
  await runTransaction(db, async tx => {
    tx.set(await checkRequest(tx, link), { closed: true })
  })
}

export async function deposit(invitation: Invitation, secret: Secret) {
  const packet = sealHandoff(invitation, secret)
  await updateDoc(doc(handoffs, invitation.id), { packet, submittedAt: serverTimestamp() })
}

// Backups contain the wrapped key and encrypted records. Pending links are deliberately excluded.
export async function backup(keys: Keys, header: Header) {
  const [current, records] = await Promise.all([getHeader(), loadBoxes()])
  if (!sameHeader(current, header) || !keys.root.some(Boolean)) throw changed()
  const contents = serializeBackup(keys, header, records)
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/octet-stream' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'Locksmith-' + new Date().toISOString().slice(0, 10) + '.locksmith'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

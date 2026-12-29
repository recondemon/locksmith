import { orgStore } from './orgStore.ts'
import { initializeApp } from 'firebase/app'
import {
  browserPopupRedirectResolver, browserSessionPersistence, connectAuthEmulator, GoogleAuthProvider,
  initializeAuth, signInWithPopup, signOut
} from 'firebase/auth'
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, runTransaction,
  serverTimestamp, setDoc, setLogLevel, updateDoc, where, type DocumentReference, type Timestamp, type Transaction
} from 'firebase/firestore/lite'
import {
  createInvitation, Notice, readEntry, readHandoff, sealEntry, sealHandoff, wrap,
  type Entry, type Header, type Invitation, type Keys, type RecordBox, type Secret
} from './vault.ts'
import { serializeBackup } from './backup.ts'
import {
  makeMember, memberCode, openSpace, parseMemberCode, sealSpace,
  type Member, type Space, type SpaceRecord
} from './space.ts'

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
const shared = collection(db, 'spaces')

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

// A popup can stay open while the vault changes on another device. Re-read the
// selected personal entry and header together before releasing its password.
export async function extensionEntries(keys: Keys, header: Header, id?: string): Promise<Entry[]> {
  unlockedUid(keys)
  if (id !== undefined) {
    const ref = doc(account().items, id)
    return runTransaction(db, async tx => {
      await checkHeader(tx, header)
      const row = await tx.get(ref)
      unlockedUid(keys)
      return row.exists() ? [readEntry(keys, row.id, row.data() as RecordBox)] : []
    })
  }
  const [current, records] = await Promise.all([getHeader(), loadBoxes()])
  unlockedUid(keys)
  if (!sameHeader(current, header)) throw changed()
  return records.map(row => readEntry(keys, row.id, row))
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

export async function saveEntries(keys: Keys, header: Header, drafts: Entry[], request?: RequestRow, allowed?: () => boolean) {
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
    unlockedUid(keys)
    if (allowed && !allowed()) throw changed()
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
  downloadBackup(serializeBackup(keys, header, records), 'Locksmith')
}

function downloadBackup(contents: string, prefix: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/octet-stream' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = prefix + '-' + new Date().toISOString().slice(0, 10) + '.locksmith'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Check again after network reads and on every transaction retry. An automatic
// lock clears these arrays even if a request was already in flight.
function unlockedUid(keys: Keys) {
  const { uid } = account()
  if (!Object.values(keys).every(key => key.length === 32 && key.some(Boolean))) {
    throw new Notice('Unlock your vault again.')
  }
  return uid
}

function self(keys: Keys) {
  const uid = unlockedUid(keys)
  const user = auth.currentUser!
  const name = user.email || user.displayName || uid
  return makeMember(uid, keys, name.slice(0, 80))
}

export function sharingCode(keys: Keys): string {
  return memberCode(app.options.projectId!, self(keys))
}

export function decodeMember(code: string): Member {
  return parseMemberCode(app.options.projectId!, code.trim())
}

export function newEntryId(): string {
  return doc(account().items).id
}

export async function listSpaces(keys: Keys, header: Header) {
  const uid = unlockedUid(keys)
  const rows = await getDocs(query(shared, where('readers', 'array-contains', uid)))
  if (!sameHeader(await getHeader(), header)) throw changed()
  unlockedUid(keys)
  const spaces: Space[] = []
  let unreadable = 0
  for (const row of rows.docs) {
    try {
      spaces.push(openSpace(row.id, row.data() as SpaceRecord, uid, keys))
    } catch {
      // One malformed or misaddressed share must not hide other vaults.
      unreadable++
    }
  }
  spaces.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return { spaces, unreadable }
}

export async function createSpace(keys: Keys, header: Header, name: string): Promise<Space> {
  const owner = self(keys)
  const ref = doc(shared)
  const space: Space = { id: ref.id, name: name.trim(), by: owner.uid, rev: 1, members: [owner], entries: [] }
  const record = sealSpace(space)
  await runTransaction(db, async tx => {
    await checkHeader(tx, header)
    unlockedUid(keys)
    tx.set(ref, { ...record, updatedAt: serverTimestamp() })
  })
  unlockedUid(keys)
  return space
}

export class SharedAccessChanged extends Notice {}

function accessChanged() {
  return new SharedAccessChanged('Shared vault access changed. Check your permissions with the owner.')
}

// Always authorize against the stored membership, never the proposed changes.
// Changes to the shared document or personal header invalidate the transaction.
async function withCurrentSpace<T>(
  keys: Keys, header: Header, { id, rev }: Space,
  work: (current: Space, member: Member, tx: Transaction, ref: DocumentReference) => T
): Promise<T> {
  if (!/^[A-Za-z0-9]{20}$/.test(id)) throw changed()
  const ref = doc(shared, id)
  const uid = unlockedUid(keys)
  try {
    const result = await runTransaction(db, async tx => {
      await checkHeader(tx, header)
      const row = await tx.get(ref)
      unlockedUid(keys)
      if (!row.exists()) throw accessChanged()
      if (row.data().rev !== rev) throw new SharedAccessChanged('The shared vault changed. Review the latest version before trying again.')
      const current = openSpace(id, row.data() as SpaceRecord, uid, keys)
      const member = current.members.find(item => item.uid === uid)
      if (!member) throw accessChanged()
      return work(current, member, tx, ref)
    })
    unlockedUid(keys)
    return result
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'permission-denied') throw accessChanged()
    throw err
  }
}

export function updateSpace(keys: Keys, header: Header, space: Space): Promise<Space> {
  return withCurrentSpace(keys, header, space, (current, member, tx, ref) => {
    if (member.role === 'viewer') throw accessChanged()
    const owner = current.members.find(item => item.role === 'owner')!
    const nextOwner = space.members.find(item => item.role === 'owner')
    if (owner.uid !== nextOwner?.uid) throw accessChanged()
    for (const proposed of space.members) {
      const prior = current.members.find(item => item.uid === proposed.uid)
      if (prior && proposed.publicKey !== prior.publicKey) {
        throw new Notice('Remove this member first, then verify their new code before adding them back.')
      }
    }
    if (member.role === 'editor') {
      if (space.name !== current.name || space.members.length !== current.members.length ||
          current.members.some((item, index) => {
            const proposed = space.members[index]
            return proposed.uid !== item.uid || proposed.name !== item.name || proposed.role !== item.role
          })) throw accessChanged()
    }
    const next = { ...space, by: member.uid, rev: current.rev + 1 }
    tx.set(ref, { ...sealSpace(next), updatedAt: serverTimestamp() })
    return next
  })
}

export function removeSpace(keys: Keys, header: Header, space: Space): Promise<void> {
  return withCurrentSpace(keys, header, space, (_current, member, tx, ref) => {
    if (member.role !== 'owner') throw accessChanged()
    tx.delete(ref)
  })
}

export async function backupSpace(keys: Keys, header: Header, space: Space): Promise<void> {
  const entries = await withCurrentSpace(keys, header, space, current => current.entries)
  if (!entries.length) throw new Notice('Add an entry before backing up this shared vault.')
  // Re-encrypt only the saved entries for this account's personal recovery key.
  const records = entries.map(entry => ({ id: entry.id, ...sealEntry(keys, entry) }))
  downloadBackup(serializeBackup(keys, header, records), 'Locksmith-shared')
}

export function organizationClient(keys: Keys, header: Header) {
  return orgStore(db, keys, {
    current: () => unlockedUid(keys), check: tx => checkHeader(tx, header), self: () => self(keys)
  })
}

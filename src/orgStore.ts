import {
  collection, doc, getDocs, limit, orderBy, query, runTransaction, serverTimestamp,
  where, type DocumentData, type Firestore, type Transaction
} from 'firebase/firestore/lite'
import {
  openOrganization, openOrgVault, openOrgRequest, roleFor, sealOrganization, sealOrgVault,
  sealOrgRequest, vaultMembers, type Organization, type OrganizationRecord, type VaultPolicy
} from './organization.ts'
import type { Member, Space, SpaceRecord } from './space.ts'
import { identity, Notice, type Entry, type Keys, type Secret } from './vault.ts'
import type { Destination } from './extension.ts'
import { parseStatus, type Status } from './workChecks.ts'

export type WorkRequest = {
  id: string, by: string, kind: 'deposit' | 'use', vault: string, time: number, secret?: Secret
}
export type Activity = { id: string, by: string, time: number, action: string, target: string }
export type WorkResult = Status & { id: string, vault: string, time: number }
type Session = { current: () => string, check: (tx: Transaction) => Promise<void>, self: () => Member }
export class WorkChanged extends Notice {
  constructor() { super('The organization or your access changed. Refresh before continuing.') }
}
function requireCurrent(condition: unknown): asserts condition {
  if (!condition) throw new WorkChanged()
}
export function isOwner(org: Organization, uid: string) {
  return org.members.some(m => m.uid === uid && (m.role === 'owner' || m.role === 'editor'))
}
const validId = (id: string) => /^[a-zA-Z0-9]{20}$/.test(id)

export function orgStore(db: Firestore, keys: Keys, session: Session) {
  const groups = collection(db, 'organizations')
  function root(id: string) {
    requireCurrent(validId(id))
    return doc(groups, id)
  }
  function vaultRef(org: string, id: string) {
    requireCurrent(validId(id))
    return doc(root(org), 'vaults', id)
  }
  function event(tx: Transaction, org: string, action: string, target: string) {
    const ref = doc(collection(root(org), 'events'))
    tx.set(ref, { by: session.current(), at: serverTimestamp(), action, target })
    return ref.id
  }
  function writeDirectory(tx: Transaction, org: Organization, action: string) {
    const data = sealOrganization(org)
    tx.set(root(org.id), { ...data, updatedAt: serverTimestamp(), event: event(tx, org.id, action, org.id) })
  }
  function writeVault(tx: Transaction, org: Organization, space: Space, action: string) {
    const data = sealOrgVault(org, space)
    tx.set(vaultRef(org.id, space.id), { ...data, updatedAt: serverTimestamp(), event: event(tx, org.id, action, space.id) })
  }
  async function run<T>(work: (tx: Transaction, uid: string) => Promise<T>) {
    try {
      const result = await runTransaction(db, async tx => {
        await session.check(tx)
        return work(tx, session.current())
      })
      session.current()
      return result
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'permission-denied') throw new WorkChanged()
      throw err
    }
  }
  function directory(id: string, data: DocumentData | undefined) {
    requireCurrent(data)
    return openOrganization(id, data as OrganizationRecord, session.current(), keys)
  }
  async function current(tx: Transaction, id: string, rev: number) {
    const org = directory(id, (await tx.get(root(id))).data())
    requireCurrent(org.rev === rev)
    return org
  }
  async function readVault(tx: Transaction, org: Organization, vid: string, writable = false) {
    const policy = org.vaults.find(v => v.id === vid)
    requireCurrent(policy)
    const role = roleFor(org, policy, session.current())
    requireCurrent(role === 'editor' || role === 'owner' || (role === 'viewer' && !writable))
    const row = await tx.get(vaultRef(org.id, vid))
    requireCurrent(row.exists())
    return openOrgVault(org, vid, row.data() as SpaceRecord, session.current(), keys)
  }
  async function list() {
    const uid = session.current()
    const rows = await getDocs(query(groups, where('readers', 'array-contains', uid)))
    await run(async () => {})
    const organizations: Organization[] = []
    let unreadable = 0
    for (const row of rows.docs) {
      try { organizations.push(directory(row.id, row.data())) }
      catch { unreadable++ }
    }
    organizations.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    return { organizations, unreadable }
  }
  async function create(name: string) {
    return run(async (tx, uid) => {
      const org: Organization = { id: doc(groups).id, name: name.trim(), rev: 1, members: [session.self()], vaults: [], by: uid }
      writeDirectory(tx, org, 'created')
      return org
    })
  }
  // The entire roster and every affected vault change in one optimistic transaction.
  // Always read the latest vault body before rotating, including on Firestore retries.
  async function configure(org: Organization, members: Member[], vaults: VaultPolicy[], action: 'membership' | 'vault-added' | 'vault-access') {
    return run(async (tx, uid) => {
      const previous = await current(tx, org.id, org.rev)
      const next = { ...previous, members, vaults, by: uid, rev: previous.rev + 1 }
      requireCurrent(isOwner(previous, uid) && isOwner(next, uid))
      requireCurrent(previous.vaults.every(v => vaults.some(n => n.id === v.id)))
      for (const member of members) {
        const saved = previous.members.find(m => m.uid === member.uid)
        requireCurrent(!saved || member.publicKey === saved.publicKey)
      }
      const changed: Space[] = []
      for (const policy of vaults) {
        const participants = vaultMembers(next, policy)
        const old = previous.vaults.find(v => v.id === policy.id)
        if (old && old.name === policy.name &&
            JSON.stringify(vaultMembers(previous, old)) === JSON.stringify(participants)) continue
        const saved = old && await readVault(tx, previous, policy.id)
        changed.push({ id: policy.id, name: policy.name, members: participants, entries: saved?.entries ?? [],
          rev: (saved?.rev ?? 0) + 1, by: uid })
      }
      writeDirectory(tx, next, action)
      for (const space of changed) writeVault(tx, next, space, space.rev === 1 ? 'vault-created' : 'vault-rekeyed')
      return next
    })
  }
  async function read(org: Organization, vid: string, audit?: 'backup' | 'grant-issued') {
    return run(async (tx, uid) => {
      const latest = await current(tx, org.id, org.rev)
      const space = await readVault(tx, latest, vid)
      if (audit) {
        requireCurrent(isOwner(latest, uid))
        event(tx, org.id, audit, vid)
      }
      return space
    })
  }
  function merge(space: Space, rows: Entry[], uid: string) {
    const saved = rows.map(row => {
      if (row.id) requireCurrent(space.entries.some(e => e.id === row.id && e.rev === row.rev))
      return { ...row, id: row.id || doc(groups).id, updated: Date.now(), rev: row.rev + 1 }
    })
    const ids = new Set(saved.map(entry => entry.id))
    return { ...space, entries: [...saved, ...space.entries.filter(e => !ids.has(e.id))], rev: space.rev + 1, by: uid }
  }
  async function edit(org: Organization, space: Space, entries: Entry[], remove?: string, deposit?: WorkRequest) {
    return run(async (tx, uid) => {
      const latest = await current(tx, org.id, org.rev)
      const saved = await readVault(tx, latest, space.id, true)
      // Merge unrelated changes into the new snapshot. A concurrent edit to
      // this entry must never get overwritten or silently drop the user's draft.
      if (remove) {
        const before = space.entries.find(e => e.id === remove)
        requireCurrent(before && saved.entries.some(e => e.id === remove && e.rev === before.rev))
      }
      for (const row of entries) {
        if (row.id && !saved.entries.some(e => e.id === row.id && e.rev === row.rev)) {
          throw new Notice('This entry changed. Your draft is still open. Review the latest entry before editing again.')
        }
      }
      if (deposit) {
        requireCurrent(isOwner(latest, uid) && deposit.kind === 'deposit' && deposit.vault === space.id)
        const ref = await checkRequest(tx, latest, deposit)
        tx.delete(ref)
      }
      const next = merge(saved, entries, uid)
      if (remove) next.entries = next.entries.filter(e => e.id !== remove)
      writeVault(tx, latest, next, deposit ? 'deposit-accepted' : remove ? 'entries-deleted' : 'entries-saved')
      return next
    })
  }

  async function send(org: Organization, vid: string, kind: WorkRequest['kind'], secret: Secret) {
    return run(async (tx, uid) => {
      const latest = await current(tx, org.id, org.rev)
      const policy = latest.vaults.find(v => v.id === vid)
      requireCurrent(policy && roleFor(latest, policy, uid) === kind)
      const ref = doc(collection(root(org.id), 'requests'))
      const packet = sealOrgRequest(latest, ref.id, uid, vid, kind, secret)
      tx.set(ref, { by: uid, kind, vault: vid, packet, createdAt: serverTimestamp() })
      event(tx, org.id, kind === 'deposit' ? 'deposit-sent' : 'use-requested', vid)
      return ref.id
    })
  }
  async function inbox(org: Organization) {
    const rows = await getDocs(collection(root(org.id), 'requests'))
    const latest = await run(async tx => current(tx, org.id, org.rev))
    const uid = session.current()
    requireCurrent(isOwner(latest, uid))
    return rows.docs.map(row => {
      const { by, vault, kind, packet, createdAt } = row.data()
      const request: WorkRequest = { id: row.id, by, vault, kind, time: createdAt.toMillis() }
      try { request.secret = openOrgRequest(latest, row.id, by, vault, kind, packet, uid, keys) }
      catch { /* Preserve an unreadable request for explicit dismissal. */ }
      return request
    }).sort((a,b) => b.time - a.time)
  }
  async function checkRequest(tx: Transaction, org: Organization, request: WorkRequest) {
    requireCurrent(validId(request.id))
    const ref = doc(root(org.id), 'requests', request.id)
    const data = (await tx.get(ref)).data()
    requireCurrent(data && data.by === request.by && data.kind === request.kind && data.vault === request.vault
      && data.createdAt.toMillis() === request.time)
    return ref
  }
  async function finish(org: Organization, request: WorkRequest, result?: Status) {
    return run(async (tx, uid) => {
      const latest = await current(tx, org.id, org.rev)
      requireCurrent(isOwner(latest, uid))
      const ref = await checkRequest(tx, latest, request)
      if (result) {
        const policy = latest.vaults.find(v => v.id === request.vault)
        requireCurrent(request.kind === 'use' && policy && roleFor(latest, policy, request.by) === 'use')
        const status = parseStatus(result, request.secret?.service)
        tx.set(doc(root(org.id), 'results', request.id), { ...status, by: uid, createdAt: serverTimestamp(),
          to: request.by, vault: request.vault })
      }
      tx.delete(ref)
      event(tx, org.id, result ? 'result-posted' : 'request-closed', request.vault)
    })
  }
  async function results(org: Organization) {
    const rows = await getDocs(query(collection(root(org.id), 'results'), where('to', '==', session.current())))
    return rows.docs.map(row => {
      const data = row.data()
      return { ...parseStatus(data, data.operation), id: row.id, vault: data.vault, time: data.createdAt.toMillis() } as WorkResult
    }).sort((a,b) => b.time - a.time)
  }
  async function activity(org: Organization) {
    const rows = await getDocs(query(collection(root(org.id), 'events'), orderBy('at', 'desc'), limit(100)))
    return rows.docs.map(row => {
      const { action, target, at, by } = row.data()
      return { id: row.id, action, target, by, time: at.toMillis() } as Activity
    })
  }
  async function destinations(): Promise<Destination[]> {
    const { organizations } = await list()
    const uid = session.current()
    return organizations.flatMap(org => org.vaults.flatMap(v => {
      const role = roleFor(org, v, uid)
      if (!role || role === 'use' || role === 'deposit') return []
      return [{ id: org.id + '/' + v.id, organization: org.name, vault: v.name,
        writable: role !== 'viewer', revision: org.rev }]
    }))
  }
  function extension(allowed: () => boolean) {
    return {
      destinations,
      read: (id: string | undefined, destination: string, revision?: number, filling?: boolean) =>
        run(async tx => {
          const [oid, vid] = destination.split('/')
          const org = await current(tx, oid, revision!)
          const space = await readVault(tx, org, vid)
          requireCurrent(allowed())
          if (filling) event(tx, org.id, 'login-filled', vid)
          return id === undefined ? space.entries : space.entries.filter(e => e.id === id)
        }),
      save: (entry: Entry, destination: string, revision?: number) =>
        run(async (tx, uid) => {
          const [oid, vid] = destination.split('/')
          const org = await current(tx, oid, revision!)
          const space = await readVault(tx, org, vid, true)
          requireCurrent(allowed() && entry.kind === 'Password')
          if (entry.id) {
            const saved = space.entries.find(e => e.id === entry.id)
            requireCurrent(saved && saved.kind === 'Password' && saved.service === entry.service &&
              saved.account === entry.account && saved.rev === entry.rev)
            entry = { ...saved, value: entry.value }
          } else {
            requireCurrent(!space.entries.some(e => identity(e) === identity(entry) ||
              (e.kind === 'Password' && e.service.replace(/\/$/, '') === entry.service &&
                e.account.toLowerCase() === entry.account.toLowerCase())))
          }
          writeVault(tx, org, merge(space, [entry], uid), 'login-saved')
        })
    }
  }
  return { list, create, configure, read, edit, send, inbox, finish, results, activity, extension }
}
export type OrgStore = ReturnType<typeof orgStore>

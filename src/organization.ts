import sodium from 'libsodium-wrappers-sumo'
import { checkRequest } from './workChecks.ts'
import { openSpace, sealSpace, spaceLabel, type Member, type Space, type SpaceRecord } from './space.ts'
import { Notice, validateSecret, type Entry, type Keys, type Secret } from './vault.ts'

export type Role = 'editor' | 'viewer' | 'use' | 'deposit'
export type VaultPolicy = { id: string, name: string, roles: Record<string, Role> }
export type Organization = {
  id: string, name: string, rev: number, by: string, members: Member[], vaults: VaultPolicy[]
}
type Routes = Record<string, string[]>
export type OrganizationRecord = SpaceRecord & { use: Routes, deposit: Routes }
type RequestKind = 'use' | 'deposit'

const directoryDomain = 'Locksmith/organization/directory/v1'
const vaultDomain = (org: Organization) => JSON.stringify(['Locksmith/organization/vault/v1', org.id])
const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
const idPattern = /^[a-zA-Z0-9]{20}$/

function valid(condition: unknown, message = 'Invalid organization data.'): asserts condition {
  if (!condition) throw new Notice(message)
}

// The directory uses the existing space format. Its primary owner and editors
// are the organization owners. All other members get directory read access only.
export function roleFor(org: Organization, vault: VaultPolicy, uid: string): Role | 'owner' | undefined {
  const member = org.members.find(person => person.uid === uid)
  if (!member) return undefined
  if (member.role === 'owner' || member.role === 'editor') return 'owner'
  return Object.hasOwn(vault.roles, uid) ? vault.roles[uid] : undefined
}

export function vaultMembers(org: Organization, policy: VaultPolicy): Member[] {
  const readers: Member[] = []
  for (const member of org.members) {
    const role = roleFor(org, policy, member.uid)
    if (role === 'owner') readers.push({ ...member })
    else if (role === 'editor' || role === 'viewer') readers.push({ ...member, role })
  }
  return readers
}

// Build a tiny directory entry for each policy. Only role assignments are
// serialized into the value. No vault entries or entry keys belong here.
function directory(org: Organization) {
  valid(Array.isArray(org.vaults) && org.vaults.length <= 5, 'Use up to five vaults per organization.')
  const use: Routes = {}
  const deposit: Routes = {}
  const names = new Set<string>()
  const entries: Entry[] = org.vaults.map(policy => {
    const { id, roles } = policy
    const name = spaceLabel(policy.name)
    valid(!names.has(name.toLowerCase()), 'Choose a unique vault name within this organization.')
    names.add(name.toLowerCase())
    valid(typeof id === 'string' && idPattern.test(id) && id !== org.id)
    valid(roles && typeof roles === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(roles)))
    for (const [uid, role] of Object.entries(roles)) {
      valid(org.members.some(member => member.uid === uid && member.role === 'viewer')
        && !Object.hasOwn(Object.prototype, uid) && ['editor', 'viewer', 'use', 'deposit'].includes(role))
      if (role === 'use') (use[uid] ??= []).push(id)
      if (role === 'deposit') (deposit[uid] ??= []).push(id)
    }
    return {
      id, name, kind: 'Secure note', service: 'Policy', environment: 'Organization',
      rev: 1, favorite: false, updated: 0, account: '', notes: '', value: JSON.stringify(roles)
    }
  })
  return { entries, use, deposit }
}

export function sealOrganization(org: Organization): OrganizationRecord {
  const { id, name, rev, by, members } = org
  const { entries, use, deposit } = directory(org)
  return { ...sealSpace({ id, name, rev, by, members, entries }, directoryDomain), use, deposit }
}

function verifyRoutes(actual: Routes, expected: Routes) {
  valid(actual && typeof actual === 'object' && !Array.isArray(actual)
    && Object.keys(actual).length === Object.keys(expected).length)
  for (const [uid, ids] of Object.entries(expected)) {
    valid(Object.hasOwn(actual, uid) && Array.isArray(actual[uid]) && actual[uid].length === ids.length
      && ids.every((id, index) => actual[uid][index] === id))
  }
}

function withoutEvent<T extends SpaceRecord>(data: T & { event?: string }) {
  const { event, ...record } = data
  if (event !== undefined) valid(typeof event === 'string' && idPattern.test(event))
  return record
}

export function openOrganization(id: string, record: OrganizationRecord, uid: string, keys: Keys): Organization {
  try {
    const { use, deposit, ...data } = withoutEvent(record)
    const { entries, ...metadata } = openSpace(id, data, uid, keys, directoryDomain)
    const vaults = entries.map(entry => ({ id: entry.id, name: entry.name, roles: JSON.parse(entry.value) }))
    const org = { ...metadata, vaults }
    const expected = directory(org)
    valid(expected.entries.every((entry, index) =>
      (Object.keys(entry) as (keyof Entry)[]).every(key => entries[index][key] === entry[key])))
    verifyRoutes(use, expected.use)
    verifyRoutes(deposit, expected.deposit)
    return org
  } catch {
    throw new Notice('Could not verify this organization. Refresh and check your access with an owner.')
  }
}

function policyFor(org: Organization, vaultId: string) {
  const vault = org.vaults.find(v => v.id === vaultId)
  valid(vault, 'This vault is outside the organization.')
  return vault
}

// An encrypted vault must agree with the owner-controlled directory. Editors
// can replace entries, but the client rejects inconsistent names or recipients.
function verifyVault(org: Organization, space: Space) {
  const policy = policyFor(org, space.id)
  const readers = vaultMembers(org, policy)
  valid(space.name === policy.name && space.members.length === readers.length && readers.every((member, index) => {
    const actual = space.members[index]
    return member.uid === actual.uid && member.publicKey === actual.publicKey
      && member.role === actual.role && member.name === actual.name
  }), 'Vault access has changed. Refresh the organization.')
}

export function sealOrgVault(org: Organization, space: Space): SpaceRecord {
  verifyVault(org, space)
  return sealSpace(space, vaultDomain(org))
}

export function openOrgVault(org: Organization, id: string, record: SpaceRecord, uid: string, keys: Keys): Space {
  const space = openSpace(id, withoutEvent(record), uid, keys, vaultDomain(org))
  verifyVault(org, space)
  return space
}

function requestDomain(org: Organization, uid: string, vaultId: string, kind: RequestKind) {
  valid(typeof uid === 'string' && /^[\w-]{1,128}$/.test(uid) && (kind === 'use' || kind === 'deposit'))
  return JSON.stringify(['Locksmith/organization/request/v1', org.id, uid, vaultId, kind])
}

function requestContent(kind: RequestKind, secret: Secret) {
  return kind === 'use' ? checkRequest(secret.service, secret.value) : validateSecret(secret)
}

// A submission is sealed for the owners present at submission time. The
// authenticated Firestore writer identifies the sender. Never accept a sender
// or destination asserted inside the encrypted submission itself.
export function sealOrgRequest(org: Organization, id: string, uid: string, vaultId: string, kind: RequestKind, secret: Secret) {
  valid(roleFor(org, policyFor(org, vaultId), uid) === kind, 'Request permission required.')
  const members = org.members.filter(m => m.role === 'owner' || m.role === 'editor')
  const owner = members.find(m => m.role === 'owner')
  valid(owner)
  const entry = { ...requestContent(kind, secret), id, rev: 1, updated: 0, favorite: false }
  const record = sealSpace({ id, by: owner.uid, rev: 1, name: kind, members, entries: [entry] },
    requestDomain(org, uid, vaultId, kind))
  const packet = sodium.to_base64(sodium.from_string(JSON.stringify(record)), encoding)
  valid(packet.length <= 700000, 'This submission is too large. Reduce the size and try again.')
  return packet
}

export function openOrgRequest(org: Organization, id: string, uid: string, vaultId: string, kind: RequestKind,
  packet: string, readerUid: string, keys: Keys): Secret {
  try {
    valid(roleFor(org, policyFor(org, vaultId), readerUid) === 'owner')
    valid(typeof packet === 'string' && packet.length >= 100 && packet.length <= 700000 && /^[\w-]+$/.test(packet))
    const record = JSON.parse(sodium.to_string(sodium.from_base64(packet, encoding)))
    const request = openSpace(id, record, readerUid, keys, requestDomain(org, uid, vaultId, kind))
    valid(request.name === kind && request.rev === 1 && request.by === record.owner
      && request.members.every(member => member.role !== 'viewer')
      && request.entries.length === 1 && request.entries[0].id === id)
    return requestContent(kind, request.entries[0])
  } catch {
    throw new Notice('Could not verify the request. An owner present at submission may need to review it.')
  }
}

import sodium from 'libsodium-wrappers-sumo'
import { identity, Notice, validateSecret, type Entry, type Keys } from './vault.ts'

export type Member = {
  uid: string, publicKey: string, name: string, role: 'owner' | 'editor' | 'viewer'
}
export type Space = {
  id: string, rev: number, name: string, members: Member[], entries: Entry[], by: string
}
export type SpaceRecord = {
  owner: string, readers: string[], editors: string[], keys: Record<string, string>,
  boxes: Record<string, string>, box: string, rev: number, by: string
}

const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
const encode = (bytes: Uint8Array) => sodium.to_base64(bytes, encoding)
const idPattern = /^[A-Za-z0-9]{20}$/
const bodyLimit = 500_000
const sharedDomain = 'Locksmith/space/v1'

function valid(condition: unknown, message = 'Invalid shared vault data.'): asserts condition {
  if (!condition) throw new Notice(message)
}

function fields(value: unknown, names: string[]) {
  valid(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)))
}

function decode(text: string, length?: number) {
  valid(typeof text === 'string' && /^[\w-]+$/.test(text))
  const bytes = sodium.from_base64(text, encoding)
  valid((length === undefined || bytes.length === length) && encode(bytes) === text)
  return bytes
}

export function spaceLabel(text: string) {
  valid(typeof text === 'string' && text.trim().length && text.length <= 80
    && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text), 'Use a name of 1–80 characters.')
  return text.trim()
}

function checkMember(uid: string, publicKey: string) {
  valid(typeof uid === 'string' && /^[\w-]{1,128}$/.test(uid) && !/^__.*__$/.test(uid)
    && uid !== 'prototype' && !Object.hasOwn(Object.prototype, uid))
  valid(typeof publicKey === 'string' && publicKey.length === 43 && decode(publicKey, 32).some(Boolean))
}

export function makeMember(uid: string, keys: Keys, name: string): Member {
  const publicKey = encode(keys.publicKey)
  checkMember(uid, publicKey)
  return { uid, publicKey, name: spaceLabel(name), role: 'owner' }
}

// The code is a public address. Verify it with the intended person separately.
export function memberCode(project: string, member: Member) {
  checkMember(member.uid, member.publicKey)
  valid(typeof project === 'string' && project.length > 0 && project.length <= 128)
  const address = [project, member.uid, member.publicKey, spaceLabel(member.name)]
  return 'ls1.' + encode(sodium.from_string(JSON.stringify(address)))
}

export function parseMemberCode(project: string, code: string): Member {
  try {
    const value = code.trim()
    valid(value.startsWith('ls1.') && value.length <= 2048)
    const address = JSON.parse(sodium.to_string(decode(value.slice(4))))
    valid(Array.isArray(address) && address.length === 4 && address[0] === project && project)
    const [, uid, publicKey, name] = address
    checkMember(uid, publicKey)
    return { uid, publicKey, name: spaceLabel(name), role: 'viewer' }
  } catch {
    throw new Notice('Use a member code from this deployment.')
  }
}

function checkedEntries(entries: Entry[]) {
  valid(Array.isArray(entries) && entries.length <= 200, 'A shared vault holds up to 200 entries.')
  const ids = new Set<string>()
  const names = new Set<string>()
  return entries.map(entry => {
    fields(entry, ['id', 'rev', 'updated', 'favorite', 'name', 'service', 'account', 'environment', 'kind', 'value', 'notes'])
    const { id, rev, updated, favorite } = entry
    valid(typeof id === 'string' && idPattern.test(id) && !ids.has(id)
      && Number.isSafeInteger(rev) && rev > 0 && Number.isSafeInteger(updated) && updated >= 0
      && typeof favorite === 'boolean')
    const secret = validateSecret(entry)
    const key = identity(secret)
    valid(!names.has(key), 'This shared vault already contains a matching entry.')
    ids.add(id)
    names.add(key)
    return { ...secret, id, rev, updated, favorite }
  })
}

// Firestore may reorder map fields. Use the readers list to order every pair.
function context(id: string, record: Omit<SpaceRecord, 'box'>, domain: string) {
  const { owner, readers, editors, keys, boxes, rev, by } = record
  valid(typeof id === 'string' && idPattern.test(id) && Number.isSafeInteger(rev) && rev > 0)
  valid(Array.isArray(readers) && readers.length >= 1 && readers.length <= 20
    && new Set(readers).size === readers.length && readers.includes(owner))
  valid(Array.isArray(editors) && editors.length < readers.length && new Set(editors).size === editors.length
    && editors.every(uid => uid !== owner && readers.includes(uid)) && (by === owner || editors.includes(by)))
  fields(keys, readers)
  fields(boxes, readers)
  const recipients = readers.map(uid => {
    checkMember(uid, keys[uid])
    valid(typeof boxes[uid] === 'string' && boxes[uid].length === 107)
    decode(boxes[uid], 80)
    return [uid, keys[uid], boxes[uid]]
  })
  valid(new Set(Object.values(keys)).size === readers.length, 'Each member needs a different public key.')
  return JSON.stringify([domain, id, rev, by, owner, editors, recipients])
}

export function sealSpace(space: Space, domain = sharedDomain): SpaceRecord {
  fields(space, ['id', 'rev', 'name', 'members', 'entries', 'by'])
  const { id, members, rev, by } = space
  valid(Array.isArray(members) && members.length >= 1 && members.length <= 20, 'A shared vault holds up to 20 members.')
  for (const member of members) {
    fields(member, ['uid', 'publicKey', 'name', 'role'])
    checkMember(member.uid, member.publicKey)
    valid(['owner', 'editor', 'viewer'].includes(member.role))
  }
  const owners = members.filter(m => m.role === 'owner')
  valid(owners.length === 1)
  const readers = members.map(m => m.uid)
  const editors = members.filter(m => m.role === 'editor').map(m => m.uid)
  const keys = Object.fromEntries(members.map(m => [m.uid, m.publicKey]))
  const body = { name: spaceLabel(space.name), names: members.map(m => spaceLabel(m.name)), entries: checkedEntries(space.entries) }
  const plain = sodium.from_string(JSON.stringify(body))
  const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen()
  try {
    valid(plain.length <= bodyLimit, 'Keep the complete shared vault under 500 KB.')
    // Only current members receive this revision's new random key.
    const boxes = Object.fromEntries(members.map(m =>
      [m.uid, encode(sodium.crypto_box_seal(key, decode(m.publicKey, 32)))]))
    const header = { owner: owners[0].uid, readers, editors, keys, boxes, rev, by }
    const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES)
    const cipher = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, context(id, header, domain), null, nonce, key)
    const bytes = new Uint8Array(nonce.length + cipher.length)
    bytes.set(nonce)
    bytes.set(cipher, nonce.length)
    return { ...header, box: encode(bytes) }
  } finally {
    sodium.memzero(plain)
    sodium.memzero(key)
  }
}

export function openSpace(id: string, record: SpaceRecord, uid: string, keys: Keys, domain = sharedDomain): Space {
  let key: Uint8Array | undefined
  let plain: Uint8Array | undefined
  try {
    const names = ['owner', 'readers', 'editors', 'keys', 'boxes', 'rev', 'by', 'box']
    if (Object.hasOwn(record, 'updatedAt')) names.push('updatedAt')
    fields(record, names)
    const tag = context(id, record, domain)
    valid(record.readers.includes(uid) && record.keys[uid] === encode(keys.publicKey))
    valid(typeof record.box === 'string' && record.box.length <= 800000)
    key = sodium.crypto_box_seal_open(decode(record.boxes[uid], 80), keys.publicKey, keys.privateKey)
    const bytes = decode(record.box)
    const n = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES
    plain = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, bytes.subarray(n), tag, bytes.subarray(0, n), key)
    valid(plain.length <= bodyLimit)
    const body = JSON.parse(sodium.to_string(plain))
    fields(body, ['name', 'names', 'entries'])
    valid(Array.isArray(body.names) && body.names.length === record.readers.length)
    const members = record.readers.map((reader, index): Member => ({
      uid: reader, publicKey: record.keys[reader], name: spaceLabel(body.names[index]),
      role: reader === record.owner ? 'owner' : record.editors.includes(reader) ? 'editor' : 'viewer'
    }))
    return { id, rev: record.rev, name: spaceLabel(body.name), members, entries: checkedEntries(body.entries), by: record.by }
  } catch {
    throw new Notice('Could not verify this shared vault. Refresh and check your access with its owner.')
  } finally {
    if (plain) sodium.memzero(plain)
    if (key) sodium.memzero(key)
  }
}

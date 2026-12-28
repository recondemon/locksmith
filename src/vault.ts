import sodium from 'libsodium-wrappers-sumo'

export const ready = sodium.ready
export const kinds = ['Password', 'API key', 'Token', 'Private key', 'Secure note', 'Other'] as const
export interface Secret {
  name: string
  service: string
  environment: string
  account: string
  kind: typeof kinds[number]
  value: string
  notes: string
}

export type Header = { version: 1, salt: string, box: string }
export type RecordBox = { box: string, rev: number }
export type Entry = Secret & { id: string, rev: number, updated: number, favorite: boolean }
export type Invitation = { id: string, key: string }
export class Notice extends Error {}

const encode = (bytes: Uint8Array) => sodium.to_base64(bytes, sodium.base64_variants.URLSAFE_NO_PADDING)
const decode = (text: string) => sodium.from_base64(text, sodium.base64_variants.URLSAFE_NO_PADDING)
const profile = { tag: 'Locksmith/v1/root', context: 'LsVault1' }
const nonceSize = 24

export function validateSecret(secret: Secret) {
  if (!secret || !kinds.includes(secret.kind) ||
      ![secret.name, secret.service, secret.environment, secret.account, secret.value, secret.notes]
        .every(field => typeof field === 'string')) throw new Notice('Invalid entry format.')
  if (!secret.name.trim() || !secret.service.trim() || !secret.environment.trim() || !secret.value) {
    throw new Notice('Add a name, service, environment and secret value.')
  }
  if ([secret.name, secret.service, secret.environment, secret.account].some(field => field.length > 256)
    || secret.notes.length > 4096 || new TextEncoder().encode(JSON.stringify(secret)).length > 500000) {
    throw new Notice('This entry is too large. Keep the encoded entry under 500 KB and labels under 257 characters.')
  }
  // Only these fields cross the boundary from an untrusted submission.
  const { name, service, environment, account, kind, value, notes } = secret
  return { name: name.trim(), service: service.trim(), environment: environment.trim(),
    account: account.trim(), kind, value, notes }
}

function encrypt(plain: Uint8Array, key: Uint8Array, tag: string) {
  const nonce = sodium.randombytes_buf(nonceSize)
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, tag, null, nonce, key)
  const result = new Uint8Array(nonceSize + ciphertext.length)
  result.set(nonce)
  result.set(ciphertext, nonceSize)
  return encode(result)
}

function decrypt(box: string, key: Uint8Array, tag: string) {
  const bytes = decode(box)
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null, bytes.subarray(nonceSize), tag, bytes.subarray(0, nonceSize), key)
}

function wrappingKey(passphrase: string, salt: Uint8Array) {
  return sodium.crypto_pwhash(32, passphrase, salt, 3, 64 * 1024 * 1024, sodium.crypto_pwhash_ALG_ARGON2ID13)
}

export function wrap(root: Uint8Array, passphrase: string): Header {
  if (passphrase.trim().length < 16) throw new Notice('Use at least 16 characters for your vault passphrase.')
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES)
  const key = wrappingKey(passphrase, salt)
  try {
    return { version: 1, salt: encode(salt), box: encrypt(root, key, profile.tag) }
  } finally {
    sodium.memzero(key)
  }
}

export function unlock(header: Header, passphrase: string) {
  return openHeader(header, passphrase, profile)
}

// Only the backup reader supplies a different profile, fixed by the file format.
export function openHeader(header: Header, passphrase: string, { tag, context }: typeof profile) {
  if (header.version !== 1) throw new Notice('This vault needs a newer version of the app.')
  if (!/^[\w-]{22}$/.test(header.salt) || !/^[\w-]{96}$/.test(header.box)) throw new Notice('Invalid vault header.')
  const key = wrappingKey(passphrase, decode(header.salt))
  try {
    const root = decrypt(header.box, key, tag)
    return keysFor(root, context)
  } catch {
    throw new Notice('Could not unlock this vault. Check the passphrase and try again.')
  } finally {
    sodium.memzero(key)
  }
}

export function createKeys() {
  return keysFor(sodium.randombytes_buf(32), profile.context)
}

function keysFor(root: Uint8Array, context: string) {
  const data = sodium.crypto_kdf_derive_from_key(32, 1, context, root)
  const seed = sodium.crypto_kdf_derive_from_key(32, 2, context, root)
  const pair = sodium.crypto_box_seed_keypair(seed)
  sodium.memzero(seed)
  return { root, data, publicKey: pair.publicKey, privateKey: pair.privateKey }
}

export type Keys = ReturnType<typeof keysFor>
export function clearKeys(keys: Keys) {
  for (const key of Object.values(keys)) sodium.memzero(key)
}

export function sealEntry(keys: Keys, entry: Entry): RecordBox {
  const { id, rev, favorite, updated } = entry
  const plain = sodium.from_string(JSON.stringify({ ...validateSecret(entry), favorite, updated }))
  try {
    return { rev, box: encrypt(plain, keys.data, 'item/v1/' + id + '/' + rev) }
  } finally {
    sodium.memzero(plain)
  }
}

export function readEntry(keys: Keys, id: string, record: RecordBox): Entry {
  const { rev, box } = record
  const bytes = decrypt(box, keys.data, 'item/v1/' + id + '/' + rev)
  try {
    const entry = JSON.parse(sodium.to_string(bytes))
    if (!Number.isSafeInteger(entry.updated) || typeof entry.favorite !== 'boolean') throw new Error()
    return { ...validateSecret(entry), favorite: entry.favorite, updated: entry.updated, id, rev }
  } finally {
    sodium.memzero(bytes)
  }
}

export function createInvitation(keys: Keys): Invitation {
  return { id: encode(sodium.randombytes_buf(32)), key: encode(keys.publicKey) }
}

export function sealHandoff(link: Invitation, secret: Secret) {
  const bytes = sodium.from_string(JSON.stringify({ id: link.id, secret: validateSecret(secret) }))
  try {
    return encode(sodium.crypto_box_seal(bytes, decode(link.key)))
  } finally {
    sodium.memzero(bytes)
  }
}

export function readHandoff(keys: Keys, id: string, packet: string) {
  const bytes = sodium.crypto_box_seal_open(decode(packet), keys.publicKey, keys.privateKey)
  try {
    const parsed = JSON.parse(sodium.to_string(bytes))
    if (parsed.id !== id) throw new Notice('This submission belongs to another request.')
    return validateSecret(parsed.secret)
  } finally {
    sodium.memzero(bytes)
  }
}

export function generatePassword() {
  return encode(sodium.randombytes_buf(24))
}

export function identity(entry: Secret) {
  return JSON.stringify([entry.service, entry.environment, entry.name, entry.account]
    .map(s => s.trim().toLowerCase()))
}

import sodium from 'libsodium-wrappers-sumo'
import {
  clearKeys, Notice, openHeader, readEntry, unlock, validateSecret,
  type Entry, type Header, type Keys, type RecordBox
} from './vault.ts'

export const maxBackupSize = 50_000_000
const format = 'locksmith-v1'
type Format = typeof format | 'locksmith-work-v1'
const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
type Row = RecordBox & { id: string, format?: 'legacy-v1' }

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Notice('Invalid or incomplete backup.')
}

// Authenticate the ordered collection so dropping an entire record also fails verification.
function manifestKey(keys: Keys) {
  return sodium.crypto_kdf_derive_from_key(sodium.crypto_auth_KEYBYTES, 3, 'LsBackup', keys.root)
}

function checkRows(rows: Row[], legacy: boolean) {
  valid(Array.isArray(rows))
  const seen = new Set<string>()
  for (const row of rows) {
    valid(typeof row?.id === 'string' && /^[A-Za-z0-9]{20}$/.test(row.id) && !seen.has(row.id))
    valid(Number.isSafeInteger(row.rev) && row.rev > 0 && typeof row.box === 'string'
      && row.box.length <= 800000 && /^[\w-]+$/.test(row.box))
    valid(row.format === undefined || (legacy && row.format === 'legacy-v1' && row.rev === 1))
    valid(Object.keys(row).length === (row.format ? 4 : 3))
    seen.add(row.id)
  }
}

function snapshot(header: Header, rows: Row[], format: Format) {
  const { version, salt, box } = header
  return { format, header: { version, salt, box }, records: rows.map(({ id, rev, box }) => ({ id, rev, box })) }
}

export function serializeBackup(keys: Keys, header: Header, rows: Row[], mode: Format = format) {
  if (!keys.root.some(byte => byte !== 0)) throw new Notice('Unlock your vault and try again.')
  checkRows(rows, false)
  for (const row of rows) readEntry(keys, row.id, row)
  const payload = snapshot(header, rows, mode)
  const key = manifestKey(keys)
  try {
    const mac = sodium.to_base64(sodium.crypto_auth(JSON.stringify(payload), key), encoding)
    const text = JSON.stringify({ ...payload, mac })
    if (text.length > maxBackupSize) throw new Notice('This vault exceeds the 50 MB backup limit.')
    return text
  } finally { sodium.memzero(key) }
}

// Import-only compatibility. Old files authenticated each record separately and
// can contain sealed deposits. Never accept this encoding in a native vault.
export const legacyFormat = 'tourneytek-vault-v1'
const legacyProfile = { tag: 'TourneyTek Vault/v1/root', context: 'TTVault1' }

function readDeposit(keys: Keys, row: Row): Entry {
  const bytes = sodium.crypto_box_seal_open(sodium.from_base64(row.box, encoding), keys.publicKey, keys.privateKey)
  try {
    const source = JSON.parse(sodium.to_string(bytes))
    valid(source.context === 'legacy/v1/' + row.id && Number.isSafeInteger(source.updated))
    return { ...validateSecret(source.secret), id: row.id, rev: row.rev, favorite: false, updated: source.updated }
  } finally { sodium.memzero(bytes) }
}

export function restoreBackup(text: string, passphrase: string, mode: Format = format): Entry[] {
  try {
    valid(text.length <= maxBackupSize)
    const file = JSON.parse(text)
    const legacy = mode === format && file.format === legacyFormat
    valid(legacy || file.format === mode)
    valid(Object.keys(file).length === (legacy ? 3 : 4) && Object.keys(file.header).length === 3)
    checkRows(file.records, legacy)
    const keys = legacy ? openHeader(file.header, passphrase, legacyProfile) : unlock(file.header, passphrase)
    try {
      if (!legacy) {
        valid(typeof file.mac === 'string' && /^[\w-]{43}$/.test(file.mac))
        const key = manifestKey(keys)
        try {
          const payload = JSON.stringify(snapshot(file.header, file.records, mode))
          valid(sodium.crypto_auth_verify(sodium.from_base64(file.mac, encoding), payload, key))
        } finally { sodium.memzero(key) }
      }
      if (!file.records.length) throw new Notice('This backup contains no entries.')
      return file.records.map((row: Row) => {
        const entry = row.format === 'legacy-v1' ? readDeposit(keys, row) : readEntry(keys, row.id, row)
        // Save through the same transaction as a new entry, under the destination vault's key.
        return { ...entry, id: '', rev: 0 }
      })
    } finally { clearKeys(keys) }
  } catch (error) {
    if (error instanceof Notice) throw error
    throw new Notice('Could not verify the backup. Check the file and passphrase.')
  }
}

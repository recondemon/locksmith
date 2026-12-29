import { clearKeys, createKeys, Notice, sealEntry, wrap, type Entry } from './vault.ts'
import { restoreBackup, serializeBackup } from './backup.ts'

export function recoveryFile(entries: Entry[], passphrase: string) {
  if (!entries.length) throw new Notice('There are no saved entries in this vault.')
  const keys = createKeys()
  try {
    const header = wrap(keys.root, passphrase)
    const records = entries.map(entry => ({ id: entry.id, ...sealEntry(keys, entry) }))
    return serializeBackup(keys, header, records, 'locksmith-work-v1')
  } finally { clearKeys(keys) }
}

export function openRecovery(text: string, passphrase: string) {
  return restoreBackup(text, passphrase, 'locksmith-work-v1')
}

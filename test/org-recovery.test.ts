import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restoreBackup, serializeBackup } from '../src/backup.ts'
import { openRecovery, recoveryFile } from '../src/orgRecovery.ts'
import { clearKeys, createKeys, ready, sealEntry, wrap, type Entry } from '../src/vault.ts'

await ready

const passphrase = 'synthetic work recovery example'
const entry: Entry = {
  id: 'c'.repeat(20), rev: 7, updated: 34, favorite: false,
  name: 'Practice login', service: 'https://studio.example.test', account: 'publisher@example.test',
  environment: 'Sandbox', kind: 'Password', value: 'example-password-only', notes: 'example notes'
}
const entries = [entry, { ...entry, id: 'd'.repeat(20), name: 'Practice login two' }]
const text = recoveryFile(entries, passphrase)
const payload = JSON.parse(text)

test('work recovery uses independent encryption on every export and produces new drafts', () => {
  const next = JSON.parse(recoveryFile(entries, passphrase))
  assert.equal(payload.format, 'locksmith-work-v1')
  assert.deepEqual(Object.keys(payload).sort(), ['format', 'header', 'mac', 'records'])
  assert.notDeepEqual(next.header, payload.header)
  assert.notDeepEqual(next.records, payload.records)
  for (const field of [passphrase, entry.value, entry.account, entry.service, entry.name, entry.notes]) {
    assert(!text.includes(field))
  }
  assert.deepEqual(openRecovery(text, passphrase), entries.map(row => ({ ...row, id: '', rev: 0 })))
})

test('work and personal recovery files are distinct even with matching passphrases or changed format labels', () => {
  const keys = createKeys()
  try {
    const header = wrap(keys.root, passphrase)
    const records = entries.map(item => ({ id: item.id, ...sealEntry(keys, item) }))
    const personal = serializeBackup(keys, header, records)
    assert.throws(() => openRecovery(personal, passphrase))
    assert.throws(() => restoreBackup(text, passphrase))
    assert.throws(() => openRecovery(JSON.stringify({ ...JSON.parse(personal), format: payload.format }), passphrase))
    assert.throws(() => restoreBackup(JSON.stringify({ ...payload, format: 'locksmith-v1' }), passphrase))
  } finally { clearKeys(keys) }
})

test('work recovery rejects incomplete snapshots, duplicate rows and invalid passphrases', () => {
  assert.throws(() => recoveryFile([], passphrase))
  assert.throws(() => recoveryFile(entries, 'short'))
  assert.throws(() => recoveryFile([entry, entry], passphrase))
  assert.throws(() => openRecovery(text, 'incorrect recovery passphrase'))
  assert.throws(() => openRecovery(JSON.stringify({ ...payload, records: payload.records.slice(1) }), passphrase))
  assert.throws(() => openRecovery(JSON.stringify({ ...payload, members: [] }), passphrase))
})

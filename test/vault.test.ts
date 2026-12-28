import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearKeys, createInvitation, createKeys, readEntry, readHandoff, ready, sealEntry,
  sealHandoff, unlock, wrap, type Entry
} from '../src/vault.ts'

await ready

const example: Entry = {
  name: 'EXAMPLE_TOKEN', service: 'Documentation', account: 'Test account',
  environment: 'Staging', kind: 'Token', notes: 'Fixture for local tests',
  value: 'synthetic only\r\nabc\\xyz ✓\n', id: 'id1', rev: 1, updated: 1234, favorite: true
}

test('another device can unlock the same records and rotate the passphrase', () => {
  const created = createKeys()
  const header = wrap(created.root, 'first synthetic passphrase')
  const record = sealEntry(created, example)
  clearKeys(created)
  assert.ok(created.root.every(byte => byte === 0))
  assert.throws(() => unlock(header, 'incorrect'))
  const second = unlock(header, 'first synthetic passphrase')
  assert.deepEqual(readEntry(second, example.id, record), example)
  const changed = wrap(second.root, 'next synthetic passphrase')
  assert.notEqual(header.salt, changed.salt)
  assert.throws(() => unlock(changed, 'first synthetic passphrase'))
  assert.deepEqual(readEntry(unlock(changed, 'next synthetic passphrase'), example.id, record), example)
})

test('each entry binds its id and revision and uses fresh encryption randomness', () => {
  const keys = createKeys()
  const record = sealEntry(keys, example)
  assert.notEqual(record.box, sealEntry(keys, example).box)
  assert.deepEqual(Object.keys(record).sort(), ['box', 'rev'])
  assert.throws(() => readEntry(keys, 'id2', record))
  assert.throws(() => readEntry(keys, example.id, { ...record, rev: 2 }))
  assert.throws(() => readEntry(createKeys(), example.id, record))
  assert.throws(() => readEntry(keys, example.id, { ...record, box: record.box.slice(2) }))
})

test('a handoff can only be accepted with the recipient keys and the correct request id', () => {
  const keys = createKeys()
  const link = createInvitation(keys)
  const packet = sealHandoff(link, example)
  const secret = readHandoff(keys, link.id, packet)
  assert.equal(secret.value, example.value)
  assert.equal(secret.name, example.name)
  assert.ok(!('id' in secret || 'rev' in secret || 'favorite' in secret))
  assert.throws(() => readHandoff(keys, createInvitation(keys).id, packet))
  assert.throws(() => readHandoff(createKeys(), link.id, packet))
  assert.throws(() => readHandoff(keys, link.id, packet.slice(4)))
  assert.throws(() => sealHandoff(link, { ...example, value: '' }))
  assert.throws(() => sealHandoff(link, { ...example, notes: 'a'.repeat(4100) }))
})

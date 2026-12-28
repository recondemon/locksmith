import assert from 'node:assert/strict'
import { test } from 'node:test'
import { legacyFormat, restoreBackup, serializeBackup } from '../src/backup.ts'
import { clearKeys, createKeys, readEntry, ready, sealEntry, wrap, type Entry } from '../src/vault.ts'

await ready

// Synthetic export from the previous writer, with a regular and a sealed record.
const previous = {
  "format": legacyFormat,
  "header": {
    "version": 1,
    "salt": "tCRwQZpTRVh1LBRWSsLWow",
    "box": "dAYqm5hZwot8iybxXH7nD3XHZs_t_0xA_exMF5_wnSkPyrm6VwWAH1Kwgy9WOivTXOAVHN3ZKGdT1egQ__hg0EKpaRetUQHg"
  },
  "records": [
    {
      "id": "xxxxxxxxxxxxxxxxxxxx",
      "rev": 2,
      "box": "fZHTri79o0aFbTmu4dxyAdB4ZWa06_YH2p6a3rRtXNEyC_wqQUu3Ym5XHyTyqTDsimGGbxlDSVqbFF1bvp1wUOblNrB8AvIOm9zsJ4t0t5R4uzOZC0rPokG6UUzSAYuDOUrarWK6ufza61tX4oks3isr1EhBnSfXoKX6hvKl7H2_RfPobDMQEk0mYmGoSv6etlEl4xOdwiyyaNh2ZUIkptePCgi8VEnt8znYjVM2RASmcVJjv_40bgirNIAiQZzusST3OR5zNn400JyHZ4uDfg"
    },
    {
      "id": "yyyyyyyyyyyyyyyyyyyy",
      "box": "oMru69y6jeIhCr7fqqA0vWq17EslS_LIdYdjsfP9e2WD33IL7ZHHVLrTMMdRBau0jLYABZldgenkqXoUVE1gbb3lhg9FuRpSthz9F21_O7__5yGc21aojYrOYGR-ZqjWSKbgw2bXxQ58FxgTD40zaWqA9s_cO-apa-IK2H2HYffyuOmkATt1jaqZGpdo3OxDchTreVmxFNay32Li528b-dQBTtK-8z7N-9GNNWcBO647rKvEE-dNaIjXRqmxURT2XyQqaUm83P7Sd1KLCVxyLGHe22rrNUYN8_v9uucI8F181nk4aL1TKKay_E9Zh6HhOBtj-KZiy7LfyuiRtSAYfX4-DczKt06F",
      "rev": 1,
      "format": "legacy-v1"
    }
  ]
}

const passphrase = 'example backup passphrase'
const first: Entry = {
  name: 'Service credential', service: 'Documentation', environment: 'Example', kind: 'Password',
  account: 'Test account', value: 'sample 🗝️ only', notes: 'Two\nlines', favorite: true,
  id: 'a'.repeat(20), rev: 2, updated: 122
}
const second = { ...first, id: 'b'.repeat(20), name: 'Second entry', favorite: false }
const source = createKeys()
const header = wrap(source.root, passphrase)
const rows = [first, second].map(entry => ({ id: entry.id, ...sealEntry(source, entry) }))
const text = serializeBackup(source, header, rows)

test('native backup contains ciphertext and restores fresh drafts for another vault', () => {
  assert.equal(JSON.parse(text).format, 'locksmith-v1')
  for (const field of [first.name, first.value, first.account, first.service, passphrase]) {
    assert.ok(!text.includes(field))
  }
  const drafts = restoreBackup(text, passphrase)
  assert.deepEqual(drafts, [first, second].map(entry => ({ ...entry, id: '', rev: 0 })))
  const destination = createKeys()
  const updated = { ...drafts[0], id: 'c'.repeat(20), rev: 1, notes: 'Updated' }
  const record = sealEntry(destination, updated)
  assert.deepEqual(readEntry(destination, updated.id, record), updated)
  assert.throws(() => readEntry(source, updated.id, record))
  clearKeys(destination)
})

test('export verifies every record against the current vault and rejects duplicate ids', () => {
  assert.throws(() => serializeBackup(source, header, [{ ...rows[0], rev: 1 }]))
  assert.throws(() => serializeBackup(source, header, [rows[0], rows[0]]))
  assert.throws(() => serializeBackup(source, header, [{ ...rows[0], format: 'legacy-v1' }]))
  const locked = createKeys()
  clearKeys(locked)
  assert.throws(() => serializeBackup(locked, header, []), /Unlock/)
  const empty = serializeBackup(source, header, [])
  assert.throws(() => restoreBackup(empty, passphrase), /contains no entries/)
})

test('wrong passphrase, malformed files and altered manifests stop the entire preview', () => {
  assert.throws(() => restoreBackup(text, 'wrong passphrase'))
  const file = JSON.parse(text)
  for (const input of [
    '', 'null', '{"format":', JSON.stringify({ ...file, format: 'unknown' }),
    JSON.stringify({ ...file, records: rows.slice(1) }),
    JSON.stringify({ ...file, unrecognized: true }),
    JSON.stringify({ ...file, records: [...rows].reverse() }),
    JSON.stringify({ ...file, records: [rows[1], rows[1]] }),
    JSON.stringify({ ...file, records: [{ ...rows[0], id: 'bad' }] }),
    JSON.stringify({ ...file, records: [{ ...rows[0], rev: '1' }] }),
    JSON.stringify({ ...file, mac: undefined }),
    JSON.stringify({ ...file, mac: 'A'.repeat(43) }),
    JSON.stringify({ ...file, header: previous.header })
  ]) assert.throws(() => restoreBackup(input, passphrase))
})

test('the previous export format recovers existing entries and sealed deposits', () => {
  const [regular, deposit] = restoreBackup(JSON.stringify(previous), passphrase)
  assert.equal(regular.value, 'Synthetic value only')
  assert.equal(regular.favorite, true)
  assert.equal(regular.id, '')
  assert.equal(deposit.name, 'Imported')
  assert.equal(deposit.favorite, false)
  assert.equal(deposit.rev, 0)
  const updated = { ...deposit, id: 'z'.repeat(20), rev: 1, favorite: true }
  assert.deepEqual(readEntry(source, updated.id, sealEntry(source, updated)), updated)
})

test('previous exports enforce the record identity, revision and format', () => {
  const [normal, deposit] = previous.records
  for (const row of [
    { ...normal, rev: 1 }, { ...deposit, rev: 2 }, { ...deposit, id: normal.id },
    { ...deposit, box: deposit.box.slice(2) }, { ...deposit, format: 'unknown' }
  ]) {
    assert.throws(() => restoreBackup(JSON.stringify({ ...previous, records: [row] }), passphrase))
  }
  assert.throws(() => restoreBackup(JSON.stringify({ ...previous, format: 'locksmith-v1' }), passphrase))
})

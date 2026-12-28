import test from 'node:test'
import assert from 'node:assert/strict'
import { reusedPasswords } from '../src/quality.ts'
import type { Entry } from '../src/vault.ts'

test('reuse review compares password values exactly and only returns IDs', () => {
  const fixture = (id: string, value: string, kind: Entry['kind'] = 'Password'): Entry =>
    ({ id, value, kind, name:id, service:'Test', environment:'Test', notes:'', account:'', favorite:false, rev:1, updated:0 })
  const rows = [fixture('a', 'example'), fixture('b', 'EXAMPLE'), fixture('c', 'example '),
    fixture('d', 'example', 'Token'), fixture('e', 'example'), fixture('f', 'example')]
  assert.deepEqual([...reusedPasswords(rows)], ['a','e','f'])
  assert.equal(reusedPasswords(rows.slice(1,5)).size, 0)
})

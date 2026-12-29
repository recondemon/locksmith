import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleExtension } from '../src/extension.ts'
import type { Entry } from '../src/vault.ts'

const origin = 'https://portal.example.test:8443'
const login: Entry = {
  kind: 'Password', service: origin, name: 'Portal', account: 'sample@example.test',
  environment: 'Sandbox', notes: 'sample notes', value: 'synthetic password',
  id: 'login1', rev: 3, favorite: true, updated: 123
}
const session = 'test unlock'
const list = { action: 'list', origin }
const fill = { action: 'fill', origin, session, id: login.id, rev: login.rev }
const save = { action: 'save', origin, session, account: 'new@example.test', password: 'synthetic new value' }

function fixture(entries = [login]) {
  const saves: Entry[] = []
  const reads: (string | undefined)[] = []
  const vault: Parameters<typeof handleExtension>[1] = {
    session, origin: 'https://vault.example.test', blocked: () => undefined,
    read: async id => {
      reads.push(id)
      return id ? entries.filter(item => item.id === id) : entries
    },
    save: async next => { saves.push(next) }
  }
  return { vault, reads, saves, call: (input: unknown) => handleExtension(input, vault) }
}

test('popup lists only personal password metadata for the exact HTTPS origin', async () => {
  const { call } = fixture([
    login, { ...login, id: 'also', service: origin + '/' },
    { ...login, kind: 'Token' }, { ...login, service: 'https://portal.example.test' },
    { ...login, service: origin + '/login' }, { ...login, service: 'Portal' },
    { ...login, service: 'https://sub.portal.example.test:8443' }
  ])
  const { id, rev, name, account, environment } = login
  const row = { id, rev, name, account, environment }
  assert.deepEqual(await call(list), { status: 'ok', session, logins: [row, { ...row, id: 'also' }] })
})

test('requests require canonical origins and current session identifiers', async () => {
  const { call, reads, vault } = fixture()
  for (const address of [vault.origin, 'http://portal.example.test', origin + '/', origin + '/login',
    origin + '?a=b', 'https://example.test:443', 'https://user@portal.example.test', '', null]) {
    assert.deepEqual(await call({ ...list, origin: address }), { status: 'invalid' })
  }
  for (const input of [fill, save]) {
    assert.deepEqual(await call({ ...input, session: 'previous unlock' }), { status: 'stale' })
  }
  assert.deepEqual(await call({ ...save, rev: 1 }), { status: 'invalid' })
  assert.deepEqual(await call({ ...save, id: login.id }), { status: 'invalid' })
  assert.deepEqual(await call({ ...fill, id: 'folder/file' }), { status: 'invalid' })
  assert.deepEqual(reads, [])
})

test('fill rechecks a single current, matching record and returns only the selected account and password', async () => {
  const { call, reads } = fixture()
  assert.deepEqual(await call(fill), { status: 'ok', account: login.account, password: login.value })
  assert.deepEqual(reads, [login.id])
  for (const entry of [[], [{ ...login, rev: 4 }], [{ ...login, service: 'https://other.example.test' }],
    [{ ...login, kind: 'API key' as const }]]) {
    const current = fixture(entry)
    assert.deepEqual(await current.call(fill), { status: 'stale' })
    assert.deepEqual(await current.call({ ...save, id: login.id, rev: login.rev }), { status: 'stale' })
    assert.deepEqual(current.saves, [])
  }
})

test('a save creates a personal login or updates only the selected password', async () => {
  const { call, saves } = fixture()
  assert.deepEqual(await call(save), { status: 'ok' })
  assert.deepEqual(saves[0], {
    id: '', rev: 0, favorite: false, updated: 0, notes: '', kind: 'Password', service: origin,
    name: 'portal.example.test', environment: 'Web', account: save.account, value: save.password
  })
  assert.deepEqual(await call({ ...save, account: login.account.toUpperCase() }), { status: 'duplicate' })
  const update = { ...save, id: login.id, rev: login.rev }
  assert.deepEqual(await call(update), { status: 'stale' })
  assert.deepEqual(await call({ ...update, account: login.account }), { status: 'ok' })
  assert.deepEqual(saves[1], { ...login, value: save.password })
  for (const patch of [{ account: ' ' }, { password: '' }, { password: 'x'.repeat(4097) }, { password: 'a\nb' }]) {
    assert.deepEqual(await call({ ...save, ...patch }), { status: 'invalid' })
  }
  assert.equal(saves.length, 2)
})

test('lock or a dialog during a read stops the request before returning data or writing', async () => {
  for (const status of ['locked', 'busy'] as const) {
    for (const request of [list, fill, save]) {
      const { vault, call, saves } = fixture()
      vault.read = async () => {
        vault.blocked = () => status
        return [login]
      }
      assert.deepEqual(await call(request), { status })
      assert.deepEqual(saves, [])
    }
  }
  const { vault, call } = fixture()
  vault.read = async () => { throw new Error('synthetic internal message') }
  assert.deepEqual(await call(fill), { status: 'error' })
})

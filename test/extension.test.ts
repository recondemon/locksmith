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

const destination = {
  id: 'a'.repeat(20) + '/' + 'b'.repeat(20), revision: 8,
  organization: 'Sample Company', vault: 'Engineering', writable: true
}
const work = { destination: destination.id, revision: destination.revision, session }
const companyLogin = { ...login, account: 'engineer@example.test', value: 'synthetic work password' }

test('work and personal login selection stay separate even with identical origins and entry IDs', async () => {
  const { vault, call } = fixture()
  vault.destinations = async () => [{ ...destination, ignored: 'synthetic internal metadata' }]
  const reads: unknown[] = []
  vault.read = async (id, target, revision, filling) => {
    reads.push({ id, target, revision, filling })
    return target ? [companyLogin] : [login]
  }
  for (const [scope, entry] of [[{}, login], [work, companyLogin]] as const) {
    const { id, rev, name, account, environment } = entry
    assert.deepEqual(await call({ ...list, ...scope }), {
      status: 'ok', session, destinations: [destination],
      destination: entry === login ? '' : destination.id,
      logins: [{ id, rev, name, account, environment }]
    })
    assert.deepEqual(await call({ ...fill, ...scope }), { status: 'ok', account, password: entry.value })
  }
  assert.deepEqual(reads.at(-1), {
    id: companyLogin.id, target: destination.id, revision: destination.revision, filling: true
  })
  vault.read = async () => [{ ...companyLogin, kind: 'Token' }]
  assert.deepEqual(await call({ ...fill, ...work }), { status: 'stale' })
})

test('organization saves need a current writable role and explicit confirmation for each operation', async () => {
  const { call, vault, saves } = fixture([companyLogin])
  const create = { ...save, ...work }
  const update = { ...save, ...work, id: companyLogin.id, rev: companyLogin.rev, account: companyLogin.account }
  vault.destinations = async () => [{ ...destination, writable: false }]
  assert.deepEqual(await call({ ...fill, ...work }), {
    status: 'ok', account: companyLogin.account, password: companyLogin.value
  })
  for (const action of [create, update]) {
    assert.deepEqual(await call({ ...action, writable: true, confirmed: true }), { status: 'invalid' })
  }
  vault.destinations = async () => [destination]
  for (const action of [create, update]) {
    assert.deepEqual(await call(action), { status: 'invalid' })
    assert.deepEqual(await call({ ...action, confirmed: 'true' }), { status: 'invalid' })
  }
  assert.equal(saves.length, 0)
  vault.save = async (entry, target, revision) => {
    assert.equal(target, destination.id)
    assert.equal(revision, destination.revision)
    saves.push(entry)
  }
  for (const action of [create, update]) {
    assert.deepEqual(await call({ ...action, confirmed: true }), { status: 'ok' })
  }
  assert.equal(saves.length, 2)
  assert.deepEqual(saves[1], { ...companyLogin, value: save.password })
})

test('stale, missing and malformed work destinations cannot fall back to personal credentials', async () => {
  const { call, vault, reads, saves } = fixture()
  vault.destinations = async () => [destination]
  for (const request of [{ ...list, ...work }, { ...fill, ...work }, { ...save, ...work, confirmed: true }]) {
    assert.deepEqual(await call({ ...request, session: '' }), { status: 'stale' })
    assert.deepEqual(await call({ ...request, revision: 7 }), { status: 'stale' })
    assert.deepEqual(await call({ ...request, destination: 'c'.repeat(20) + '/' + 'd'.repeat(20) }), { status: 'stale' })
    for (const invalid of [null, {}, 0, '', 'personal', 'a/b', destination.id + '/extra']) {
      assert.deepEqual(await call({ ...request, destination: invalid }), { status: 'invalid' })
    }
    assert.deepEqual(await call({ ...request, revision: undefined }), { status: 'invalid' })
  }
  vault.destinations = async () => []
  assert.deepEqual(await call({ ...fill, ...work }), { status: 'stale' })
  vault.destinations = async () => {
    vault.blocked = () => 'locked'
    return [destination]
  }
  assert.deepEqual(await call({ ...save, ...work, confirmed: true }), { status: 'locked' })
  assert.deepEqual(reads, [])
  assert.deepEqual(saves, [])
})

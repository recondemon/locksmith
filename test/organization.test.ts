import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkRequest } from '../src/workChecks.ts'
import { createKeys, ready, validateSecret, type Entry } from '../src/vault.ts'
import { makeMember, openSpace, sealSpace, type Member, type Space } from '../src/space.ts'
import {
  openOrganization, openOrgRequest, openOrgVault, roleFor, sealOrganization, sealOrgRequest, sealOrgVault,
  vaultMembers, type Organization, type VaultPolicy
} from '../src/organization.ts'

await ready
const keys = { admin: createKeys(), backup: createKeys(), dev: createKeys(), ops: createKeys(), guest: createKeys() }
function member(uid: keyof typeof keys, role: Member['role']): Member {
  return { ...makeMember(uid, keys[uid], uid + '@example.test'), role }
}
const admin = member('admin', 'owner')
const backup = member('backup', 'editor')
const dev = member('dev', 'viewer')
const ops = member('ops', 'viewer')
const guest = member('guest', 'viewer')
const team: VaultPolicy = {
  id: 'B'.repeat(20), name: 'Product team', roles: { dev: 'editor', ops: 'deposit' }
}
const accounts: VaultPolicy = {
  id: 'C'.repeat(20), name: 'Accounting', roles: { dev: 'use', ops: 'viewer' }
}
const org: Organization = {
  id: 'A'.repeat(20), name: 'Example organization', rev: 1, by: admin.uid,
  members: [admin, backup, dev, ops, guest], vaults: [team, accounts]
}
const entry: Entry = {
  name: 'Sample account', service: 'https://login.example.test', kind: 'Password',
  account: 'user@example.test', environment: 'Testing', notes: 'Synthetic example', value: 'fixture-only',
  favorite: false, rev: 1, updated: 777, id: 'D'.repeat(20)
}
const vault: Space = {
  id: team.id, name: team.name, rev: 1, by: dev.uid, members: vaultMembers(org, team), entries: [entry]
}
const event = 'E'.repeat(20)
const request = 'F'.repeat(20)
const secret = validateSecret(entry)

test('the encrypted directory gives members policies and no vault contents', () => {
  const record = sealOrganization(org)
  assert.deepEqual(record.use, { dev: [accounts.id] })
  assert.deepEqual(record.deposit, { ops: [team.id] })
  for (const text of [org.name, team.name, accounts.name, admin.name]) {
    assert(!JSON.stringify(record).includes(text))
  }
  const fromServer = { ...record, event, updatedAt: 55 }
  for (const [uid, key] of Object.entries(keys)) {
    assert.deepEqual(openOrganization(org.id, fromServer, uid, key), org)
  }
  assert.throws(() => openOrganization(org.id, { ...record, use: {} }, dev.uid, keys.dev))
  assert.throws(() => openOrganization(org.id, { ...record, deposit: { guest: [accounts.id] } }, dev.uid, keys.dev))
  assert.throws(() => openOrganization(org.id, record, dev.uid, keys.guest))
  assert.throws(() => openSpace(org.id, record, admin.uid, keys.admin))
  const empty = { ...org, vaults: [] }
  assert.deepEqual(openOrganization(org.id, sealOrganization(empty), admin.uid, keys.admin), empty)
})

test('directory policies require distinct vaults and recognized members with explicit assignments', () => {
  const policies = (roles: VaultPolicy['roles']) => [{ ...team, roles }]
  for (const vaults of [
    policies({ missing: 'use' }), policies({ admin: 'viewer' }), policies({ backup: 'deposit' }),
    policies({ dev: 'owner' } as unknown as VaultPolicy['roles']),
    [team, { ...accounts, name: team.name.toUpperCase() }], [team, { ...accounts, id: team.id }],
    [{ ...team, name: 'x'.repeat(81) }], [{ ...team, id: 'short' }], [{ ...team, id: org.id }],
    Array.from({ length: 6 }, (_, i) => ({ ...team, id: String(i).repeat(20), name: 'Team ' + i }))
  ]) assert.throws(() => sealOrganization({ ...org, vaults }))
  assert.throws(() => sealOrganization({ ...org, members: [backup, dev, ops] }))
  assert.throws(() => sealOrganization({ ...org, by: dev.uid }))
})

test('the directory supports five independent vault policies and twenty members', () => {
  const extra = Array.from({ length: 15 }, (_, index): Member => ({
    ...makeMember('demo' + index, createKeys(), 'Test user ' + index), role: 'viewer'
  }))
  const vaults = Array.from({ length: 5 }, (_, index) => ({
    id: String(index).repeat(20), name: 'Team ' + index, roles: { dev: 'use', ops: 'deposit' } as const
  }))
  const full = { ...org, vaults, members: [...org.members, ...extra] }
  const record = sealOrganization(full)
  assert.deepEqual(record.deposit.ops, vaults.map(v => v.id))
  assert.deepEqual(record.use.dev, vaults.map(v => v.id))
  assert.deepEqual(openOrganization(full.id, record, guest.uid, keys.guest), full)
  assert.throws(() => sealOrganization({ ...full, members: [...full.members, makeMember('more', createKeys(), 'More')] }))
})

test('only owners and assigned vault readers get a key for that vault', () => {
  assert.equal(roleFor(org, team, admin.uid), 'owner')
  assert.equal(roleFor(org, team, backup.uid), 'owner')
  assert.equal(roleFor(org, team, dev.uid), 'editor')
  assert.equal(roleFor(org, team, ops.uid), 'deposit')
  assert.equal(roleFor(org, team, guest.uid), undefined)
  assert.equal(roleFor(org, team, 'unknown'), undefined)
  assert.equal(roleFor(org, accounts, dev.uid), 'use')
  assert.equal(roleFor(org, accounts, ops.uid), 'viewer')
  const record = sealOrgVault(org, vault)
  assert.deepEqual(record.readers, ['admin', 'backup', 'dev'])
  assert.deepEqual(record.editors, ['backup', 'dev'])
  for (const text of [entry.value, entry.name, entry.account, entry.service, vault.name]) {
    assert(!JSON.stringify(record).includes(text))
  }
  const fromServer = { ...record, event, updatedAt: 123 }
  assert.deepEqual(openOrgVault(org, team.id, fromServer, dev.uid, keys.dev), vault)
  assert.throws(() => openOrgVault(org, team.id, record, ops.uid, keys.ops))
  assert.throws(() => openOrgVault(org, team.id, record, guest.uid, keys.guest))
  const other = { ...vault, id: accounts.id, name: accounts.name, members: vaultMembers(org, accounts), by: backup.uid }
  const otherRecord = sealOrgVault(org, other)
  assert.deepEqual(openOrgVault(org, accounts.id, otherRecord, ops.uid, keys.ops), other)
  assert.throws(() => openOrgVault(org, accounts.id, otherRecord, dev.uid, keys.dev))
  assert.throws(() => sealOrgVault(org, { ...other, by: ops.uid }))
  assert.throws(() => sealOrgVault(org, { ...vault, members: org.members }))
  assert.throws(() => sealOrgVault(org, { ...vault, name: 'Unrelated' }))
  assert.throws(() => openSpace(team.id, record, admin.uid, keys.admin))
  assert.throws(() => openOrgVault(org, team.id, sealSpace(vault), admin.uid, keys.admin))
  assert.throws(() => openOrgVault({ ...org, id: request }, team.id, record, admin.uid, keys.admin))
})

test('the remaining owner can remove the founder and change vault roles together', () => {
  const before = sealOrgVault(org, vault)
  const policy: VaultPolicy = { ...team, roles: { dev: 'use', ops: 'editor' } }
  const next: Organization = {
    ...org, rev: 2, by: backup.uid, members: [{ ...backup, role: 'owner' }, dev, ops], vaults: [policy, accounts]
  }
  const directory = sealOrganization(next)
  assert.deepEqual(openOrganization(next.id, directory, backup.uid, keys.backup), next)
  assert.throws(() => openOrganization(next.id, directory, admin.uid, keys.admin))
  assert.throws(() => openOrgVault(next, team.id, before, backup.uid, keys.backup))
  const rewritten = { ...vault, rev: 2, by: backup.uid, members: vaultMembers(next, policy) }
  const after = sealOrgVault(next, rewritten)
  assert.deepEqual(after.readers, ['backup', 'ops'])
  assert.notEqual(before.boxes.backup, after.boxes.backup)
  assert.throws(() => openOrgVault(next, team.id, after, dev.uid, keys.dev))
  assert.throws(() => openOrgVault(next, team.id, after, admin.uid, keys.admin))
  const edit = { ...rewritten, rev: 3, by: ops.uid }
  assert.deepEqual(openOrgVault(next, team.id, sealOrgVault(next, edit), ops.uid, keys.ops), edit)
})

test('a deposit or status request opens only for owners and its original destination', () => {
  for (const [sender, policy, kind] of [[ops, team, 'deposit'], [dev, accounts, 'use']] as const) {
    const content = kind === 'use' ? checkRequest('github-ci', 'example/demo') : secret
    const packet = sealOrgRequest(org, request, sender.uid, policy.id, kind, content)
    assert.match(packet, /^[\w-]+$/)
    assert(!packet.includes(entry.value))
    for (const uid of ['admin', 'backup'] as const) {
      assert.deepEqual(openOrgRequest(org, request, sender.uid, policy.id, kind, packet, uid, keys[uid]), content)
    }
    for (const uid of ['guest', 'dev', 'ops'] as const) {
      assert.throws(() => openOrgRequest(org, request, sender.uid, policy.id, kind, packet, uid, keys[uid]))
    }
    const open = (id = request, author = sender.uid, vaultId = policy.id,
      type: 'deposit' | 'use' = kind, data = packet) =>
      openOrgRequest(org, id, author, vaultId, type, data, admin.uid, keys.admin)
    const otherId = policy === team ? accounts.id : team.id
    assert.throws(() => open(event))
    assert.throws(() => open(request, guest.uid))
    assert.throws(() => open(request, sender.uid, otherId))
    assert.throws(() => open(request, sender.uid, policy.id, kind === 'use' ? 'deposit' : 'use'))
    assert.throws(() => open(request, sender.uid, policy.id, kind, packet.slice(0, 100)))
    assert.throws(() => sealOrgRequest(org, request, sender.uid, otherId, kind, content))
    assert.throws(() => sealOrgRequest(org, request, guest.uid, policy.id, kind, content))
  }
})

test('use permission accepts only supported operations and keeps request labels fixed', () => {
  const operation = checkRequest('sentry-issues', 'sample/123')
  const packet = sealOrgRequest(org, request, dev.uid, accounts.id, 'use', { ...operation, notes: 'ignored', name: 'ignored' })
  assert.deepEqual(openOrgRequest(org, request, dev.uid, accounts.id, 'use', packet, admin.uid, keys.admin), operation)
  assert.throws(() => sealOrgRequest(org, request, dev.uid, accounts.id, 'use', secret))
  assert.throws(() => sealOrgRequest(org, request, dev.uid, accounts.id, 'use', { ...operation, value: 'sample/unknown' }))
})

test('pending submissions can still be reviewed by a continuing owner after offboarding', () => {
  const packet = sealOrgRequest(org, request, ops.uid, team.id, 'deposit', secret)
  const successor: Organization = {
    ...org, rev: 2, by: backup.uid, members: [{ ...backup, role: 'owner' }, guest],
    vaults: [{ ...team, roles: {} }]
  }
  assert.deepEqual(openOrgRequest(successor, request, ops.uid, team.id, 'deposit', packet, backup.uid, keys.backup), secret)
  assert.throws(() => openOrgRequest(successor, request, ops.uid, team.id, 'deposit', packet, admin.uid, keys.admin))
  assert.throws(() => sealOrgRequest(org, request, ops.uid, team.id, 'deposit', { ...secret, value: 'x'.repeat(410000) }))
})

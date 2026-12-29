import assert from 'node:assert/strict'
import { test } from 'node:test'
import sodium from 'libsodium-wrappers-sumo'
import { createInvitation, createKeys, ready, type Entry } from '../src/vault.ts'
import { makeMember, memberCode, openSpace, parseMemberCode, sealSpace, type Member, type Space } from '../src/space.ts'

await ready

const alice = createKeys()
const bob = createKeys()
const eve = createKeys()
const owner = makeMember('alice', alice, 'Alice Example')
const viewer: Member = { ...makeMember('bob', bob, 'Bob Example'), role: 'viewer' }
const editor: Member = { ...makeMember('eve', eve, 'Eve Example'), role: 'editor' }
const entry: Entry = {
  name: 'Example database', service: 'Example service', environment: 'Test',
  account: 'alice@example.test', kind: 'Password', value: 'synthetic only', notes: 'Test record',
  id: 'abcde'.repeat(4), rev: 1, updated: 1234, favorite: false
}
const space: Space = {
  id: 'Z'.repeat(20), rev: 1, name: 'Example workspace', by: owner.uid,
  members: [owner, viewer, editor], entries: [entry]
}

test('member addresses use the existing recipient key and only identify a viewer on the same deployment', () => {
  const project = 'demo-locksmith'
  const code = memberCode(project, owner)
  assert.equal(owner.publicKey, createInvitation(alice).key)
  assert.deepEqual(parseMemberCode(project, code), { ...owner, role: 'viewer' })
  assert.throws(() => parseMemberCode('another-project', code))
  assert.throws(() => parseMemberCode(project, code + '='))
  assert.throws(() => makeMember('__proto__', alice, 'Reserved field'))
  assert.throws(() => makeMember('constructor', alice, 'Reserved field'))
  assert.throws(() => makeMember('other/uid', alice, 'Invalid UID'))
  assert.throws(() => makeMember('alice', alice, '  '))
  assert.throws(() => makeMember('alice', alice, 'a'.repeat(81)))
  assert.throws(() => memberCode(project, { ...owner, publicKey: 'A'.repeat(43) }))
})

test('each member can open the same private contents across map ordering changes', () => {
  const result = sealSpace(space)
  assert.deepEqual(result.readers, ['alice', 'bob', 'eve'])
  assert.deepEqual(result.editors, ['eve'])
  for (const box of Object.values(result.boxes)) assert.match(box, /^[\w-]{107}$/)
  for (const value of [entry.value, entry.service, entry.account, entry.name, entry.notes, owner.name, space.name]) {
    assert.equal(JSON.stringify(result).includes(value), false)
  }
  const reordered = { ...result, updatedAt: 1234, keys: Object.fromEntries(Object.entries(result.keys).reverse()),
    boxes: Object.fromEntries(Object.entries(result.boxes).reverse()) }
  for (const [uid, keys] of Object.entries({ alice, bob, eve })) {
    assert.deepEqual(openSpace(space.id, reordered, uid, keys), space)
  }
  assert.throws(() => openSpace(space.id, result, 'alice', bob))
  assert.throws(() => openSpace(space.id, result, 'other', alice))
})

test('revisions authenticate the vault ID, permissions, writer, recipient list and body', () => {
  const original = sealSpace(space)
  const independent = sealSpace(space)
  assert.notEqual(original.box, independent.box)
  assert.throws(() => openSpace('Q'.repeat(20), original, owner.uid, alice))
  const changes: (Partial<typeof original> & {extra?:string})[] = [
    { rev: 2 }, { owner: 'bob' }, { by: 'eve' }, { editors: ['bob'] }, { readers: ['bob', 'eve', 'alice'] },
    { keys: { ...original.keys, bob: makeMember('bob', createKeys(), 'Bob').publicKey } },
    { boxes: { ...original.boxes, bob: independent.boxes.bob } },
    { boxes: { alice: original.boxes.alice } }, { box: independent.box }, { extra: 'unexpected' }
  ]
  for (const delta of changes) {
    assert.throws(() => openSpace(space.id, { ...original, ...delta }, owner.uid, alice))
  }
})

test('removal replaces the content key and leaves past snapshots unchanged', () => {
  const previous = sealSpace(space)
  const next = { ...space, rev: 2, members: [owner, editor], entries: [{ ...entry, value: 'changed' }] }
  const current = sealSpace(next)
  assert.equal(Object.hasOwn(current.boxes, 'bob'), false)
  assert.deepEqual(openSpace(space.id, current, 'eve', eve), next)
  assert.throws(() => openSpace(space.id, current, 'bob', bob))
  assert.deepEqual(openSpace(space.id, previous, 'bob', bob), space)
  const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
  const oldKey = sodium.crypto_box_seal_open(sodium.from_base64(previous.boxes.bob, encoding), bob.publicKey, bob.privateKey)
  const newKey = sodium.crypto_box_seal_open(sodium.from_base64(current.boxes.alice, encoding), alice.publicKey, alice.privateKey)
  try { assert.notDeepEqual(oldKey, newKey) }
  finally { sodium.memzero(oldKey); sodium.memzero(newKey) }
})

test('invalid ACLs, unrecognized fields, duplicate identities and excessive sizes stop a save', () => {
  const duplicate = { ...entry, id: 'a'.repeat(20), name: '  EXAMPLE DATABASE  ' }
  const badEntry = { ...entry, extra: 'unexpected' }
  for (const patch of [
    { by: viewer.uid }, { by: 'absent' }, { name: '' }, { rev: 0 }, { id: 'short' },
    { members: [editor] }, { members: [owner, { ...viewer, role: 'owner' as const }] },
    { members: [owner, { ...viewer, uid: owner.uid }] }, { members: [owner, { ...viewer, publicKey: owner.publicKey }] },
    { members: [owner, ...Array(20).fill(viewer)] }, { entries: [entry, duplicate] }, { entries: [badEntry] },
    { entries: [entry, { ...entry, name: 'Another record' }] }, { entries: Array(201).fill(entry) },
    { entries: [{ ...entry, value: 'a'.repeat(260000) }, { ...duplicate, name: 'Another', value: 'b'.repeat(260000) }] }
  ]) {
    assert.throws(() => sealSpace({ ...space, ...patch }))
  }
})

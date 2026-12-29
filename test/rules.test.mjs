import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, query, runTransaction, serverTimestamp,
  setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch
} from 'firebase/firestore'

const claims = {
  email: 'alex@example.test',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' }
}
const header = { box: 'A'.repeat(96), salt: 'B'.repeat(22), version: 1 }
const item = { box: 'C'.repeat(128), rev: 1 }
const headerPath = 'vaults/alex'
const itemPath = headerPath + '/items/' + 'aB12'.repeat(5)
const linkPath = 'handoffs/' + 'a_-'.repeat(14) + 'A'
const secondLink = 'handoffs/' + 'b'.repeat(43)
const invitation = (owner = 'alex') => ({ owner, createdAt: serverTimestamp() })
const submission = () => ({ packet: 'd'.repeat(160), submittedAt: serverTimestamp() })
const closed = { closed: true }

function requests(db, owner) {
  return getDocsFromServer(query(collection(db, 'handoffs'), where('owner', '==', owner)))
}

let env, alex, blair, sender

before(async () => {
  setLogLevel('silent')
  env = await initializeTestEnvironment({
    projectId: 'demo-locksmith',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') }
  })
  alex = env.authenticatedContext('alex', claims).firestore()
  // Even identical verified email claims do not grant a different UID access.
  blair = env.authenticatedContext('blair', claims).firestore()
  sender = env.unauthenticatedContext().firestore()
})

beforeEach(async () => {
  await env.clearFirestore()
  await setDoc(doc(alex, headerPath), header)
})

after(async () => env?.cleanup())

test('each Google account can use its own vault and list only its own handoffs', async () => {
  const otherHeader = { ...header, box: 'D'.repeat(96) }
  await assertSucceeds(setDoc(doc(blair, 'vaults/blair'), otherHeader))
  await setDoc(doc(alex, itemPath), item)
  await setDoc(doc(blair, itemPath.replace('alex', 'blair')), { ...item, box: 'X'.repeat(124) })
  await setDoc(doc(alex, linkPath), invitation())
  await setDoc(doc(blair, secondLink), invitation('blair'))
  for (const [db, uid, expectedHeader, expectedLink] of [
    [alex, 'alex', header, linkPath], [blair, 'blair', otherHeader, secondLink]
  ]) {
    const path = 'vaults/' + uid
    assert.deepEqual((await getDocFromServer(doc(db, path))).data(), expectedHeader)
    assert.equal((await getDocsFromServer(collection(db, path + '/items'))).size, 1)
    assert.deepEqual((await requests(db, uid)).docs.map(d => d.ref.path), [expectedLink])
    await assertFails(getDocsFromServer(collection(db, 'handoffs')))
    await assertFails(getDocsFromServer(collection(db, 'vaults')))
  }
  await assertFails(getDocFromServer(doc(alex, 'vaults/blair')))
  await assertFails(requests(alex, 'blair'))
  await assertFails(setDoc(doc(blair, 'handoffs/' + 'C'.repeat(43)), invitation('alex')))
})

test('ownership requires a matching UID with verified Google sign-in', async () => {
  await setDoc(doc(alex, itemPath), item)
  await setDoc(doc(alex, linkPath), invitation())
  const unverified = env.authenticatedContext('alex', { ...claims, email_verified: false })
  const password = env.authenticatedContext('alex', {
    ...claims, firebase: { sign_in_provider: 'password' }
  })
  const missing = env.authenticatedContext('alex')
  for (const db of [sender, blair, unverified.firestore(), password.firestore(), missing.firestore()]) {
    await assertFails(getDocFromServer(doc(db, headerPath)))
    await assertFails(setDoc(doc(db, headerPath), header))
    await assertFails(getDocFromServer(doc(db, itemPath)))
    await assertFails(getDocsFromServer(collection(db, headerPath + '/items')))
    await assertFails(setDoc(doc(collection(db, headerPath + '/items')), item))
    await assertFails(updateDoc(doc(db, itemPath), { rev: 2 }))
    await assertFails(deleteDoc(doc(db, itemPath)))
    await assertFails(getDocFromServer(doc(db, linkPath)))
    await assertFails(requests(db, 'alex'))
    await assertFails(setDoc(doc(db, secondLink), invitation()))
    await assertFails(setDoc(doc(db, linkPath), closed))
    await assertFails(deleteDoc(doc(db, linkPath)))
  }
})

test('headers support key rewrapping and reject invalid fields or deletion', async () => {
  const ref = doc(alex, headerPath)
  const replacement = { ...header, box: 'D'.repeat(96), salt: 'E'.repeat(22) }
  await setDoc(ref, replacement)
  assert.deepEqual((await getDocFromServer(ref)).data(), replacement)
  for (const patch of [
    { version: 2 }, { salt: 'short' }, { box: 'F'.repeat(97) },
    { box: 'G'.repeat(95) }, { box: 1 }, { box: '*'.repeat(96) }, { extra: true }
  ]) {
    await assertFails(updateDoc(ref, patch))
  }
  await assertFails(setDoc(ref, { version: 1 }))
  await assertFails(deleteDoc(ref))
  for (const path of ['vaults/alex/other/data', 'items/' + 'A'.repeat(20), 'secrets/unknown']) {
    await assertFails(setDoc(doc(alex, path), item))
    await assertFails(getDocFromServer(doc(alex, path)))
  }
})

test('each item requires an existing vault, a bounded box and the next integer revision', async () => {
  const ref = doc(alex, itemPath)
  await assertFails(setDoc(doc(blair, itemPath.replace('alex', 'blair')), item))
  await assertFails(setDoc(doc(alex, headerPath + '/items/short'), item))
  await assertFails(setDoc(ref, { ...item, rev: 2 }))
  await assertFails(setDoc(ref, { ...item, name: 'example' }))
  await assertFails(setDoc(ref, { ...item, box: 'H'.repeat(800002) }))
  await setDoc(ref, { ...item, box: 'H'.repeat(800000) })
  await updateDoc(ref, { rev: 2, box: 'I'.repeat(60) })
  await assertFails(updateDoc(ref, { rev: 2, box: item.box }))
  await assertFails(updateDoc(ref, { rev: 4 }))
  await assertFails(updateDoc(ref, { rev: 3, box: 'J'.repeat(64) + '=' }))
  await assertFails(updateDoc(ref, { rev: 3, extra: true }))
  await assertFails(updateDoc(ref, { rev: 3.5 }))
  await deleteDoc(ref)
})

test('an import can create 200 entries in one owner-scoped batch', async () => {
  const refs = collection(alex, headerPath + '/items')
  const batch = writeBatch(alex)
  for (let i = 0; i < 200; i++) batch.set(doc(refs), item)
  await assertSucceeds(batch.commit())
  assert.equal((await getDocsFromServer(refs)).size, 200)
})

test('a handoff requires a vault, matching owner and server creation time', async () => {
  const ref = doc(alex, linkPath)
  await assertFails(setDoc(doc(blair, secondLink), invitation('blair')))
  await assertFails(setDoc(doc(alex, 'handoffs/short'), invitation()))
  await assertFails(setDoc(ref, { createdAt: serverTimestamp() }))
  await assertFails(setDoc(ref, { ...invitation(), createdAt: Timestamp.fromMillis(1) }))
  await assertFails(setDoc(ref, { ...invitation(), ...submission() }))
  await setDoc(ref, invitation())
  await assertFails(setDoc(ref, invitation()))
  await assertFails(deleteDoc(ref))
  await assertFails(setDoc(ref, { ...closed, owner: 'alex' }))
  await setDoc(ref, closed)
  await assertFails(updateDoc(doc(sender, linkPath), submission()))
  await assertFails(setDoc(ref, invitation()))
  await setDoc(doc(blair, 'vaults/blair'), header)
  await assertFails(setDoc(doc(blair, linkPath), invitation('blair')))
  assert.equal((await requests(alex, 'alex')).empty, true)
})

test('a sender can only fill a pending link with a bounded packet', async () => {
  const ref = doc(sender, linkPath)
  await setDoc(doc(alex, linkPath), invitation())
  for (const patch of [
    { owner: 'blair' }, { createdAt: Timestamp.fromMillis(1) }, { submittedAt: Timestamp.fromMillis(1) },
    { extra: true }, { packet: 'K'.repeat(99) }, { packet: 'L'.repeat(700002) },
    { packet: '+'.repeat(120) }, { packet: false }
  ]) {
    await assertFails(updateDoc(ref, { ...submission(), ...patch }))
  }
  await assertFails(setDoc(ref, submission()))
  await updateDoc(ref, { ...submission(), packet: 'M'.repeat(700000) })
  await assertFails(getDocFromServer(ref))
  await assertFails(updateDoc(ref, submission()))
  await assertFails(updateDoc(doc(alex, linkPath), submission()))
  const links = await requests(alex, 'alex')
  assert.equal(links.docs[0].data().packet.length, 700000)
  const accept = writeBatch(alex)
  accept.set(doc(alex, itemPath), item)
  accept.set(doc(alex, linkPath), closed)
  await accept.commit()
  assert.equal((await requests(alex, 'alex')).empty, true)
  await assertFails(updateDoc(ref, submission()))
  await env.withSecurityRulesDisabled(async ctx => {
    assert.deepEqual((await getDocFromServer(doc(ctx.firestore(), linkPath))).data(), closed)
  })
})

test('a failed batch does not consume the pending submission', async () => {
  await setDoc(doc(alex, linkPath), invitation())
  await updateDoc(doc(blair, linkPath), submission())
  const bad = writeBatch(alex)
  bad.set(doc(alex, itemPath), { ...item, rev: 3 })
  bad.set(doc(alex, linkPath), closed)
  await assertFails(bad.commit())
  assert.equal((await getDocFromServer(doc(alex, linkPath))).data().packet, submission().packet)
  await assertFails(getDocFromServer(doc(blair, linkPath)))
})

test('two simultaneous senders cannot both submit', async () => {
  await setDoc(doc(alex, linkPath), invitation())
  const results = await Promise.allSettled([sender, blair].map(db =>
    updateDoc(doc(db, linkPath), submission())
  ))
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'permission-denied')
})

test('links expire 24 hours after creation and can be closed by their owner', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const createdAt = Timestamp.fromMillis(Date.now() - 24 * 60 * 60 * 1000)
    await setDoc(doc(context.firestore(), linkPath), { owner: 'alex', createdAt })
  })
  await assertFails(updateDoc(doc(sender, linkPath), submission()))
  await setDoc(doc(alex, linkPath), closed)
})

const spacePath = 'spaces/' + 'Space'.repeat(4)
const readerPath = 'vaults/blair'

// Synthetic envelopes use distinct fixed-width values for every write.
function space(rev = 1, readers = ['alex'], editors = [], by = 'alex') {
  return {
    owner: 'alex', readers, editors, rev, by, updatedAt: serverTimestamp(),
    keys: Object.fromEntries(readers.map(uid => [uid, uid.padEnd(43, '_')])),
    boxes: Object.fromEntries(readers.map(uid => [uid, (rev + '_' + uid).padEnd(107, '_')])),
    box: String(rev).padEnd(128, '_')
  }
}

function listSpaces(db, uid) {
  return getDocsFromServer(query(collection(db, 'spaces'), where('readers', 'array-contains', uid)))
}

test('a shared vault starts with its verified owner and a personal vault', async () => {
  const ref = doc(alex, spacePath)
  const asBlair = { ...space(1, ['blair'], [], 'blair'), owner: 'blair' }
  await assertFails(setDoc(doc(blair, spacePath), asBlair))
  await assertFails(setDoc(doc(alex, 'spaces/short'), space()))
  await assertFails(setDoc(ref, space(2)))
  await assertFails(setDoc(ref, space(1, ['alex', 'blair'])))
  await assertFails(setDoc(ref, { ...space(), owner: 'blair' }))
  await assertFails(setDoc(ref, { ...space(), editors: ['alex'] }))
  await assertSucceeds(setDoc(ref, space()))
  assert.deepEqual((await listSpaces(alex, 'alex')).docs.map(row => row.ref.path), [spacePath])
  assert.equal((await listSpaces(blair, 'blair')).empty, true)
  await assertFails(listSpaces(blair, 'alex'))
  await assertFails(getDocsFromServer(collection(alex, 'spaces')))
  for (const db of [
    sender, blair,
    env.authenticatedContext('alex', { ...claims, email_verified: false }).firestore(),
    env.authenticatedContext('alex', { ...claims, firebase: { sign_in_provider: 'password' } }).firestore()
  ]) {
    await assertFails(getDocFromServer(doc(db, spacePath)))
    await assertFails(setDoc(doc(db, spacePath), space(2)))
    await assertFails(deleteDoc(doc(db, spacePath)))
  }
  await assertSucceeds(deleteDoc(ref))
})

test('a reader can open the shared vault but cannot change it or read personal data', async () => {
  const owner = doc(alex, spacePath)
  const member = doc(blair, spacePath)
  const readers = ['alex', 'blair']
  await setDoc(doc(blair, readerPath), header)
  await setDoc(doc(alex, itemPath), item)
  await setDoc(owner, space())
  await setDoc(owner, space(2, readers))
  assert.equal((await listSpaces(blair, 'blair')).size, 1)
  assert.equal((await getDocFromServer(member)).data().owner, 'alex')
  await assertFails(getDocFromServer(doc(blair, itemPath)))
  await assertFails(setDoc(member, space(3, readers, [], 'blair')))
  await assertFails(setDoc(member, space(3, readers, ['blair'], 'blair')))
  await assertFails(deleteDoc(member))
  await setDoc(owner, space(3))
  await assertFails(getDocFromServer(member))
  assert.equal((await listSpaces(blair, 'blair')).empty, true)
})

test('only the owner controls membership, role changes and shared vault deletion', async () => {
  const owner = doc(alex, spacePath)
  const member = doc(blair, spacePath)
  const readers = ['alex', 'blair', 'cam']
  const editors = ['blair']
  await setDoc(owner, space())
  await setDoc(owner, space(2, readers, editors))
  const edit = space(3, readers, editors, 'blair')
  await assertFails(setDoc(member, edit))
  await setDoc(doc(blair, readerPath), header)
  await assertFails(setDoc(member, space(3, readers, editors, 'alex')))
  await assertFails(setDoc(member, space(3, readers, ['blair', 'cam'], 'blair')))
  await assertFails(setDoc(member, space(3, ['alex', 'blair'], editors, 'blair')))
  await assertFails(setDoc(member, space(3, [...readers, 'dee'], editors, 'blair')))
  await assertFails(setDoc(member, { ...edit, owner: 'blair', editors: ['alex'] }))
  await assertFails(deleteDoc(member))
  await assertSucceeds(setDoc(member, edit))
  await assertFails(setDoc(owner, space(3, readers)))
  await setDoc(owner, space(4, readers))
  // Use the correct revision and current ACL so the failed write specifically tests demotion.
  await assertFails(setDoc(member, space(5, readers, [], 'blair')))
  await assertSucceeds(getDocFromServer(member))
  await setDoc(owner, space(5, readers, editors))
  await setDoc(owner, space(6, ['alex', 'cam']))
  await assertFails(setDoc(member, space(7, readers, editors, 'blair')))
  await assertFails(getDocFromServer(member))
  await assertSucceeds(deleteDoc(owner))
})

test('each revision requires a new body and fresh envelopes for the exact set of members', async () => {
  const ref = doc(alex, spacePath)
  const readers = ['alex', 'blair', 'cam']
  const current = space(2, readers)
  const next = space(3, readers)
  await setDoc(ref, space())
  await setDoc(ref, current)
  for (const patch of [
    { note: 'plaintext' }, { rev: 2 }, { rev: 4 }, { rev: 2.5 },
    { owner: 'blair' }, { by: 'blair' }, { updatedAt: Timestamp.fromMillis(1) },
    { readers: ['alex', 'blair', 'blair'] }, { editors: ['alex'] },
    { editors: ['blair', 'blair'] }, { editors: ['other'] },
    { box: current.box }, { box: 'A'.repeat(59) }, { box: 'B'.repeat(800002) },
    { keys: { ...next.keys, blair: 'D'.repeat(43) } },
    { keys: { ...next.keys, alex: 'D'.repeat(43) } },
    { boxes: { ...next.boxes, cam: current.boxes.cam } },
    { boxes: { ...next.boxes, cam: next.boxes.alex } },
    { boxes: { ...next.boxes, blair: '@'.repeat(107) } },
    { boxes: { ...next.boxes, cam: 'T'.repeat(106) } },
    { boxes: { ...next.boxes, other: next.boxes.alex } },
    { boxes: { alex: next.boxes.alex, cam: next.boxes.cam } },
    { keys: { alex: next.keys.alex, cam: next.keys.cam, other: next.keys.blair } }
  ]) await assertFails(setDoc(ref, { ...next, ...patch }))
  const added = space(3, [...readers, 'dee'])
  await assertFails(setDoc(ref, { ...added, keys: { ...added.keys, dee: added.keys.alex } }))
  await assertFails(setDoc(ref, { ...added, keys: { ...added.keys, dee: 'A'.repeat(42) } }))
  await assertFails(setDoc(ref, { ...added, keys: { ...added.keys, dee: 'A'.repeat(43) + '|' + 'B'.repeat(43) } }))
  await assertSucceeds(setDoc(ref, next))
})

test('twenty members can share a revision, edit and revoke, but a twenty-first member is refused', async () => {
  const ref = doc(alex, spacePath)
  const member = doc(blair, spacePath)
  const readers = ['alex', 'blair', ...Array.from({ length: 18 }, (_, index) => 'member-' + index)]
  const editors = readers.slice(1)
  await setDoc(doc(blair, readerPath), header)
  await setDoc(ref, space())
  await assertFails(setDoc(ref, space(2, [...readers, 'extra'], editors)))
  await assertSucceeds(setDoc(ref, space(2, readers, editors)))
  assert.equal((await getDocFromServer(member)).data().readers.length, 20)
  assert.equal((await listSpaces(blair, 'blair')).size, 1)
  await assertSucceeds(setDoc(member, space(3, readers, editors, 'blair')))
  await assertSucceeds(setDoc(ref, space(4, readers.filter(uid => uid !== 'blair'), editors.slice(1))))
  await assertFails(getDocFromServer(member))
})

const orgId = 'Team'.repeat(5)
const vaultId = 'Vault'.repeat(4)
const orgPath = 'organizations/' + orgId
const teamVault = orgPath + '/vaults/' + vaultId
const team = ['alex', 'blair']

function directory(rev = 1, readers = ['alex'], owners = [], by = 'alex') {
  return { ...space(rev, readers, owners, by), use: {}, deposit: {} }
}

function logWrite(db, batch, path, data, patch = {}) {
  const target = path.split('/').at(-1)
  const action = target === orgId ? 'membership' : 'entries-saved'
  const event = doc(collection(db, orgPath + '/events'))
  batch.set(event, { by: data.by, at: serverTimestamp(), target, action, ...patch })
  batch.set(doc(db, path), { ...data, event: event.id })
}

function logged(db, path, data, patch) {
  const batch = writeBatch(db)
  logWrite(db, batch, path, data, patch)
  return batch.commit()
}

async function createOrg() {
  await setDoc(doc(blair, readerPath), header)
  const batch = writeBatch(alex)
  logWrite(alex, batch, orgPath, directory(), { action: 'created' })
  logWrite(alex, batch, teamVault, space(), { action: 'vault-created' })
  await batch.commit()
}

test('an organization requires an enrolled creator and immutable, attributed revision events', async () => {
  const record = doc(alex, orgPath)
  const blairOrg = { ...directory(1, ['blair'], [], 'blair'), owner: 'blair' }
  await assertFails(logged(blair, orgPath, blairOrg))
  await assertFails(setDoc(record, { ...directory(), event: vaultId }))
  await assertFails(logged(alex, orgPath, directory(1, team)))
  await assertFails(logged(alex, orgPath, directory(), { by: 'blair' }))
  await assertFails(logged(alex, orgPath, directory(), { target: vaultId }))
  await assertFails(logged(alex, orgPath, directory(), { action: 'unexpected' }))
  await assertFails(logged(alex, orgPath, directory(), { at: Timestamp.fromMillis(1) }))
  await assertFails(logged(alex, orgPath, directory(), { details: 'free text' }))
  await createOrg()
  const original = (await getDocFromServer(record)).data()
  const event = doc(alex, orgPath + '/events/' + original.event)
  await assertFails(deleteDoc(event))
  await assertFails(updateDoc(event, { action: 'backup' }))
  await assertFails(setDoc(record, { ...directory(2), event: original.event }))
  await assertFails(logged(alex, orgPath, directory(3)))
  await assertFails(logged(alex, orgPath, { ...directory(2), boxes: original.boxes }))
  await assertFails(logged(alex, orgPath, { ...directory(2), keys: { alex: 'D'.repeat(43) } }))
  await assertFails(logged(alex, orgPath, { ...directory(2), deposit: { blair: [vaultId] } }))
  await assertFails(logged(alex, orgPath, { ...directory(2), name: 'free text' }))
  await assertFails(deleteDoc(record))
  await assertFails(deleteDoc(doc(alex, teamVault)))
  for (const db of [sender, blair, env.authenticatedContext('alex', { ...claims, email_verified: false }).firestore()]) {
    for (const path of [orgPath, teamVault, event.path]) await assertFails(getDocFromServer(doc(db, path)))
  }
  assert.equal((await getDocsFromServer(collection(alex, orgPath + '/events'))).size, 2)
  await assertFails(getDocsFromServer(collection(alex, 'organizations')))
  const own = query(collection(alex, 'organizations'), where('readers', 'array-contains', 'alex'))
  assert.equal((await getDocsFromServer(own)).size, 1)
})

test('members need a separate audience grant for each vault and editors cannot rewrite access', async () => {
  await createOrg()
  await logged(alex, orgPath, directory(2, team))
  const memberVault = doc(blair, teamVault)
  await assertSucceeds(getDocFromServer(doc(blair, orgPath)))
  await assertFails(getDocsFromServer(collection(blair, orgPath + '/events')))
  await assertFails(getDocFromServer(memberVault))
  await assertFails(getDocFromServer(doc(blair, headerPath)))
  await assertFails(logged(blair, orgPath, directory(3, team, ['blair'], 'blair')))
  await assertFails(logged(blair, orgPath + '/vaults/' + orgId, space(1, team, ['blair'], 'blair')))
  await assertFails(logged(alex, teamVault, space(2, [...team, 'outside'])))
  await assertFails(logged(alex, teamVault, { ...space(2, team), keys: {
    alex: space().keys.alex, blair: 'Z'.repeat(43)
  } }))
  const list = query(collection(blair, orgPath + '/vaults'), where('readers', 'array-contains', 'blair'))
  assert.equal((await getDocsFromServer(list)).empty, true)
  await logged(alex, teamVault, space(2, team))
  assert.equal((await getDocsFromServer(list)).size, 1)
  await assertSucceeds(getDocFromServer(memberVault))
  await assertFails(logged(blair, teamVault, space(3, team, [], 'blair')))
  await assertFails(logged(blair, teamVault, space(3, team, ['blair'], 'blair')))
  await logged(alex, teamVault, space(3, team, ['blair']))
  const changes = space(4, team, ['blair'], 'blair')
  await assertFails(logged(blair, teamVault, { ...changes, editors: [] }))
  await assertFails(logged(blair, teamVault, { ...changes, by: 'alex' }))
  await assertFails(setDoc(memberVault, { ...changes, event: vaultId }))
  await assertSucceeds(logged(blair, teamVault, changes))
  await assertFails(logged(blair, teamVault, changes))
  // The top-level membership check also protects old vault snapshots.
  await logged(alex, orgPath, directory(3))
  await assertFails(getDocFromServer(memberVault))
  await assertFails(getDocsFromServer(list))
  await assertFails(logged(blair, teamVault, space(5, team, ['blair'], 'blair')))
})

test('a co-owner can offboard the creator and rekey five vaults in one transaction', async () => {
  await createOrg()
  const paths = [teamVault, ...Array.from({ length: 4 }, (_, i) => teamVault.slice(0, -1) + i)]
  const roster = [...team, ...Array.from({ length: 18 }, (_, i) => 'other-' + i)]
  for (const path of paths.slice(1)) await logged(alex, path, space())
  const add = writeBatch(alex)
  logWrite(alex, add, orgPath, directory(2, roster, ['blair']))
  for (const path of paths) logWrite(alex, add, path, space(2, roster, ['blair']))
  await assertSucceeds(add.commit())
  await assertFails(logged(alex, teamVault, space(3, roster, [])))
  await assertFails(logged(alex, teamVault, space(3)))
  const remaining = roster.slice(1)
  const updated = { ...space(3, remaining, [], 'blair'), owner: 'blair' }
  await assertSucceeds(runTransaction(blair, async tx => {
    for (const path of [readerPath, orgPath, ...paths]) await tx.get(doc(blair, path))
    logWrite(blair, tx, orgPath, { ...updated, use: {}, deposit: {} })
    for (const path of paths) logWrite(blair, tx, path, updated, { action: 'vault-rekeyed' })
  }))
  for (const path of [orgPath, ...paths]) {
    await assertFails(getDocFromServer(doc(alex, path)))
    assert.equal((await getDocFromServer(doc(blair, path))).data().owner, 'blair')
  }
  await assertFails(getDocsFromServer(collection(alex, orgPath + '/events')))
  await assertSucceeds(getDocsFromServer(collection(blair, orgPath + '/events')))
})

const requestPath = orgPath + '/requests/' + 'Inbox'.repeat(4)
const resultPath = orgPath + '/results/' + 'Inbox'.repeat(4)
const requestData = kind => ({
  kind, vault: vaultId, by: 'blair', createdAt: serverTimestamp(), packet: 'P'.repeat(160)
})

test('deposit and use grants are specific to the member, vault and kind with no vault read access', async () => {
  await createOrg()
  const inbox = doc(blair, requestPath)
  await assertFails(setDoc(inbox, requestData('deposit')))
  await logged(alex, orgPath, { ...directory(2, team), deposit: { blair: [vaultId] } })
  const deposit = requestData('deposit')
  for (const patch of [
    { by: 'alex' }, { kind: 'use' }, { kind: 'other' }, { vault: orgId },
    { packet: 'short' }, { packet: 'bad value'.repeat(20) }, { extra: 'details' },
    { createdAt: Timestamp.fromMillis(1) }
  ]) await assertFails(setDoc(inbox, { ...deposit, ...patch }))
  await assertFails(setDoc(doc(sender, requestPath), deposit))
  await assertSucceeds(setDoc(inbox, deposit))
  await assertFails(getDocFromServer(inbox))
  await assertFails(setDoc(inbox, deposit))
  await assertFails(deleteDoc(inbox))
  await assertSucceeds(getDocFromServer(doc(alex, requestPath)))
  await assertFails(getDocFromServer(doc(blair, teamVault)))
  await assertFails(publish())
  await deleteDoc(doc(alex, requestPath))
  await logged(alex, orgPath, { ...directory(3, team), use: { blair: [vaultId] } })
  await assertFails(setDoc(inbox, deposit))
  await assertSucceeds(setDoc(inbox, requestData('use')))
  await assertFails(getDocFromServer(doc(blair, teamVault)))
})

function resultData() {
  return {
    by: 'alex', to: 'blair', vault: vaultId, createdAt: serverTimestamp(),
    operation: 'github-ci', state: 'success', count: -1, more: false
  }
}

function publish(patch = {}, db = alex) {
  const batch = writeBatch(db)
  batch.delete(doc(db, requestPath))
  batch.set(doc(db, resultPath), { ...resultData(), ...patch })
  return batch.commit()
}

test('a use request can return only a bounded result to its authorized requester', async () => {
  await createOrg()
  await logged(alex, orgPath, { ...directory(2, team), use: { blair: [vaultId] } })
  await assertFails(publish())
  await setDoc(doc(blair, requestPath), requestData('use'))
  await assertFails(setDoc(doc(alex, resultPath), resultData()))
  await assertFails(publish({ by: 'blair' }, blair))
  for (const patch of [
    { to: 'alex' }, { by: 'blair' }, { vault: orgId }, { state: 'free text' },
    { count: 1 }, { more: true }, { operation: 'unknown' }, { payload: 'extra' },
    { operation: 'vercel-deployment', state: 'success' },
    { operation: 'sentry-issues', state: 'count', count: 101 },
    { operation: 'sentry-issues', state: 'count', count: 2.5 },
    { operation: 'sentry-issues', state: 'count', count: 2, more: 'yes' }
  ]) await assertFails(publish(patch))
  await assertSucceeds(publish())
  const recipient = doc(blair, resultPath)
  const own = query(collection(blair, orgPath + '/results'), where('to', '==', 'blair'))
  assert.equal((await getDocsFromServer(own)).size, 1)
  assert.equal((await getDocFromServer(recipient)).data().state, 'success')
  await assertFails(getDocsFromServer(collection(blair, orgPath + '/results')))
  await assertFails(getDocFromServer(doc(alex, resultPath)))
  await assertFails(updateDoc(doc(alex, resultPath), { state: 'failure' }))
  await assertFails(deleteDoc(doc(alex, resultPath)))
  await logged(alex, orgPath, directory(3))
  await assertFails(getDocFromServer(recipient))
  await assertFails(getDocsFromServer(own))
})

test('a revoked status request can be discarded but cannot produce a new result', async () => {
  await createOrg()
  await logged(alex, orgPath, { ...directory(2, team), use: { blair: [vaultId] } })
  await setDoc(doc(blair, requestPath), requestData('use'))
  await logged(alex, orgPath, directory(3, team))
  await assertFails(publish())
  await assertSucceeds(deleteDoc(doc(alex, requestPath)))
})

test('activity entries must match the write or an action permitted for this member', async () => {
  await createOrg()
  await logged(alex, orgPath, { ...directory(2, team), use: { blair: [vaultId] } })
  const report = (db, by, action) => setDoc(doc(collection(db, orgPath + '/events')), {
    by, at: serverTimestamp(), target: vaultId, action
  })
  await assertFails(report(alex, 'alex', 'entries-saved'))
  await assertFails(report(alex, 'alex', 'membership'))
  await assertFails(logged(alex, teamVault, space(2), { action: 'backup' }))
  await assertFails(logged(alex, orgPath, directory(3, team), { action: 'login-filled' }))
  await assertSucceeds(report(blair, 'blair', 'use-requested'))
  for (const action of ['backup', 'grant-issued', 'deposit-sent', 'login-filled', 'request-closed']) {
    await assertFails(report(blair, 'blair', action))
  }
  await logged(alex, orgPath, directory(3, team))
  await logged(alex, teamVault, space(2, team, ['blair']))
  await assertSucceeds(report(blair, 'blair', 'login-filled'))
  await assertFails(report(blair, 'blair', 'use-requested'))
  const edit = space(3, team, ['blair'], 'blair')
  await assertFails(logged(blair, teamVault, edit, { action: 'vault-rekeyed' }))
  await assertSucceeds(logged(blair, teamVault, edit, { action: 'login-saved' }))
  await assertSucceeds(report(alex, 'alex', 'backup'))
})

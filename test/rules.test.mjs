import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, query, serverTimestamp,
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

import { checkOrganization } from './org-browser.mjs'
import { checkShared } from './shared-browser.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { enrollment } from '../agent/runtime.mjs'

const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'))
const authOrigin = 'http://127.0.0.1:' + config.emulators.auth.port
const databaseOrigin = 'http://127.0.0.1:' + config.emulators.firestore.port
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, new URL(databaseOrigin).host)
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, new URL(authOrigin).host)

const password = 'synthetic only browser fixture'
const sample = { name: 'PREVIEW_API_TOKEN', value: 'test-only-garden-token' }
const incoming = { name: 'BUILD_KEY', value: 'first synthetic line\nsecond synthetic line' }
const privateFields = ['Example Studio', 'Engineering', 'Studio build', 'demo-org-token', 'demo-org-edited',
  'studio/demo', 'Studio deposit', 'demo-org-deposit', 'synthetic unrelated edit', 'example independent work phrase', 'Product team', 'Archived team', 'Staging build', 'demo-shared-credential', 'demo-edited-credential', password, sample.name, sample.value, incoming.name, 'first synthetic line', 'Sample service',
  'IMPORTED_TOKEN', 'synthetic-import-value', 'SKIPPED_TOKEN', 'updated synthetic value', 'different synthetic passphrase']
const desktop = { width: 1360, height: 900 }
const mobile = { width: 390, height: 844 }
const server = await createServer({
  mode: 'emulator', logLevel: 'error',
  server: { host: '127.0.0.1', port: 5187, strictPort: true, hmr: false },
})
let browser
let sawPlaintext = false
let commits = 0
const errors = []

async function openPage(viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
  context.setDefaultTimeout(15000)
  context.on('weberror', error => errors.push(error.error().name))
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (![new URL(server.resolvedUrls.local[0]).origin, authOrigin, databaseOrigin].includes(url.origin)) {
      return route.abort()
    }
    if (url.origin === databaseOrigin) {
      if (url.pathname.endsWith(':commit')) commits++
      if (privateFields.some(field => req.postData()?.includes(field))) sawPlaintext = true
    }
    return route.continue()
  })
  return context.newPage()
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const label = (page, name) => page.getByLabel(name, { exact: true })
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow at ' + name)
  if (process.env.VAULT_SCREENSHOTS) {
    await page.screenshot({ path: process.env.VAULT_SCREENSHOTS + '/' + name + '.png', animations: 'disabled' })
  }
}

async function fillSecret(page, item) {
  await label(page, 'Name or variable').fill(item.name)
  await label(page, 'Service').fill('Sample service')
  await label(page, 'Environment').fill('Staging')
  await page.getByRole('combobox', { name: 'Type', exact: true }).selectOption('Token')
  await label(page, 'Secret value').fill(item.value)
}

async function signIn(page, existing = false, account = 'Alice') {
  await button(page, 'Continue as ' + account).click()
  if (existing) {
    await label(page, 'Vault passphrase').fill(password)
    await button(page, 'Unlock vault').click()
    return
  }
  await label(page, 'New passphrase').fill(password)
  await label(page, 'Confirm passphrase').fill(password)
  await button(page, 'Create vault').click()
  await button(page, 'Add secret').waitFor()
}

async function checkOtherAccount(alice) {
  const other = await openPage(desktop)
  await other.goto(server.resolvedUrls.local[0])
  await signIn(other, false, 'Bob')
  await other.getByText('Your vault is ready').waitFor()
  assert.equal(await other.getByText(sample.name).count(), 0)
  await button(other, 'Load sample entries').click()
  await other.getByRole('button', { name: /Build status/ }).click()
  await other.getByText('5 secrets imported').waitFor({ state: 'hidden' })
  await capture(other, 'sample')
  await label(other, 'Filter by type').selectOption('reuse')
  assert.equal(await other.locator('.list button').count(), 2)
  await other.getByText(/Another sign-in/).waitFor()
  await button(other, 'Handoffs').click()
  await other.getByText('No handoffs yet').waitFor()
  await checkShared({ alice, bob: other, sample, button, label, capture, fillSecret, password, mobile, desktop })
  await checkOrganization({ alice, bob: other, button, label, capture, fillSecret, password, mobile, desktop })
  await other.context().close()
}

async function checkGrant(page) {
  const pairing = await enrollment('github-ci', 'sample/server')
  await button(page, 'Grant agent access').click()
  await label(page, 'Repository').fill('sample/server')
  await label(page, 'Broker public key').fill(pairing.recipient)
  const grant = button(page, 'Download encrypted grant')
  assert(await grant.isDisabled())
  await page.getByRole('checkbox').check()
  const download = page.waitForEvent('download')
  await grant.click()
  const file = await download
  const packet = await readFile(await file.path(), 'utf8')
  assert.equal(file.suggestedFilename(), 'locksmith.grant')
  assert(!privateFields.some(field => packet.includes(field)))
  const opened = pairing.open(packet)
  assert.equal(opened.token, sample.value)
  assert.equal(opened.operation, 'github-ci')
  assert.equal(opened.target, 'sample/server')
  await button(page, 'Close').click()
}

async function checkSecondDevice(page) {
  const phone = await openPage(mobile)
  await phone.goto(server.resolvedUrls.local[0])
  await signIn(phone, true)
  const token = new RegExp(sample.name)
  await phone.getByRole('button', { name: token }).click()
  await button(phone, 'Show value').click()
  await phone.getByText(sample.value).waitFor()
  await button(phone, 'Edit').click()
  await label(phone, 'Secret value').fill('concurrent synthetic change')
  await page.getByRole('button', { name: token }).click()
  await button(page, 'Edit').click()
  await label(page, 'Secret value').fill('updated synthetic value')
  await button(page, 'Save secret').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await button(phone, 'Save secret').click()
  await phone.getByRole('alert').filter({ hasText: 'changed on another device' }).waitFor()
  await button(phone, 'Close').click()
  await button(phone, 'Refresh').click()
  await button(phone, 'Show value').click()
  await phone.getByText('updated synthetic value').waitFor()
  await phone.context().close()
}

async function checkRecovery(page) {
  const item = page.getByRole('button', { name: new RegExp(incoming.name) })
  await button(page, 'Vault settings').click()
  const download = page.waitForEvent('download')
  await button(page, 'Download encrypted backup').click()
  const backup = await download
  const bytes = await readFile(await backup.path())
  assert(!privateFields.some(field => bytes.includes(field)))
  const { records } = JSON.parse(bytes.toString())
  assert.equal(records.length, 3)
  assert(backup.suggestedFilename().endsWith('.locksmith'))
  await item.click()
  await button(page, 'Delete secret').click()
  await button(page, 'Delete permanently').click()
  await item.waitFor({ state: 'hidden' })
  await button(page, 'Import').click()
  await page.getByRole('combobox', { name: 'Format' }).selectOption('backup')
  await label(page, 'Local file').setInputFiles({ name: backup.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes })
  await label(page, 'Backup passphrase').fill(password)
  await button(page, 'Preview entries').click()
  assert(await page.getByRole('checkbox', { name: new RegExp(sample.name) }).isDisabled())
  await page.getByRole('checkbox', { name: new RegExp(incoming.name) }).check()
  await button(page, 'Import selected (1)').click()
  await item.waitFor()
  const next = 'different synthetic passphrase'
  await button(page, 'Vault settings').click()
  await button(page, 'Change passphrase').click()
  await label(page, 'Current passphrase').fill(password)
  await label(page, 'New passphrase').fill(next)
  await label(page, 'Confirm passphrase').fill(next)
  await button(page, 'Change passphrase').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await button(page, 'Lock vault').click()
  await label(page, 'Vault passphrase').fill(password)
  await button(page, 'Unlock vault').click()
  await page.getByRole('alert').waitFor()
  await label(page, 'Vault passphrase').fill(next)
  await button(page, 'Unlock vault').click()
  await item.click()
  await button(page, 'Show value').click()
  assert.equal(await page.locator('.value code').textContent(), incoming.value)
}

async function importSelected(page) {
  await button(page, 'Import').click()
  await label(page, 'Local file').setInputFiles({
    name: '.env', mimeType: 'text/plain',
    buffer: Buffer.from('IMPORTED_TOKEN=synthetic-import-value\nSKIPPED_TOKEN=skip-this\n')
  })
  await label(page, 'Service').fill('Sample service')
  await label(page, 'Environment').fill('Staging')
  await button(page, 'Preview entries').click()
  const included = page.getByRole('checkbox', { name: /IMPORTED_TOKEN/ })
  assert.equal(await included.isChecked(), false)
  await included.check()
  await button(page, 'Import selected (1)').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /IMPORTED_TOKEN/ }).waitFor()
  assert.equal(await page.getByText(/SKIPPED_TOKEN/).count(), 0)
}

try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await openPage(desktop)
  await page.clock.install()
  await page.goto(server.resolvedUrls.local[0])
  await button(page, 'Continue as Alice').waitFor()
  await capture(page, 'gate')
  await page.setViewportSize(mobile)
  await capture(page, 'gate-mobile')
  await page.setViewportSize(desktop)
  await signIn(page)
  await button(page, 'Add secret').click()
  await fillSecret(page, sample)
  await button(page, 'Save secret').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const saved = page.getByRole('button', { name: new RegExp(sample.name) })
  await saved.waitFor()
  await checkGrant(page)
  await checkOtherAccount(page)
  await importSelected(page)
  await saved.click()
  await capture(page, 'vault')
  await page.setViewportSize(mobile)
  await capture(page, 'vault-mobile')
  await page.setViewportSize(desktop)
  await button(page, 'Lock vault').click()
  await label(page, 'Vault passphrase').fill('bad synthetic passphrase')
  await button(page, 'Unlock vault').click()
  await page.getByRole('alert').waitFor()
  assert.equal(await saved.count(), 0)
  await label(page, 'Vault passphrase').fill(password)
  await button(page, 'Unlock vault').click()
  await saved.waitFor()
  await saved.click()
  await button(page, 'Show value').click()
  await page.getByText(sample.value).waitFor()
  await button(page, 'Hide value').click()
  await button(page, 'Handoffs').click()
  await button(page, 'Create link').click()
  const link = await page.getByRole('textbox', { name: 'Handoff link' }).inputValue()
  assert(new URL(link).origin === new URL(page.url()).origin)
  const sender = await openPage(mobile)
  await sender.goto(link)
  await fillSecret(sender, incoming)
  assert.equal(new URL(sender.url()).hash, '')
  await button(sender, 'Encrypt and send').click()
  await sender.getByRole('heading', { name: 'Secret delivered' }).waitFor()
  const retry = await openPage(mobile)
  await retry.goto(link)
  await fillSecret(retry, sample)
  await button(retry, 'Encrypt and send').click()
  await retry.getByRole('alert').waitFor()
  await button(page, 'Close').click()
  await button(page, 'Refresh').click()
  await button(page, 'Review').click()
  assert.equal(await label(page, 'Secret value').inputValue(), incoming.value)
  await button(page, 'Save to vault').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await label(page, 'Vault passphrase').fill(password)
  await button(page, 'Unlock vault').click()
  await saved.waitFor()
  await page.getByRole('button', { name: new RegExp(incoming.name) }).waitFor()
  await page.getByRole('button', { name: /IMPORTED_TOKEN/ }).waitFor()
  assert.equal(await page.getByText(/SKIPPED_TOKEN/).count(), 0)
  await checkSecondDevice(page)
  await checkRecovery(page)
  await page.clock.fastForward(5 * 60 * 1000 + 5000)
  await label(page, 'Vault passphrase').waitFor()
  assert.equal(await saved.count(), 0)
  await button(page, 'Sign out').click()
  await button(page, 'Continue as Alice').waitFor()
  assert(commits >= 5, 'Expected encrypted Firestore commits')
  assert.equal(sawPlaintext, false, 'Raw fixture data reached Firestore')
  assert.deepEqual(errors, [])
  console.log('Passed organization, personal and shared vaults, roles, removal, desktop/mobile sync, handoff, grant, backup and lock.')
} finally {
  await browser?.close()
  await server.close()
}

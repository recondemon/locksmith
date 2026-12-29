import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { buildExtension } from '../scripts/extension.mjs'

const loginOrigin = 'https://login.example.test'
const otherOrigin = 'https://sub.login.example.test'
const vaultOrigin = 'http://127.0.0.1:5173'
const account = 'tester@example.test'
const passphrase = 'synthetic extension test only'
const initial = 'synthetic-demo-password'
const replacement = 'synthetic-replacement'
const organization = 'Example Studio'
const teamVault = 'Publishing'
const workAccount = 'publisher@example.test'
const workPassword = 'synthetic-work-password'
const screen = process.env.VAULT_SCREENSHOTS
const fixture = `<!doctype html><title>Test login</title>
<form method="post" action="/session">
<label>Username <input type="email" autocomplete="username" required></label>
<label>Password <input type="password" autocomplete="current-password" pattern="${initial}" required></label>
<button>Sign in</button></form>`

const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST
const firestore = process.env.FIRESTORE_EMULATOR_HOST
for (const host of [auth, firestore]) assert.match(host, /^127\.0\.0\.1:\d+$/)
const work = await mkdtemp(join(tmpdir(), 'locksmith-extension-'))
const server = await createServer({
  mode: 'emulator', logLevel: 'error',
  server: { host: '127.0.0.1', port: 5188, strictPort: true, hmr: false }
})
let context

async function until(check, description) {
  const start = Date.now()
  while (Date.now() - start < 12000) {
    const result = await check()
    if (result) return result
    await pause(60)
  }
  throw new Error('Timed out waiting for ' + description)
}

// The action popup is a Chrome UI target, outside the page list. Drive only
// the popup packaged in this test and leave the site's permissions intact.
async function openPopup(root, id, targetId) {
  await root.send('Extensions.triggerAction', { id, targetId })
  const target = await until(async () => (await root.send('Target.getTargets')).targetInfos
    .find(t => t.url === 'chrome-extension://' + id + '/popup.html'), 'the extension popup')
  const { sessionId } = await root.send('Target.attachToTarget', { targetId: target.targetId, flatten: false })
  let serial = 0
  function send(method, params) {
    const id = ++serial
    return new Promise((resolve, reject) => {
      function finish(err, result) {
        clearTimeout(timer)
        root.off('Target.receivedMessageFromTarget', receive)
        if (err) reject(err)
        else resolve(result)
      }
      function receive(event) {
        if (event.sessionId !== sessionId) return
        const reply = JSON.parse(event.message)
        if (reply.id === id) finish(reply.error, reply.result)
      }
      const timer = setTimeout(() => finish(new Error('Popup did not respond')), 8000)
      root.on('Target.receivedMessageFromTarget', receive)
      root.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) })
        .catch(err => finish(err))
    })
  }
  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true })
    assert(!response.exceptionDetails, 'Popup interaction failed')
    return response.result.value
  }
  async function wait(text) {
    await until(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(text) + ')'), text)
  }
  async function click(selector) {
    const button = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await until(() => evaluate(button + '?.disabled === false'), selector)
    await evaluate(button + '.click()')
  }
  async function chooseDestination(value) {
    await until(() => evaluate('document.querySelector("#destination")?.disabled === false'), 'vault selector')
    await evaluate(`(() => {
      const select = document.querySelector('#destination')
      select.value = ${JSON.stringify(value)}
      if (select.selectedIndex < 0) throw new Error()
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
  }
  async function capture(name) {
    const size = await evaluate('({width:document.body.scrollWidth,height:document.body.scrollHeight})')
    assert(size.width <= 380 && size.height <= 600)
    if (!screen) return
    const { data } = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, ...size, scale: 1 }
    })
    await writeFile(join(screen, name + '.png'), Buffer.from(data, 'base64'))
  }
  async function close() {
    await root.send('Target.closeTarget', { targetId: target.targetId })
    await until(async () => !(await root.send('Target.getTargets')).targetInfos
      .some(t => t.targetId === target.targetId), 'popup to close')
  }
  return { evaluate, click, wait, chooseDestination, capture, close }
}

try {
  await server.listen()
  const extension = await buildExtension('--demo', join(work, 'unpacked'))
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging']
  })
  context.setDefaultTimeout(13000)
  let submitted = false
  let plaintext = false
  const root = await context.browser().newBrowserCDPSession()
  const { id } = await root.send('Extensions.loadUnpacked', { path: extension })
  const login = context.pages()[0]
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if ([loginOrigin, otherOrigin].includes(url.origin)) {
      if (req.method() !== 'GET') submitted = true
      return route.fulfill({ contentType: 'text/html', body: fixture })
    }
    if (url.origin === vaultOrigin) url.port = '5188'
    else if (url.origin === 'http://127.0.0.1:9198') url.host = auth
    else if (url.origin === 'http://127.0.0.1:8187') {
      url.host = firestore
      if ([loginOrigin, passphrase, account, initial, replacement, organization, teamVault, workAccount, workPassword]
        .some(s => req.postData()?.includes(s))) plaintext = true
    } else return route.abort()
    return route.continue({ url: url.href })
  })
  await login.goto(loginOrigin)
  const { targetInfos } = await root.send('Target.getTargets', { filter: [{ type: 'tab' }] })
  assert.equal(targetInfos.length, 1)
  const open = () => openPopup(root, id, targetInfos[0].targetId)
  const vault = await context.newPage()
  const button = name => vault.getByRole('button', { name, exact: true })
  await vault.clock.install()
  await vault.goto(vaultOrigin)
  await button('Continue as Alice').click()
  await vault.getByLabel('New passphrase', { exact: true }).fill(passphrase)
  await vault.getByLabel('Confirm passphrase').fill(passphrase)
  await button('Create vault').click()
  await button('Add secret').waitFor()
  assert.equal(await vault.evaluate(() => typeof window.locksmithExtension), 'undefined')
  await button('Switch workspace').click()
  await button('New organization').click()
  await vault.getByLabel('Organization name', { exact: true }).fill(organization)
  await button('Create organization').click()
  await button('New vault').click()
  await vault.getByLabel('Vault name', { exact: true }).fill(teamVault)
  await button('Create work vault').click()
  await vault.getByRole('heading', { name: teamVault, exact: true }).waitFor()
  await button('Vault settings').click()
  await button('Enable browser extension').click()
  await vault.waitForFunction(() => typeof window.locksmithExtension === 'function')
  await login.bringToFront()
  const popup = await open()
  await popup.wait('No personal logins')
  // The popup defaults to Personal even while the vault tab is viewing an organization.
  assert.equal(await popup.evaluate('document.querySelector("#destination").value'), '')
  const destination = await popup.evaluate('document.querySelector("#destination option:nth-child(2)")?.value')
  assert.match(destination, /^[a-zA-Z0-9]{20}\/[a-zA-Z0-9]{20}$/)
  await popup.click('#add')
  await popup.click('#generate')
  assert(await popup.evaluate('document.querySelector("#password").value.length === 32'))
  await popup.click('#cancel')
  await popup.click('#add')
  assert(await popup.evaluate('document.querySelector("#password").value.length === 0'))
  await popup.evaluate('document.querySelector("#account").value = "' + account + '"')
  await popup.evaluate('document.querySelector("#password").value = "' + initial + '"')
  await popup.capture('extension-save')
  await popup.click('#save')
  await popup.wait('Login saved')
  await popup.wait(account)
  assert.equal(await login.locator('input:valid').count(), 0)
  await popup.capture('extension-logins')
  await popup.click('.card .secondary')
  await popup.wait('Filled.')
  assert.equal(await login.locator('form:valid').count(), 1)
  assert.equal(await login.getByLabel('Username').inputValue(), account)
  await popup.click('.card .link')
  await popup.evaluate('document.querySelector("#password").value = "' + replacement + '"')
  await popup.click('#save')
  await popup.wait('Password updated')
  await login.locator('[type=password]').evaluate((field, value) => field.pattern = value, replacement)
  await popup.click('.card .secondary')
  await popup.wait('Filled.')
  assert.equal(await login.locator('form:valid').count(), 1)
  // The same site can have different accounts in each vault.
  await popup.chooseDestination(destination)
  await popup.wait('No organization logins')
  assert(!await popup.evaluate('document.body.innerText.includes("' + account + '")'))
  await popup.click('#add')
  await popup.wait('Everyone with read access')
  const audience = await popup.evaluate('document.querySelector("#destination-name").textContent')
  assert(audience.includes(organization) && audience.includes(teamVault))
  await popup.evaluate('document.querySelector("#account").value = "' + workAccount + '"')
  await popup.evaluate('document.querySelector("#password").value = "' + workPassword + '"')
  assert(!await popup.evaluate('document.querySelector("#login").checkValidity()'))
  await popup.click('#confirm-work')
  assert(await popup.evaluate('document.querySelector("#login").checkValidity()'))
  await popup.capture('extension-work-save')
  await popup.click('#save')
  await popup.wait('Login saved in the organization vault.')
  await popup.wait(workAccount)
  assert(!await popup.evaluate('document.body.innerText.includes("' + account + '")'))
  await popup.capture('extension-work-logins')
  await login.locator('form').evaluate(form => form.reset())
  await login.locator('[type=password]').evaluate((field, value) => field.pattern = value, workPassword)
  await popup.click('.card .secondary')
  await popup.wait('Filled.')
  assert.equal(await login.locator('form:valid').count(), 1)
  assert.equal(await login.getByLabel('Username').inputValue(), workAccount)
  await popup.click('.card .link')
  assert(!await popup.evaluate('document.querySelector("#confirm-work").checked'))
  await popup.click('#cancel')

  await popup.chooseDestination('')
  await popup.wait(account)
  assert(!await popup.evaluate('document.body.innerText.includes("' + workAccount + '")'))
  await login.locator('form').evaluate(form => form.reset())
  await login.locator('[type=password]').evaluate((field, value) => field.pattern = value, replacement)
  await popup.click('.card .secondary')
  await popup.wait('Filled.')
  assert.equal(await login.locator('form:valid').count(), 1)
  assert.equal(await login.getByLabel('Username').inputValue(), account)
  await popup.close()

  await login.goto(otherOrigin)
  const unrelated = await open()
  await unrelated.wait('No personal logins')
  assert(!await unrelated.evaluate('document.body?.innerText.includes("' + account + '")'))
  await unrelated.chooseDestination(destination)
  await unrelated.wait('No organization logins')
  assert(!await unrelated.evaluate('document.body.innerText.includes("' + workAccount + '")'))
  await unrelated.close()
  await vault.bringToFront()
  await button('Switch workspace').click()
  await button('Personal').click()
  await vault.getByRole('button', { name: /login.example.test/ }).waitFor()
  await button('Lock vault').click()
  await vault.getByLabel('Vault passphrase').waitFor()
  await login.bringToFront()
  await login.goto(loginOrigin)
  const locked = await open()
  await locked.wait('Enable browser extension')
  assert.equal(await login.locator('input:valid').count(), 0)
  await locked.close()

  // A new unlock requires fresh opt-in. Expiry while the popup is open must
  // prevent a previously listed password from being filled.
  await vault.bringToFront()
  await vault.getByLabel('Vault passphrase').fill(passphrase)
  await button('Unlock vault').click()
  await button('Add secret').waitFor()
  assert.equal(await vault.evaluate(() => typeof window.locksmithExtension), 'undefined')
  await button('Vault settings').click()
  await button('Enable browser extension').click()
  await vault.waitForFunction(() => typeof window.locksmithExtension === 'function')
  await login.bringToFront()
  const expiring = await open()
  await expiring.wait(account)
  await vault.clock.fastForward(5 * 60000 + 5000)
  await vault.getByLabel('Vault passphrase').waitFor()
  await expiring.click('.card .secondary')
  await expiring.wait('Enable browser extension')
  assert(!await expiring.evaluate('document.body.innerText.includes("' + account + '")'))
  assert.equal(await login.locator('input:valid').count(), 0)
  assert.equal(plaintext, false)
  assert.equal(submitted, false)
  console.log('Passed the real toolbar popup, generation, personal and organization save and fill, confirmation, update, origin isolation and lock.')
} finally {
  await context?.close()
  await server.close()
  await rm(work, { recursive: true, force: true })
}

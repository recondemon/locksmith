import { chromium } from 'playwright-core'
import { buildExtension } from './extension.mjs'

const vault = 'http://127.0.0.1:5173'
const site = 'https://login.example.test'
const local = [vault, 'http://127.0.0.1:9198', 'http://127.0.0.1:8187']
const fixture = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Practice sign-in · Locksmith</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box }
  body { margin: 0; font: 16px/1.55 system-ui,sans-serif; color: #152339; background: #f3f6fc }
  .banner { background: #fff3dd; color: #814300; text-align: center; font-weight: 600; font-size: 14px; padding: 12px }
  main { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(320px,100%),1fr));
    align-items: center; gap: 7%; width: min(90%,940px); margin: 10vh auto 48px }
  h1 { font-size: clamp(32px, 5vw, 48px); line-height: 1.1; letter-spacing: -.045em; margin: 14px 0 24px }
  small { color: #2553d8; font-weight: 700; letter-spacing: .05em }
  ol { padding-left: 24px; color: #455a79 }
  li { padding-left: 4px; margin-bottom: 14px }
  li::marker { font-weight: 700; color: #2553d8 }
  form { padding: 30px; border: 1px solid #dce4f1; border-radius: 20px; background: white; box-shadow: 0 18px 40px #12305609 }
  h2 { margin: 0 0 24px; letter-spacing: -.03em }
  input, button { font: inherit; padding: 12px; display: block; width: 100%; border-radius: 10px; border: 1px solid #c8d5ee }
  label { font-weight: 600; font-size: 14px }
  input { margin: 6px 0 18px }
  button { background: #2553d8; border: 0; font-weight: 600; color: white; cursor: pointer }
  p { color: #455a79; font-size: 14px; margin: 16px 0 0 }
</style></head><body>
<div class="banner">Local practice site · Use made-up credentials only</div>
<main><section><small>LOCKSMITH DEMO</small><h1>Try your first fill</h1>
<ol>
  <li>In the vault tab, unlock a demo account and choose <b>Vault settings → Enable browser extension</b>.</li>
  <li>Return here. Open the browser's <b>Extensions</b> menu and select <b>Locksmith Local Demo</b>.</li>
  <li>Choose <b>Add login</b>, use a fake username, generate a password and save.</li>
  <li>Choose <b>Fill</b> and review the fields. You can clear the form and try again.</li>
</ol></section>
<form method="post" autocomplete="off">
  <h2>Practice sign-in</h2>
  <label>Username<input type="text" autocomplete="username"></label>
  <label>Password<input type="password" autocomplete="current-password"></label>
  <button type="reset">Clear form</button>
  <p>This page runs inside the demo browser. It has no sign-in server.</p>
</form></main></body></html>`

const check = process.argv.includes('--check')
const directory = await buildExtension('--demo')
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: check, serviceWorkers: 'block',
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory,
    ...(check ? ['--enable-unsafe-extension-debugging'] : [])]
})
try {
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === site && request.method() === 'GET') return route.fulfill({
      contentType: 'text/html; charset=utf-8', body: fixture,
      headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'" }
    })
    if (local.includes(url.origin)) return route.continue()
    return route.abort()
  })
  const practice = context.pages()[0]
  await practice.goto(site)
  await practice.getByRole('heading', { name: 'Practice sign-in' }).waitFor()
  const page = await context.newPage()
  await page.goto(vault)
  await page.getByRole('button', { name: 'Continue as Alice' }).waitFor({ timeout: 10000 })
  if (check) {
    const root = await context.browser().newBrowserCDPSession()
    const { extensions } = await root.send('Extensions.getExtensions')
    if (!extensions.some(item => item.enabled && item.name === 'Locksmith Local Demo')) {
      console.error('The demo extension did not load.')
      process.exitCode = 1
    }
  }
  if (!process.exitCode) console.log('Local demo ready. In Vault settings enable the browser extension. Then open the practice tab.')
  if (!check) await context.waitForEvent('close', { timeout: 0 })
} catch {
  console.error('Start npm run demo on http://127.0.0.1:5173 in another terminal and try again.')
  process.exitCode = 1
} finally { await context.close() }

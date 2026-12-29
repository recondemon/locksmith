import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { fillLogin } from '../extension/fill.js'

// These pages are synthetic. Block every request outside the test fixture.
export async function checkForms(browser) {
  const origin = 'https://login.example.test'
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  const user = '<input id="account" type="email" autocomplete="username" required>'
  const secret = '<input id="pw" type="password" autocomplete="current-password" pattern="sample-only" required>'
  const form = (inside, options = '') => `<form method="post" ${options}>${inside}</form>`
  const login = form(user + secret + '<button>Sign in</button>')
  // Evaluate the serialized function with no module scope, as Chrome does.
  const run = (frame = page, site = origin) => frame.evaluate(
    `(${fillLogin.toString()})(${JSON.stringify(site)}, "alice@example.test", "sample-only")`
  )
  try {
    await context.route('**/*', route => route.request().url() === origin + '/'
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      : route.abort())
    await page.goto(origin)
    await page.setContent(login)
    await page.evaluate(() => {
      const fixture = document.querySelector('form')
      fixture.oninput = () => { fixture.dataset.input = 'yes' }
      fixture.onsubmit = () => { fixture.dataset.submitted = 'yes'; return false }
    })
    assert.equal(await run(), 'filled')
    assert.equal(await page.locator('form:valid').count(), 1)
    assert.equal(await page.locator('#account').inputValue(), 'alice@example.test')
    assert.equal(await page.locator('form').getAttribute('data-input'), 'yes')
    assert.equal(await page.locator('form').getAttribute('data-submitted'), null)
    await page.setContent(form(secret, 'action="/session"'))
    assert.equal(await run(), 'filled')
    assert.equal(await page.locator('#pw:valid').count(), 1)

    const rejected = [
      [login, 'wrong-site', 'https://example.test'],
      [login, 'wrong-site', origin + ':8443'],
      [login, 'wrong-site', 'http://login.example.test'],
      [secret, 'no-form'],
      [form(user + '<input type="password" disabled>'), 'no-form'],
      [form(user + '<input type="password" readonly>'), 'no-form'],
      [form(user + '<div hidden>' + secret + '</div>'), 'no-form'],
      [form(user + '<div style="opacity:0">' + secret + '</div>'), 'no-form'],
      [form(user + '<div style="margin-top:200vh">' + secret + '</div>'), 'no-form'],
      [form(user + secret + secret), 'ambiguous'],
      [form(user + user + secret), 'ambiguous'],
      [form(user + '<input type="password" autocomplete="new-password">'), 'unsafe-form'],
      [form(user + '<input type="password" autocomplete="one-time-code">'), 'unsafe-form'],
      [form(user + secret, 'action="/sign-up"'), 'unsafe-form'],
      [form(user + '<input type="password" name="confirm_password">'), 'unsafe-form'],
      [form(user + secret, 'action="https://other.example.test"'), 'unsafe-form'],
      [form(user + secret, 'target="_blank"'), 'unsafe-form'],
      [form(user + secret + '<button formtarget="_parent">Go</button>'), 'unsafe-form'],
      [form(user + secret + '<button formaction="https://other.example.test">Go</button>'), 'unsafe-form'],
      [form(user + secret + '<button formmethod="get">Go</button>'), 'unsafe-form'],
      ['<form>' + user + secret + '</form>', 'unsafe-form'],
      ['<base href="https://other.example.test">' + form(user + secret, 'action="submit"'), 'unsafe-form']
    ]
    for (const [html, status, site] of rejected) {
      await page.setContent(html)
      assert.equal(await run(page, site), status, html)
      assert.equal(await page.locator('input:required:valid').count(), 0, html)
    }
    await page.setContent(`<iframe srcdoc='${login}'></iframe>`)
    assert.equal(await run(page.frames()[1]), 'wrong-site')
  } finally {
    await context.close()
  }
}

if (import.meta.main) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    await checkForms(browser)
    console.log('Passed explicit login fills and form restrictions.')
  } finally { await browser.close() }
}

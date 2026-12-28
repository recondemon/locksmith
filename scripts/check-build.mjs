// Smoke check for the non-deploying CI build made with the example project ID.
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const assets = (await readdir('dist/assets')).filter(file => file.endsWith('.js'))
const source = (await Promise.all(assets.map(file => readFile('dist/assets/' + file, 'utf8')))).join('\n')
const config = JSON.parse(await readFile('firebase.hosting.json', 'utf8'))
const headers = new Map(config.hosting.headers[0].headers.map(({key, value}) => [key, value]))
const csp = headers.get('Content-Security-Policy')
assert(csp.includes("frame-ancestors 'none'"))
assert(csp.includes('https://locksmith-ci-check.firebaseapp.com'))
assert.equal(headers.get('Cache-Control'), 'no-store')
assert(source.includes('locksmith-ci-check') && source.includes('/__/firebase/init.json'))
for (const marker of ['demo-locksmith', 'Continue as Alice', 'Load sample entries', 'synthetic-status-only']) {
  assert(!source.includes(marker), 'Unexpected demo code in the production bundle')
}
assert((await readFile('dist/licenses.txt', 'utf8')).includes('SIL OPEN FONT LICENSE'))
console.log('Hosting project, headers, licenses and build mode verified.')

// Demonstrate an entire session with a synthetic credential, resource and HTTP response.
import sodium from 'libsodium-wrappers-sumo'
import { enrollment, serve } from './runtime.mjs'
import { check } from './adapter.mjs'

const pairing = await enrollment('github-ci', 'example/demo')
const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
const payload = {
  version: 1, operation: 'github-ci', target: 'example/demo',
  expiresAt: Date.now() + 60000, token: 'demo-value'
}
const box = sodium.crypto_box_seal(sodium.from_string(JSON.stringify(payload)),
  sodium.from_base64(pairing.recipient, encoding))
const grant = pairing.open(sodium.to_base64(box, encoding))
const session = await serve(grant, event => console.error(JSON.stringify(event)),
  async () => Response.json({ workflow_runs: [
    { repository: { full_name: 'example/demo' }, status: 'completed', conclusion: 'success' }
  ] }))
try { console.log(JSON.stringify(await check(session.path))) }
finally { session.close() }

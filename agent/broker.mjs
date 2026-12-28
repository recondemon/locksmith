import { constants, openSync, fstatSync, readFileSync, closeSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { enrollment, serve } from './runtime.mjs'

async function run() {
  const [operation, target, ...extra] = process.argv.slice(2)
  if (extra.length || process.platform === 'win32' || !process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error()
  }
  const pairing = await enrollment(operation, target)
  console.log('Operation:', operation, 'Target:', target)
  console.log('One-time public key:', pairing.recipient)
  const prompt = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 })
  let path
  try { path = await prompt.question('Path to sealed file (never paste a token): ') }
  finally { prompt.close() }
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let grant
  try {
    const st = fstatSync(file)
    if (!st.isFile() || st.size > 32770 || st.uid !== process.getuid()) throw new Error()
    grant = pairing.open(readFileSync(file, 'utf8').trim())
  } finally { closeSync(file) }
  const session = await serve(grant, event => console.error(JSON.stringify(event)))
  process.once('SIGINT', session.close)
  process.once('SIGTERM', session.close)
  console.log('Socket:', session.path)
  console.log('Expires:', new Date(grant.expiresAt).toISOString(), '· Press Ctrl+C to revoke now.')
}

run().catch(() => {
  console.error('Could not start. Check the operation, target, sealed file and expiration. Use a trusted terminal.')
  process.exitCode = 1
})

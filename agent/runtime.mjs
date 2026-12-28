import { once } from 'node:events'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { createServer } from 'node:net'
import sodium from 'libsodium-wrappers-sumo'
import { requireValid, status, validateScope } from './status.mjs'

const encoding = sodium.base64_variants.URLSAFE_NO_PADDING

// Each enrollment accepts one sealed file, then drops the recipient private key.
export async function enrollment(operation, target) {
  validateScope(operation, target)
  await sodium.ready
  const keys = sodium.crypto_box_keypair()
  const recipient = sodium.to_base64(keys.publicKey, encoding)
  let used = false
  return { recipient, open(text) {
    requireValid(!used)
    used = true
    let plain
    try {
      requireValid(typeof text === 'string' && /^[A-Za-z0-9_-]{64,32768}$/.test(text))
      plain = sodium.crypto_box_seal_open(sodium.from_base64(text, encoding), keys.publicKey, keys.privateKey)
      const grant = JSON.parse(sodium.to_string(plain))
      const now = Date.now()
      requireValid(Object.keys(grant).sort().join() === 'expiresAt,operation,target,token,version'
        && grant.version === 1 && grant.operation === operation && grant.target === target
        && Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now && grant.expiresAt <= now + 3600000
        && typeof grant.token === 'string' && /^[!-~]{1,8192}$/.test(grant.token))
      return grant
    } catch {
      throw new Error('Cannot accept this grant')
    } finally {
      sodium.memzero(keys.privateKey)
      if (plain) sodium.memzero(plain)
    }
  } }
}

export async function serve(grant, audit, request = fetch) {
  requireValid(process.platform !== 'win32' && grant.expiresAt > Date.now())
  const dir = mkdtempSync('/tmp/locksmith-')
  const path = dir + '/status.sock'
  const stop = new AbortController()
  const sockets = new Set()
  let pending = false
  let next = 0
  let remaining = 60
  const report = outcome => audit({ time: new Date().toISOString(), operation: grant.operation, outcome })
  async function check(socket, input) {
    if (input !== 'check\n' || pending || remaining === 0 || Date.now() < next
        || Date.now() >= grant.expiresAt || stop.signal.aborted || socket.destroyed) {
      report('denied')
      return socket.end('{}\n')
    }
    remaining--
    pending = true
    next = Date.now() + 5000
    try {
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(10000)])
      const result = await status(grant, signal, request)
      requireValid(!socket.destroyed && !signal.aborted && Date.now() < grant.expiresAt)
      report('ok')
      socket.end(JSON.stringify(result) + '\n')
    } catch {
      report('failed')
      socket.end('{}\n')
    } finally { pending = false }
  }
  const server = createServer({ allowHalfOpen: true }, socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(12000, () => socket.destroy())
    let input = ''
    socket.on('data', chunk => {
      if (chunk.length > 6 - input.length) return socket.destroy()
      input += chunk.toString('latin1')
    })
    socket.on('end', () => void check(socket, input))
  })
  server.maxConnections = 8
  server.once('close', () => {
    try { rmdirSync(dir) } catch { /* The socket is closed. Never remove unrelated files. */ }
  })
  try {
    server.listen(path)
    await once(server, 'listening')
  } catch (error) {
    server.close()
    throw error
  }
  function close() {
    if (stop.signal.aborted) return
    stop.abort()
    clearTimeout(expiration)
    grant.token = ''
    for (const socket of sockets) socket.destroy()
    server.close()
    report('closed')
  }
  const expiration = setTimeout(close, Math.max(0, grant.expiresAt - Date.now()))
  server.on('error', close)
  report('opened')
  return { path, close }
}

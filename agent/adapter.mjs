import { lstatSync } from 'node:fs'
import { createConnection } from 'node:net'
import { dirname } from 'node:path'
import { requireValid, summary } from './status.mjs'

export async function check(path) {
  requireValid(/^\/tmp\/locksmith-[A-Za-z0-9]{6}\/status\.sock$/.test(path))
  const folder = lstatSync(dirname(path))
  const endpoint = lstatSync(path)
  requireValid(folder.isDirectory() && folder.uid === process.getuid() && !(folder.mode & 0o077)
    && endpoint.isSocket() && endpoint.uid === process.getuid())
  const socket = createConnection(path)
  socket.setTimeout(13000, () => socket.destroy(new Error('Timeout')))
  socket.end('check\n')
  let text = ''
  for await (const bytes of socket) {
    requireValid(bytes.length + text.length <= 256)
    text += bytes.toString('utf8')
  }
  return summary(JSON.parse(text))
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const tool = {
  name: 'locksmith_status',
  description: 'Read a status summary for the one resource approved by the operator.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
}

export function handler(query) {
  let phase = 'initial'
  return async line => {
    let message
    const error = (code, message, id = null) => ({ jsonrpc: '2.0', id, error: { code, message } })
    try { message = JSON.parse(line) } catch { return error(-32700, 'Parse error') }
    if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return error(-32600, 'Invalid request')
    }
    const { method, params = {}, id } = message
    if (id === undefined) {
      if (method === 'notifications/initialized' && phase === 'sent') phase = 'ready'
      return
    }
    if (!Number.isSafeInteger(id) && !(typeof id === 'string' && id.length <= 256)) {
      return error(-32600, 'Invalid request')
    }
    const reply = result => ({ jsonrpc: '2.0', id, result })
    if (!object(params)) return error(-32602, 'Invalid parameters', id)
    if (method === 'ping') return reply({})
    if (method === 'initialize' && phase === 'initial') {
      if (typeof params.protocolVersion !== 'string') return error(-32602, 'Protocol version required', id)
      phase = 'sent'
      return reply({
        protocolVersion: '2025-06-18', capabilities: { tools: {} },
        serverInfo: { name: 'locksmith-status', version: '0.4.0' }
      })
    }
    if (phase !== 'ready') return error(-32002, 'Not initialized', id)
    if (method === 'tools/list') return reply({ tools: [tool] })
    if (method !== 'tools/call') return error(-32601, 'Method not found', id)
    if (params.name !== tool.name
      || (params.arguments !== undefined && (!object(params.arguments) || Object.keys(params.arguments).length))
      || Object.keys(params).some(k => !['name', 'arguments', '_meta'].includes(k))) {
      return error(-32602, 'Only locksmith_status without arguments is supported', id)
    }
    try {
      const text = JSON.stringify(summary(await query()))
      return reply({ content: [{ type: 'text', text }] })
    } catch {
      return reply({ isError: true, content: [{ type: 'text', text: 'Status unavailable.' }] })
    }
  }
}

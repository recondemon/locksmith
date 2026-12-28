import { check, handler } from './adapter.mjs'

async function run() {
  const [mode, path, ...extra] = process.argv.slice(2)
  if (!path || extra.length) throw new Error()
  if (mode === 'check') return console.log(JSON.stringify(await check(path)))
  if (mode !== 'mcp') throw new Error()
  const respond = handler(() => check(path))
  process.stdin.setEncoding('utf8')
  let pending = ''
  for await (const chunk of process.stdin) {
    pending += chunk
    let end
    while ((end = pending.indexOf('\n')) !== -1) {
      if (end > 65536) throw new Error()
      const line = pending.slice(0, end).trim()
      pending = pending.slice(end + 1)
      if (!line) continue
      const response = await respond(line)
      if (response) console.log(JSON.stringify(response))
    }
    if (pending.length > 65536) throw new Error()
  }
}

run().catch(() => {
  console.error('Status unavailable. Check the client command and broker session.')
  process.exitCode = 1
})

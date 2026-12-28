import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { check } from '../sdk/index.mjs'
import { serve } from './runtime.mjs'

const unix = process.platform !== 'win32'
const python = unix && spawnSync('python3', ['--version']).status === 0
const root = fileURLToPath(new URL('../', import.meta.url))
const run = promisify(execFile)

async function session() {
  return serve({
    version: 1, operation: 'sentry-issues', target: 'demo/123',
    expiresAt: Date.now() + 60000, token: 'synthetic-only'
  }, () => {}, async () => Response.json([
    { project: { id: '123' }, status: 'unresolved', title: 'private title' }
  ], { headers: { link: '<https://example.org/>; rel="next"; results="false"' } }))
}

test('Node SDK returns only the approved summary and hides expired paths', { skip: !unix }, async () => {
  const broker = await session()
  try {
    assert.deepEqual(await check(broker.path), { operation: 'sentry-issues', count: 1, more: false })
  } finally { broker.close() }
  await assert.rejects(check(broker.path), { message: 'Status unavailable' })
  await assert.rejects(check('https://example.org'), { message: 'Status unavailable' })
})

test('Python SDK invokes the fixed client and rejects malformed paths and output', { skip: !python }, async () => {
  const broker = await session()
  try {
    const script = `
import sys
from unittest.mock import patch
from sdk.locksmith import check, StatusUnavailable

def denied(path):
    try:
        check(path)
    except StatusUnavailable as error:
        assert str(error) == "Status unavailable"
    else:
        raise AssertionError("Unexpected status")

path = sys.argv[1]
assert check(path) == {"operation": "sentry-issues", "count": 1, "more": False}
with patch("subprocess.run") as run:
    denied(path + " --other")
    run.assert_not_called()
    run.return_value.stdout = b'{"operation":"github-ci","state":"success","details":"private"}'
    denied(path)
    args, options = run.call_args
    assert args[0][1].endswith("/agent/client.mjs")
    assert args[0][2:] == ["check", path]
    assert options["env"] == {} and options["shell"] is False
    run.return_value.stdout = b'{"operation":"sentry-issues","count":true,"more":false}'
    denied(path)
`
    const result = await run('python3', ['-B', '-S', '-c', script, broker.path], {
      cwd: root, env: { PATH: process.env.PATH }, timeout: 20000
    })
    assert.equal(result.stdout + result.stderr, '')
  } finally { broker.close() }
})

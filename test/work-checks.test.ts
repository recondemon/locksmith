import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brokerReply, checkRequest } from '../src/workChecks.ts'

test('a use-only request contains a supported read operation and a specific target', () => {
  assert.equal(checkRequest('github-ci', 'example/demo').service, 'github-ci')
  for (const [operation, target] of [
    ['shell', 'example/demo'], ['github-ci', 'example'], ['sentry-issues', 'sample/docs'],
    ['vercel-deployment', 'org/other'], ['github-ci', 'https://example.test']
  ]) assert.throws(() => checkRequest(operation, target))
})

test('a result has one bounded shape and matches the requested operation', () => {
  for (const row of [
    { operation: 'github-ci', state: 'success' },
    { operation: 'vercel-deployment', state: 'BUILDING' },
    { operation: 'sentry-issues', count: 100, more: true }
  ]) assert.equal(brokerReply(JSON.stringify(row), row.operation).operation, row.operation)
  for (const row of [
    { operation: 'github-ci', state: 'success', notes: 'extra field' },
    { operation: 'vercel-deployment', state: 'something else' },
    { operation: 'sentry-issues', count: 101, more: false },
    { operation: 'sentry-issues', count: -1, more: false }
  ]) assert.throws(() => brokerReply(JSON.stringify(row), row.operation))
  assert.throws(() => brokerReply('{"operation":"github-ci","state":"success"}', 'vercel-deployment'))
})

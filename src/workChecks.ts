import { checks, type Operation } from './grant.ts'
import { Notice, type Secret } from './vault.ts'
import { summary, validateScope } from '../agent/status.mjs'

export type Status = { operation: Operation, state: string, count: number, more: boolean }

export function checkRequest(operation: string, target: string): Secret {
  try {
    validateScope(operation, target)
    return { kind: 'Other', name: 'Status check', service: operation, environment: 'Request',
      value: target, account: '', notes: '' }
  } catch { throw new Notice('Enter a valid resource for this operation.') }
}

// Only the broker's narrow result types can leave the review dialog.
export function parseStatus(input: unknown, expected?: string): Status {
  try {
    const result = summary(input)
    if (result.operation !== expected || !Object.hasOwn(checks, result.operation)) throw new Error()
    return { operation: result.operation as Operation, state: result.state ?? 'count',
      count: result.count ?? -1, more: result.more ?? false }
  } catch { throw new Notice('Use the status output from the requested broker operation.') }
}

export function brokerReply(text: string, expected: string): Status {
  try {
    const data = JSON.parse(text)
    const fields = expected === 'sentry-issues' ? 'count,more,operation' : 'operation,state'
    if (Object.keys(data).sort().join() !== fields) throw new Error()
    return parseStatus(data, expected)
  } catch { throw new Notice('Paste only the JSON result from the requested status check.') }
}

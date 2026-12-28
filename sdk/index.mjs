import { check as readStatus } from '../agent/adapter.mjs'

/** Request one approved status. Errors never include socket paths or response bodies. */
export async function check(path) {
  try {
    if (process.platform !== 'win32' && typeof path === 'string') return await readStatus(path)
  } catch {
    // The adapter may report a local I/O error. Keep the SDK error constant.
  }
  throw new Error('Status unavailable')
}

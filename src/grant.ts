import sodium from 'libsodium-wrappers-sumo'
import { Notice, type Secret } from './vault.ts'

export const checks = {
  'github-ci': { title: 'GitHub · Latest workflow run', host: 'api.github.com', label: 'Repository', example: 'owner/repository' },
  'vercel-deployment': { title: 'Vercel · Latest deployment', host: 'api.vercel.com', label: 'Project ID', example: 'prj_example' },
  'sentry-issues': { title: 'Sentry · Unresolved issues', host: 'sentry.io', label: 'Organization slug and project ID', example: 'my-org/12345' }
} as const
export type Operation = keyof typeof checks
export const durations = [5, 15, 30, 60]
type Request = { operation: Operation, target: string, recipient: string, minutes: number }

export function issueGrant(secret: Secret, { operation, target, recipient, minutes }: Request) {
  if (!['Token', 'API key'].includes(secret.kind) || !/^[!-~]{1,8192}$/.test(secret.value)) {
    throw new Notice('Choose a single-line API token with read access to this resource.')
  }
  const parts = target.split('/')
  if (!Object.hasOwn(checks, operation) || !durations.includes(minutes) ||
      parts.length !== (operation === 'vercel-deployment' ? 1 : 2) ||
      !parts.every(p => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(p)) ||
      (operation === 'sentry-issues' && !/^[0-9]+$/.test(parts[1]))) {
    throw new Notice('Check the operation, target and time limit.')
  }
  if (!/^[a-zA-Z0-9_-]{43}$/.test(recipient)) throw new Notice('Paste the public key from your broker terminal.')
  const encoding = sodium.base64_variants.URLSAFE_NO_PADDING
  const expiresAt = Date.now() + minutes * 60000
  const bytes = sodium.from_string(JSON.stringify({ version: 1, operation, target, expiresAt, token: secret.value }))
  try {
    const publicKey = sodium.from_base64(recipient, encoding)
    return sodium.to_base64(sodium.crypto_box_seal(bytes, publicKey), encoding)
  } catch {
    throw new Notice('Invalid public key. Start a new broker session and check the key.')
  } finally { sodium.memzero(bytes) }
}

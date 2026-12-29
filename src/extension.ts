import { identity, type Entry } from './vault.ts'

type Access = 'locked' | 'busy' | undefined
type Vault = {
  session: string
  origin: string
  blocked: () => Access
  read: (id?: string) => Promise<Entry[]>
  save: (entry: Entry) => Promise<void>
}
type Listing = Pick<Entry, 'id' | 'rev' | 'name' | 'account' | 'environment'>
type Reply =
  | { status: 'ok' | 'locked' | 'busy' | 'invalid' | 'stale' | 'duplicate' | 'error' }
  | { status: 'ok', session: string, logins: Listing[] }
  | { status: 'ok', account: string, password: string }

declare global {
  interface Window {
    locksmithExtension?: (request: unknown) => Promise<Reply>
  }
}

function webOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256 || !value.startsWith('https://')) return false
  try {
    const url = new URL(value)
    return url.origin === value && !url.hostname.includes('*')
  } catch { return false }
}

function singleLine(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && !/[\r\n\0]/.test(value)
}

// Only the trusted vault page exposes this function, during one opted-in unlock.
// The extension independently checks the destination tab and document before fill.
export async function handleExtension(request: unknown, vault: Vault): Promise<Reply> {
  try {
    const denied = vault.blocked()
    if (denied) return { status: denied }
    if (!request || typeof request !== 'object' || Array.isArray(request)) return { status: 'invalid' }
    const { action, origin, session, id, rev, account, password } = request as Record<string, unknown>
    if (!webOrigin(origin) || origin === vault.origin) return { status: 'invalid' }
    if (action !== 'list' && action !== 'fill' && action !== 'save') return { status: 'invalid' }
    if (action !== 'list' && session !== vault.session) return { status: 'stale' }
    const creating = action === 'save' && id === undefined && rev === undefined
    if (action === 'save' && (!singleLine(account, 256) || !singleLine(password, 4096)
        || !password || (creating && !account.trim()))) return { status: 'invalid' }
    const scoped = (entry: Entry) => entry.kind === 'Password'
      && (entry.service === origin || entry.service === origin + '/')

    if (action === 'list' || creating) {
      const entries = await vault.read()
      const blocked = vault.blocked()
      if (blocked) return { status: blocked }
      const matches = entries.filter(scoped)
      if (action === 'list') {
        const logins = matches.map(({ id, rev, name, account, environment }) =>
          ({ id, rev, name, account, environment }))
        return { status: 'ok', session: vault.session, logins }
      }
      const next: Entry = {
        name: new URL(origin).hostname, service: origin, environment: 'Web',
        kind: 'Password', account: (account as string).trim(), value: password as string,
        notes: '', favorite: false, id: '', rev: 0, updated: 0
      }
      if (matches.some(item => item.account.toLowerCase() === next.account.toLowerCase())
          || entries.some(item => identity(item) === identity(next))) return { status: 'duplicate' }
      await vault.save(next)
      return { status: vault.blocked() ?? 'ok' }
    }

    if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) ||
        typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1) return { status: 'invalid' }
    const [entry] = await vault.read(id)
    const blocked = vault.blocked()
    if (blocked) return { status: blocked }
    if (!entry || entry.id !== id || entry.rev !== rev || !scoped(entry)) return { status: 'stale' }
    if (action === 'fill') {
      if (!singleLine(entry.value, 4096) || !singleLine(entry.account, 256)) return { status: 'invalid' }
      return { status: 'ok', account: entry.account, password: entry.value }
    }
    if (entry.account !== account) return { status: 'stale' }
    await vault.save({ ...entry, value: password as string })
    return { status: vault.blocked() ?? 'ok' }
  } catch {
    return { status: vault.blocked() ?? 'error' }
  }
}

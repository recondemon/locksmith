import type { Entry } from './vault.ts'

// Only the affected record IDs leave the local check.
export function reusedPasswords(entries: Entry[]) {
  const first = new Map<string, string>()
  const reused = new Set<string>()
  for (const entry of entries) {
    if (entry.kind !== 'Password') continue
    const prior = first.get(entry.value)
    if (prior !== undefined) {
      reused.add(prior)
      reused.add(entry.id)
    } else first.set(entry.value, entry.id)
  }
  return reused
}

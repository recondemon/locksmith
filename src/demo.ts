import type { Entry } from './vault.ts'

export function demoEntries(): Entry[] {
  if (import.meta.env.MODE !== 'emulator') throw Error('Local demo only')
  const sample = (name: string, service: string, kind: Entry['kind'], account: string, value: string, favorite = false): Entry =>
    ({ name, service, environment: 'Sandbox', kind, account, value, favorite, id:'', rev:0, updated:0, notes:'' })
  return [
    sample('Build status', 'GitHub', 'Token', 'example/demo', 'synthetic-status-only', true),
    sample('Design library', 'Studio', 'Password', 'designer@example.test', 'only-an-example'),
    sample('Issue tracker', 'Sentry', 'API key', 'example/12345', 'synthetic-issue-key'),
    sample('Team calendar', 'Calendar', 'Password', 'alex@example.test', 'only-an-example'),
    sample('Website preview', 'Vercel', 'Token', 'prj_example', 'synthetic-preview-only', true),
  ]
}

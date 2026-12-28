export type Status =
  | { operation: 'github-ci', state:
      'queued' | 'in_progress' | 'requested' | 'waiting' | 'pending' | 'success' | 'failure'
      | 'cancelled' | 'skipped' | 'timed_out' | 'action_required' | 'stale' | 'neutral'
      | 'startup_failure' | 'empty' }
  | { operation: 'vercel-deployment', state:
      'QUEUED' | 'INITIALIZING' | 'BUILDING' | 'READY' | 'ERROR' | 'CANCELED' | 'BLOCKED' | 'empty' }
  | { operation: 'sentry-issues', count: number, more: boolean }

/** Read the broker's fixed status, rejecting with "Status unavailable" on failure. */
export function check(path: string): Promise<Status>

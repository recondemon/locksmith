// A grant authorizes one operation on one resource. Callers cannot influence a URL,
// HTTP option or response field. Do not forward provider errors or untrusted labels.
const segment = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/
const parts = new Map([['github-ci', 2], ['vercel-deployment', 1], ['sentry-issues', 2]])
const github = ['queued', 'in_progress', 'requested', 'waiting', 'pending']
const conclusions = ['success', 'failure', 'cancelled', 'skipped', 'timed_out', 'action_required',
  'stale', 'neutral', 'startup_failure']
const vercel = ['QUEUED', 'INITIALIZING', 'BUILDING', 'READY', 'ERROR', 'CANCELED', 'BLOCKED']

export function requireValid(value) {
  if (!value) throw new Error('Check unavailable')
}

export function validateScope(operation, target) {
  requireValid(typeof target === 'string')
  const names = target.split('/')
  requireValid(parts.get(operation) === names.length && names.every(name => segment.test(name)))
  if (operation === 'sentry-issues') requireValid(/^[0-9]+$/.test(names[1]))
  return names
}

// Validate a socket response again at the client boundary.
export function summary(input) {
  const { operation, state } = input
  if (operation === 'github-ci') {
    requireValid([...github, ...conclusions, 'empty'].includes(state))
  } else if (operation === 'vercel-deployment') {
    requireValid([...vercel, 'empty'].includes(state))
  } else {
    requireValid(operation === 'sentry-issues' && Number.isSafeInteger(input.count)
      && input.count >= 0 && input.count <= 100 && typeof input.more === 'boolean')
    return { operation, count: input.count, more: input.more }
  }
  return { operation, state }
}

async function boundedJSON(response) {
  requireValid(response.status === 200 && !response.redirected && response.body)
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    requireValid(size <= 2 * 1024 * 1024)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function status(grant, signal, request = fetch) {
  const { operation, target, token, expiresAt } = grant
  const [first, second] = validateScope(operation, target)
  requireValid(Date.now() < expiresAt && !signal.aborted)
  const headers = { Accept: 'application/json', Authorization: 'Bearer ' + token }
  let url
  if (operation === 'github-ci') {
    headers.Accept = 'application/vnd.github+json'
    headers['X-GitHub-Api-Version'] = '2022-11-28'
    url = 'https://api.github.com/repos/' + first + '/' + second + '/actions/runs?per_page=1'
  } else if (operation === 'vercel-deployment') {
    url = 'https://api.vercel.com/v7/deployments?projectId=' + first + '&limit=1'
  } else {
    url = 'https://sentry.io/api/0/organizations/' + first + '/issues/?project=' + second
      + '&query=is%3Aunresolved&statsPeriod=24h&limit=100'
  }
  const response = await request(url, {
    method: 'GET', headers, redirect: 'error', credentials: 'omit', cache: 'no-store', signal
  })
  const data = await boundedJSON(response)
  requireValid(Date.now() < expiresAt && !signal.aborted)
  if (operation === 'sentry-issues') {
    requireValid(Array.isArray(data) && data.every(row => row.status === 'unresolved'
      && row.project?.id === second))
    // A missing pagination header cannot prove that this is the final page.
    const lastPage = /rel="next";\s*results="false"/.test(response.headers.get('link') || '')
    return summary({ operation, count: data.length, more: !lastPage })
  }
  const rows = operation === 'github-ci' ? data.workflow_runs : data.deployments
  requireValid(Array.isArray(rows) && rows.length <= 1)
  if (rows.length === 0) return { operation, state: 'empty' }
  const [row] = rows
  if (operation === 'github-ci') {
    requireValid(row.repository.full_name.toLowerCase() === target.toLowerCase())
    const state = row.status === 'completed' ? row.conclusion : row.status
    requireValid(row.status === 'completed' ? conclusions.includes(state) : github.includes(state))
    return summary({ operation, state })
  }
  requireValid(row.projectId === first && vercel.includes(row.readyState))
  return summary({ operation, state: row.readyState })
}

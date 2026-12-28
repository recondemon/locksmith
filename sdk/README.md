# Local status SDK

Use these clients from a trusted checkout on macOS or Linux with Node 24.12 or newer. [Start a broker session](../docs/agents.md#start-a-session) and replace the example path with its current socket. Both clients use the same operation, resource, expiration, request limit and local account boundary as the CLI. Keep the checkout's `sdk/` and `agent/` directories together.

## JavaScript and TypeScript

Import the ES module from the repository root. TypeScript resolves `Status` and `check(path: string): Promise<Status>` through the adjacent declaration file.

```js
import { check } from './sdk/index.mjs'

try {
  const result = await check('/tmp/locksmith-AbC123/status.sock')
  if (result.operation === 'sentry-issues') {
    console.log(result.count, result.more ? 'or more' : 'issues')
  } else {
    console.log(result.state)
  }
} catch {
  console.error('Status unavailable')
}
```

## Python

The Python 3 wrapper needs only the standard library. Run from the repository root with a trusted Node executable on your `PATH`. The wrapper invokes the local CLI with a fixed argument list, an empty child environment and a 15-second timeout.

```python
from sdk.locksmith import check, StatusUnavailable

try:
    result = check("/tmp/locksmith-AbC123/status.sock")
    print(result)
except StatusUnavailable:
    print("Status unavailable")
```

Neither function accepts a credential or changes the approved resource. Each call consumes the same broker allowance as a CLI check. An unavailable result means the current state is unknown. Treat Sentry counts with `more` set to true as lower bounds. See the [operation guide](../docs/agents.md#choose-a-check) for result semantics.

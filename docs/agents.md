# Delegate a read-only status check

Use this when a local tool needs the latest build state or a count of issues. The operator picks one check, one resource and an expiration. The agent gets a single tool with no parameters. Its output contains a status or count. No vault password, bearer token, commit message, issue body or deployment URL travels through that interface.

**Keep agents out of vault membership.** A [shared vault](shared-vaults.md) gives even a viewer the underlying credentials. The shared vault owner can select **Grant agent access** on a token or API key. Every member can also copy that credential independently. Removing a member or deleting an entry leaves existing broker sessions running. Stop the broker to end a session early.

## Organization checks

The [Use only workflow](organizations.md#request-a-check-without-seeing-the-token) lets a member send an encrypted request for a supported operation and resource. An owner reviews it in **Inbox**, selects a scoped token from that vault and uses the broker on the owner's trusted machine. The owner pastes the client's JSON output into the review form. The member receives a validated status or count. The app relies on the owner to supply the correct output. No request automatically invokes a provider. Use the CLI or MCP for an approved ongoing session.

## Try it without an account

On macOS or Linux, install the project dependencies with `npm ci` and use Node 24.12 or newer. Run from the repository root.

```sh
npm run demo:agent
```

The demo seals a synthetic grant, starts a temporary local broker, runs a check against a stub response and shuts down. It makes no provider requests. The result on standard output is `{"operation":"github-ci","state":"success"}`. Session events go to standard error.

## Choose a check

| Operation | Example target | What the tool returns |
| --- | --- | --- |
| `github-ci` | `example/demo` | Status or conclusion of the first [workflow run](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-repository) across the repository, including other branches |
| `vercel-deployment` | `prj_example` | State of the first [deployment](https://vercel.com/docs/rest-api/deployments/list-deployments) for a project ID, including previews |
| `sentry-issues` | `example/12345` | Number of [unresolved issues](https://docs.sentry.io/api/events/list-an-organizations-issues/) on the first page for the organization slug and numeric project ID over 24 hours, up to 100 |

An `empty` state means there were no rows. For Sentry, `more: true` means the count is a lower bound. This also applies when pagination information is missing. The broker uses the public provider endpoints on `api.github.com`, `api.vercel.com` and `sentry.io`. Redirects are refused. Vercel uses the token's default team context. Private hosts and alternate regions are unsupported.

## Start a session

1. Choose a dedicated, short-lived provider token with the smallest available read scope. For example, select one GitHub repository and grant Actions read access. Save it in your vault as **Token** or **API key**. Only single-line credentials accepted as bearer tokens work here.
2. From a trusted checkout in a terminal you control, run the broker for the exact operation and target. Replace both example names with yours.

   ```sh
   node agent/broker.mjs github-ci example/demo
   ```

3. Open the matching entry in Locksmith and select **Grant agent access**. Choose the same operation and target. Pick 5, 15, 30 or 60 minutes. Paste the one-time public key **from your own terminal**. Compare the full key, resource and provider host before confirming. **The holder of the corresponding private key can decrypt the full token.** Reject keys supplied by an agent, a website or a message.
4. Select **Download encrypted grant**. At the broker prompt, enter the local path to that file, such as `/home/alex/Downloads/locksmith.grant`. Use the literal full path without quotes or shell abbreviations. Keep the terminal running. The broker accepts one sealed file per session and checks the operation, target and expiration before opening the socket. An unsuccessful enrollment needs a fresh key.
5. Give the client only the printed socket path. Replace the example path below.

   ```sh
   node agent/client.mjs check /tmp/locksmith-AbC123/status.sock
   ```

The first successful connection that requests a check triggers a provider read. Each session allows one request in flight, at least five seconds between starts and at most 60 provider requests. A denied, expired, mismatched or malformed check returns a generic failure. Treat a failure as unknown. Check the target, token permissions, rate limit and session expiration before trying again.

## Connect a local MCP client

Configure the client to launch the stdio adapter with absolute paths. Replace the example socket after every restart. Keep provider credentials out of the client configuration and environment.

```json
{
  "mcpServers": {
    "locksmith": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/path/to/locksmith/agent/client.mjs",
        "mcp",
        "/tmp/locksmith-AbC123/status.sock"
      ]
    }
  }
}
```

The adapter implements the [MCP 2025-06-18 lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle) and a single [tool](https://modelcontextprotocol.io/specification/2025-06-18/server/tools), `locksmith_status`. Call it with `{}`. It accepts no target, headers, URL, command or additional arguments. It cannot list vault entries, approve a grant or change a resource.

## Revoke and monitor

Press **Ctrl+C** in the broker terminal to close the socket and abort pending work. The broker also closes at expiration. This cannot undo a request already sent. Locking the vault, deleting the downloaded file or editing an entry does **not** invalidate an active session. Revoke the token at the provider if there is any doubt about the host or recipient. Discard the sealed download after enrollment.

The broker writes timestamped events to standard error for opening, checks, denials, failures and closure. Events contain the operation and outcome only. They are local diagnostics without client identity or tamper protection. Do not record the terminal input or distribute the grant.

## Trust boundary

The broker temporarily holds the full token in process memory. It uses a fresh libsodium sealed-box key pair for each session and discards the private key after opening the grant. JavaScript cannot guarantee erasure of all token copies. The expiration and operation restrictions are enforced by the trusted broker. They do not reduce the rights of the token itself.

The Unix socket is inside an owner-only directory. Any process running as the same user and able to reach the socket can invoke the approved check. Keep the local account, runtime, checkout, browser and broker trusted. Only give the agent the scoped tool. An agent with unrestricted shell access, process inspection, terminal control or the ability to modify the broker is outside this trust model. Do not expose the socket over the network or use this as a shared service for mutually untrusted users.

See the [local status SDK](../sdk/README.md) for JavaScript, TypeScript and Python examples.

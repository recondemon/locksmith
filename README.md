# Locksmith

[![Checks](https://github.com/recondemon/locksmith/actions/workflows/checks.yml/badge.svg)](https://github.com/recondemon/locksmith/actions/workflows/checks.yml)
[![License](https://img.shields.io/badge/license-Apache%202.0-244fc4)](LICENSE)

A self-hosted password manager with browser-side encryption, one-time secret collection and time-limited access for automation.

Keep a separate vault for each user. Collect a password without granting access to the vault. Let a local agent check a deployment without giving its model an API token.

**Early release · No independent security audit yet.** Start with test data. The project provides source code and a local demo. There is no public signup service.

![Locksmith showing five sample entries, a masked GitHub token and a button to grant agent access](docs/images/vault.png)

## Try it locally

Use Node.js 24.12 or newer, Java 21 and the Firebase CLI. The demo runs on your machine without a Firebase project, Google account or provider credentials.

```sh
git clone https://github.com/recondemon/locksmith.git
cd locksmith
npm install --global firebase-tools@15.7.0
npm ci
npm run demo
```

Open the address printed by Vite. Choose **Continue as Alice**, create a disposable passphrase of at least 16 characters and select **Load sample entries**.

- Choose **Reused passwords** from the type filter to find the two sample logins with the same password.
- Create a **Handoff** and open the link in a private window. Send a made-up value, return to Alice and refresh the inbox to approve it.
- Sign out under **Vault settings** and choose **Continue as Bob**. Bob starts with an empty vault.

Anyone with access to the demo can choose either test profile. Keep it on localhost. **Ctrl+C** stops the demo and discards the emulated database. The first start downloads emulator files.

## Run an agent check

On macOS or Linux, run `npm run demo:agent` after installation. It starts a temporary broker, opens a synthetic encrypted grant and returns a simulated GitHub result without calling a provider.

```json
{"operation":"github-ci","state":"success"}
```

For a real session the owner selects a saved token, one operation, one resource and a 5–60 minute lifetime. The trusted local broker decrypts that token. The agent can call one parameterless MCP tool, `locksmith_status`, or use the CLI or SDK. It receives only a status or count. Supported checks cover GitHub Actions, Vercel deployments and unresolved Sentry issues.

**Trust the broker host.** The holder of the broker private key can read the full token. Verify the public key in your own terminal. Keep the agent restricted to the scoped tool. An agent with unrestricted host access is outside this model. Stop the broker to end access early. [Agent setup and limits](docs/agents.md)

## Deploy your own instance

Use a dedicated Firebase project with Hosting, Google sign-in and Cloud Firestore. A web build alone cannot run the service. By default, every verified Google account can create its own vault on the deployment. [Restrict enrollment](docs/administration.md#restrict-enrollment) before publishing a private instance.

Read the [self-hosting guide](docs/self-hosting.md) for configuration, deployment and validation. The repository has no production deployment workflow.

## Documentation

| Task | Guide |
| --- | --- |
| Generate, store, edit and retrieve secrets | [Using Locksmith](docs/user-guide.md) |
| Import files, verify a backup or rotate credentials | [Backup and recovery](docs/recovery.md) |
| Run locally or deploy to Firebase | [Self-hosting](docs/self-hosting.md) |
| Restrict access, monitor usage or roll back a release | [Administration](docs/administration.md) |
| Delegate approved checks through the CLI or MCP | [Agent access](docs/agents.md) |
| Call the broker from JavaScript, TypeScript or Python | [SDK](sdk/README.md) |
| Understand encryption and trust boundaries | [Architecture](docs/architecture.md) |
| Report a security concern privately | [Security policy](SECURITY.md) |
| Develop and test changes | [Contributing](CONTRIBUTING.md) |

## Scope

This release supports personal vaults, encrypted backups, one-time handoffs and scoped read-only checks. Shared organization vaults, automatic browser filling and hosted account enrollment are outside this release. See the [changelog](CHANGELOG.md).

Licensed under [Apache 2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).

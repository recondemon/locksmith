# Locksmith

[![Checks](https://github.com/recondemon/locksmith/actions/workflows/checks.yml/badge.svg)](https://github.com/recondemon/locksmith/actions/workflows/checks.yml)
[![License](https://img.shields.io/badge/license-Apache%202.0-244fc4)](LICENSE)

A self-hosted password manager for individuals and small teams. Your browser encrypts your entries before saving them to Firestore.

Switch between Personal and organization workspaces. Assign access to individual work vaults, keep credentials with the team when an owner leaves and collect a password through a one-time link. A local agent can check a deployment without receiving an API token.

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
- Try [shared vaults](docs/shared-vaults.md) with **Continue as Bob** in a separate private window. Bob starts with an empty vault. Use his member code to add him as a viewer to a new shared vault owned by Alice.

Anyone with access to the demo can choose either test profile. Keep it on localhost. **Ctrl+C** stops the demo and discards the emulated database. The first start downloads emulator files.

## Separate work and personal credentials

Open **Personal → New organization**. Create a vault for Engineering, Finance or an individual employee. Ask a teammate to send their member code, verify it together and assign access under **Members**. All owners can read every work vault. Other members get only the access you select for each vault. Add a second owner and verify a separate work backup before relying on the workspace.

![An organization workspace with a separate Engineering vault](docs/images/organization.png)

The [organization guide](docs/organizations.md) covers the two-account demo, offboarding, restricted status checks, activity records and independent recovery.

## Try the browser extension

Keep the demo running at `http://127.0.0.1:5173`. Use a second terminal in this folder to open a temporary Chromium profile with the extension and a practice sign-in page.

```sh
npx playwright-core install chromium --no-shell
npm run demo:extension
```

Unlock the demo vault and choose **Vault settings → Enable browser extension**. On the practice tab, choose **Extensions → Locksmith Local Demo → Add login**. Enter a made-up username, generate a password and save it. Choose **Fill** to try it.

The popup starts in Personal. Choose a work vault to switch lists. The extension matches passwords to the exact HTTPS origin and fills only when you choose a login. Save and update passwords directly in the popup. [Installation, supported forms and trust boundaries](docs/browser-extension.md)

## Choose the right access

| Goal | Use |
| --- | --- |
| Let someone submit a secret without opening your vault | [One-time handoff](docs/user-guide.md#receive-a-secret-from-someone-else) |
| Keep credentials under organization ownership | [Work vault](docs/organizations.md) with an assigned role |
| Let a member send a secret or request a status without read access | [Deposit only or Use only](docs/organizations.md#assign-the-least-access-needed) |
| Share values under one person's ownership | [Shared vault](docs/shared-vaults.md) with Viewer or Editor access |
| Let an engineer or agent check a service without receiving its token | [Time-limited broker session](docs/agents.md) |

**Every shared vault member can reveal and export all its entries.** Give membership only to people who need the values. Removing access cannot erase copies. Rotate affected credentials at their providers.

## Run an agent check

On macOS or Linux, run `npm run demo:agent` after installation. It starts a temporary broker, opens a synthetic encrypted grant and returns a simulated GitHub result without calling a provider.

```json
{"operation":"github-ci","state":"success"}
```

For a real session the owner selects a saved token, one operation, one resource and a 5–60 minute lifetime. The trusted local broker decrypts that token. The agent can call one parameterless MCP tool, `locksmith_status`, or use the CLI or SDK. It receives only a status or count. Supported checks cover GitHub Actions, Vercel deployments and unresolved Sentry issues.

**Trust the broker host.** The holder of the broker private key can read the full token. Verify the public key in your own terminal. Keep the agent restricted to the scoped tool. An agent with unrestricted host access is outside this model. Stop the broker to end access early. [Agent setup and limits](docs/agents.md)

## Deploy your own instance

Use a dedicated Firebase project with Hosting, Google sign-in and Cloud Firestore. A web build alone cannot run the service. By default, every verified Google account can create its own vault on the deployment. [Restrict enrollment](docs/administration.md#restrict-enrollment) before publishing a private instance.

Read the [self-hosting guide](docs/self-hosting.md) for configuration, deployment and validation. Existing operators should [upgrade the rules before the app](docs/self-hosting.md#upgrade-to-04). The repository has no production deployment workflow.

## Documentation

| Task | Guide |
| --- | --- |
| Generate, store, edit and retrieve secrets | [Using Locksmith](docs/user-guide.md) |
| Separate personal and company credentials | [Organizations](docs/organizations.md) |
| Save, update and fill a login in Chrome | [Browser extension](docs/browser-extension.md) |
| Create a team vault, grant access or remove a member | [Shared vaults](docs/shared-vaults.md) |
| Import files, verify a backup or rotate credentials | [Backup and recovery](docs/recovery.md) |
| Run locally or deploy to Firebase | [Self-hosting](docs/self-hosting.md) |
| Restrict access, monitor usage or roll back a release | [Administration](docs/administration.md) |
| Delegate approved checks through the CLI or MCP | [Agent access](docs/agents.md) |
| Call the broker from JavaScript, TypeScript or Python | [SDK](sdk/README.md) |
| Understand encryption and trust boundaries | [Architecture](docs/architecture.md) |
| Report a security concern privately | [Security policy](SECURITY.md) |
| Develop and test changes | [Contributing](CONTRIBUTING.md) |

## Scope

Organizations support up to 20 members and five work vaults. Each work or shared vault holds up to 200 entries and 500,000 bytes of serialized plaintext. The desktop extension is an unpacked preview. Managed hosting and automatic form submission are outside this release. See the [changelog](CHANGELOG.md).

Licensed under [Apache 2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).

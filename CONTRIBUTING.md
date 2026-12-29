# Contributing

For security concerns use [private reporting](SECURITY.md). Keep example data synthetic in code, commits, issues, screenshots and test output.

## Development

Use Node.js 24.12 or newer, Java 21, Firebase CLI 15.7.0 and Chrome. Python 3 enables the Python client test. Use macOS or Linux for the Unix socket tests.

```sh
npm ci
npm run demo
```

After stopping the demo, run the same checks as CI.

```sh
npm test
npm run demo:agent
npm run prepare:hosting -- locksmith-ci-check
node scripts/check-build.mjs
npm run test:rules
npm run test:browser
npx playwright-core install chromium --no-shell
npm run test:extension
```

The hosting check builds for a placeholder project and never deploys. The emulators use a demo project. The browser suite creates separate accounts, tests a phone-sized viewport, checks stale edits, exercises a write-only handoff, verifies an encrypted grant and restores an export. It also checks shared membership, concurrent edits, personal copies, role changes, encrypted shared backups, removal and vault deletion. Use `VAULT_SCREENSHOTS=test-results` with an empty output folder to capture synthetic examples.

Organization tests cover member verification, role transitions, scoped requests, independent recovery, access removal and a co-owner replacing the founder. Access changes need both Firestore rules coverage and a browser check for stale or cross-workspace data.

The extension suite uses the installed Chrome for synthetic form tests and a separate Playwright Chromium with a disposable profile to exercise the actual toolbar popup. Extension debugging is enabled only in the isolated test browser. Keep browser tests on synthetic sites and emulators. To try the popup interactively, follow the [practice walkthrough](docs/browser-extension.md#try-the-practice-site).

## Pull requests

- Keep changes focused. Describe the user-facing behavior, compatibility and tests.
- Add or update tests for storage rules, file formats and permission changes. Preserve a working recovery path for existing backups.
- Keep agent operations narrow. Document the resource, provider scope, limits, failure behavior and exact fields returned by a new connector.
- Keep private settings and production identities outside the repository. Never test with a live token, vault or handoff link.
- Include any required third-party notices for new dependencies or assets. Update the user guide and changelog for visible changes.

See [architecture](docs/architecture.md) for the data model and [self-hosting](docs/self-hosting.md) for installation.

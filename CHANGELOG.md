# Changelog

## 0.2.0 · Shared vaults preview

- Create [shared vaults](docs/shared-vaults.md) with a single owner, editors and viewers. Verify a teammate's account ID and public key before granting access.
- Search, copy personal entries, import and export encrypted backups for individual shared vaults. Personal backups stay separate.
- Check revisions before writing and use a fresh encryption key for each shared save. Removing a member excludes them from later revisions. Rotate credentials they previously had access to.
- Try the full sharing workflow locally with Alice and Bob. Existing agent operations are unchanged.

[Upgrade from 0.1](docs/self-hosting.md#upgrade-from-01) by preserving your enrollment policy and deploying the new Firestore rules before the app. Personal records require no migration. Self-hosting and local evaluation only. Independent security review is pending.

## 0.1.0 · Self-hosted preview

- Personal vaults for separate verified Google accounts and an isolated local demo with two sample profiles.
- Password generation, reuse review, favorites, search, masking, copy and inactivity lock.
- Encrypted storage for logins, API keys, tokens, private keys, secure notes and other text.
- One-time encrypted handoffs with owner review and revocation.
- Selective text import, encrypted backups, authenticated snapshot verification and a reader for older exports.
- A macOS and Linux broker for bounded read-only GitHub Actions, Vercel and Sentry checks through the CLI, MCP, JavaScript, TypeScript or Python.

This preview is for self-hosting and evaluation. Independent security review remains outstanding. It includes no managed hosting, shared team vaults or browser extension.

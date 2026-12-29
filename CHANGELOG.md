# Changelog

## 0.4.0 · Organization workspaces preview

- Switch between Personal and organization workspaces. Create up to five independently encrypted work vaults, assign access and appoint co-owners who can offboard the founder.
- Use separate Viewer, Editor, Use only and Deposit only permissions per vault. Owners review encrypted submissions and return limited results from owner-operated broker checks.
- Select the workspace and vault in the browser extension. Confirm the audience before saving a work login. Personal and work matches stay separate.
- Review recent activity and recover a work vault with its own export and recovery passphrase. Personal and shared exports remain compatible.

[Upgrade the Firestore rules, app and extension together](docs/self-hosting.md#upgrade-to-04). Existing entries remain where they are. See the [organization guide](docs/organizations.md). Use synthetic data while independent security review is pending.

## 0.3.0 · Browser extension preview

- Save, generate, update and fill personal passwords from an optional desktop Chrome or Chromium popup. Each fill requires a choice and an exact HTTPS site match.
- Enable access in **Vault settings** for one unlock. The web app keeps the keys and rechecks the selected entry before releasing its password. The popup has no background worker or persistent vault copy.
- Practice with the extension preloaded in a temporary browser profile and a synthetic sign-in form. The extension does not monitor submissions or submit forms.

[Install or try the extension](docs/browser-extension.md). Upgrade the web app from 0.2 without changing data or Firestore rules. Continue using synthetic data pending independent security review.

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

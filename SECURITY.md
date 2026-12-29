# Security policy

Locksmith is an early self-hosted release. It has not had an independent security audit. Evaluate it with synthetic data before deciding whether it fits your environment.

## Report privately

Use [GitHub private reporting](https://github.com/recondemon/locksmith/security/advisories/new). Include the version, affected component, expected and observed behavior, impact and a minimal example using synthetic data. Omit real credentials, browser sessions, links, vault records, screenshots of private data and backups. Keep sensitive reports out of public issues and pull requests.

The current release line receives fixes. Review [release notes](https://github.com/recondemon/locksmith/releases) and upgrade to the latest patch before deploying.

## Operator responsibilities

- Use a dedicated deployment and protect access to the Firebase project, source, build host and Google accounts. Require strong account authentication through your provider.
- Decide who can create vaults. The default policy permits every verified Google account. Use [restricted enrollment](docs/administration.md#restrict-enrollment) where appropriate.
- Store an encrypted export and its passphrase separately. Check recovery before making major changes. The operator cannot reset the vault passphrase.
- Verify each [member code](docs/shared-vaults.md) independently. Every member can read and export all shared entries. Trust editors with the whole vault. After removing a member, rotate affected credentials and stop any relevant broker sessions.
- Review the [extension build and host permissions](docs/browser-extension.md#permissions-and-trust) before installation. Limit use to a dedicated profile and trust the entire vault origin. Check the destination before filling. Site scripts can read filled fields.
- Verify [organization owners](docs/organizations.md) independently. Owners can read all work vaults. Assign a second owner, protect independent work recovery material and test offboarding with synthetic data. Use a separate deployment when operators differ.
- Give automation only the approved status interface. The broker must be trusted with the underlying token. Never accept an agent-supplied public key. Restrict and expire the token at the provider.
- Keep source files, exports and handoff links out of public reports. A leak of a service credential requires revocation or rotation at the service. Changing the vault passphrase alone cannot invalidate an exposed credential.

See [architecture and limits](docs/architecture.md), [backup and recovery](docs/recovery.md) and [agent trust boundaries](docs/agents.md#trust-boundary).

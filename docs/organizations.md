# Separate personal and work credentials

Choose a destination based on **who should keep the credential when a person leaves**. A personal vault belongs to one account. An organization has an independent ID and one or more owners. Work entries stay with the organization when the original creator leaves. No existing records move automatically.

![An organization workspace with an Engineering vault and its own members, inbox, results and activity controls](images/organization.png)

## Choose a destination

| Example | Where to save it | Who can read it |
| --- | --- | --- |
| Personal email | Personal → All secrets | The account holder |
| An employee's assigned work login | A separate work vault assigned to that employee | Organization owners and that employee |
| Build service credentials | Engineering work vault | Owners and assigned readers or editors |
| A credential submitted by a contractor | Engineering with Deposit only | Owners review it first. Vault readers see accepted entries |
| A status check requested by a developer | Engineering with Use only | Owners run the check and share a limited result |

Every organization owner can read **all** work vaults, including an individually assigned work vault. Create a separate organization or deployment for a group that must exclude those owners. Members can see the directory and the names of people and vaults. Avoid confidential information in these labels.

Organization membership gives no access to personal entries. A deployment administrator can control the web app and its delivery. Keep personal credentials outside a company-operated deployment if you cannot trust its operators with the unlocked page. Separate deployments use separate projects, accounts and extension builds. See [deployment boundaries](administration.md#deployment-boundaries).

## Create an organization

Try this with the [local demo](../README.md#try-it-locally), using Alice in a regular window and Bob in a private window. Both accounts must have their own personal vault on the same deployment. Use made-up data pending independent security review.

1. As Alice, open **Personal** in the top bar, choose **New organization**, enter a name and choose **Create organization**. You are the first owner.
2. Choose **New vault**, enter a name such as Engineering and select **Create work vault**. Only owners have access initially.
3. Choose **Add secret**. Check the organization and the vault, then choose **Save work secret**. Personal searches, imports and exports remain separate.
4. As Bob, open **Personal → My member code**. Share that code privately with Alice. Never share a passphrase.
5. As Alice, choose **Members → Add member**. Paste the code. Compare the account ID and full public key directly with Bob through another trusted channel. Choose a permission for each vault, confirm the comparison and choose **Grant access**.
6. As Bob, reopen the workspace picker. Verify the organization ID with Alice before selecting it. Compare its members and owners. Names and email labels alone cannot verify a workspace.
7. Return to **Personal** from the top bar at any time. The personal **Shared** tab continues to hold the separate, individually owned [shared vaults](shared-vaults.md).

You can have up to **20 members** including owners, and **five vaults** per organization. Each work vault holds up to 200 entries and 500,000 bytes of serialized plaintext. Each save replaces one encrypted snapshot. Review recent changes before retrying a conflicting edit.

## Assign the least access needed

Owners choose one permission per person per vault. Assignment defaults to **No access**. Organization owner is a separate, organization-wide setting.

| Permission | See and copy values | Change entries | Other capabilities |
| --- | --- | --- | --- |
| Organization owner | All vaults | All vaults | Manage members, review submissions, issue grants, back up, recover and view activity |
| Editor | Assigned vault | Add, edit and delete | Save and fill work logins |
| Viewer | Assigned vault | None | Fill work logins |
| Use only | None | None | Request an approved status check and see its result |
| Deposit only | None | None | Submit an encrypted secret for review |
| No access | None | None | Directory only |

Anyone who can read an entry can keep a copy. Use a separate vault when the audience differs. Grant read access only to people who may know the actual password. Web autofill exposes values to the receiving page and its scripts.

## Save and fill in the extension

Enable the [browser extension](browser-extension.md) after unlocking the vault. The popup starts in Personal even when the web app is displaying a work vault. Use **Workspace and vault** to choose the destination before choosing **Add login**, **Update** or **Fill**. Verify the site, organization and vault. Saving a work login requires acknowledging who can read it.

| Choose a destination | Confirm the readers |
| --- | --- |
| ![A single organization's login list](images/extension-work-logins.png) | ![Work save confirmation with the organization and vault](images/extension-work-save.png) |

Only exact HTTPS site matches in the chosen vault appear. The popup omits restricted roles. A membership change can invalidate an open popup. Reopen it and confirm the destination again.

## Submit a credential without read access

Choose the assigned vault and select **Submit secret → Send deposit** after filling the form. The owners present at submission receive an encrypted packet. The sender cannot read the inbox or view saved entries through this role. An owner opens **Inbox → Review**, verifies the sender and destination, reviews the fields and selects **Accept deposit** or **Dismiss request**. Acceptance saves the entry and removes the pending request together. A new owner may need the sender to resubmit a pending packet.

## Request a check without seeing the token

1. A member with **Use only** opens the assigned vault, chooses **Request check**, selects GitHub Actions, Vercel or Sentry, enters the exact resource and chooses **Send request**. Keep the request ID for matching results.
2. An owner opens **Inbox → Review** and verifies the requester, operation and resource. The request is a proposal. Dismiss anything unexpected.
3. The owner runs the [broker on a trusted machine](agents.md#start-a-session). Under **Prepare a broker grant**, select a dedicated token or API key from this vault. The operation and resource come from the request. Confirm them and use the public key from the owner's own broker terminal.
4. The owner runs the local status client and pastes only its JSON output into **Broker result**. **Share result** returns an allowed state or count for that operation. The member can open **Results** and refresh.

Checks are owner-mediated. The app validates the result shape. The owner is responsible for matching the output to the requested resource. Results have no signed provider attestation. Never send the token, grant file, broker private key or vault passphrase to a requester. Automation can use the existing scoped [CLI, MCP or SDK](agents.md) on a trusted host. A workspace role alone never starts a broker.

## Protect continuity and remove access

1. Invite a second trusted person as **Organization owner** and verify they can open every work vault. Arrange separate [work backups](#recover-work-entries). The sole owner's lost passphrase can otherwise leave the organization inaccessible.
2. A different owner opens **Members**, verifies the departing person's UID and chooses **Remove access → Confirm removal**. Owners can demote one another or remove the original creator. Nobody can remove themselves or the last owner.
3. The app changes the directory and rotates the keys for affected vaults in a transaction. The removed account loses future reads. Previously opened tabs and old copies can retain data. Stop broker sessions and rotate affected provider credentials. Revoke access at the provider and update dependent jobs.
4. Review **Activity** and verify remaining access. Removing a member from one organization leaves their personal account and other organizations intact. See [offboarding](administration.md#offboard-a-member) for deployment-level changes.

## Recover work entries

For each populated vault, an owner selects **Work backup** and sets a separate recovery passphrase. Store the resulting `.locksmith-work` file and the recovery passphrase separately with authorized recovery contacts. Anyone with both can open that snapshot.

Verify the file through **Work backup → Restore work backup → Preview entries**. Close the preview to check without writing. To recover, create or choose the destination organization and vault, verify its audience and restore selected entries. Matching entries are skipped. A replacement organization needs new membership assignments. These backups exclude personal keys, membership, history, requests and grants. Personal exports omit organization entries.

## Read activity

Owners see up to 100 recent events with the action, actor UID, target and server time. Directory and vault revisions require a linked event. Other events describe client actions such as a backup request or a request to release a login for filling. They cannot establish that a file was saved or that a site signed in. Viewing or copying a value is outside this history. See [storage and trust boundaries](architecture.md#organization-storage).

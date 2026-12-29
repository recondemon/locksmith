# Share a vault with a small team

**Shared** under Personal has one fixed owner. Choose an [organization workspace](organizations.md) if you need owner succession, restricted roles, work backups or a work destination in the browser extension.

Give membership only to people who should know **every secret** in this vault, including future additions. Even a viewer can reveal, copy and export values. Use a different vault for each group of readers.

| What the person needs | What to give them |
| --- | --- |
| Submit a new credential privately | A [one-time handoff](user-guide.md#receive-a-secret-from-someone-else) |
| Check a build, deployment or issue count without seeing the token | A [scoped broker operation](agents.md) |
| Read and export all entries in one vault | Viewer |
| Also add, import, change and delete entries for everyone | Editor |
| Also manage membership and delete the vault | Owner, the person who created the vault |

![Shared vault with a masked staging token, two members and the owner's controls](images/shared.png)

## Try sharing with two profiles

Use [the local demo](../README.md#try-it-locally) with made-up values. Open the same localhost address in a regular window as Alice and a separate private window as Bob. Create a personal vault in each with a different disposable passphrase. On a self-hosted instance, each person uses their own verified account on the same deployment.

1. As Alice, select **Shared → New vault**, enter a name and choose **Create shared vault**. The vault starts empty with Alice as its only member.
2. As Bob, open **Shared → My member code**. Send the code to Alice privately. It contains a project ID, account ID, public key and display label. It contains no passphrase or private key.
3. As Alice, open **Members → Add member** in the new vault and paste the code. Compare the displayed account ID and full public key with Bob through a separate trusted channel, such as a call. Anyone can supply a display label. Stop if either value differs.
4. Keep **Viewer** selected, confirm the comparison and choose **Grant access**. Bob gets access to the entire current vault immediately.
5. As Bob, close the code dialog, select **Refresh shared vaults** and open the vault. Check the vault ID and the owner's account ID under **Members** with Alice before relying on its contents.
6. As Alice, choose **Add secret**, enter a test credential and select **Save shared secret**. Refresh as Bob and try revealing the value. To allow Bob to edit entries, Alice opens **Members**, selects Bob, chooses **Editor** and selects **Save role**.

Member codes identify one account and key on one deployment. A member can reuse a code across several vaults. Verify it for each invitation. There is no directory or email invitation service.

## Work with entries

- **Copy personal entry** opens a draft. Check the value, account and notes before saving. The personal original and the shared copy change independently.
- **Vault actions → Import shared entries** lets owners and editors preview and select entries. The main **Import** button targets the personal vault.
- Use **Search shared secrets** within a vault. **All secrets** and **Favorites** show personal entries only.
- **Vault actions** shows the vault ID and revision. The owner can rename or delete the vault there. Deleting a vault requires typing its exact name. There is no undo.

Each vault holds up to **20 members including the owner**, **200 entries** and **500,000 bytes** in the complete encoded plaintext, including labels and notes. Every save rewrites the vault as a single revision. Avoid concurrent bulk edits. The app checks the revision before saving and refreshes on focus and about once a minute while a vault is open and visible. Use the refresh button to check sooner. Review changes before retrying an edit. An access change can close an unsaved form.

## Remove access

The owner opens **Members**, selects a person and chooses **Remove access → Confirm removal**. The new revision uses a fresh key for the remaining members. Firestore denies further reads to the removed account. A previously opened tab may still show old data until refreshed or locked.

Assume the former member kept a copy of every credential they could read. Revoke or rotate those credentials at their providers, stop affected broker sessions and update all saved copies. The same precautions apply after deleting a vault. Switching someone to Viewer leaves their read access intact.

## Back up and recover

In each nonempty shared vault choose **Vault actions → Download encrypted backup**. This file contains the entries and uses your personal vault's recovery material. Keep it and its passphrase private. Distributing a backup and passphrase can expose your personal key. Use member codes to share access.

The backup excludes roles, membership and the vault name. To recover, create a new shared vault, select **Vault actions → Import shared entries**, preview the encrypted backup and restore the intended entries. Verify them before inviting anyone. Personal backups exclude shared vaults.

A normal passphrase change keeps the same member key. A newly created personal vault has a different key, even when the email is the same. Ask the owner to remove the old member and verify a fresh code. There is no owner transfer. Plan a replacement vault while the owner is still available.

See [backup and recovery](recovery.md), [administration](administration.md) and [how shared storage works](architecture.md#shared-storage).

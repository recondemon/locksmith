# Backup and recovery

**Keep two things separately** — an encrypted export and a recovery copy of the passphrase in effect when you exported it. Each export is a snapshot of saved entries. Pending handoffs, active grants and account access are outside the backup.

## Export and verify

1. Unlock the vault, refresh it and save any handoffs you want to keep.
2. Choose **Vault settings → Download encrypted backup**. This exports personal entries only. Confirm the dated `.locksmith` file arrived. Keep an independent copy in protected storage.
3. Choose **Import → Encrypted backup (.locksmith, .ttvault)**. Select the file, enter the passphrase used at export and choose **Preview entries**.
4. Check the expected names and environments. Existing matches appear as **Already present**. Close the preview to finish verification without writing anything.

The preview verifies the encrypted records and the complete ordered list in a native backup. It cannot establish whether the credentials still work at their providers. Keep the previous verified copy until its replacement passes this check.

## Organization vaults

Work vaults use a distinct `.locksmith-work` format. An owner sets a separate recovery passphrase for each encrypted export. Personal recovery does not include these entries. To restore, choose the destination work vault, verify its members and use **Work backup → Restore work backup**. See the [organization recovery procedure](organizations.md#recover-work-entries). Review the separate file and passphrase with another owner before a planned departure.

## Shared vaults

Every member, including a viewer, can export a populated [shared vault](shared-vaults.md). Repeat these steps for each vault you need to recover.

1. Open the shared vault and select **Vault actions → Download encrypted backup**. Keep the dated `Locksmith-shared-YYYY-MM-DD.locksmith` file private. It holds this vault's entries and your wrapped personal vault key. Never distribute your backup and passphrase to teammates.
2. Preview the file as described above using **your own passphrase** from the time of export. Close the preview without importing.
3. To restore for a team, open the intended shared vault as its owner or an editor. Check **Members** first. Choose **Vault actions → Import shared entries**, select the encrypted backup format, preview the file and import the selected entries. Everyone in that vault can read them. The main **Import** button restores to your personal vault instead.

The destination's membership and permissions stay in effect. A backup cannot recreate ownership, roles or access. A shared vault holds at most 200 entries and 500,000 bytes of serialized data including the vault name and member labels. Split larger collections across vaults.

## Restore or move to a new deployment

Sign in to the trusted destination and unlock or create its vault. Repeat the preview steps above. Select the missing entries and choose **Import selected**. Locksmith encrypts them under the destination vault's key. The destination keeps its own passphrase.

- A match uses service, environment, name and account, ignoring case and surrounding spaces. Existing matches and repeated rows are skipped even if their values differ. Review an existing entry with **Edit** if it needs updating.
- The file limit is 50 MB. Each personal vault save accepts up to 200 entries and 8 MB of encoded records. For larger restores, reopen the file and select the next batch. Reduce the selection if the save exceeds the limit.
- Confirm the restored entries on a second trusted device and export a fresh backup. Keep the source until you have checked the result.

### Older `.ttvault` files

Use the same encrypted backup option with the original export passphrase. The reader supports regular entries and sealed imports from version 1. Older files lack a whole-file integrity check. Compare the preview against a known inventory to catch missing records. Verify the origin of sealed imports separately. After the move, create and test a new `.locksmith` backup. Renaming the old file does not convert it.

## Rotate credentials

**Vault passphrase.** Choose **Vault settings → Change passphrase**, supply the current passphrase, then enter and confirm the new one. This protects the same vault key with the new passphrase. Older exports still require their original passphrases. Test the new passphrase on another device and create a new backup.

**Service password or token.** Change it with the provider. Update the entry with **Edit → Save secret**, update any dependent tools and verify access. Revoke the old credential at the provider when the transition is complete. Stop any active [broker sessions](agents.md#revoke-and-monitor) separately. Editing an entry or locking the vault leaves existing grants active.

## If you lose access

If you have a verified export and its passphrase, restore it into a trusted vault you can open. If you lose the personal vault passphrase and have no usable backup, Locksmith cannot recover your private entries. Use each provider's account recovery or credential replacement process.

After creating a replacement personal vault, open **Shared → My member code**. Ask each owner to remove the old membership and verify your new account ID and public key through another channel before adding you back. A routine passphrase change preserves your member key.

If a shared vault owner loses access permanently, a remaining member can export the entries and [rebuild the vault](administration.md#offboard-a-member). Rotate exposed credentials and review active grants. Keep passphrases, backup files and handoff links out of support requests.

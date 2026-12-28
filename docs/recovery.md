# Backup and recovery

**Keep two things separately** — an encrypted export and a recovery copy of the passphrase in effect when you exported it. Each export is a snapshot of saved entries. Pending handoffs, active grants and account access are outside the backup.

## Export and verify

1. Unlock the vault, refresh it and save any handoffs you want to keep.
2. Choose **Vault settings → Download encrypted backup**. Confirm the dated `.locksmith` file arrived. Keep an independent copy in protected storage.
3. Choose **Import → Encrypted backup (.locksmith, .ttvault)**. Select the file, enter the passphrase used at export and choose **Preview entries**.
4. Check the expected names and environments. Existing matches appear as **Already present**. Close the preview to finish verification without writing anything.

The preview verifies the encrypted records and the complete ordered list in a native backup. It cannot establish whether the credentials still work at their providers. Keep the previous verified copy until its replacement passes this check.

## Restore or move to a new deployment

Sign in to the trusted destination and unlock or create its vault. Repeat the preview steps above. Select the missing entries and choose **Import selected**. Locksmith encrypts them under the destination vault's key. The destination keeps its own passphrase.

- A match uses service, environment, name and account, ignoring case and surrounding spaces. Existing matches and repeated rows are skipped even if their values differ. Review an existing entry with **Edit** if it needs updating.
- The file limit is 50 MB. Each save accepts up to 200 entries and 8 MB of encoded records. For larger restores, reopen the file and select the next batch. Reduce the selection if the save exceeds the limit.
- Confirm the restored entries on a second trusted device and export a fresh backup. Keep the source until you have checked the result.

### Older `.ttvault` files

Use the same encrypted backup option with the original export passphrase. The reader supports regular entries and sealed imports from version 1. Older files lack a whole-file integrity check. Compare the preview against a known inventory to catch missing records. Verify the origin of sealed imports separately. After the move, create and test a new `.locksmith` backup. Renaming the old file does not convert it.

## Rotate credentials

**Vault passphrase.** Choose **Vault settings → Change passphrase**, supply the current passphrase, then enter and confirm the new one. This protects the same vault key with the new passphrase. Older exports still require their original passphrases. Test the new passphrase on another device and create a new backup.

**Service password or token.** Change it with the provider. Update the entry with **Edit → Save secret**, update any dependent tools and verify access. Revoke the old credential at the provider when the transition is complete. Stop any active [broker sessions](agents.md#revoke-and-monitor) separately. Editing an entry or locking the vault leaves existing grants active.

## If you lose access

If you have a verified export and its passphrase, restore it into a trusted vault you can open. If you lose the vault passphrase and have no usable backup, Locksmith cannot recover the encrypted values. Use each provider's account recovery or credential replacement process. Keep passphrases, backup files and handoff links out of support requests.

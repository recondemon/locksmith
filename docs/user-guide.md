# Using Locksmith

Use the HTTPS address you trust for your vault. Each Google account has a separate vault on each deployment. If the page says **Local demo**, use only made-up data.

## Create or open a vault

1. Choose **Continue with Google** and check the email address on the next screen.
2. For your first visit, enter and confirm a unique passphrase of at least 16 characters. Choose **Create vault**. Keep a recovery copy of the passphrase separately from your backups. Recovering your Google account cannot reset this passphrase.
3. On another device, visit the same address, sign in with the same account and choose **Unlock vault**. If you unexpectedly see **Create your vault**, verify the address and account before continuing.

## Choose a workspace

Open the **Personal** button in the top bar to create or select an [organization](organizations.md). Use Personal for individual secrets, one-time handoffs and individually owned shared vaults. Choose a work vault for credentials that should stay with an organization. Check the organization ID and assigned readers before saving. All owners can see every work entry. The app never moves entries based on your email address.

## Save and retrieve a secret

1. Choose **Add secret**. Enter a recognizable name, service and environment. For example, use `Billing dashboard`, `Example Cloud` and `Production`. Add an account if you manage more than one login.
2. Choose the type and enter the value. **Generate** creates a password in the form. Set that password at the service as well. Keep sensitive text in **Secret value** because **Notes** are visible when you open the entry.
3. Choose **Save secret**. Use **Search secrets** to find the name, service, account, environment or type. Select the star to include the entry in **Favorites**.
4. Use the eye icon to reveal the value or **Copy value** to use the clipboard. The detail view masks the value after 20 seconds or when the tab is hidden. Clear the clipboard yourself when finished.

Labels are limited to 256 characters each, notes to 4,096 characters and the encoded entry to 500 KB.

Choose **Reused passwords** under the type filter to see entries that share a password with another sign-in. This local check compares exact values on entries marked **Password**. It makes no requests to external services.

Choose **Refresh** for updates from another device. If a save conflicts with another edit, refresh and review the latest version before editing again. **Delete permanently** removes the saved entry. It leaves the provider credential and earlier backups intact.

Select **Lock vault** when you step away. The vault also locks after five minutes of inactivity. To end your sign-in session, choose **Vault settings → Sign out**.

## Fill a login in Chrome

Use the [browser extension](browser-extension.md) with **Type** set to **Password**, the username in **Account** and an exact HTTPS origin such as `https://login.example.org` in **Service**. Keep the site name in **Name or variable**. After each unlock, choose **Vault settings → Enable browser extension** and keep the tab open.

On the sign-in page open the extension. Select Personal or the intended work vault, verify the displayed site and choose **Fill** beside the account. Review the fields before signing in. Use **Add login** or **Update** to save a password directly through the popup. These actions change your vault only.

## Share selected entries

Choose **Shared → New vault** and **Copy personal entry** to review a separate copy before sharing it. Each member can read and export everything in the shared vault. The personal original stays separate. Follow the [shared vault guide](shared-vaults.md) to verify member codes, assign roles and back up the shared entries.

To let someone run a supported status check without access to the value, use a [broker session](agents.md) instead.

## Receive a secret from someone else

1. Choose **Handoffs → Create link → Copy link** before closing the dialog. Send it privately to one person. Anyone with the link can submit once within 24 hours. The link gives no access to your entries.
2. The sender opens the link, checks the address, fills in the form and chooses **Encrypt and send**. **Secret delivered** means the submission awaits your review.
3. Refresh **Handoffs** and choose **Review**. Confirm the sender and intended account through a separate channel. Choose **Save to vault**. If the identifying fields match, **Replace existing secret** overwrites the existing value and notes.

Use **Revoke link** to close an unused link or **Discard submission** to remove a pending item. If delivery was uncertain, check the inbox before creating a replacement link.

## Import text files

Choose **Import**, select the format and file, then enter the service and environment.

| Format | Result |
| --- | --- |
| Environment file | One entry per assignment, up to 200. Quote literal `#` characters. Variable references stay literal. Duplicate names and ambiguous assignments stop the preview. |
| Whole text file | One entry containing the entire file, including line breaks. Check that every field belongs in the vault. |

Use UTF-8 files up to 256 KiB. Choose **Preview entries**, check the intended rows and select **Import selected**. Text imports start as **Other**. Use **Edit** to set the appropriate type.

## Delegate a check

For a supported **Token** or **API key**, choose **Grant agent access**. Read the [agent guide](agents.md) before entering a broker public key. The key holder can decrypt the full token. Use only a broker you control.

See [Backup and recovery](recovery.md) for encrypted imports, verification and credential rotation.

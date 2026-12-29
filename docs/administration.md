# Administer a deployment

Each enrolled Google account has one personal vault. The [rules](../firestore.rules) bind `vaults/{uid}` and its `items` collection to the Firebase Authentication UID. Different accounts with the same email have separate access. Each [shared vault](shared-vaults.md) has its own owner and membership list at `spaces/{id}`. There is no organization-wide master password or administrator recovery key.

Limit project administration and deployment access. An operator who changes the hosted app can change what happens during unlock. Server clients with privileged IAM access can [bypass Firestore rules](https://firebase.google.com/docs/firestore/security/rules-conditions). Keep deployment credentials away from the web app and automation clients.

## Deployment boundaries

[Organization workspaces](organizations.md) separate data, memberships and encrypted keys within a deployment. The same Firebase project still supplies sign-in, database, hosting and project administration. For independent operators, use separate Firebase projects and dedicated browser profiles. Apps in one project share [Firebase resources](https://firebase.google.com/docs/projects/learn-more). An organization owner's access is scoped to their organization. Project administrators have a separate trust relationship.

The workspace picker lists memberships only on the signed-in deployment. Personal and work vaults on separate deployments require separate sign-ins. An email domain alone never grants or routes access.

## Restrict enrollment

The default installation accepts every verified Google user. For a small private deployment, keep a **private deployment checkout** with your access policy. Keep real UIDs out of the public repository.

1. In a new project, keep the default production deny rules active. Follow [self-hosting](self-hosting.md) through the build step. Publish only the web app first.

   ```sh
   firebase deploy --only hosting --config firebase.hosting.json --project "$PROJECT_ID"
   ```

2. Have each intended user sign in once. The app should report **Access unavailable**. Verify each identity in **Authentication → Users** and copy its User UID.
3. In your private `firestore.rules`, replace the body of `verified()` with the following, substituting the authorized UIDs. Keep `owns(uid)` and the per-document checks intact.

   ```js
   return request.auth != null
     && request.auth.token.email_verified == true
     && request.auth.token.firebase.sign_in_provider == 'google.com'
     && request.auth.uid in ['FIRST_UID', 'SECOND_UID'];
   ```

4. Verify the policy before rolling it out. The [emulator tests](../test/rules.test.mjs) use `alex` and `blair` as synthetic UIDs. In a disposable test copy, use those two names in the list and run `npm run test:rules`. Also check a third verified identity is denied its own header. Use the [Rules Playground](https://firebase.google.com/docs/rules/simulator) or a staging project with a separate test account. Return to the private checkout and inspect the **actual** list before publishing.

   ```sh
   firebase deploy --only firestore:rules --config firebase.hosting.json --project "$PROJECT_ID"
   ```

5. Confirm an allowed user can open their vault and an excluded user cannot. Repeat after every policy change. CLI deployment [overwrites console edits](https://firebase.google.com/docs/rules/manage-deploy). Preserve the private change when upgrading.

The allowlist gates access to personal, shared and organization vaults. A shared vault also requires membership. Google sign-in can still create an Authentication user. Anyone with a valid handoff link may still deposit one encrypted packet, including a signed-out sender.

## Offboard a member

For [organization workspaces](organizations.md#protect-continuity-and-remove-access), any remaining owner can remove a departing UID in **Members**. Appoint and verify another owner before the last owner leaves. Review open requests, stop broker sessions and rotate any credentials the person could read. Directory changes rotate keys for affected vaults. Personal entries remain private to that account.

For individually owned **Shared** vaults, follow these additional steps.

1. For a planned owner departure, arrange a replacement vault first. Ownership is fixed. Have the successor create a vault, [restore the entries](recovery.md#shared-vaults) from their own verified export and verify each remaining member before granting access. Once the replacement is confirmed, the outgoing owner can delete the old vault.
2. Ask each remaining owner to remove the departing account under **Members**. Check the UID. Removing a UID from the deployment allowlist alone leaves its shared memberships in place.
3. Revoke pending handoffs, update the private allowlist and disable the departing account in Firebase Authentication. Stop any relevant [broker sessions](agents.md). If the account is compromised, block access immediately.
4. Rotate credentials the person could read with each provider. Update the remaining vaults and dependent tools. Even viewers can export every entry. Removal cannot erase existing copies or backups.

Handoffs expire for submissions after 24 hours. Existing submissions remain until the owner accepts or discards them. Closing a link replaces the document with `{closed: true}` to prevent reuse. Leave these spent IDs in place.

## Capacity and updates

Monitor reads, writes and storage in the Firebase console. Unlocking or refreshing reads all saved entries and open handoffs. The [Firestore free quota](https://firebase.google.com/docs/firestore/quotas) includes 1 GiB stored, 50,000 reads per day and 20,000 writes per day. Check [Hosting limits](https://firebase.google.com/docs/hosting/usage-quotas-pricing) separately. All users share project quotas. Exhaustion can interrupt access on Spark.

Each shared vault holds up to 20 members including the owner, 200 entries and 500,000 bytes of serialized data before encryption. Each save replaces the full encrypted snapshot. A refresh reads all shared vaults available to the signed-in account and its personal vault header. While a shared vault is open and visible, the app refreshes roughly once a minute and on window focus.

Each organization supports 20 members and five work vaults. Access changes can read and re-encrypt several vaults at once. Workspaces recheck membership on focus and roughly once a minute while visible. Activity displays the latest 100 events. Older events and results remain stored. Review the storage and retention implications before deploying.

An enabled [browser extension](browser-extension.md) lists matching logins by reading the personal vault header and all encrypted personal entries. Adding a login checks for duplicates using the same reads. A fill checks the header and one selected entry. Updates check the revision before saving. The popup also lists organization memberships and checks the selected vault's current directory, snapshot and role before work operations. Include these reads in usage estimates.

Before [upgrading](self-hosting.md#upgrade-to-04), record the current release and active rules. Verify a personal backup and a separate backup of each populated shared vault. Test a clean build and a synthetic restore in a separate project.

For rollback, [restore the previous Hosting release](https://firebase.google.com/docs/hosting/manage-hosting-resources) only if it supports the current data format. Redeploy compatible saved rules separately, retaining current access restrictions. A Hosting rollback leaves the database and Authentication users unchanged.

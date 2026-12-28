# Administer a deployment

Each verified Google account has one private vault. The [rules](../firestore.rules) bind `vaults/{uid}` and its `items` collection to that Firebase Authentication UID. Different accounts with the same email have separate access. There is no organization-wide master password, shared vault or administrator recovery key.

Limit project administration and deployment access. An operator who changes the hosted app can change what happens during unlock. Server clients with privileged IAM access can [bypass Firestore rules](https://firebase.google.com/docs/firestore/security/rules-conditions). Keep deployment credentials away from the web app and automation clients.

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

This controls vault access. Google sign-in can still create an Authentication user. Anyone with a valid handoff link may still deposit one encrypted packet, including a signed-out sender.

## Access and retention

- **Handoffs** expire for submissions after 24 hours. Existing submissions remain until the owner accepts or discards them. Revoke unused links. Closing a link replaces the document with `{closed: true}` to prevent reuse. Leave these spent IDs in place.
- **Offboarding** requires separate action on the allowlist, Firebase Authentication and any [active broker sessions](agents.md). Revoke pending handoffs before removing access. Stop relevant brokers and rotate provider credentials as needed. Removing a UID cannot erase credentials, backups or data already available offline.
- **Recovery** depends on the user's encrypted export and the passphrase in effect at export. Each owner should verify a restore preview before upgrades. Pending handoffs are excluded. Losing the passphrase cannot be fixed by resetting Google sign-in.

## Capacity and updates

Monitor reads, writes and storage in the Firebase console. Unlocking or refreshing reads all saved entries and open handoffs. The [Firestore free quota](https://firebase.google.com/docs/firestore/quotas) includes 1 GiB stored, 50,000 reads per day and 20,000 writes per day. Check [Hosting limits](https://firebase.google.com/docs/hosting/usage-quotas-pricing) separately. All users share project quotas. Exhaustion can interrupt access on Spark.

For upgrades, record the current release and active rules. Review changes to data formats and access policies. Test a clean build and a synthetic restore in a separate project. Reapply any private policy, rebuild with the production project ID, then deploy and repeat the sign-in and restore checks.

For rollback, [restore the previous Hosting release](https://firebase.google.com/docs/hosting/manage-hosting-resources) only if it supports the current data format. Redeploy compatible saved rules separately, retaining current access restrictions. A Hosting rollback leaves the database and Authentication users unchanged.

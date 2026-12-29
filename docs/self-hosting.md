# Host your own vault

This guide sets up a browser app on Firebase Hosting with Google sign-in and a default Firestore database. Use a dedicated Firebase project. The default policy lets **any verified Google user** create a separate vault on your project. For a private installation, follow [Restrict enrollment](administration.md#restrict-enrollment) before deploying rules.

## Try the local demo

Install Node.js 24.12 or newer, npm, Java 21 and the [Firebase CLI](https://firebase.google.com/docs/cli) (`npm install -g firebase-tools`). The browser tests also need Google Chrome. The commands below use a POSIX shell.

```sh
git clone https://github.com/recondemon/locksmith.git
cd locksmith
npm ci
npm run demo
```

Open the local URL printed by Vite. Choose **Continue as Alice**, create a disposable passphrase and save a fake password. In a separate browser profile or private window, open the same URL and choose **Continue as Bob** to see a separate vault. Try the [shared vault walkthrough](shared-vaults.md) with these accounts. To try a handoff, create a link as Alice and open it in a private window while the demo is running.

The demo uses synthetic identities and the `demo-locksmith` emulators on this machine. Anyone with local access can select either identity. Use test data only. Stop with Ctrl+C. The default emulator session discards data on shutdown. Close old tabs before starting another session.

To practice saving and filling passwords, follow the [browser extension demo](browser-extension.md#try-the-practice-site). To use a dedicated HTTPS deployment, [build a separate extension](browser-extension.md#install-for-a-self-hosted-instance) for its origin. The extension is optional and stays outside the hosted web bundle.

If you prefer separate terminals, run `npm run emulators` and then `npm run dev`. Leave the Auth and Firestore ports 9198 and 8187 free. Stop the demo before testing.

```sh
npm test
npm run test:rules
npm run test:browser
npx playwright-core install chromium --no-shell
npm run test:extension
```

## Create a dedicated Firebase project

1. Create a project in the [Firebase console](https://console.firebase.google.com/). Start on the no-cost Spark plan for a small deployment. Record the project ID. Use a production ID without a `demo-` prefix.
2. [Register one web app](https://firebase.google.com/docs/web/setup) in the project. Use the default Hosting site. Keep the source configuration in this repository. Running `firebase init` over it can overwrite your rules or headers.
3. In **Authentication → Sign-in method**, [enable Google](https://firebase.google.com/docs/auth/web/google-signin), set a support email and save. Under **Settings → Authorized domains**, verify that the project's `<project-id>.web.app` and `<project-id>.firebaseapp.com` hosts are allowed.
4. [Create a Firestore database](https://firebase.google.com/docs/firestore/quickstart) using Standard edition, Native mode, database ID `(default)` and production rules. The [database location](https://firebase.google.com/docs/firestore/locations) is permanent. If you choose a location other than `nam5`, update `firestore.location` in your deployment copy of [firebase.json](../firebase.json) before building.

## Build, inspect and deploy

Replace the example ID with the one from Project settings. Confirm the signed-in account can manage the intended project.

```sh
firebase login
firebase projects:list
PROJECT_ID='your-project-id'
npm run prepare:hosting -- "$PROJECT_ID"
```

This builds `dist/` and writes `firebase.hosting.json` with the project's authentication frame origins. Inspect both the generated config and [firestore.rules](../firestore.rules). The app reads [Hosting's reserved configuration](https://firebase.google.com/docs/hosting/reserved-urls) and checks the project ID embedded during the build. No service account key belongs in the browser. A static file server alone cannot supply this configuration.

**The next command publishes the site and replaces the project's Firestore rules.** Use it only for the default enrollment policy, or after applying and verifying your private policy.

```sh
firebase deploy --only hosting,firestore:rules --config firebase.hosting.json --project "$PROJECT_ID"
```

Visit `https://<project-id>.web.app` in a fresh browser. Confirm you see Google sign-in, create a test vault, save a synthetic entry, lock it and reopen it from a second browser. Download a backup and preview it with the export passphrase. Confirm a different account sees its own vault or is denied by your policy. Use synthetic data pending independent security review.

If sign-in fails, check pop-up permissions, Google provider setup and authorized domains. For **Vault unavailable**, check that the site's project ID matches the build and that Firestore exists. For **Access unavailable**, review the active rules and UID list. Keep the database in production mode while troubleshooting.

For a smaller screen, see the [mobile sign-in screen](images/demo-mobile.png).

## Upgrade to 0.4

Version 0.4 adds `organizations` with separate vaults, requests, results and activity events. Update the rules even if you only plan to use the extension. Older rules deny directory reads. Existing personal vaults, shared vaults and handoffs require no migration. No workspaces or memberships are created automatically.

### Upgrade from 0.1

The same steps apply to 0.1, 0.2 and 0.3. The update from 0.1 also adds the `spaces` collection for shared vaults.

1. Save the active rules and Hosting release ID. [Verify a backup](recovery.md) first. Use a private checkout of the new release and run `npm ci`.
2. Merge your existing enrollment restrictions into the new [rules](../firestore.rules). Check that `verified()` applies your policy to personal, shared and organization records. Preserve any custom database location. Test in a separate project before upgrading.
3. Set `PROJECT_ID` to the existing project ID as above. Rebuild and inspect the generated configuration. Deploy the updated rules first.

   ```sh
   npm run prepare:hosting -- "$PROJECT_ID"
   firebase deploy --only firestore:rules --config firebase.hosting.json --project "$PROJECT_ID"
   ```

4. Confirm the active policy still restricts access as intended, then publish the web app.

   ```sh
   firebase deploy --only hosting --config firebase.hosting.json --project "$PROJECT_ID"
   ```

5. Reload the app and open an existing personal vault. With two permitted test accounts, create a shared vault with a synthetic entry, grant viewer access, then remove the viewer and refresh their vault list. Confirm the vault disappears. Recheck that an excluded account remains blocked on a private installation.
6. Run the [organization walkthrough](organizations.md#create-an-organization). Verify separate destinations, restricted roles, backup preview and owner succession with test accounts. If using the browser extension, rebuild for this deployment and reload it at `chrome://extensions`. Check both Personal and a work vault on one synthetic sign-in page.

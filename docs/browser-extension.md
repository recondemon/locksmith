# Save and fill personal and work logins

Locksmith includes an optional Manifest V3 extension for desktop Chrome and Chromium. It works with one open, unlocked Locksmith tab. You choose when to save or fill. The extension never monitors submissions, reads a password out of a page or clicks Sign in.

**Preview for synthetic data.** Independent security review is pending. This is a source build with no Chrome Web Store listing or automatic updates.

| Save a login | Choose a saved login |
| --- | --- |
| ![Popup to enter a username and generate or enter a password](images/extension-save.png) | ![Saved login with Update and Fill actions](images/extension-logins.png) |

## Try the practice site

Follow the [local setup](self-hosting.md#try-the-local-demo) and keep `npm run demo` running at `http://127.0.0.1:5173`. In a second terminal in the same folder, install the test browser once and launch the extension demo.

```sh
npx playwright-core install chromium --no-shell
npm run demo:extension
```

This opens a temporary Chromium profile with two tabs and the demo extension already loaded. The sign-in page at `https://login.example.test` is a local fixture available only inside this browser. The form has no sign-in server. The vault uses the running demo's emulators.

1. In the vault tab, choose **Continue as Alice**. Create or unlock the demo vault with a disposable passphrase.
2. Select **Vault settings → Enable browser extension**. Keep this tab open with dialogs closed.
3. Open the practice tab. In the browser's **Extensions** menu, select **Locksmith Local Demo**.
4. Verify the site and vault addresses in the popup. Choose **Add login**, enter a made-up account, select **Generate** and choose **Save login**.
5. Click **Fill** beside the saved login. The practice form now has both fields filled. Clear it and try **Update** with another made-up password.
6. Lock Locksmith, clear the practice form and reopen the popup. It should ask you to unlock and enable access again.

Close the temporary browser to end the practice session. Stop the local demo with Ctrl+C to discard its database. Restart from a clean session if you lose a demo passphrase.

## Install for a self-hosted instance

Upgrade the web app and Firestore rules to 0.4 or later first. Use the [self-hosting guide](self-hosting.md) and a dedicated, trusted vault hostname. Follow the [upgrade instructions](self-hosting.md#upgrade-to-04) before rebuilding this extension. Keep your private enrollment policy.

1. From a reviewed checkout, run `npm ci`. Build for your own vault's HTTPS origin. Replace the example with your deployment address. Omit paths, ports, usernames, query strings and fragments.

   ```sh
   npm run build:extension -- https://vault.example.org
   ```

2. Review `build/extension/manifest.json` and `build/extension/config.js`. Verify the vault host before loading the directory. The extension trusts scripts served by that deployment. Never install a build provided by an untrusted site or point it at someone else's vault.
3. Use a separate desktop Chrome profile. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the generated `build/extension` directory. [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
4. Open one tab at the exact vault root, sign in, unlock and choose **Vault settings → Enable browser extension**. Open a test login site and select Locksmith from the toolbar.
5. To update, rebuild from a reviewed release, reload the extension on `chrome://extensions` and reload the vault. To remove it, disable access in the vault and choose **Remove** on the extensions page. Removal leaves saved vault entries intact.

For a manual demo build, run `npm run build:extension -- --demo` and select `build/extension-demo`. It is tied to `http://127.0.0.1:5173`. Use it only in a disposable profile. Keep builds and browser profiles for separate deployments apart.

## Which entries appear

The popup starts in **Personal** each time. When eligible work vaults exist, use **Workspace and vault** to switch destinations. Select a destination before opening an edit. Confirm the audience before saving or updating a work entry. Viewers can fill. Only editors and owners can save. Members with Use only or Deposit only do not receive these logins. The web app rechecks the organization revision and rejects stale destinations. See [work login examples](organizations.md#save-and-fill-in-the-extension).

Only **Password** entries in the selected destination with **Service** set to the exact HTTPS origin appear. A single trailing slash is accepted. Use the lowercase address the popup shows. Keep the recognizable product name in **Name or variable**. Enter the username or email in **Account**. The popup saves new entries under **Web**. Individually owned Shared vaults, notes, tokens, API keys and handoffs are excluded.

| Current page | Service | Match |
| --- | --- | --- |
| `https://login.example.org/sign-in` | `https://login.example.org` | Yes |
| `https://login.example.org/sign-in` | `https://example.org` | No |
| `https://login.example.org/sign-in` | `https://login.example.org/sign-in` | No |
| `https://login.example.org:8443/` | `https://login.example.org` | No |

**Add login** saves the username and password entered in the popup. **Update** replaces only the selected password. Saved passwords must fit on one line and have at most 4,096 characters for popup use. The generator creates 32 characters using the browser's random generator. Set the corresponding password at the service separately. Reopen the popup to verify an uncertain save before retrying.

**Fill** gives the page the selected credentials. Check the full origin every time. All paths on one origin share that trust, including any third-party scripts the page loads. Locking the vault cannot retract a value already filled into a page.

## If a login will not fill

- Keep one unlocked vault tab open at the root URL with no dialogs. The extension is disabled by default. Enable it again after each unlock. Popup actions do not restart the vault's five-minute inactivity timer.
- Bring the username and password fields into view. The preview supports a single visible login form that posts to the same HTTPS origin. It also supports a password-only step. It skips frames, competing fields, account creation, password change forms and unsupported destinations.
- If the login, page or active tab changes, close and reopen the popup. Review the selected entry and destination again.
- Use desktop Chrome or Chromium in a regular profile. Private browsing and mobile browser integration are outside this preview.

## Permissions and trust

The [build script](../scripts/extension.mjs) grants [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) and [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) plus host access to the configured vault. Chrome host permission covers the host's paths and ports. The popup checks the exact vault origin and root URL in code, including the demo port. Install only a build you trust with the vault itself.

There is no background worker, permanent script on login sites, extension storage, telemetry or direct network client. The enabled web app handles encryption and Firestore access. The popup requests eligible workspace names and matching labels first and retrieves a single password when you choose **Fill**. The browser and both pages are part of the trust boundary. Other scripts running in the enabled vault page can call its extension interface. Use a dedicated deployment and a clean browser profile.

For the implementation, see [the vault interface](../src/extension.ts), [popup](../extension/popup.js), [form handling](../extension/fill.js) and [browser tests](../test/extension-browser.mjs).

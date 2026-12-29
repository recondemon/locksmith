# Architecture and trust boundaries

Locksmith has a React client on Firebase Hosting and an optional local status broker. Firebase Authentication identifies the account. Firestore rules restrict access by account and membership. The user's passphrase unlocks the vault in the browser.

```mermaid
flowchart LR
    A[Owner browser] -->|Google sign-in| B[Firebase Authentication]
    A -->|Wrapped key and encrypted records| C[Cloud Firestore]
    H[Member browser] -->|Encrypted shared revision| C
    D[Sender browser] -->|One sealed submission| C
    A -->|Encrypted grant file| E[Local broker]
    F[CLI, SDK or MCP client] -->|Status request| E
    E -->|Fixed read operation| G[Approved provider]
    E -->|State or count| F
```

## Personal storage

[The store](../src/store.ts) fixes the account UID when the app loads. The rules require a verified Google sign-in and matching UID. The browser reads the current header and encrypted items, then verifies and decrypts records locally. Search and password reuse checks run in the unlocked tab.

| Document path | Stored fields |
| --- | --- |
| `vaults/{uid}` | Version, salt and wrapped root key |
| `vaults/{uid}/items/{id}` | Revision and encrypted record |
| `spaces/{id}` | Owner, reader and editor UIDs, recipient public keys, sealed keys, encrypted body, revision, writer UID and server timestamp |
| `handoffs/{id}` | Owner UID and creation time, then the submitted ciphertext and time, or only a closed marker |

The backend can observe identities, record counts, ciphertext sizes, revisions and access patterns. Record names, values, accounts, environment labels and notes are encrypted. Firestore transactions check the unlocked header and expected revisions before edits. Authentication state uses tab session persistence. Locking the vault drops its active keys. Sign out separately to end the Google-backed app session.

## Key lifecycle

[The vault module](../src/vault.ts) uses libsodium. A new vault receives a random 32-byte root key. Argon2id derives a wrapping key using a fresh 16-byte salt, three operations and 64 MiB of memory. XChaCha20-Poly1305 protects the root key and individual records, each with a fresh 24-byte nonce. The record ID and revision are authenticated with each entry. The root key derives the data key, the seed for the recipient key pair and a separate backup authentication key.

Changing the passphrase rewraps the same root key. It cannot revoke old copies or force a device that already holds the key to forget it. An encrypted export includes the header, ordered encrypted records and an authentication tag over the snapshot. Earlier formats are read only during [backup import](recovery.md).

## Shared storage

[Shared vaults](shared-vaults.md) use a single document per vault. A member code encodes the Firebase project ID, account UID, recipient public key and a self-reported label. The owner verifies the UID and key separately. There is no trusted directory. The client queries for its UID in the readers list and checks its public key before opening a revision.

On every save the [shared vault module](../src/space.ts) generates a new random content key and nonce. It encrypts the vault name, member labels and entries together with XChaCha20-Poly1305. A libsodium sealed box carries that revision's key to each current member's public key. The authenticated data includes the document ID, revision, writer UID, owner UID, editor list and ordered recipient UIDs, public keys and sealed boxes. The server timestamp is outside the encrypted payload.

[Firestore rules](../firestore.rules) check the authenticated writer, revision, membership and allowed fields. Only the owner may change membership or delete the document. Editors can replace the encrypted body and key envelopes. Viewers have read access. The rules require a new body and changed envelopes, but cannot inspect encrypted data or prove key freshness. Trust editors with the contents and availability of the entire vault, including member labels. The last writer field represents one revision. It provides no signed history.

The client checks the personal header and current revision in a transaction before saving. Removing a member excludes them from subsequent revisions. Earlier keys, copies, open tabs and independent provider or broker access may persist. Rotate affected credentials separately. Each member can create a personal encrypted export of the shared entries. The export excludes membership.

## Organization storage

Every [organization](organizations.md) has its own random ID, independent of the creator's UID. The account's existing recipient key pair can open keys for several authorized vaults. Membership uses the same account unlock. A compromised unlocked account exposes all of that account's readable vaults.

| Path under `organizations/{id}` | Contents and access |
| --- | --- |
| Root document | Encrypted directory for all members, UIDs, public keys, owner and co-owner assignments, routing maps for restricted roles |
| `vaults/{vid}` | Independent encrypted snapshot for owners and the vault's assigned viewers and editors |
| `requests/{rid}` | One encrypted deposit or operation request addressed to the owners present when sent |
| `results/{rid}` | Owner-reported status or bounded count visible to the requesting member |
| `events/{event}` | Action, actor UID, target ID and timestamp. Owners read the latest 100 in the app |

The [organization model](../src/organization.ts) uses the shared snapshot implementation with distinct authenticated contexts for directories, vaults and requests. A directory lists members, public keys and policies without credentials. Each vault has its own random content key per revision. Use only and Deposit only recipients have no vault key envelopes. The client checks each opened vault's name and recipients against the directory. Keys are rotated for vaults whose reader or editor sets change. Unaffected vaults retain their existing revision.

The primary recipient and co-owners have equal management rights. An owner must remain an owner through any roster change they initiate. Changes to the directory and affected vaults commit together in a [Firestore transaction](https://firebase.google.com/docs/firestore/manage-data/transactions). The rules require linked activity events on directory and vault revisions. The authenticated actor and commit time are enforced. Other activity is client-reported. Events are append-only under the client rules. Privileged project administrators remain trusted.

The backend can see membership, routing, request type, status results, access metadata and document sizes. It cannot use the stored directory alone to decrypt a vault. Readers can keep old copies. Editors are trusted with the contents and availability of their assigned vaults. Organization backups use a fresh independent root key, a recovery passphrase and a distinct authenticated format for each export. They exclude the account root key.

## One-time collection

An owner creates a random ID and sends a link containing that ID and a recipient public key in the URL fragment. The app removes the fragment from browser history on load. Anyone with the link can submit one sealed packet for 24 hours. The sender cannot read the inbox. The owner reviews the packet and confirms the sender independently. Acceptance saves the entry and closes the request in a single transaction. Closed IDs stay reserved.

## Browser extension

The [desktop popup](browser-extension.md) is built for one vault host. It uses temporary access to the active site and scripting permission on the configured vault host. It binds requests to both top-level browser documents. No content script monitors site activity. The user enables the vault interface for one unlocked tab. Locking or reloading drops the interface. The five-minute inactivity check runs on extension requests as well as in the vault UI.

On a toolbar click, the popup gives the exact HTTPS origin to the enabled vault page. The page returns eligible workspace names and matching password labels, IDs, accounts, environments and revisions for the selected destination with a per-enable session identifier. Filling requires a separate selection. The web app verifies the current header, entry revision and origin before releasing that login. The popup checks the active document again and fills eligible fields in the isolated world. The site and its scripts can read the result.

The vault call runs in the main JavaScript environment of the trusted vault page. The session identifier detects changes of unlock state. It cannot authenticate code running on that page. The installed extension itself has access to the vault host. Both the extension files and scripts delivered by the hosting operator must be trusted. Saving passes the entered password to the vault page for encryption and storage in the chosen destination. Work operations require the current organization revision and role. Work writes also require explicit audience confirmation.

## Automation

The owner initiates a [broker session](agents.md) and uses its one-time public key to seal a token, a target, one fixed operation and an expiry. The broker must be trusted with the plaintext token. It verifies the session scope and sends a read-only request to a fixed provider origin. The local client receives a limited result. The broker does not connect to Firestore, fetch the owner's other entries or use the vault passphrase.

## Limits

- A compromised device, extension or modified application served by the hosting operator can observe data during use. Protect the delivery path, runtime and endpoints.
- An unlocked tab contains plaintext. JavaScript cannot guarantee erasure of all strings or memory copies. Clipboard histories, exports and screenshots are outside the lock boundary.
- Authentication of individual records does not prevent a privileged storage operator from deleting records or restoring an older complete snapshot. Maintain separate verified backups.
- Handoffs authenticate the recipient key supplied in the link, not the sender's identity. Use a trusted channel and check the destination.
- Anyone with access to the broker socket under the same OS account can invoke its check. The broker provides no protection against a party controlling that account, the executable or its environment.
- No independent security review has been completed. There is no recovery service or automatic provider rotation.

## References

[Firestore rules](https://firebase.google.com/docs/firestore/security/rules-conditions) · [Password hashing](https://doc.libsodium.org/password_hashing/default_phf) · [Key derivation](https://doc.libsodium.org/key_derivation) · [XChaCha20-Poly1305](https://doc.libsodium.org/secret-key_cryptography/aead/chacha20-poly1305/xchacha20-poly1305_construction) · [Sealed boxes](https://doc.libsodium.org/public-key_cryptography/sealed_boxes)

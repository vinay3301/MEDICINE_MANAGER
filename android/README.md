# Android client

The Android app has two clearly separated modes:

- **Admin:** opens the administrator dashboard inside the app. Sign in with the family's existing unique 4-digit administrator PIN to manage family members, medicines, stock, purchases and refill requests.
- **Family user:** uses a 6-digit one-time pairing code created by the administrator. After pairing, the app shows read-only sync controls only; it cannot edit medicine or family records.

Choosing either mode replaces the role-selection screen with a focused screen for that mode (Admin opens its own screen; Family user shows only the pairing/sync controls), with a "Back to role selection" link to switch. A phone that is already paired opens straight into the Family user screen, skipping the chooser.

## Connect a family phone

1. Install the latest signed Android APK.
2. In the administrator dashboard, open **Read-only family devices** and enter a name for the phone.
3. Generate the **6-digit pairing code** and enter it on the family phone within 10 minutes.
4. Open Medicine Manager, choose **Family user**, enter the six digits and tap **Connect family widget**.
5. The app contacts the production Worker URL built into the APK, exchanges the one-time code for a secure device credential, and stores that credential encrypted with Android Keystore AES-GCM.
6. Tap **Sync now** when needed, or let the app sync approximately every six hours when connected to the network.
7. Add the Medicine Manager widget from the Android home-screen widget picker. Allow notifications if local refill alerts are wanted.

Pairing codes are generated with cryptographically secure randomness, stored only as keyed hashes, expire after 10 minutes, and can be redeemed once. Invalid attempts are rate-limited. The administrator never has to copy or share a long device token. The device credential is issued directly to the app and remains encrypted on the phone.

## Refill requests

Each medicine card in the home-screen widget shows which family member it belongs to, the tablets remaining and the estimated days left, calculated from the prescribed dose and frequency. A status chip marks the card **OK**, **REFILL SOON**, **OUT OF STOCK** or **EXPIRED**, with the card background colored to match (white/green, amber within the medicine's refill-alert window — 2 days by default — or red once it is out of stock or past its expiry date). The **Request refill** button only appears on a card once it reaches that warning window or is out of stock/expired, so cards with healthy stock stay uncluttered. Tapping it opens the app and asks the family user to confirm sending a refill request for that medicine. The request includes the linked family member and medicine; it does not ask for a quantity, place an order, or change stock.

The administrator dashboard displays incoming requests grouped with the family context. The administrator can mark a request **Ordered** after arranging the order, or **Dismiss** it. Only one pending request for the same medicine is allowed across the family’s paired devices. Only the administrator can view and process requests.

The widget shows the latest cached family snapshot while offline. Tapping the widget background opens the app. If the phone is lost or replaced, revoke its device entry in the administrator dashboard and issue a new pairing code. Disconnecting the app clears its local token and cached snapshot.

## App updates

The app checks the repository's latest GitHub Release when it is opened. If a newer signed APK is published, it offers **Update now** or **Later**. Android still displays its own installation confirmation; apps cannot silently install updates. The release workflow runs after Android source changes reach `main`, and publishes an APK release asset.

Before automatic updates can work, configure these four repository Actions secrets:

- `ANDROID_KEYSTORE_BASE64` — Base64 contents of the private release keystore.
- `ANDROID_KEYSTORE_PASSWORD` — keystore password.
- `ANDROID_KEY_ALIAS` — key alias inside the keystore.
- `ANDROID_KEY_PASSWORD` — key password.

Keep a secure offline backup of the keystore and passwords. Android accepts an update only when it is signed with the same permanent key. Do not replace or lose this key.

The current installed release-signed app can receive future signed releases in place. Do not uninstall it for future updates.

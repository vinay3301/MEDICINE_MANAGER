# Android client

The Android application provides a colourful, simple read-only home-screen widget for family members.

## Connect a family phone

1. Install the latest Android APK.
2. In the administrator website, open **Read-only family devices** and enter a name for the phone.
3. Generate the **6-digit pairing code** and copy it to the family phone within 10 minutes.
4. Open Medicine Manager on the phone, enter the six digits and tap **Connect family widget**.
5. The app contacts the production Worker URL built into the APK, exchanges the one-time code for a secure device credential, and stores that credential encrypted with Android Keystore AES-GCM.
6. Tap **Sync now** when needed, or let the app sync approximately every six hours when connected to the network.
7. Add the Medicine Manager widget from the Android home-screen widget picker. Allow notifications if local refill alerts are wanted.

Pairing codes are generated with cryptographically secure randomness, stored only as keyed hashes, expire after 10 minutes, and can be redeemed once. Invalid attempts are rate-limited. The administrator never has to copy or share a long device token. The device credential is issued directly to the app and remains encrypted on the phone.

The app displays the connection and last successful sync status. The widget displays the last cached family snapshot while offline. The widget is view-only; it cannot add, edit, adjust or delete medicine records.

If the phone is lost or replaced, revoke its device entry in the administrator dashboard and issue a new pairing code for the replacement phone. Disconnecting the app clears its local token and cached snapshot.

## App updates

The app checks the repository's latest GitHub Release when it is opened. If a newer signed APK is published, it offers **Update now** or **Later**. Android still displays its own installation confirmation; apps cannot silently install updates. The release workflow runs after Android source changes reach `main`, and publishes `medicine-manager-release.apk`.

Before automatic updates can work, configure these four repository Actions secrets:

- `ANDROID_KEYSTORE_BASE64` — Base64 contents of the private release keystore.
- `ANDROID_KEYSTORE_PASSWORD` — keystore password.
- `ANDROID_KEY_ALIAS` — key alias inside the keystore.
- `ANDROID_KEY_PASSWORD` — key password.

Keep a secure offline backup of the keystore and passwords. Android accepts an update only when it is signed with the same permanent key. Do not replace or lose this key.

**One-time migration warning:** the APK currently installed from the Actions debug artifact is signed with a debug key, not the permanent release key. Android will not install the first release-signed APK over it. To move to automatic updates, first back up nothing from the phone that is not already synced (family records remain in Cloudflare), uninstall the debug app, install the first signed release APK, and pair the phone again using a newly generated six-digit code. After this one-time migration, future signed releases install as normal updates and preserve the app's encrypted device pairing.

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

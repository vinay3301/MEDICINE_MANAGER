# Android client

The Android application provides a read-only home-screen widget for family members.

## Connect a family phone

1. Install the debug/release APK built from this project.
2. Ask the administrator to create a device under **Read-only family devices** in the web dashboard.
3. Copy the one-time device token shown by the administrator.
4. Open Medicine Manager and enter the deployed HTTPS Worker URL and token.
5. Tap **Connect and sync**, then add the Medicine Manager widget from the Android home-screen widget picker.
6. Allow notifications if local refill alerts are required.

The app stores the token and last successful read-only snapshot encrypted with Android Keystore AES-GCM. It syncs immediately on request and approximately every six hours when connected to the network. The widget displays the last cached snapshot while offline. Notifications are evaluated after successful sync; they are not a substitute for checking the actual supply.

If the phone is lost or replaced, revoke its device entry in the administrator dashboard and issue a new token for the replacement phone. Disconnecting the app clears its local token and cached snapshot.

The widget is view-only. It cannot add, edit, adjust or delete medicine records.

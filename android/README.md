# Android client

The Android app has two clearly separated modes:

- **Admin:** opens the administrator dashboard inside the app. Sign in with the family's existing unique 4-digit administrator PIN to manage family members, medicines, stock, purchases and refill requests.
- **Family user:** uses the six-digit personal PIN set for that member by the administrator in the member card's **Edit member** form. After pairing, the app shows read-only sync controls only; it cannot edit medicine or family records.

Choosing either mode replaces the role-selection screen with a focused screen for that mode (Admin opens its own screen; Family user shows only the pairing/sync controls), with a "Back to role selection" link to switch. A phone that is already paired opens straight into the Family user screen, skipping the chooser. All text on both screens — headings, descriptions, status messages and the back link — is center-aligned for a cleaner, less cluttered look, and there is a clear gap between the "Admin dashboard" and "Family member" buttons so they don't read as one stacked block.

The admin dashboard screen (the WebView that loads the GitHub Pages site) now applies the status bar and navigation bar insets as padding, so the native "Back to role selection" link and the web dashboard's own title/theme-toggle/connection pills are never drawn underneath the system bars — they were previously overlapped and hard to tell apart on edge-to-edge Android versions. The web dashboard's topbar and the administrator welcome row also stack vertically instead of staying in one cramped row on narrow phone widths, so the title, theme toggle, connection status and "Sign out" button all stay clearly separated and reachable.

The app's launcher icon is a white rounded medical cross on a blue background, built as an Android adaptive icon (`android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`) so it automatically takes a circle, squircle, or other shape depending on the device's launcher, and supports Android 13+ themed/monochrome icons.

## Connect a family phone

1. Add the family member in the administrator dashboard if they do not already exist.
2. Expand that member's card in the Medicines tab and choose **Edit member**.
3. Enter and confirm a six-digit personal PIN. The PIN field is blank whenever the edit form opens; leaving it blank preserves the existing PIN.
4. Open Medicine Manager on the family phone, choose **Family user**, enter the six-digit PIN and tap **Connect family widget**.
5. The app contacts the production Worker URL built into the APK, exchanges the member PIN for a secure device credential, and stores that credential encrypted with Android Keystore AES-GCM.
6. Each phone is paired to one family member and can read only that member's medicines and history. Changing the member PIN revokes the old device credential; the phone must pair again using the new PIN.
7. Tap **Sync now** when needed, or let the app sync approximately every six hours when connected to the network. Add the Medicine Manager widget from the Android home-screen widget picker.

Member PINs are administrator-set six-digit values, stored as PBKDF2 hashes with keyed lookup fingerprints. They are not generated one-time codes, do not expire after ten minutes, and are never returned by the API. Invalid attempts are rate-limited. The administrator never has to copy or share a long device token.

## Refill requests

The home-screen widget is resizable from a compact single-card size up to the available screen area. It shows one medicine per card, with the tablets remaining and estimated days left calculated from the prescribed dose and frequency. The widget uses equal-height rectangular cards in a two-column grid when wide enough. Every card reserves a fixed bottom action row, so all cards stay the same height whether or not a refill action is shown. The medicine name can wrap across multiple lines and auto-shrinks slightly when needed to keep the full name visible; the recorded strength/dose is appended only when available, and literal `null`/`undefined` values are omitted. Stock and days-left appear in the middle row. At the bottom, REFILL SOON and Request refill sit together; OK sits at the bottom-right for sufficient stock. The header includes a red heart symbol, member name and attention count; a full-width Sync Now control at the bottom starts an immediate background refresh. The card grid is automatically sorted by remaining tablet count, lowest stock first (with medicine name as a tie-breaker), so the medicine needing attention is at the top. The order refreshes with the synced stock snapshot. It scrolls vertically so all medicines remain accessible, even when the widget is not tall enough to show them all at once. Each paired phone receives only its assigned family member's medicine data. A status chip marks the card **OK**, **REFILL SOON**, **OUT OF STOCK** or **EXPIRED**, with the card background colored to match (white/green, amber within the medicine's refill-alert window — 2 days by default — or red once it is out of stock or past its expiry date). The **Request refill** button only appears on a card once it reaches that warning window or is out of stock/expired, so cards with healthy stock stay uncluttered. Tapping it opens the app and asks the family user to confirm sending a refill request for that medicine. The request includes the linked family member and medicine; it does not ask for a quantity, place an order, or change stock.

The administrator dashboard displays incoming requests grouped with the family context. The administrator can mark a request **Ordered** after arranging the order, or **Dismiss** it. Only one pending request for the same medicine is allowed across the family’s paired devices. Only the administrator can view and process requests.

The widget shows the latest cached member-specific snapshot while offline. Resize it from the home screen's widget resize handles; the grid switches between one and two columns based on the available width. Every medicine card has the same compact rectangular footprint and reserves space for its optional refill action, preventing adjacent rows from overlapping. Tapping a card or the widget background opens the app. If the phone is lost or replaced, revoke its device entry in the administrator dashboard and set a new six-digit personal PIN in Edit member. Disconnecting the app clears its local token and cached snapshot.

## App updates

The app checks the repository's latest GitHub Release when it is opened. If a newer signed APK is published, it offers **Update now** or **Later**. Android still displays its own installation confirmation; apps cannot silently install updates. The release workflow runs after Android source changes reach `main`, and publishes an APK release asset.

Before automatic updates can work, configure these four repository Actions secrets:

- `ANDROID_KEYSTORE_BASE64` — Base64 contents of the private release keystore.
- `ANDROID_KEYSTORE_PASSWORD` — keystore password.
- `ANDROID_KEY_ALIAS` — key alias inside the keystore.
- `ANDROID_KEY_PASSWORD` — key password.

Keep a secure offline backup of the keystore and passwords. Android accepts an update only when it is signed with the same permanent key. Do not replace or lose this key.

The current installed release-signed app can receive future signed releases in place. Do not uninstall it for future updates.

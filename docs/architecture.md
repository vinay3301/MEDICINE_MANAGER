# MEDICINE_MANAGER architecture

## Project boundary

This repository and its Cloudflare resources are independent of every other project.

## Components

- **GitHub Pages**: responsive web dashboard and admin interface.
- **Cloudflare Worker**: authenticated API; the browser and Android app never connect directly to D1.
- **Cloudflare D1**: shared family-scoped records and stock history.
- **Android app (Kotlin)**: Jetpack Glance home-screen widget, local cache and scheduled local notifications.

## Family and permissions

- A family is the data-isolation boundary.
- A family can contain several people whose medicines are tracked.
- A family user has either the `admin` or `viewer` role.
- Admins can create/update people, medicines, schedules, stock and purchase records.
- Viewers can read only the family data they are authorised to see.
- Every API query must be scoped to a family the authenticated user belongs to.

## Stock rules

- Available tablets are the actual tablets physically received and currently on hand.
- An order in `ordered` state never increases available stock.
- Receiving an order increases stock and creates an auditable stock movement.
- Manual corrections create stock movements; history is not silently overwritten.
- Remaining days are calculated from available tablets and the prescribed daily tablet total.
- Refill warnings are informational stock reminders only. The application must never recommend changing, stopping or delaying a prescribed dose.

## Privacy and security

- Never commit medicine records, credentials, API tokens or private configuration to this repository.
- D1 is accessed only by the Worker through its binding.
- Keep admin and viewer authentication separate. Never embed a privileged secret in GitHub Pages assets or the APK.
- Enforce authorisation on every write endpoint, not only by hiding UI controls.
- Use HTTPS, secure password hashing, rate limits and session expiry before production use.

## Read-only Android devices

- An administrator creates a device credential from the authenticated dashboard. The raw token is returned once; D1 stores only its SHA-256 hash.
- The device token is scoped to one family and grants only the read-only `GET /api/device/snapshot` endpoint.
- An administrator can revoke a device at any time. A revoked token receives HTTP 401 on its next sync.
- Android stores the token and last snapshot encrypted with an AES-GCM key held in Android Keystore. The widget never exposes editing controls.

## Offline behaviour

Each device may cache the last successfully synchronised read model locally. The Worker/D1 remains the shared source of truth. Admin writes made offline must be queued with an explicit pending state and conflict handling; they must never be shown as synchronised until the Worker confirms them. Viewer devices can display the last cached snapshot and its last-sync time.

## Notifications

The Android app schedules local notifications on each device after a successful sync and evaluates stock thresholds again on each six-hour background sync. Notifications require permission and appropriate Android battery/background settings. A missed sync or disabled notifications must be visible to the user. The app is a stock reminder, not a medication adherence or clinical decision system.

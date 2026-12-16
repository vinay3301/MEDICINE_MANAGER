# MEDICINE_MANAGER

A family medicine stock tracker and refill reminder. The administrator maintains records; family members receive read-only information through an Android home-screen widget.

## Product boundaries

- Each family independently registers an administrator using a globally unique 4-digit PIN; no email, password or Family ID is required.
- PIN-derived hashes use PBKDF2-SHA-256 at Cloudflare Workers' 100,000-iteration Web Crypto ceiling, with a separate secret `PIN_PEPPER`; the iteration count is validated during verification. A four-digit PIN has limited entropy, so global uniqueness, HMAC lookup fingerprints, login throttling and keeping `PIN_PEPPER` secret are essential compensating controls.
- A duplicate PIN is rejected during registration. Administrators sign in using only their PIN; forgotten PINs cannot currently be recovered.
- Family members do not use the administrator website or edit records.
- Medicine stock is tracked in tablets, including partial sheets.
- Remaining days are estimated from actual available tablets and the prescribed tablets-per-dose and doses-per-day values.
- Refill status uses a configurable lead time (default: 2 days).
- Expiry dates are flagged when expired or within 30 days.
- Stock adjustments require a reason and are recorded in the stock movement history.
- Purchase orders do not increase stock; only confirmed received tablets do.
- Read-only Android devices have separate, revocable credentials scoped to one family.

This is a stock-tracking and reminder tool, not a prescribing system. Enter instructions exactly as prescribed. It must not recommend, change, or discontinue a dose. If a medicine supply is running low, contact the pharmacist or prescribing clinician promptly.

## Architecture

- **GitHub Pages** serves the static administrator interface.
- **Cloudflare Worker** provides the authenticated API and scoped device snapshot endpoint.
- **Cloudflare D1** stores shared family records and device credential hashes.
- **Android (Kotlin + Jetpack Glance)** provides the read-only home-screen widget, encrypted local cache, background sync and local refill notifications.

The Pages repository is public, so it contains only public application code. Medicine records, PIN hashes, device tokens, session tokens and deployment secrets must stay out of Git.

## Repository layout

- `database/migrations/` — D1 schema migrations
- `worker/` — Cloudflare Worker API and Wrangler configuration
- `web/` — GitHub Pages administrator interface
- `android/` — Android app and widget
- `docs/` — architecture and operational notes

## Current implementation status

| Area | Status |
|---|---|
| D1 schema, globally unique PIN registration and multi-family account isolation | Implemented (PR #7; remote migration 0006 applied) |
| Cloudflare Workers-compatible PIN hashing | Implemented (PR #9; PBKDF2 capped at 100,000 iterations; deployed) |
| GitHub Pages workflow | Implemented |
| Administrator medicine create/edit/archive and stock adjustment | Implemented (PR #2) |
| Purchase orders, cancellation, receipt confirmation and stock audit | Implemented (PR #3) |
| Refill and expiry dashboard calculations | Implemented (PR #4) |
| Read-only device provisioning, token hashing and revocation | Implemented (PR #5) |
| Android read-only widget, encrypted credential/cache and on-demand sync | Implemented (PR #5) |
| Six-hour network-constrained background sync and local refill notifications | Implemented (PR #5) |
| Production Worker deployment and initial administrator/device flow | Deployed and manually smoke-tested; full security and Android-device verification remains |

**Do not rely on reminders as a substitute for checking medicine supply or following the prescription.** The administrator registration, login, family-member creation, medicine creation, purchase-order receipt and device-token provisioning flows have been smoke-tested in the deployed environment. The Android phone pairing, widget refresh, offline behavior, notification permission and revocation behavior still require device-level verification.

## Validation

GitHub Actions checks Worker and frontend JavaScript syntax, tests PIN hashing/verification and bearer-token parsing, runs refill/expiry boundary tests, applies all D1 migrations to SQLite (including device provisioning/revocation and purchase receipt uniqueness), and builds the Android debug APK. The Android job uploads `medicine-manager-android-debug` as a downloadable Actions artifact for 30 days. Android stores the device token and cached snapshot encrypted using an Android Keystore AES-GCM key. It syncs on demand and approximately every six hours when network connectivity is available. Local stock notifications are evaluated after a successful sync and require Android notification permission. A green CI run does not replace Cloudflare deployment checks or end-to-end security testing.

## Deployment and first-time setup

1. Confirm the dedicated Cloudflare D1 database `medicine-manager-data` and ID in `worker/wrangler.toml`.
2. In GitHub repository **Settings → Secrets and variables → Actions**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The API token should be scoped to this Cloudflare account with **Workers Scripts: Edit** and **D1: Edit** permissions. Never commit or paste these values into source files.
3. Configure Worker secrets `BOOTSTRAP_KEY` and `PIN_PEPPER` in Cloudflare. These remain Worker runtime secrets and are separate from the GitHub deployment credentials.
4. Open **Actions → Deploy medicine API to Cloudflare → Run workflow**. This workflow applies pending remote D1 migrations first, then deploys `medicine-manager-api`. Check both steps are green before using the updated API.
5. Test the Worker health endpoint. New families register through the administrator website with a family name, first family member and unique 4-digit PIN; the one-time bootstrap endpoint is retained only for controlled legacy setup.
6. Configure the deployed Worker URL for the GitHub Pages administrator interface.
7. Verify PIN login, family isolation, lockout, session expiry, CORS and admin write permissions with test records.
8. Sign in to the administrator dashboard. Under **Read-only family devices**, create a named device and copy its one-time token. The token is not shown again; revoke and recreate the device if it is lost.
9. Download the `medicine-manager-android-debug` artifact from a successful **Validate project** workflow run (Actions → run → Artifacts), extract the ZIP, and install `app-debug.apk` on the family phone. This is a debug/test APK, not a Play Store release. Enter the HTTPS Worker URL and one-time token, then choose **Connect and sync**.
10. Add the Medicine Manager widget using the Android home-screen widget picker. Grant notification permission if local refill alerts are wanted.
11. Verify a revoked device receives HTTP 401, device credentials cannot access write routes, the widget shows its last successful snapshot offline, and notifications work after sync.

Never put the PIN, bootstrap key, device token, session token or medicine information in GitHub issues, commits, screenshots or public logs. PIN-only accounts have no self-service recovery; a forgotten PIN currently requires a controlled administrator recovery process.

## Downloading the Android test APK

After this change is merged, every successful **Validate project** run builds `android/app/build/outputs/apk/debug/app-debug.apk` and publishes it as the `medicine-manager-android-debug` workflow artifact. Open GitHub → **Actions** → the latest successful **Validate project** run → **Artifacts** → `medicine-manager-android-debug`; download and extract the ZIP to obtain `app-debug.apk`. The artifact is retained for 30 days. GitHub requires you to be signed in with repository access to download it. Install the APK on the Android phone, allow installation from that download source when Android prompts, open Medicine Manager, enter `https://medicine-manager-api.vinaykinnera3301.workers.dev` and the one-time device token, and tap **Connect and sync**. Then add the widget from the phone's home-screen widget picker. Never share the token or APK containing configured credentials; the APK itself does not embed the device token.

## Development approach

Keep this README updated as implementation and deployment status changes. Do not merge a feature until its required checks pass and the changes have been reviewed.

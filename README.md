# MEDICINE_MANAGER

A family medicine stock tracker and refill reminder. Administrators manage records in the web dashboard or Android app; family members use read-only Android sync and refill-request controls.

## Product boundaries

- Each family independently registers an administrator using a globally unique 4-digit PIN; no email, password or Family ID is required.
- PIN-derived hashes use PBKDF2-SHA-256 at Cloudflare Workers' 100,000-iteration Web Crypto ceiling, with a separate secret `PIN_PEPPER`; the iteration count is validated during verification. A four-digit PIN has limited entropy, so global uniqueness, HMAC lookup fingerprints, login throttling and keeping `PIN_PEPPER` secret are essential compensating controls.
- A duplicate PIN is rejected during registration. Administrators sign in using only their PIN; forgotten PINs cannot currently be recovered.
- Family members do not use the administrator website or edit records. Each member receives a six-digit personal PIN that the administrator sets or changes from that member card's Edit member option.
- Medicine stock is tracked in tablets, including partial sheets.
- Remaining days are estimated from actual available tablets and the prescribed tablets-per-dose and doses-per-day values.
- Refill status uses a configurable lead time (default: 2 days).
- Expiry dates are flagged when expired or within 30 days.
- Stock adjustments require a reason and are recorded in the stock movement history.
- Purchase orders do not increase stock; only confirmed received tablets do.
- Android offers two separate modes: administrators open the existing dashboard inside the app and sign in with their unique 4-digit PIN; family users pair with an administrator-set, six-digit personal PIN and receive read-only sync controls.
- Paired family users can submit a one-tap refill request for a specific medicine from its widget card. Requests contain no requested quantity and do not create purchase orders or change stock; only the administrator can review, mark ordered, or dismiss them.

This is a stock-tracking and reminder tool, not a prescribing system. Enter instructions exactly as prescribed. It must not recommend, change, or discontinue a dose. If a medicine supply is running low, contact the pharmacist or prescribing clinician promptly.

## Architecture

- **GitHub Pages** serves the static administrator interface: a tabbed dashboard (Medicines, Purchases & refills, Devices) with in-page confirmation/input dialogs in place of browser prompts, and a light/dark theme toggle.
- **Cloudflare Worker** provides the authenticated API and scoped device snapshot endpoint.
- **Cloudflare D1** stores shared family records and device credential hashes.
- **Android (Kotlin + native RemoteViews app widget)** provides an in-app administrator dashboard entry, a separate read-only family-user mode, medicine cards with refill requests, encrypted local cache, background sync and local refill notifications.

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
| Read-only device provisioning, member PIN hashing and pairing and revocation | Implemented |
| Device-originated refill requests, admin review and duplicate-pending guard | Implemented in current feature branch; validation pending |
| Web dashboard tabbed layout (Medicines / Purchases & refills / Devices), in-page modals replacing browser prompt/confirm/alert dialogs, and light/dark theme toggle | Implemented (PR #15) |
| Android role-selection screen that swaps to a focused Admin or Family-user screen instead of showing both at once, with centered text throughout and a clear gap between the two role buttons | Implemented in current feature branch; validation pending |
| Admin dashboard WebView screen respects the status bar/navigation bar insets so the back link and the web dashboard's own title/theme-toggle/connection row are never drawn underneath the system bars | Implemented in current feature branch; validation pending |
| Web dashboard topbar (title, theme toggle, connection status) and the administrator welcome row (name, Sign out) stack cleanly on narrow phone widths instead of overlapping | Implemented in current feature branch; validation pending |
| Custom Android launcher icon (medical cross on blue, adaptive icon with monochrome support) replacing the default Android robot icon | Implemented in current feature branch; validation pending |
| Android home-screen widget: resizable, scrollable medicine-card grid; one column when narrow and two columns when wide; status chips and per-card refill requests | Implemented; CI build and schema checks passed (run #138); physical-device resize testing pending |
| Android admin/user mode selection and member-grouped medicine cards | Implemented in current feature branch; validation pending |
| Colourful Android pairing screen, built-in API URL, encrypted device credential/cache and on-demand sync | Implemented in current feature branch; validation pending |
| Six-hour network-constrained background sync and local refill notifications | Implemented (PR #5) |
| Production Worker deployment and initial administrator/device flow | Deployed and manually smoke-tested; full security and Android-device verification remains |

**Do not rely on reminders as a substitute for checking medicine supply or following the prescription.** The administrator registration, login, family-member creation, medicine creation, purchase-order receipt and device-token provisioning flows have been smoke-tested in the deployed environment. The refill-request feature requires migration 0008 and Worker deployment before it is available in production. The updated admin/user mode selection, refill-request flow, resizable widget grid, offline behavior, notification permission and revocation behavior require device-level verification after the new signed APK is installed.

## Validation

GitHub Actions checks Worker and frontend JavaScript syntax, tests PIN hashing/verification, bearer-token parsing and six-digit member PIN validation, runs refill/expiry boundary tests, applies all D1 migrations to SQLite (including personal PIN pairing, device provisioning/revocation, refill request deduplication and purchase receipt uniqueness), and builds the Android debug APK. The Android job uploads `medicine-manager-android-debug` as a downloadable Actions artifact for 30 days. A separate release workflow publishes signed APKs to GitHub Releases when the permanent signing key is configured; the app checks for newer release versions when opened. Android stores the device token and cached snapshot encrypted using an Android Keystore AES-GCM key. It syncs on demand and approximately every six hours when network connectivity is available. Local stock notifications are evaluated after a successful sync and require Android notification permission. A green CI run does not replace Cloudflare deployment checks or end-to-end security testing.

## Deployment and first-time setup

1. Confirm the dedicated Cloudflare D1 database `medicine-manager-data` and ID in `worker/wrangler.toml`.
2. In GitHub repository **Settings → Secrets and variables → Actions**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The API token should be scoped to this Cloudflare account with **Workers Scripts: Edit** and **D1: Edit** permissions. Never commit or paste these values into source files.
3. Configure Worker secrets `BOOTSTRAP_KEY` and `PIN_PEPPER` in Cloudflare. These remain Worker runtime secrets and are separate from the GitHub deployment credentials.
4. Open **Actions → Deploy medicine API to Cloudflare → Run workflow**. This workflow applies pending remote D1 migrations first, then deploys `medicine-manager-api`. Check both steps are green before using the updated API.
5. Test the Worker health endpoint. New families register through the administrator website with a family name, first family member and unique 4-digit PIN; the one-time bootstrap endpoint is retained only for controlled legacy setup.
6. Configure the deployed Worker URL for the GitHub Pages administrator interface.
7. Verify PIN login, family isolation, lockout, session expiry, CORS and admin write permissions with test records.
8. Sign in to the administrator dashboard. Open the Medicines tab, expand the family member card, choose **Edit member**, and set a six-digit PIN. The member enters that PIN in Family member mode on their own phone; the app receives a long-lived device credential.
9. Download the `medicine-manager-android-debug` artifact from a successful **Validate project** workflow run (Actions → run → Artifacts), extract the ZIP, and install `app-debug.apk` on the family phone. This is a debug/test APK, not a Play Store release. The production Worker URL is built into the app; enter the six-digit personal PIN set by the administrator and tap **Connect family widget**.
10. Open the app and choose **Admin** for the embedded 4-digit-PIN dashboard, or **Family user** to pair with the administrator-set 6-digit personal PIN. The family-user mode exposes sync controls only. New family members can be added without a PIN; the administrator sets their six-digit PIN later from Edit member. Add the Medicine Manager widget using the Android home-screen widget picker. Grant notification permission if local refill alerts are wanted.
11. Verify six-digit PIN validation, invalid-attempt throttling, revoked-device HTTP 401, read-only route restrictions, one-pending-refill-request behavior, admin request review, offline cached snapshots and notifications after sync.

Never put the PIN, bootstrap key, device token, session token or medicine information in GitHub issues, commits, screenshots or public logs. PIN-only accounts have no self-service recovery; a forgotten PIN currently requires a controlled administrator recovery process.

## Downloading the Android test APK

After this change is merged, every successful **Validate project** run builds `android/app/build/outputs/apk/debug/app-debug.apk` and publishes it as the `medicine-manager-android-debug` workflow artifact. Open GitHub → **Actions** → the latest successful **Validate project** run → **Artifacts** → `medicine-manager-android-debug`; download and extract the ZIP to obtain `app-debug.apk`. The artifact is retained for 30 days. GitHub requires you to be signed in with repository access to download it. Install the APK on the Android phone, allow installation from that download source when Android prompts, open Medicine Manager and enter the six-digit personal PIN that the administrator set in that member's **Edit member** form. The app already knows the production Worker URL and securely receives its device credential after pairing. Then add the widget from the phone's home-screen widget picker. Never share the token or APK containing configured credentials; the APK itself does not embed the device token.

## Development approach

Keep this README updated as implementation and deployment status changes. Do not merge a feature until its required checks pass and the changes have been reviewed.

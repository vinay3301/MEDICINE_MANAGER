# MEDICINE_MANAGER

A family-oriented medicine stock tracker and refill reminder. The administrator maintains medicine records; family members are intended to receive read-only information through an Android home-screen widget.

## Product boundaries

- The administrator signs in with a 4-digit PIN.
- Family members do not use the administrator website or edit records.
- Medicine stock is tracked in **tablets**, including partial sheets.
- Remaining days are estimated from available tablets and the prescribed tablets-per-dose and doses-per-day values.
- Refill status uses a configurable lead time (default: 2 days); days remaining are calculated from the recorded stock and prescribed daily tablet use.
- Expiry dates are flagged when expired or within 30 days; the dashboard summary counts each medicine needing attention once.
- Stock adjustments require a reason and are recorded in the stock movement history.
- Archiving a medicine preserves its historical records.

This is a stock-tracking and reminder tool, not a prescribing system. Enter instructions exactly as prescribed. It must not recommend, change, or discontinue a dose. If a medicine supply is running low, contact the pharmacist or prescribing clinician promptly.

## Architecture

- **GitHub Pages** serves the static administrator web interface.
- **Cloudflare Worker** provides the authenticated API.
- **Cloudflare D1** stores shared family records.
- **Android (Kotlin + Jetpack Glance)** is the planned native read-only widget and local reminder client.

The Pages repository is public, so it must contain only public application code. Medicine records, PIN hashes, session tokens, and deployment secrets must stay out of Git.

## Repository layout

- `database/migrations/` — D1 schema migrations
- `worker/` — Cloudflare Worker API and Wrangler configuration
- `web/` — GitHub Pages administrator interface
- `android/` — Android app and widget
- `docs/` — architecture and operational notes

## Current implementation status

| Area | Status |
|---|---|
| Initial D1 schema and PIN-authentication foundation | Implemented; merged to `main` |
| GitHub Pages workflow | Implemented |
| Administrator medicine create/edit/archive UI and API | Implemented; merged in PR #2 |
| Stock adjustment with audit movement | Implemented; merged in PR #2 |
| Days-remaining and refill status display | Implemented; merged in PR #2 |\n| Refill and expiry warning summary with tested date/stock boundaries | Implemented in PR #4; awaiting review and validation |
| Purchase orders, cancellation, receipt confirmation and received-stock audit | Implemented; merged in PR #3 |
| Android read-only widget and device provisioning | Scaffolding only; not implemented |
| Local notifications and background sync | Not implemented |
| Production deployment and end-to-end security verification | Not completed |

**Do not enter real medicine records or rely on reminders yet.** The Worker has not been deployed/configured for this feature, and the web app intentionally remains disconnected until its API URL and secrets are set.

## Development validation

The GitHub Actions validation workflow checks Worker and frontend JavaScript syntax, runs automated refill/expiry boundary tests, applies the SQL migrations to SQLite for schema validation, and builds the Android debug app. Purchase receipt processing records actual tablets received and prevents a purchase item from adding stock more than once. Reminder calculations are currently shown in the administrator dashboard; scheduled Android notifications, widget delivery and background sync are not implemented. A green CI run does not replace Cloudflare deployment checks or end-to-end security testing.

## Deployment prerequisites

Before using the application:

1. Confirm the dedicated Cloudflare D1 database `medicine-manager-data` and its ID in `worker/wrangler.toml`.
2. Configure strong Worker secrets `BOOTSTRAP_KEY` and `PIN_PEPPER` using Cloudflare's secret settings. Never commit secret values.
3. Review and apply all D1 migrations.
4. Deploy the Worker and test its health endpoint.
5. Perform one-time family/admin bootstrap using the protected setup key; choose a private 4-digit administrator PIN.
6. Configure the deployed Worker URL for the GitHub Pages frontend.
7. Verify authentication, family-level data isolation, rate limiting, read/write permissions, session expiry and CORS using non-production test records before entering real data.

The first-time setup key must be kept private and the bootstrap endpoint must only be used once. Do not put the PIN, bootstrap key, session token, or medicine information in GitHub issues, commits, screenshots, or public logs.

## Development approach

Work is delivered in small pull requests. Update this README whenever implementation scope, setup requirements, validation, or deployment status changes. Do not merge a feature until its required checks pass and the changes have been reviewed.

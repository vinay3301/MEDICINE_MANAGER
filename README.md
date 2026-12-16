# MEDICINE_MANAGER

A private, family-oriented medicine stock and refill reminder system.

## Stack

- **GitHub Pages**: responsive web dashboard
- **Cloudflare Worker**: authenticated API
- **Cloudflare D1**: shared family medicine records
- **Kotlin Android app**: Jetpack Glance home-screen widget, local cache and reminders

## Repository layout

- `database/migrations/`: D1 schema migrations
- `worker/`: Cloudflare Worker API
- `web/`: GitHub Pages dashboard
- `android/`: native Android widget/app (next implementation phase)
- `docs/`: architecture and operational notes

## Safety boundary

This is a stock-tracking and refill reminder tool only. It does not prescribe, recommend, or change medicines or doses. Enter schedules exactly as provided by the prescribing clinician. If a supply is running low, contact the pharmacist/doctor promptly; do not stop or alter prescribed treatment based on this app.

## Setup status

The initial D1 schema, Worker authentication/read API foundation and web dashboard shell have been committed. This is **not yet production-ready**: write endpoints, robust session lifecycle, Android app/widget, automated tests and deployment configuration still need implementation and validation.

Before deployment:
1. Create a new, dedicated Cloudflare D1 database named `medicine-manager-data`.
2. Replace the placeholder database ID in `worker/wrangler.toml`.
3. Set a strong Worker secret named `BOOTSTRAP_KEY`.
4. Apply migrations and deploy the Worker.
5. Use the one-time setup endpoint to create the first family and administrator. Keep the bootstrap key and administrator password private.
6. Set the Worker URL in `web/app.js` and configure GitHub Pages.

No medicine records, passwords, or API secrets belong in this repository.

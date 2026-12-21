# PROJECT STATE | Solar AI Expert
Project: Solar AI Expert
Repo URL: https://github.com/SalesHearS/solar-ai-expert-app (private)
Branch/commit: main — see `git log`; milestone commits M0 → M7
Environment: local + Firebase Emulator Suite + GitHub Actions CI. No staging/production project yet.
Release state: **DEMO_ONLY**
Last updated: 2026-12-21 (Asia/Ho_Chi_Minh 2026-12-22 early morning)

## Decisions
- English-only UI/docs/PDF via i18n keys (`en` active, `vi` reserved, falls back to English).
- React 19 + TypeScript 6 + Vite 8 PWA; Firebase Auth (Google), Firestore + Security Rules, Cloud Functions v2
  (`asia-southeast1`) for every trusted write (quote versions, notifications, audit, model runs).
- Pure deterministic engine (`src/engine`) and domain (`src/domain`) shared by browser, functions and tests.
- Two data adapters behind one interface: DEMO (`localStorage`, synthetic fixtures, watermarked) and Firestore.
- Quote snapshot hash: SHA-256 over canonical JSON (`sorted-keys-json-v1`); versions are create-only.
- Finance assumptions/discounts come from CFO-managed tenant settings on the server, never from the client.
- No export revenue counted. Self-use UNVERIFIED without a full year of interval data.
- AI bill extraction: Claude (`claude-opus-5-5`) server-side, JSON-schema output, server-side refusal fallback,
  zod re-validation, human confirmation before use.
- Repository name: the user's own `solar-ai-expert` repo was not reachable by the Claude GitHub App, so the
  work lives in `SalesHearS/solar-ai-expert-app`, created at the user's request.

## Completed (evidence only)
Files: `src/engine/*` (geometry, roof, electrical, energy, bess, tariff, finance, pricebook, yieldModel, time,
candidates), `src/domain/*` (leads, dedup, followup, tasks, audit, quote, pdf, csv, survey, server, pvgis, ocr),
`src/data/*`, `src/ui/*` (leads, lead detail, 7-step survey wizard, follow-ups, tasks, catalog & prices,
approvals, audit), `functions/src/*`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`,
`.github/workflows/{ci,deploy}.yml`, `docs/*`, `scripts/*`, `tests/*`.

Test commands and output (this machine, `npm run verify` → `docs/TEST_REPORT.md`):
| Gate | Result |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npx vitest run` (89 unit + 6 React integration) | PASS — 95/95 |
| `npm run test:rules` (Firestore emulator) | PASS — 20/20 |
| `npm run test:functions` (auth+firestore+functions emulators) | PASS — 5/5 |
| `npm run drill:restore` (export → import → 6 quote hashes) | PASS |
| `npm run build` | PASS |
| `npm run test:e2e` (Playwright 360×800, 1440×900) | NOT_RUN locally (no browser in sandbox); **PASS 4/4 in GitHub Actions** |
| `npm run scan:secrets` | PASS |
| `npm audit --omit=dev --audit-level=high` | PASS (after `@grpc/grpc-js` override) |

GitHub Actions: run 50848565744 (commit 1e8fbf0) — lint, typecheck, 95 tests, 20 rules tests, 5 functions
tests, restore drill and build all PASS on GitHub's runner; e2e FAILED to start (preview server host).
Fixed in d32b0df. **Run 50850056547 (commit d32b0df): every CI step PASS on GitHub**, including Playwright e2e 4/4 (sales flow + role navigation at 360×800 and 1440×900, with no-horizontal-overflow and 44 px tap-target assertions), secret scan and production dependency audit. Latest code commit 769579a: run 50851401083 PASS (all steps).

Working URL: none in Firebase (no project yet). DEMO preview (synthetic data, browser-only, owner-private link):
https://claude.ai/artifact/SPKw3DDxnDipj1HvhMY76p — built with `ARTIFACT=1 npx vite build`; PDF download and
service worker are disabled by the preview frame. Locally: `npm ci && npm run dev`.

## In progress
Milestone: M7 complete except deployment (blocked on credentials).

## Blockers
Missing input/credential: Firebase projects + Google sign-in + deploy service account; Blaze approval and budget;
`ANTHROPIC_API_KEY`; approved catalog/datasheets, pricebook, official tariff with reviewer, CFO finance settings,
discount policy, company quote template, retention period and consent wording, site temperatures. See
`docs/BLOCKERS.md`.
Impact: production quotes are blocked by design (`BLOCKED_REAL_DATA`); cloud functions cannot run.
Safe fallback: DEMO mode with watermarked synthetic data; full emulator test suite.

## Known gaps / backlog
- Full-resolution photo upload needs Cloud Storage (Blaze for new buckets) + storage rules; today photos are
  fingerprinted (SHA-256) and previewed locally only.
- XLSX import not implemented (export to CSV); company PDF/DOCX quote template import not implemented.
- Disputes workflow, dashboard, offline conflict handling, 15-minute TOU billing in the monthly path,
  hourly PVGIS (`seriescalc`), Autodesk workflows: P1/P2, not started.
- Reminder delivery is in-app only (no email/SMS/Zalo channel yet).
- `serverRunReminders` scans all leads per tenant; switch to a collection-group query on `followups`
  (index already defined) before tenants grow large.
- Vietnamese localization awaits explicit authorisation.

## Next three actions
1. Create the Firebase staging project and follow `docs/FIREBASE_SETUP.md` steps 1–8; run the staging smoke test.
2. Load the approved catalog, pricebook (CFO approval in app) and an official tariff; set `settings/finance`.
3. Run a production-style restore drill on staging and obtain engineer + CFO sign-off before production.

## Continuation instruction
Read this state file and the package in `docs/spec/`. Do not rewrite completed work. Implement the first
remaining task with real files, run `npm run verify`, and update this state file. Never label a test PASS
unless executed.

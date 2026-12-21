# PROJECT STATE | Solar AI Expert
Project: Solar AI Expert
Repo URL: https://github.com/SalesHearS/solar-ai-expert-app (private)
Branch/commit: main — see `git log`; milestone commits M0 → M7, then engine 1.1 and CRM/collaboration commits
Environment: local + Firebase Emulator Suite + GitHub Actions CI. No staging/production project yet.
Release state: **DEMO_ONLY**
Last updated: 2026-12-22 (Asia/Ho_Chi_Minh), engine 1.1.0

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
- Engine 1.1: each roof orientation on its own MPPT; export limit / zero-export with curtailment; hourly SOC battery
  dispatch with battery savings, degradation and replacement; Balanced = most self-sufficiency within 10 % of best
  NPV; battery for savings only when measured interval data shows positive incremental NPV; IRR reported only for a
  unique root (NPV scan).
- CRM KPIs use issued quote headers only (`latest_value_vnd` = Balanced total of the latest version) and the lead's
  append-only `status_history` (funnel counts every stage reached, including leads later lost).
- Collaboration: task hand-over (note required, back to open), immutable task comments, @mentions notify only
  members who can already open the lead/task.
- Notifications: in-app + outbox with idempotency keys; Telegram/Zalo are SIMULATED adapters only (no tokens, no
  network); channels disabled by default, DEMO enables simulated routes. See `docs/NOTIFICATIONS.md`.
- All testing is simulated and free (emulators, mocks, CI); no paid service is used.
- Dispute cases: evidence frozen into the case with a SHA-256; subject frozen (`dispute_id`) in app and rules;
  manager assigns an independent reviewer; one appeal within 7 days, decided by a different reviewer.
- Offline survey drafts: AES-GCM with a non-extractable key in IndexedDB, per user, wiped on sign-out; on sync a
  newer server copy is a conflict that the person resolves explicitly.
- DEMO simulators run the real PVGIS adapter (normal, timeout, HTTP 503) and a low-confidence OCR that must be
  confirmed; results are labelled DEMO/simulated and never VERIFIED.
- Firestore rules now enforce the lead pipeline graph (no stage skipping; reopen to qualified by a manager only)
  and active assignees for tasks.
- UI review: CI prints full-page tour screenshots into the job log; reviewed 69 screenshots at 320/360/1440 and
  fixed the phone navigation, money tiles and tables.
- Repository name: the user's own `solar-ai-expert` repo was not reachable by the Claude GitHub App, so the
  work lives in `SalesHearS/solar-ai-expert-app`, created at the user's request.

## Completed (evidence only)
Files: `src/engine/*` (geometry, roof, electrical, energy, bess, tariff, finance, pricebook, yieldModel, time,
candidates), `src/domain/*` (leads, dedup, followup, tasks, audit, quote, pdf, csv, survey, server, pvgis, ocr),
`src/domain/{crm,notify}.ts`, `src/data/*`, `src/ui/*` (inbox, KPI dashboard with per-rep table, kanban pipeline
with search/filters, leads, lead detail with activity timeline and lead tasks, 7-step survey wizard with layout,
monthly, cash-flow, battery and sensitivity charts, follow-ups, tasks with comments and hand-over, catalog & prices,
approvals, audit + channel outbox), `functions/src/*`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`,
`.github/workflows/{ci,deploy}.yml`, `docs/*`, `scripts/*`, `tests/*`.

Test commands and output (this machine, `npm run verify` → `docs/TEST_REPORT.md`):
| Gate | Result |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npx vitest run` (142 unit incl. 9 property-based + 10 React integration) | PASS — 152/152 |
| `npm run test:rules` (Firestore emulator) | PASS — 30/30 |
| `npm run test:functions` (auth+firestore+functions emulators, callables, notification triggers, concurrent issuance) | PASS — 8/8 |
| `npm run drill:restore` (export → import → 6 quote hashes) | PASS |
| `npm run build` | PASS |
| `npm run test:e2e` (Playwright 320×640, 360×800, 1440×900; flows + visual tour of every page per role) | NOT_RUN locally (no browser in sandbox); **PASS 15/15 in GitHub Actions** (run 50867529484) |
| `npm run scan:secrets` | PASS |
| `npm audit --omit=dev --audit-level=high` | PASS (after `@grpc/grpc-js` override) |

GitHub Actions: run 50848565744 (commit 1e8fbf0) — lint, typecheck, 95 tests, 20 rules tests, 5 functions
tests, restore drill and build all PASS on GitHub's runner; e2e FAILED to start (preview server host).
Fixed in d32b0df. **Run 50850056547 (commit d32b0df): every CI step PASS on GitHub**, including Playwright e2e 4/4 (sales flow + role navigation at 360×800 and 1440×900, with no-horizontal-overflow and 44 px tap-target assertions), secret scan and production dependency audit. Latest code commit 769579a: run 50851401083 PASS (all steps).

Engine/CRM phase on GitHub: run 50860503687 (commit f2adf81) every step PASS, including e2e 6/6 (sales flow, role
navigation and the manager CRM flow: sample pipeline, dashboard, kanban, inbox, outbox, at both viewports with
overflow and 44 px tap-target checks). Docs + trigger-test commit f4e1330: run 50862185345 PASS (all steps). Review/disputes/offline phase: runs
50865262983 (a6f1fe6), 50866160759 (29e0062) and 50867529484 (e1fa191) and 50868251063 (641763f) PASS, with e2e 15/15.

Working URL: none in Firebase (no project yet). DEMO preview (synthetic data, browser-only, owner-private link):
https://claude.ai/artifact/SPKw3DDxnDipj1HvhMY76p — built with `ARTIFACT=1 npx vite build`; PDF download and
service worker are disabled by the preview frame. Locally: `npm ci && npm run dev`.

## In progress
Milestone: M7 complete except deployment (blocked on credentials). Engine 1.1, CRM/collaboration, disputes, offline
drafts and simulated PVGIS/OCR complete in DEMO and emulators. Test mapping: `docs/TEST_MATRIX.md`.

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
- 15-minute TOU billing in the monthly path, hourly PVGIS
  (`seriescalc`), Autodesk workflows: P1/P2, not started.
- Telegram (group per project) and Zalo (sales group) are simulated only; real adapters need a bot token, chat ids,
  a Zalo OA with API approval and tokens (`docs/NOTIFICATIONS.md`). Email/SMS not designed.
- Pipeline drag-and-drop is a per-card stage menu (accessible on mobile); no drag gesture.
- `crmData()` reads quote headers and follow-ups per lead (rule-safe but N reads); add a summary collection or
  collection-group queries before large tenants.
- Battery dispatch is self-consumption only (no TOU arbitrage from the grid); string design remains a screening check.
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

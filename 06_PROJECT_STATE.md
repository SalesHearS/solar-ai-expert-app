# PROJECT STATE | Solar AI Expert
Project: Solar AI Expert
Repo URL: https://github.com/SalesHearS/solar-ai-expert-app (public since 2026-12-22)
Branch/commit: main — see `git log`; milestone commits M0 → M7, then engine 1.1 and CRM/collaboration commits
Environment: local + Firebase Emulator Suite + GitHub Actions CI + GitHub Pages (DEMO). Official free (Spark) project: waiting for the owner to create it.
Release state: **DEMO_ONLY**
Last updated: 2026-12-22 14:00 (Asia/Ho_Chi_Minh), engine 1.1.0

## Decisions
- Vietnamese authorised by the owner on 2026-12-22: full `vi` catalog typed against `en` (a missing key fails the
  typecheck); Vietnamese is the default with a Tiếng Việt / English switch remembered per device. Docs, code and the
  internal PDF stay English. Some service error messages and chart captions are still English.
- Customer PDF redesigned after reviewing the owner's draft quotes (see the review doc): page 1 is a decision summary
  (three options side by side, Balanced recommended, one all-in price each, next steps); detail pages show scope without
  unit prices or internal codes; assumptions, versions and hash come last. Deviation from 02_PRODUCT_REQUIREMENTS: the
  customer BOM shows scope and quantities without unit prices; unit prices, cost and margin are in the internal PDF.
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
- Document sync: issued quote PDFs, meeting/contact notes and the survey summary are filed per customer
  (`<root>/<Customer (lead id)>/Quotes|Notes|Survey`) with content-hash idempotency, versioned names on change,
  3 attempts, server-only `doc_sync` records, a `file` timeline entry and audit. Google Drive and OneDrive are
  SIMULATED adapters only; the Cloud Function has none configured, so it records `skipped`. Admin picks the
  provider. See `docs/DOCUMENT_SYNC.md`.
- CFO commercial policy: sales may request a discount (with a reason) at issuance; it is inside the hashed quote.
  Within the CFO's max-discount / min-margin thresholds the commercial approval is recorded as approved by policy;
  outside them it waits for the CFO with reasons and a notification. No policy → every quote needs the CFO. The
  DEMO seed has clearly labelled DEMO thresholds (5 % / 10 %), not company policy. Hard cap: 50 % of any option.
- Workflow automation (2026-12-22): issuing a quote books the 3-day call-back automatically when none is
  scheduled; Inbox opens with "To do today" (one most-urgent action per open customer: overdue call-back, call back
  today, quoted with no call-back, no next step, no update for 7+ days) with one-tap book/move buttons; Dashboard has
  a team view for the sales lead (CSMO = manager role; DEMO user "Demo CSMO") ranking reps by what is slipping, with
  a one-tap Nudge that creates a high-priority task due tomorrow listing the customers to update.
- Managers can move all open leads and tasks of one person to another active member (leave, departure);
  dispute-frozen and closed items stay; each move is audited and notified.
- Each quote version exports the Balanced option's preliminary panel layout as an R12 DXF in metres (layers
  ROOF_OUTLINE, WALKWAYS, OBSTACLES, MODULES, TEXT). Shading loss per roof plane already existed; now tested.
- Stored English text (engine issues, option explanations, CFO policy reasons, activity lines, notifications) is
  translated only when shown (`src/i18n/stored.ts`); records and hashed quote snapshots stay in English so hashes and
  audits never change, and unknown text is shown unchanged. Found in the owner-requested A→Z walkthrough as Sales,
  CSMO and CFO on the live site (2026-12-22), with five more fixes: roof names instead of ids in string plans, live
  approval state on quote versions, follow-ups refresh after issuing, the team view refreshes after new data,
  Nudge also lists overdue tasks, and pending approvals sort first.
- Official release runs on the **free Firebase Spark plan** (owner's choice, 2026-12-22: "free first, buy later").
  No Cloud Functions: the browser runs the server steps (`sparkServerApi` = `browserServerApi` over Firestore) and
  `firestore.spark.rules` (generated from `firestore.rules` by `scripts/spark-rules.mjs`; CI checks it is current)
  binds every write to the caller: versions only by their issuer, approvals pending or policy-approved only without a
  discount, audit/notifications only as yourself. Any discount goes to the CFO on Spark. Reminders run in the browser
  at most hourly per person (`AutoReminders`). Hosting: Firebase Hosting `<project>.web.app` via
  `.github/workflows/deploy-spark.yml` (secrets FIREBASE_SERVICE_ACCOUNT, OWNER_EMAIL; public web config committed as
  `deploy/firebase.web.json`). GitHub Pages stays the DEMO training site. Blaze path (`firebase.json`, functions) unchanged.
- People join by invitation: an admin invites an email with a role on the Team page (or `provision.mjs --invite`);
  the first Google sign-in with that verified email claims it (`claimInvite`), enforced by rules.
- Official EVN retail tariffs (Decision 2892/QĐ-BCT, effective 2026-11-01; TOU hours per 963/QĐ-BCT; VAT 8% to
  2026-12-31 then 10%) are built in for 15 customer groups (`src/fixtures/evnTariffs.ts`); they load unreviewed and
  only the CFO can mark one reviewed. The engine picks the version in force on the quote date.
- The CFO sets finance assumptions (period, NPV rate, price scenario, degradation, O&M, contingency, daytime load share,
  inverter replacement) in the app; every new quote uses them. Leads and quotes export to CSV (formula-safe, UTF-8 BOM).
  Real project files can be imported in the official app (data stays in Firestore, never in the repo).
- Sales flow lightened after the owner found it stressful (2026-12-22): survey in 5 screens, quick monthly
  consumption (VND or kWh, one figure per month or one for all, marked as an estimate), yields and options run
  automatically, a "Next step" card on each customer. Yield order in the official app: PVGIS via the server
  (paid plan) → cached PVGIS grid (`pvgis-grid.yml`; PVGIS was unreachable from GitHub and from the office browser
  on 2026-12-22, so the grid is still empty) → NASA POWER climatology + transposition model (browser call,
  labelled UNVERIFIED: check against PVGIS before signing).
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
| `npx vitest run` (157 unit incl. 9 property-based + 11 React integration) | PASS — 168/168 |
| `npm run test:rules` (Firestore emulator) | PASS — 32/32 |
| `npm run test:functions` (auth+firestore+functions emulators, callables, notification triggers, concurrent issuance) | PASS — 9/9 |
| `npm run drill:restore` (export → import → 6 quote hashes) | PASS |
| `npm run build` | PASS |
| `npm run test:e2e` (Playwright 320×640, 360×800, 1440×900; flows + visual tour of every page per role) | NOT_RUN locally (no browser in sandbox); **PASS in GitHub Actions** (see runs below) |
| `npm run scan:secrets` | PASS |
| `npm audit --omit=dev --audit-level=high` | PASS (after `@grpc/grpc-js` override) |

GitHub Actions: run 50848565744 (commit 1e8fbf0) — lint, typecheck, 95 tests, 20 rules tests, 5 functions
tests, restore drill and build all PASS on GitHub's runner; e2e FAILED to start (preview server host).
Fixed in d32b0df. **Run 50850056547 (commit d32b0df): every CI step PASS on GitHub**, including Playwright e2e 4/4 (sales flow + role navigation at 360×800 and 1440×900, with no-horizontal-overflow and 44 px tap-target assertions), secret scan and production dependency audit. Latest code commit 769579a: run 50851401083 PASS (all steps).

Engine/CRM phase on GitHub: run 50860503687 (commit f2adf81) every step PASS, including e2e 6/6 (sales flow, role
navigation and the manager CRM flow: sample pipeline, dashboard, kanban, inbox, outbox, at both viewports with
overflow and 44 px tap-target checks). Docs + trigger-test commit f4e1330: run 50862185345 PASS (all steps). Review/disputes/offline phase: runs
50865262983 (a6f1fe6), 50866160759 (29e0062) and 50867529484 (e1fa191) and 50868251063 (641763f) PASS, with e2e 15/15.
Final round: 50871781979 (99f1046, document sync) and 50872667176 (e76db61, CFO policy) PASS. 50873416137 (45c3b2d)
FAILED in the new tour step (it clicked the New lead link); fixed in cb09c24: run 50874676284 PASS (every step, e2e 15/15 with the new documents and CFO tour screens).

Working URL: https://saleshears.github.io/solar-ai-expert-app/ (GitHub Pages, DEMO mode, browser-only data; the repo was
made public by the owner on 2026-12-22; every deploy is smoke-tested by `.github/workflows/pages.yml`, live click-through
run 50976325930 PASS). No Firebase project yet. DEMO preview (synthetic data, browser-only, owner-private link):
https://claude.ai/artifact/SPKw3DDxnDipj1HvhMY76p — built with `ARTIFACT=1 npx vite build`; PDF download and
service worker are disabled by the preview frame. Locally: `npm ci && npm run dev`.

## In progress
Milestone: M7 complete except deployment (blocked on credentials). Engine 1.1, CRM/collaboration, disputes, offline
drafts, simulated PVGIS/OCR, document sync (simulated), CFO thresholds, work hand-over and DXF export complete in DEMO and emulators. Test mapping: `docs/TEST_MATRIX.md`.

## Blockers
Missing input/credential: Firebase projects + Google sign-in + deploy service account; Blaze approval and budget;
`ANTHROPIC_API_KEY`; approved catalog/datasheets, pricebook, official tariff with reviewer, CFO finance settings,
CFO discount/margin thresholds, Telegram/Zalo credentials, Google Drive or Microsoft 365 app access and root folder, company quote template, retention period and consent wording, site temperatures. See
`docs/BLOCKERS.md`.
Impact: production quotes are blocked by design (`BLOCKED_REAL_DATA`); cloud functions cannot run.
Safe fallback: DEMO mode with watermarked synthetic data; full emulator test suite.

## Known gaps / backlog
- Full-resolution photo upload needs Cloud Storage (Blaze for new buckets) + storage rules; today photos are
  fingerprinted (SHA-256) and previewed locally only.
- XLSX import not implemented (export to CSV); company PDF/DOCX quote template import not implemented.
- 15-minute TOU billing in the monthly path, hourly PVGIS
  (`seriescalc`), Autodesk workflows: P1/P2, not started.
- Google Drive / OneDrive: simulated only; real adapters need a service account or Entra app registration, a
  shared drive/site ID and a privacy review (`docs/DOCUMENT_SYNC.md`). DXF covers the Balanced option only.
- Telegram (group per project) and Zalo (sales group) are simulated only; real adapters need a bot token, chat ids,
  a Zalo OA with API approval and tokens (`docs/NOTIFICATIONS.md`). Email/SMS not designed.
- Pipeline drag-and-drop is a per-card stage menu (accessible on mobile); no drag gesture.
- `crmData()` reads quote headers and follow-ups per lead (rule-safe but N reads); add a summary collection or
  collection-group queries before large tenants.
- Battery dispatch is self-consumption only (no TOU arbitrage from the grid); string design remains a screening check.
- `serverRunReminders` scans all leads per tenant; switch to a collection-group query on `followups`
  (index already defined) before tenants grow large.
- Vietnamese: remaining English service error messages and chart captions; technical assumptions print in English
  inside the Vietnamese customer PDF.

## Next three actions
1. Owner creates the free Firebase project per `docs/FIREBASE_SETUP.md` § 0, adds the two GitHub secrets and sends the
   public web config; commit `deploy/firebase.web.json`, let `deploy-spark.yml` deploy and smoke-test `<id>.web.app`.
2. Owner signs in (admin), invites the team; CFO loads and reviews the EVN tariffs, sets finance assumptions and
   thresholds; load the approved catalog and pricebook; import the real projects file privately.
3. Full Sales → CSMO → CFO run on the official site before Sunday 2026-12-27.

## Continuation instruction
Read this state file and the package in `docs/spec/`. Do not rewrite completed work. Implement the first
remaining task with real files, run `npm run verify`, and update this state file. Never label a test PASS
unless executed.

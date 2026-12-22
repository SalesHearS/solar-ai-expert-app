# Test matrix: 05_TESTS.md and 11_RELEASE_CHECKLIST.md, line by line

Every row names the test that proves it. "Emulator" tests run in the Firebase Emulator Suite (no cloud project, no
cost); "CI" means GitHub Actions on every push. Nothing here calls a paid or external service.

## 05_TESTS.md

| Required test | Expected | Evidence (file › test) | Status |
|---|---|---|---|
| Unauthenticated lead read | DENY | `tests/rules/firestore.rules.test.ts` › DENY unauthenticated lead read | PASS (emulator) |
| Sales A reads unassigned Sales B lead | DENY | rules › ALLOW owner read; DENY Sales A reading unassigned Sales B lead; DENY list query | PASS (emulator) |
| Cross-tenant read/write | DENY | rules › DENY cross-tenant read and write | PASS (emulator) |
| Missing, negative or expired pricebook | Quote blocked | `tests/unit/quote-server.test.ts` › is blocked … missing/expired pricebook; `finance-tariff-pricebook.test.ts` (negative price gate); `engine-options.test.ts` › blocks without a pricebook | PASS |
| Pricebook changes after quote issue | Old snapshot unchanged | quote-server › a pricebook change after issue does not alter the issued snapshot | PASS |
| Concurrent quote issuance | Unique versions and audit | quote-server › concurrent issuance yields unique versions, each audited; `tests/functions/callables.emulator.test.ts` › concurrent issuance against real Firestore | PASS (unit + emulator) |
| Roof 0 m² / negative / tilt 91 / azimuth 360 | Validation failure | `geometry.test.ts`, `engine-options.test.ts` › blocks … invalid roof | PASS |
| Obstructions exceed roof | No negative capacity | `geometry.test.ts`; `properties.test.ts` › placements never overlap obstacles | PASS |
| One bill, no hourly load | Self-use marked unverified | `engine-options.test.ts` › three options (selfUseState UNVERIFIED) | PASS |
| PV greater than interval load | Self-use ≤ load, export ≥ 0 | `engine-options.test.ts` › hourly self-use never exceeds load; `properties.test.ts` › energy balance | PASS |
| BESS SOC outside bounds | Reject or safe clamp with reason | `energy-bess.test.ts`; `properties.test.ts` › battery keeps SOC in bounds | PASS |
| AI/PVGIS timeout | Preserve survey, manual fallback | `adapters.test.ts` › timeout returns a fallback; `simulated.test.ts`; integration › DEMO simulations (PVGIS outage keeps the survey) | PASS |
| Incorrect OCR kWh | Human confirmation required | `adapters.test.ts` › bill stays unconfirmed; `simulated.test.ts` › excluded until confirmed; integration › simulated OCR bill needs confirmation | PASS |
| Task lifecycle | Creator, assignee, evidence and audit | `crm.test.ts` › assignee starts; submit needs evidence…; rules › tasks; `collab-crm.test.ts` › hand-over audited | PASS |
| Follow-up 3/7/15/30 and custom date | Correct Asia/Ho_Chi_Minh schedule | `crm.test.ts` › 3/7/15/30 days …; custom date overrides | PASS |
| Scheduler repeated | No duplicate notification | `crm.test.ts` › scheduler; quote-server › notifies due follow-ups once; `collab-crm.test.ts` › outbox idempotent | PASS |
| Won/lost/disqualified | Routine reminders suppressed | `crm.test.ts` › won/lost/disqualified suppress; quote-server › won leads stop routine reminders | PASS |
| Backup restore | Verified restored data and hashes | `tests/drill/*` (`npm run drill:restore`: export → import → hash verification) | PASS (emulator) |
| Mobile 360px | No horizontal overflow or inaccessible controls | `tests/e2e/*.spec.ts` at 320×640, 360×800, 1440×900 with overflow and 44 px tap-target assertions on every page (tour) | PASS (CI) |

CI order in `.github/workflows/ci.yml`: npm ci → lint → typecheck → Vitest (unit + integration, coverage) →
Firestore rules (emulator) → Cloud Functions (emulator) → restore drill → build → Playwright e2e + visual tour →
secret scan → production dependency audit.

Release blockers from 05_TESTS.md and where they are guarded:
unauthorized access (rules tests, 30+ cases) · secret leak (secret scan, server-only secrets) · mutable issued quote
(create-only versions, hash verify, rules + emulator) · invalid price (pricebook gate, negative/expired/missing SKU)
· energy-balance failure (conservation checks reject results; property tests) · lost customer data (restore drill;
offline drafts kept encrypted until synced) · missing consent (quote issuance blocked) · untested restore (drill in CI).

## 11_RELEASE_CHECKLIST.md

| Item | Evidence | State |
|---|---|---|
| Google login and roles | Firebase Auth + membership docs; rules role tests | Implemented; staging smoke test needs a Firebase project |
| Tenant isolation | rules tests (cross-tenant, inactive member, list queries) | PASS (emulator) |
| Lead CRM / dedup | `crm.test.ts`, integration, e2e; pipeline, KPIs, inbox, collaboration (`collab-crm.test.ts`) | PASS |
| Multi-roof survey / GPS / photos | wizard; per-plane MPPT; photos fingerprinted locally | PASS; binary photo upload needs Cloud Storage (Blaze) |
| Bills / interval CSV / pricebook | `adapters.test.ts` | PASS |
| Three deterministic PV options | `engine-options.test.ts`, `multiplane.test.ts`, `export-bess.test.ts`, `properties.test.ts` | PASS |
| Immutable quote / PDF | quote-server, functions emulator, rules | PASS |
| Follow-up 3/7/15/30/custom with dedup | crm, quote-server | PASS |
| Tasks / evidence / audit | crm, rules, functions emulator (triggers) | PASS |
| CFO approvals | rules (approvals, pricebooks, commercial policy); approvals UI; `commercial.test.ts` (discount/margin thresholds route to CFO; no policy → CFO for all) | PASS (policy thresholds are DEMO until the CFO sets them) |
| Manager hand-over of a person's work | `move-work.test.ts` (open leads/tasks move; closed and dispute-frozen stay; audited, notified) | PASS |
| Document sync (Drive / OneDrive) | `docsync.test.ts`, integration › document sync, rules › document sync records, functions emulator › syncLeadDocuments | PASS on simulated adapters; real Drive/OneDrive not connected |
| Sales workflow automation and team view | `workflow.test.ts` (action ranking, team ranking, auto call-back after quote once, nudge task); integration › To do today | PASS |
| Vietnamese UI and customer PDF | `pdf-customer.test.ts` (vi default, en on request, page structure, no internal economics in the customer renderer); integration › Vietnamese by default + switch; e2e › Vietnamese tour | PASS (e2e in CI) |
| Display-time Vietnamese for stored engine/CRM text; Nudge with overdue tasks | `stored-i18n.test.ts` (activity, issues with roof label, CFO reasons, blocked quote, unknown text unchanged); `workflow.test.ts` › nudge lists overdue tasks | PASS |
| Panel layout DXF / shading per plane | `dxf.test.ts` (well-formed R12, layers, counts, Vietnamese labels); `shading.test.ts` | PASS |
| PVGIS / OCR with fallback | adapters, simulated, claude-ocr (mocked SDK) | PASS on mocks; live APIs not called |
| Free (Spark) mode end to end under the Spark rules: invitations (claim, stranger, double claim, self-escalation blocked), lead → survey → discounted quote → CFO approval, forged approvals/versions blocked, follow-ups, reminders, tasks, team view, nudge, EVN load/review, project import | `npm run test:spark` (6 tests; fail with PERMISSION_DENIED under the Blaze rules, proving enforcement) | PASS |
| EVN tariffs 2892/QĐ-BCT: prices, TOU hours, VAT periods, all schedule items 1–9 (5–9 hidden from quotes), version in force on the quote date | `evn-tariffs.test.ts` | PASS |
| CFO finance settings: defaults, role and range checks, used by new quotes | `finance-settings.test.ts` | PASS |
| Lint / typecheck / unit / integration / e2e | `npm run verify` + CI | PASS (e2e in CI only) |
| Firestore emulator security tests | `npm run test:rules` | PASS |
| PV / BESS / finance golden cases | unit + property tests | PASS |
| No client secrets | `npm run scan:secrets` | PASS |
| Backup restore tested | emulator drill | PASS; production drill pending |
| Mobile 360 px reviewed | automated at 320/360/1440 with screenshots | Automated PASS; **review by a person pending** |
| Privacy / consent reviewed | consent gate implemented | **Counsel review pending** |
| Staging URL smoke-tested | — | **Blocked: no Firebase project** |
| Engineer and CFO production approval | — | **Pending (people)** |

Release state: **DEMO_ONLY**.

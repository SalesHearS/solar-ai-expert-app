# QUALITY ASSURANCE AND RELEASE GATES

CI: npm ci → lint → TypeScript check → Vitest unit → Firestore emulator security tests → integration → Vite build → Playwright e2e at 360x800 and 1440x900 → security scan. Report PASS/FAIL/NOT_RUN with command output; do not invent evidence.

| Test | Expected outcome |
|---|---|
| Unauthenticated lead read | DENY |
| Sales A reads unassigned Sales B lead | DENY |
| Cross-tenant read/write | DENY |
| Missing, negative or expired pricebook | Quote blocked |
| Pricebook changes after quote issue | Old snapshot unchanged |
| Concurrent quote issuance | Unique versions and audit |
| Roof 0 m² / negative / tilt 91 / azimuth 360 | Validation failure |
| Obstructions exceed roof | No negative capacity |
| One bill, no hourly load | Self-use marked unverified |
| PV greater than interval load | Self-use ≤ load, export ≥0 |
| BESS SOC outside bounds | Reject or safe clamp with reason |
| AI/PVGIS timeout | Preserve survey, manual fallback |
| Incorrect OCR kWh | Human confirmation required |
| Task lifecycle | Creator, assignee, evidence and audit |
| Follow-up 3/7/15/30 and custom date | Correct Asia/Ho_Chi_Minh schedule |
| Scheduler repeated | No duplicate notification |
| Won/lost/disqualified | Routine reminders suppressed |
| Backup restore | Verified restored data and hashes |
| Mobile 360px | No horizontal overflow or inaccessible controls |

Release blockers: unauthorized access, secret leak, mutable issued quote, invalid price, energy-balance failure, lost customer data, missing consent or untested restore. Staging only until security, CFO and engineer gates are approved.

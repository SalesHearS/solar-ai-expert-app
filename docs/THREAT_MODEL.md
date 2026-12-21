# Threat model (STRIDE-oriented)

| # | Threat | Asset | Mitigation in this repo | Verified by |
|---|---|---|---|---|
| T1 | Cross-tenant read/write (IDOR) | All tenant data | Every path is `tenants/{tenantId}/…`; Rules require an active membership in that tenant | `tests/rules` cross-tenant cases |
| T2 | Sales A reads/edits Sales B's lead | Leads, surveys, quotes, follow-ups | Rules: sales may access only leads where `owner_uid == uid` or `uid in assignee_uids`; manager/admin scoped reads | `tests/rules` |
| T3 | Unauthenticated access | Everything | Rules deny when `request.auth == null` | `tests/rules` |
| T4 | Quote tampering after issue | Issued quotes | Clients cannot create/update/delete `versions`; server transaction writes once; SHA-256 over canonical JSON; `verifyQuote` | unit + rules tests |
| T5 | Price manipulation | Pricebooks | Only CFO/admin write; approved pricebooks immutable except retirement; quote gate refuses draft/expired/negative/missing | unit + rules tests |
| T6 | Audit erasure | Audit events | Clients cannot write/update/delete `audit_events`; written by functions only | rules tests |
| T7 | Secret leakage | API keys, service accounts | Server-only secrets (Secret Manager); `.gitignore`; `scripts/scan-secrets.mjs` in CI | CI secret scan |
| T8 | Prompt injection via uploaded bills/photos | OCR pipeline | Documents are untrusted; extraction uses a strict JSON schema, no tool use, values never auto-applied; human confirmation required | unit tests (schema, confirmation gate) |
| T9 | OCR misread | Bill kWh | `BILL_OCR_UNCONFIRMED` blocks use until a person confirms | unit tests |
| T10 | Duplicate reminders | Customer experience | Idempotency key per follow-up+due date; server creates `notifications/{key}` with `create()` (fails if exists) | unit tests |
| T11 | PII leakage in logs/audit | Phone, email | Audit redaction masks phone/email and drops token/password/secret keys; `no-console` lint rule | unit tests |
| T12 | Data loss | Firestore | Scheduled exports + restore drill documented in OPERATIONS.md | NOT_RUN (needs project) |
| T13 | Shared device offline exposure | Customer PII | Service worker caches app shell only; DEMO localStorage is labelled and per-browser | review |
| T14 | External API outage (PVGIS, Claude) | Surveys | Survey saved before any call; timeouts + retries; manual yield/bill entry fallback | unit tests |
| T15 | Role escalation via self-edit of membership | Roles | Members cannot write their own membership; only admin; role values whitelisted | rules tests |
| T16 | Forged notifications or chat messages; leaking customer data to a group chat | Users, customer PII | Notifications and outbox are server-written only; recipients only set `read_at`; outbound text redacts phones/e-mails; channels disabled by default; simulated and real messages cannot cross adapters | rules + unit tests |
| T17 | @mention used to pull data to someone without access | Leads, tasks | Only members who can already open the lead/task are notified; comments are immutable and participant-only | unit + rules tests |
| T18 | Hand-over to an outsider or of finished work | Tasks | New assignee must be an active member; only open/in-progress/rejected tasks; note required; audited | rules + unit tests |

Residual risks are tracked in `06_PROJECT_STATE.md` and `docs/RELEASE_CHECKLIST.md`.


## T19 Customer documents leaving the app via Drive/OneDrive

Risk: quote PDFs and notes contain personal data; a wrong folder share exposes them. Controls: sync runs only server-side with lead-access check and rate limit (30/h per user); records are server-written; only admins choose provider/root; no real adapter is configured in this build; turning one on requires a service account/app registration scoped to one shared drive or site, secrets in Cloud Functions secrets, and a privacy review (DOCUMENT_SYNC.md).

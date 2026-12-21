# Architecture

```
┌──────────── Browser (React + TypeScript + Vite PWA) ─────────────┐
│ ui/        pages: Leads, Lead detail, Survey wizard (7 steps),    │
│            Quotes, Tasks, Follow-ups, Catalog & pricebooks, Audit │
│ i18n/      en (default), vi reserved                              │
│ data/      Repository interface                                   │
│   ├─ DemoRepository     localStorage, in-browser "server" logic   │
│   └─ FirestoreRepository Firestore SDK + callable functions       │
│ engine/    PURE deterministic TS: geometry, string checks, energy │
│            balance, BESS, tariff, finance, pricebook gate,        │
│            candidate generation (no I/O, no randomness, no clock) │
│ domain/    PURE: leads, dedup, follow-ups, tasks, audit redaction,│
│            quote snapshot + SHA-256, CSV import, PDF, survey      │
└───────────────┬──────────────────────────────────────────────────┘
                │ Firebase Auth (Google) · Firestore (Rules) · HTTPS callables
┌───────────────▼──────────── Firebase ────────────────────────────┐
│ Firestore  tenants/{t}/… (see DATA_MODEL.md), Security Rules      │
│ Functions  issueQuote (transaction, server timestamp, hash),      │
│            runReminders (scheduled, idempotent), audit triggers,  │
│            pvgisYield (cached, timeout, retries), extractBill     │
│            (Claude, schema-validated, human confirmation)         │
│ Hosting    dist/ with security headers                            │
└──────────────────────────────────────────────────────────────────┘
```

## Key decisions

1. **Engine is pure.** `src/engine` and `src/domain` take all inputs as arguments (including "now"), so the same code
   runs in the browser, in Cloud Functions and in tests, and every result is reproducible from a quote snapshot.
2. **Server owns issued quotes.** In Firebase mode clients cannot write `quotes/*/versions/*` (Rules deny it); the
   `issueQuote` function re-runs the engine on server-loaded, approved pricebook/catalog/tariff data, assigns the
   next version in a transaction and stores the canonical-JSON SHA-256 hash. DEMO mode runs the same function body in
   the browser and labels the result DEMO.
3. **Two repositories, one interface.** UI code depends on `Repository`; `DemoRepository` makes the app fully usable
   without credentials, `FirestoreRepository` is the production path.
4. **No fabricated data.** Missing tariffs/prices/yields are `BLOCKED_REAL_DATA`; synthetic fixtures are `demo: true`
   and cannot be issued in production mode.
5. **Self-consumption honesty.** Without interval load data the engine produces an explicitly UNVERIFIED scenario.
6. **Money is integer VND**, rounded per line; time is handled in `Asia/Ho_Chi_Minh` via `Intl`.
7. **No PII in the service worker cache.** Only the app shell is precached.

## Milestones

M0 scaffold/docs/CI/schemas/fixtures → M1 auth, tenant RBAC rules, lead CRUD + dedup → M2 survey wizard + CSV import →
M3 engine, three options, PDF, immutable snapshots → M4 tasks, audit, follow-ups, idempotent reminders → M5 PVGIS/Claude
adapters with fallback → M6 golden tests, rules emulator tests, e2e → M7 docs, deploy pipeline, release checklist.

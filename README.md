# Solar AI Expert

Mobile-first PWA for Vietnam-market rooftop solar sales: lead CRM with duplicate warnings, a seven-step site
survey (multiple roof planes, GPS/Maps, photos, bills, interval load), a **deterministic, tested** PV / energy /
BESS / finance engine that produces three preliminary options (Economy, Balanced, Premium), immutable SHA-256
hashed quote snapshots with PDF, follow-ups in `Asia/Ho_Chi_Minh`, tasks with evidence, and an append-only audit
trail. Team features: a personal **Inbox** (my tasks, my follow-ups, reviews, mentions), a **KPI dashboard**
(funnel, stage conversion, quoted and pipeline value, win rate, per-rep table), a **kanban pipeline** with
accent-insensitive search and filters, lead activity timelines, task comments with `@mentions` and hand-over, and a
notification outbox ready for Telegram/Zalo (simulated only, see [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md)),
dispute cases, per-customer document filing to Google Drive or OneDrive (simulated only, see
[docs/DOCUMENT_SYNC.md](docs/DOCUMENT_SYNC.md)), CFO discount/margin thresholds, manager hand-over of a person's
work, and DXF export of the preliminary panel layout. Backend: Firebase Authentication (Google), Cloud Firestore with Security Rules, Cloud Functions for
server-side quote issuance, reminders and external APIs (PVGIS, Claude OCR).

> **Release state: `DEMO_ONLY`.** Equipment, prices, tariffs and yields in this repository are synthetic DEMO
> fixtures. Real data is `BLOCKED_REAL_DATA` until the company supplies approved sources (see
> [docs/BLOCKERS.md](docs/BLOCKERS.md)). This is not an engineered or construction-ready design tool.

## Quick start (DEMO mode, no cloud account needed)

```bash
npm ci
npm run dev          # http://localhost:5173 — sign in with a DEMO user (role selectable)
```

Tip: sign in as **Demo Manager → Dashboard → Load sample pipeline** to see eight synthetic customers across every
stage, with real issued DEMO quotes, tasks, comments and simulated channel messages.

`ARTIFACT=1 npx vite build` produces a self-contained DEMO preview (relative paths, in-memory routing, no service worker)
for static hosting inside sandboxed frames.

Leave `VITE_FIREBASE_API_KEY` empty and the app runs in **DEMO mode**: data stays in this browser
(`localStorage`), server logic runs in-browser, and every screen and PDF carries a DEMO label.

## Firebase mode

Copy `.env.example` to `.env.local`, fill in the web config of your Firebase project and run `npm run dev`.
Full setup (projects, Google sign-in, rules, indexes, functions, CI secrets): [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md).

## Quality gates

| Command | What it runs |
|---|---|
| `npm run lint` | ESLint (TypeScript, React hooks) |
| `npm run typecheck` | `tsc -b` strict |
| `npm test` | Vitest unit (engine/domain golden cases) + integration (React flows in jsdom) |
| `npm run test:rules` | Firestore Security Rules tests in the Firebase Emulator |
| `npm run build` | Production PWA build |
| `npm run test:e2e` | Playwright at 360×800 and 1440×900 |
| `npm run scan:secrets` | Repository secret scan |
| `npm run verify` | Runs all of the above and writes `docs/TEST_REPORT.md` with PASS / FAIL / NOT_RUN |

Latest recorded results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md). Project status: [06_PROJECT_STATE.md](06_PROJECT_STATE.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Threat model](docs/THREAT_MODEL.md) · [Data model](docs/DATA_MODEL.md)
- [Engine methodology](docs/ENGINE.md) · [Firebase setup](docs/FIREBASE_SETUP.md) · [Operations & rollback](docs/OPERATIONS.md)
- [Blockers / real data needed](docs/BLOCKERS.md) · [Release checklist](docs/RELEASE_CHECKLIST.md) · [Original specification](docs/spec/)

## Language

English only (UI, docs, PDFs). All UI strings go through `src/i18n` keys; `vi` is reserved and falls back to
English until localization is authorised.

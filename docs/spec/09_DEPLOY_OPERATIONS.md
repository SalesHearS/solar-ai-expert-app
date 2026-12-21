# DEPLOYMENT, BACKUP AND OPERATIONS

Local: Firebase Emulator Suite, mock AI/PVGIS, labeled DEMO fixtures. Staging: separate Firebase project, synthetic records and restricted users. Production: only after security review, consent/retention approval, engineering and CFO sign-off, backup/restore drill.

Repository: `solar-ai-expert` private, protected main, PR review, Actions CI, README, .gitignore, .env.example, firebase.json, firestore.rules, firestore.indexes.json, tests and deployment docs. Never commit secrets.

Firebase setup: create project; enable Google auth provider; configure authorized domains; create Firestore and security rules/indexes; configure Hosting; enable billing-dependent backend only if approved; use least-privilege service accounts; deploy staging; test auth redirects, tenant isolation, PDF, quote snapshot, tasks and reminders; configure cost/usage alerts and rate limits.

Incident runbook: AI/PVGIS outage → preserve form and manual fallback; quota exceeded → visible readonly mode; corruption → stop writes, restore to staging, verify hashes, controlled production restore; security incident → revoke/rotate secrets, preserve audit, evaluate notification duties.

Go-live requires test logs for access rules, financial/solar golden cases, quote immutability, backup restore, privacy consent, mobile QA and PDF. If any release gate is unverified, remain staging-only.

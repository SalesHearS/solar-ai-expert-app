# Operations: backup, restore, rollback, incidents

## Environments
Local = Firebase Emulator Suite + DEMO fixtures. Staging = separate Firebase project, synthetic records,
restricted users. Production = only after every gate in `RELEASE_CHECKLIST.md` is evidenced.

## Backup
Scheduled managed export (Blaze): Cloud Scheduler → `gcloud firestore export gs://<backup-bucket>/$(date +%F)`
daily, bucket in `asia-southeast1` with object versioning and a lifecycle rule. **Retention period: to be
decided by the business and checked against Vietnamese law (BLOCKED: not invented here).**
Enable Firestore point-in-time recovery (7 days) in production.

## Restore drill (evidence required before go-live)
Automated emulator drill: `npm run drill:restore` (export → fresh import → document count and SHA-256
verification of every issued quote). Production drill: export production → import into **staging** →
run `verifyQuote` over all quote versions and spot-check leads → record evidence in `06_PROJECT_STATE.md`.

## Rollback
Hosting: Firebase console → Hosting → release history → **Rollback**, or redeploy a previous commit with the
Deploy workflow. Rules: redeploy the previous `firestore.rules` commit. Functions: redeploy the previous commit
(issued quotes are unaffected: they are immutable data). Never edit issued quote versions to "fix" them; issue
a new version.

## Incident runbook
- **PVGIS / Claude outage:** surveys are saved before any external call; use manual yield/bill entry. Results
  stay UNVERIFIED until the source returns.
- **Quota exceeded:** Firestore/Functions errors surface in the UI; switch users to read-only work; raise the
  budget only with owner approval.
- **Data corruption:** stop writes (deploy deny-all rules for affected paths), restore the last export into
  staging, verify hashes, then perform a controlled production restore.
- **Security incident:** revoke/rotate the deploy service account key and `ANTHROPIC_API_KEY`; deactivate
  affected members with the provision script; preserve `audit_events`; assess notification duties under
  applicable Vietnamese data-protection law with counsel.

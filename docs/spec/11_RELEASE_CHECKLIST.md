# EVIDENCE-BASED RELEASE CHECKLIST

Functional: [ ] Google login and roles; [ ] tenant isolation; [ ] lead CRM/dedup; [ ] multi-roof survey/GPS/photos; [ ] bills/interval CSV/pricebook; [ ] three deterministic PV options; [ ] immutable quote/PDF; [ ] follow-up 3/7/15/30/custom with dedup; [ ] tasks/evidence/audit; [ ] CFO approvals; [ ] PVGIS/OCR with fallback.

Technical: [ ] lint/typecheck/unit/integration/e2e PASS; [ ] Firestore emulator security tests PASS; [ ] PV/BESS/finance golden cases PASS; [ ] no client secrets; [ ] backup restore tested; [ ] mobile 360px reviewed; [ ] privacy/consent reviewed; [ ] staging URL smoke-tested; [ ] engineer and CFO production approval.

Release state must be one of DEMO_ONLY, STAGING_READY or PRODUCTION_APPROVED, with reviewer, date, test logs, unresolved risks and rollback plan. Default DEMO_ONLY until proven otherwise.

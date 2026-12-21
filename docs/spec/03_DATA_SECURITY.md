# DATA, ACCESS CONTROL, PRIVACY AND AUDIT

## Collections
`tenants`, `users`, `memberships`, `roles`, `customers`, `sites`, `roof_planes`, `surveys`, `utility_bills`, `load_profiles`, `equipment_catalog`, `pricebooks`, `pricebook_items`, `designs`, `simulations`, `quotes`, `quote_versions`, `approvals`, `tasks`, `followups`, `activities`, `attachments`, `audit_events`, `disputes`, `notifications`, `consents`, `model_runs`, `settings`.

All business records have UUID, tenant_id, created_at/by, updated_at/by, status, schema_version. Quote version includes survey/design snapshot, pricebook/tariff/engine versions, issued_by/at, approval status, source manifest and SHA-256 hash. Audit events are append-only, server-timestamped, with actor, action, entity, redacted before/after, request_id and reason.

## Role controls
Sales owns or is explicitly assigned to leads; Engineer reviews assigned technical projects but cannot alter cost by default; CFO controls cost/margin/discount approval; Manager can reassign leads and review scoped reporting; Admin manages accounts/config but cannot silently erase audit. All sensitive access enforced in Firestore Rules or trusted backend, not only frontend.

## Threat model and mitigations
Cross-tenant IDOR → tenant/assignment rules and emulator tests. Quote tampering → immutable server snapshots and versioning. Price manipulation → approved server pricebooks. API leakage → server-only secrets and secret scanning. Uploaded prompt injection → untrusted parsing and strict extraction schema. OCR errors → human confirmation. Reminder duplication → idempotency key. PII leakage → consent, redaction, data minimization, retention/deletion governance and vendor review. Data loss → scheduled backups and tested restore. Shared-device offline risk → do not cache customer PII without tested encryption and conflict handling.

Never log passwords, tokens or payment card data. Limit phone/email in logs. Use HTTPS, least privilege, separate staging/production and controlled Drive OAuth scopes. Retention duration must be approved by the business and checked against applicable Vietnam law; do not invent a number.

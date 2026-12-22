# Standards mapping (support, not certification)

The app helps the company keep the records and controls an auditor looks for. Certification is granted to the
company's management system by an accredited body; the app alone certifies nothing. ISO 20022 (bank payment
messages) does not apply. Vietnamese version for the owner: Claude Doc "Solar AI Expert: đối chiếu tiêu chuẩn".

Status: **Yes** = implemented and tested · **Partial** · **No** · **Out of app** (company process).

| Standard / clause | What the app does | Status |
|---|---|---|
| ISO 9001:2015 7.5 Documented information | Every lead, survey, quote, approval and task stores who and when; issued quotes are immutable with a SHA-256 hash | Yes |
| ISO 9001 8.2.2–8.2.3 Requirements review | Survey required before a quote; CFO approval outside discount/margin limits; engineer technical approval | Yes |
| ISO 9001 8.2.4 Changes | Each change is a new quote version; old versions kept | Yes |
| ISO 9001 8.5.2 Traceability | Quote ids per lead/version; datasheet versions on catalog items | Yes |
| ISO 9001 9.1.2 Customer satisfaction | — | No |
| ISO 9001 9.1.3 Analysis | Funnel, win rate, per-rep lateness; CSV export | Partial |
| ISO 9001 10.2 Nonconformity/corrective action | Disputes with independent reviewer and evidence; no root-cause/corrective-action fields | Partial |
| ISO/IEC 27001:2022 A.5.15/5.18 Access control | Invitation by Google email, 5 roles, server-side rules, emulator-tested | Yes |
| A.8.5 Secure authentication | Google sign-in; 2-step verification not enforced | Partial |
| A.8.15 Logging | Append-only audit events | Yes |
| A.8.13 Backup | Spark has no managed backup; export/restore drill tested on emulators only | Partial |
| A.8.25/8.28/8.29 Secure development & testing | CI: lint, types, unit, rules, functions, e2e, secret scan, dependency audit | Yes |
| A.8.32 Change management | Git history; CI gates before deploy | Yes |
| A.5.23 Cloud services | Firebase, data in asia-southeast1 (Singapore); supplier assessment not recorded | Partial |
| VN Law 91/2025/QH15 on personal data (eff. 2026-01-01), Decree 356/2025/NĐ-CP: consent | Consent with purpose, method, recorder, time required before quoting | Yes |
| — data-subject requests (access, correct, delete) | — | No |
| — retention period | — | No |
| — cross-border transfer impact dossier (data in Singapore) | — | No |
| IEC 62446-1 System documentation | BOM, datasheet versions, DXF layout, preliminary string plan; no single-line diagram | Partial |
| IEC 62446-1 Commissioning tests / handover / O&M | — | No |
| ISO 9241-210 Human-centred design | Role menus (≤5 items), role home pages, first-run guide; user sessions pending | Partial |
| WCAG 2.2 AA 2.5.8 target size, 1.4.10 reflow | 44 px targets and no horizontal scroll at 320 px, checked in e2e | Yes |
| WCAG 1.4.3 contrast, screen reader | Not formally assessed | No |
| ISO 10002 Complaints handling | Disputes: intake, independent reviewer, lock, decision, evidence; no response-time targets | Partial |

Legal items need the company's counsel; this table is a technical mapping only.

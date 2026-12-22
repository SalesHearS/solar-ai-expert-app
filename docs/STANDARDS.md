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
| ISO 9001 9.1.2 Customer satisfaction | 1–5 score per stage on each customer; averages on the Quality page and in management reviews | Yes |
| ISO 9001 9.1.3 Analysis | Funnel, win rate, per-rep lateness, quality KPIs, ESG figures; CSV export | Yes |
| ISO 9001 10.2 Nonconformity/corrective action | Quality page: root cause, corrective action, verification by a different manager, reopen if not effective | Yes |
| ISO 9001 8.4 External providers | Supplier register: 1–5 ratings, status, history, next review date | Yes |
| ISO 9001 9.3 Management review | Review record with figures frozen automatically; actions tracked as improvement items | Yes |
| ISO 9001 7.2 Competence | Role guides; each member's confirmation of reading shown on Team | Partial |
| ISO/IEC 27001:2022 A.5.15/5.18 Access control | Invitation by Google email, 5 roles, server-side rules, emulator-tested | Yes |
| A.8.5 Secure authentication | Google sign-in; sign-out after 8 h idle; 2-step verification is a Google-account policy, not enforced by the app | Partial |
| A.8.15 Logging | Append-only audit events | Yes |
| A.8.13 Backup | Admin full JSON backup download with weekly reminder on the setup checklist; restore drill on emulators; no point-in-time recovery on Spark | Partial |
| A.8.25/8.28/8.29 Secure development & testing | CI: lint, types, unit, rules, functions, e2e, secret scan, dependency audit | Yes |
| A.8.32 Change management | Git history; CI gates before deploy | Yes |
| A.5.23 Cloud services | Firebase, data in asia-southeast1 (Singapore); supplier assessment not recorded | Partial |
| VN Law 91/2025/QH15 on personal data (eff. 2026-01-01), Decree 356/2025/NĐ-CP: consent | Consent with purpose, method, recorder, time required before quoting | Yes |
| — data-subject requests (access, correct, delete) | Export of all data held on a customer; admin erasure with reason; edits by the owner | Yes |
| — retention period | Admin sets the period; closed customers past it are listed for erasure | Yes |
| — cross-border transfer impact dossier (data in Singapore) | — | No |
| IEC 62446-1 System documentation | BOM, datasheet versions, DXF layout, preliminary string plan; no single-line diagram | Partial |
| IEC 62446-1 Commissioning tests / handover / O&M | — | No |
| ISO 9241-210 Human-centred design | Role menus (≤5 items), role home pages, first-run guide; user sessions pending | Partial |
| WCAG 2.2 AA 2.5.8 target size, 1.4.10 reflow | 44 px targets and no horizontal scroll at 320 px, checked in e2e | Yes |
| WCAG 1.4.3 contrast, other A/AA rules | Contrast unit test; axe-core WCAG 2.2 A/AA check in e2e (EN, VI); manual screen-reader session not done | Partial |
| ISO 10002 Complaints handling | Customer complaints on the Quality page with severity-based due dates (2/7/14 days) and verified close | Yes |

| GRI 305-5 / IFRS S2 emissions avoided | Avoided CO₂ per option and for the portfolio, official Vietnam grid factor with source | Yes |

Legal items need the company's counsel; this table is a technical mapping only. Scores: docs/SCORECARD.md.

# Self-assessment scorecard: ESG and IATF 16949 / ISO 9001

**This is a self-assessment of the software against criteria drawn from recognised frameworks. It is not an
audit, a rating or a certification.** ESG ratings and IATF 16949 certificates are issued to a *company* by an
accredited body, on evidence that the company actually works this way over time. The app can only make that
evidence easy to produce. IATF 16949 is the automotive quality-management standard; only its clauses that apply
to a sales-and-quotation process (largely shared with ISO 9001:2015) are used here.

Scale per criterion: 0 = absent · 5 = partly there · 8 = there and tested · 9 = there, tested, and evidence is
recorded automatically · 10 = also proven in real use over time (not possible before go-live).

Assessed on 2026-12-22. "Before" = release of 2026-12-22 morning; "After" = this release.

## Scale 1 (primary): ESG — GRI Standards, IFRS S1/S2, Vietnam personal-data law

| # | Criterion (source) | Before | After | Evidence in the app |
|---|---|---|---|---|
| E1 | Climate impact of each offer quantified (GRI 305-5 reductions; IFRS S2 metrics) | 0 | 9 | Avoided CO₂ per option = on-site use × official grid factor 0.6187 tCO₂/MWh (Công văn 11232/BNNMT-BĐKH, 30/09/2026); frozen in the quote version; printed on the customer PDF as an estimate, not a credit |
| E2 | Energy data transparency: sources, verification state, assumptions | 9 | 9 | Source manifest and VERIFIED/UNVERIFIED/DEMO labels on every quote |
| E3 | Portfolio ESG metrics (kWp, MWh/yr, tCO₂/yr for quoted and won) | 0 | 9 | Dashboard ESG card; frozen into each management review |
| S1 | Consent and lawful basis (Law 91/2025/QH15, Decree 356/2025/NĐ-CP) | 9 | 9 | Consent with purpose, method, recorder and time before any quote |
| S2 | Data-subject rights: access and erasure | 0 | 9 | Export of everything held on a customer; admin erasure with reason; erased/withdrawn consent blocks new quotes; audited |
| S3 | Retention of personal data | 0 | 9 | Retention period setting; list of closed customers past it; count on the setup checklist |
| S4 | Fair, transparent selling (no hidden assumptions, controlled discounts) | 8 | 9 | Assumptions and unverified items shown; CFO approval outside policy; CO₂ labelled as estimate |
| S5 | Accessibility (WCAG 2.2 AA) | 5 | 9 | 44 px targets and 320 px reflow in e2e; colour-contrast unit test; axe-core WCAG 2.2 A/AA check on main pages in EN and VI (CI) |
| S6 | Customer voice: satisfaction and complaints (ISO 10002) | 0 | 9 | 1–5 satisfaction per stage; complaints with severity-based due dates |
| G1 | Roles, approvals, segregation of duties | 9 | 9 | 5 roles enforced by server rules; CFO/engineer approvals; four-eyes verification of corrective actions |
| G2 | Audit trail and record integrity | 9 | 9 | Append-only audit events; SHA-256 hashed immutable quote versions |
| G3 | Security and resilience (ISO/IEC 27001 A.8.5, A.8.13, A.8.15) | 5 | 8.5 | Invitation-only Google sign-in; sign-out after 8 h idle; every sign-in logged and last sign-in per person on Team (access review); admin full backup download with weekly reminder. Not in app: 2-step verification is set on each Google account by company policy; Spark plan has no point-in-time recovery |
| | **Average** | **4.5** | **9.0** (8.96) | |

## Scale 2: IATF 16949 / ISO 9001:2015 clauses applicable to sales and quotation

| # | Clause | Before | After | Evidence in the app |
|---|---|---|---|---|
| Q1 | 7.5 Documented information (control, retention) | 9 | 9 | Who/when on every record; immutable quote versions; backups |
| Q2 | 8.2.2–8.2.3 Requirements review before offer | 9 | 9 | Survey before quote; engineer and CFO approvals |
| Q3 | 8.5.2 Identification and traceability | 9 | 9 | Report IDs per lead/version; datasheet and tariff versions |
| Q4 | 7.1.5 Traceability of data and measurement sources | 8 | 9 | Tariffs, installation prices and the emission factor carry their official source and CFO/admin confirmation |
| Q5 | 6.1 Risks and opportunities (IATF 6.1.2.1) | 7 | 9 | Engine blocks on missing real data; per-customer list of risks to clear before signing, each with the role that clears it; approvals |
| Q6 | 8.4 Control of external providers (IATF 8.4.2.4) | 4 | 9 | Supplier register with 1–5 ratings (quality, delivery, price, documents), status, history and next review date |
| Q7 | 9.1.2 Customer satisfaction (IATF 9.1.2.1) | 0 | 9 | Satisfaction per stage; average and % satisfied on the Quality page and in reviews |
| Q8 | 9.1.3 Analysis and evaluation | 6 | 9 | Sales funnel and per-rep KPIs; quality KPIs; ESG figures |
| Q9 | 10.2 Nonconformity and corrective action (IATF 10.2.3 problem solving, 10.2.6 complaints) | 3 | 9 | Root cause, corrective action, verification of effectiveness by a different manager, reopen if not effective, severity due dates |
| Q10 | 10.3 Continual improvement | 3 | 9 | Improvement items; management-review actions become tracked items |
| Q11 | 7.2–7.3 Competence and awareness (IATF 7.2.1) | 4 | 9 | Role guides with each person's read confirmation; training record (topic, trainer, date, result: can do it alone / needs practice) kept by managers |
| Q12 | 9.3 Management review (IATF 9.3.2.1) | 2 | 9 | Review record with figures frozen automatically, conclusions and actions |
| | **Average** | **5.3** | **9.0** | |

## The owner's own axes

| Axis | Before | After | What changed |
|---|---|---|---|
| Easy to see and use (sales) | 7.5 | 8.5 | Role menus, first-run guide, 5-step survey, quick bills, next-step card (earlier today); contrast and axe checks. Needs a real session with Sỹ to go higher |
| Easy to administer | 6 | 9 | Setup checklist on the dashboard (what blocks real quotes, each with a link), training status on Team, backup button, retention list, file imports for prices |
| Effective | 8.5 | 9 | ~16 actions from new customer to issued quote; options and call-back automatic |

## Why not 10, and what would lift the last points

- Real use over time: auditors look for months of records (complaints closed, reviews held, suppliers re-evaluated).
- Company policies outside the app: 2-step verification on every Google account; a written data-protection impact
  dossier for data stored in Singapore (Firebase asia-southeast1); counsel's review of retention periods.
- Data still waiting on people: the CFO's confirmation of tariffs and installation prices, the real equipment price
  list and datasheets.

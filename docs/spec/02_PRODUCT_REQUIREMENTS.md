# PRODUCT REQUIREMENTS DOCUMENT

## Users and permissions
Sales: create and update assigned leads, surveys and follow-ups; see only authorized quotes. Engineer: review assigned designs and electrical/structural constraints. CFO: manage cost, margin, discount and quote approval. Manager: assign ownership, review team pipeline and adjudicate disputes. Admin: manage identities/configuration but never delete audit without independent governance.

## User journey
1. Sign in with Google; identify tenant, role and owner.
2. Create/search lead; normalize phone/address and warn about duplicates, without automatically merging.
3. Obtain consent and record customer, site address, GPS or Maps link, roof/meter/switchboard photos.
4. Add multiple roof planes: polygon or measured length/width, pitch 0–90°, azimuth 0–359°, height, roof type, obstacles, setback, maintenance paths, shading and measurement confidence.
5. Enter at least one bill (recommend 12), kWh, bill amount, tariff category and effective version. Optional hourly or 15-minute CSV; shift schedules, weekends, critical load and backup goals.
6. Generate three alternatives: Economy (CAPEX constraint), Balanced (economic/self-use trade-off), Premium (backup/expandability when technically justified). Explain constraints and missing data.
7. Preview BOM, cost, annual/monthly energy, self-use where supported, NPV/IRR/payback where inputs suffice, risks, assumptions, validity and disclaimer.
8. Issue immutable quote PDF, save CRM activity, assign technical/CFO approval and schedule follow-up.

## CRM and collaboration
Lead states: new, qualified, surveyed, quoted, negotiating, won, lost, disqualified. Follow-up 3/7/15/30 days from eligible activity, or user-selected exact date; snooze and disqualification reason; maintain history. Task has creator, assignee, due date, priority, checklist, evidence, acceptance, escalation. Dispute case freezes related evidence, assigns independent reviewer, records decision and appeal.

## Reports
Customer PDF: site, roof, preliminary layout, three alternatives, BOM, selling price, 12-month yield if sourced, self-use chart if supported, cash flow, risks, assumptions, validity and disclaimer. Internal PDF: cost, margin, approval history and input quality. Both carry report ID, date, sales, engine/pricebook version and snapshot hash.

## Delivery boundaries
P0 supports reliable preliminary sales workflows. Detailed string voltage, MPPT, DC/AC protection, earthing, lightning, roof loading, fire safety and grid connection require qualified engineer approval. Autodesk automation and robust BESS sizing are not presumed complete within one day.

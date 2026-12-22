# Blockers and real data needed (BLOCKED_REAL_DATA)

| Needed | Status | Impact until provided | Safe fallback in place |
|---|---|---|---|
| Firebase project (free Spark), Google sign-in, public web config, deploy service account in GitHub Secrets | Guide sent to owner 2026-12-22; waiting | Official site not deployed | DEMO site on GitHub Pages; deploy workflow ready and stops with a notice until provided |
| Personal Google emails of each team member | Owner and Sales Leader (temporary) given; CFO and CTO pending | Those people cannot be invited yet | Invite later from the Team page |
| Blaze plan approval + budget alert | Declined for now (owner chose free Spark) | No server quote issuance, reminders, audit triggers, PVGIS or AI extraction in the cloud | Hosting + Rules can deploy on Spark; DEMO mode in browser |
| `ANTHROPIC_API_KEY` (Claude API billing, separate from Claude subscriptions) | Not provided | AI bill reading disabled | Manual bill entry / CSV import |
| Approved equipment catalog with datasheets (modules, inverters incl. MPPT data, batteries) | Not provided | Only synthetic DEMO equipment | DEMO catalog, watermarked |
| Approved pricebook (cost, sell, VAT, labour, shipping, validity, approver) | Not provided | Quotes blocked in production | DEMO pricebook, watermarked |
| Official tariff (EVN category, tiers/TOU, VAT, effective dates) with reviewer | Built in from Decision 2892/QĐ-BCT (2026-11-01), every schedule item 1–9; items 5–9 are prices to retail units and are hidden from the survey; CFO review in app pending | Unreviewed tariffs are marked in the survey | CFO confirms each group in Data → Tariffs |
| Discount policy and CFO finance assumptions (discount rate, escalation scenario, contingency, O&M) | Screen ready (Data → Finance); CFO values not set | Defaults shown as labelled assumptions | CFO sets them in the app |
| CFO discount / margin thresholds | Not provided | Every quote needs CFO commercial approval | DEMO thresholds 5 % / 10 %, labelled DEMO |
| Google Drive (service account + shared drive) or Microsoft 365 (Entra app + Graph Files permission + drive ID) | Not provided | Documents are not filed outside the app | Simulated Drive/OneDrive in DEMO; records `skipped` in the cloud |
| Telegram bot token + per-project chat IDs; Zalo OA with API approval, tokens and sales group ID | Not provided | No channel messages leave the app | In-app notifications; simulated outbox |
| Company quotation template (PDF/DOCX) | Not provided | Generic English PDF layout | Built-in preliminary PDF |
| Anonymised bills and load curves for validation | Not provided | Self-use stays UNVERIFIED without interval data | Monthly scenario, labelled |
| Site climate temperatures for string screening | Not provided | Screening uses 10 °C / 70 °C defaults | Labelled assumption on every quote |
| Data retention period, privacy notice and consent wording approved by counsel | Not provided | Consent text is a draft | Consent required before any quote |
| Grid-export rules (current decree and effective date) | Not verified | No export revenue counted | Conservative: zero export value |
| Engineer and CFO sign-off | Not obtained | Release state stays DEMO_ONLY | Approval workflow implemented |

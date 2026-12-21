# Blockers and real data needed (BLOCKED_REAL_DATA)

| Needed | Status | Impact until provided | Safe fallback in place |
|---|---|---|---|
| Firebase staging/production projects, Google sign-in enabled, web config, deploy service account | Not provided | App runs only in DEMO mode / emulators | DEMO mode; full emulator test suite |
| Blaze plan approval + budget alert | Not approved | No server quote issuance, reminders, audit triggers, PVGIS or AI extraction in the cloud | Hosting + Rules can deploy on Spark; DEMO mode in browser |
| `ANTHROPIC_API_KEY` (Claude API billing, separate from Claude subscriptions) | Not provided | AI bill reading disabled | Manual bill entry / CSV import |
| Approved equipment catalog with datasheets (modules, inverters incl. MPPT data, batteries) | Not provided | Only synthetic DEMO equipment | DEMO catalog, watermarked |
| Approved pricebook (cost, sell, VAT, labour, shipping, validity, approver) | Not provided | Quotes blocked in production | DEMO pricebook, watermarked |
| Official tariff (EVN category, tiers/TOU, VAT, effective dates) with reviewer | Not provided | Savings and quotes blocked in production | DEMO tariffs, watermarked |
| Discount policy and CFO finance assumptions (discount rate, escalation scenario, contingency, O&M) | Not provided | Defaults shown as labelled assumptions | `settings/finance` overrides once provided |
| CFO discount / margin thresholds | Not provided | Every quote needs CFO commercial approval | DEMO thresholds 5 % / 10 %, labelled DEMO |
| Google Drive (service account + shared drive) or Microsoft 365 (Entra app + Graph Files permission + drive ID) | Not provided | Documents are not filed outside the app | Simulated Drive/OneDrive in DEMO; records `skipped` in the cloud |
| Telegram bot token + per-project chat IDs; Zalo OA with API approval, tokens and sales group ID | Not provided | No channel messages leave the app | In-app notifications; simulated outbox |
| Company quotation template (PDF/DOCX) | Not provided | Generic English PDF layout | Built-in preliminary PDF |
| Anonymised bills and load curves for validation | Not provided | Self-use stays UNVERIFIED without interval data | Monthly scenario, labelled |
| Site climate temperatures for string screening | Not provided | Screening uses 10 °C / 70 °C defaults | Labelled assumption on every quote |
| Data retention period, privacy notice and consent wording approved by counsel | Not provided | Consent text is a draft | Consent required before any quote |
| Grid-export rules (current decree and effective date) | Not verified | No export revenue counted | Conservative: zero export value |
| Engineer and CFO sign-off | Not obtained | Release state stays DEMO_ONLY | Approval workflow implemented |

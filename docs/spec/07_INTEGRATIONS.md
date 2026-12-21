# PROVIDERS, QUOTAS AND INTEGRATION DESIGN

GitHub Free: private source repository, PR/Issues/Actions within quotas. GitHub Pages is not suitable as the primary host for a commercial SaaS CRM.
Claude Pro: personal coding assistant access; deployed Anthropic API calls require separate API authorization/billing. Use provider adapter, server-side keys, structured outputs, rate limits and budget alerts.
Firebase: Hosting, Google Authentication and Firestore with security rules; Spark quotas apply. Phone SMS authentication is billed. Cloud Functions/Run and some storage features require Blaze/billing; budget alerts do not guarantee a hard spend cap.
PVGIS: public European Commission solar resource/yield API; use server adapter for browser CORS restrictions, cache, retries, rate limits and source/version logging.
Google Drive: optional controlled document/attachment storage, not CRM database source of truth. Apps Script reminders are subject to daily email/trigger quotas. Use scoped OAuth and idempotency.
Autodesk: licensed AutoCAD/Revit desktop software does not automatically grant Autodesk Platform Services API credits. Validate file formats, coordinate systems, licensing and engineering review before automated DXF/IFC/Revit workflows.

Official references for Claude to check when implementing:
https://code.claude.com/docs/en/quickstart
https://code.claude.com/docs/en/github-actions
https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
https://firebase.google.com/pricing
https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
https://photovoltaic-geographic-information-system.ec.europa.eu/api/v6/docs
https://pvgis.pages.code.europa.eu/pvgis/web_api/security_and_access/
https://developers.google.com/apps-script/guides/services/quotas
https://en.evn.com.vn/d/en-US/news/Government-issues-Decree-No-2432026ND-CP-Amending-and-supplementing-several-provisions-of-Decrees-No-572025ND-CP-and-No-582025ND-CP-60-206-501528

Never hardcode Vietnam rooftop-solar export rules from an outdated article. Verify applicable official legal text and effective date before using it in a calculation or quotation.

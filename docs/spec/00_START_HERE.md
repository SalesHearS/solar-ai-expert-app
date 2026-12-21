# SOLAR AI EXPERT | START HERE | ENGLISH-FIRST EDITION

**Purpose:** A complete English-language handoff for Claude Pro or Claude Code to implement a Vietnam-market solar PV design, preliminary quotation and CRM web application. English is the working language for specifications, prompts, schemas, code, tests and initial UI. Vietnamese localization is a later milestone, not a reason to weaken the underlying calculations.

## How to use with personal Claude Pro
1. Extract this package and create a Claude Project named **Solar AI Expert**. Upload the Markdown documents if your account permits. If upload limits apply, prioritize `01_MASTER_PROMPT.md`, `02_PRODUCT_REQUIREMENTS.md`, `03_DATA_SECURITY.md`, `04_SOLAR_ENGINE.md`, `05_TESTS.md`.
2. Paste `01_MASTER_PROMPT.md` into Claude. Ask Claude to execute milestone M0 and output actual files. A chat subscription does not by itself give the chat permission to push to GitHub.
3. If Claude Code is available, connect a private GitHub repository, review the proposed changes and run tests. If not, have Claude emit complete files with paths, then commit them manually.
4. After each session, update `06_PROJECT_STATE.md` so a new conversation can continue without rebuilding completed work.
5. Do not paste API keys, customer invoices or other sensitive data into the chat. Configure secrets server-side.

**Reality check:** Claude Pro usage is separate from the Anthropic API billing required if the deployed website calls Claude. GitHub Free is for source control, not a production commercial CRM hosting service. Firebase Hosting and Firestore are the intended app infrastructure, subject to current quotas and billing.

## Required real-world inputs
GitHub repo access; Firebase project configuration; approved panel/inverter/BESS catalog and datasheets; cost/selling pricebook and tax/discount rules; company quotation template; anonymized electricity bills and load curves; roles and approvals; privacy/retention/backup policy. Missing inputs must remain explicitly BLOCKED_REAL_DATA, never fabricated.

**Deliverable state:** This package is specifications, prompts, checklists and a local demonstration prototype, not a deployed or certified engineering product.

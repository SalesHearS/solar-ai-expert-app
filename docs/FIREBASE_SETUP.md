# Firebase setup runbook (staging first, then production)

Everything in the repository is ready; these steps need **your Google account** and, for Cloud Functions,
the **Blaze (pay-as-you-go) plan**. Do them for a *staging* project first; repeat for *production* only after
the release checklist passes.

## 1. Create the projects (your Google account)
1. <https://console.firebase.google.com> → **Add project** → name e.g. `solar-ai-expert-staging`. Note the
   **project ID**. Repeat later for `solar-ai-expert-prod`.
2. Put both IDs in `.firebaserc` (`staging`, `production` aliases).
3. Firestore: **Build → Firestore Database → Create database**, production mode, location
   `asia-southeast1` (Singapore), the closest region to Vietnam. The location cannot be changed later.

## 2. Google sign-in
1. **Build → Authentication → Get started → Sign-in method → Google → Enable**; set the support email.
2. **Authentication → Settings → Authorized domains**: keep `<project-id>.web.app` and
   `<project-id>.firebaseapp.com`; add any custom domain you will use.
3. Phone/SMS sign-in is **not** used (it is billed separately); phone numbers are CRM data only.

## 3. Web app config (public, per environment)
**Project settings → General → Your apps → Web (</>)** → register `solar-ai-expert-web`. Copy `apiKey`,
`authDomain`, `projectId`, `appId`, `storageBucket` into `.env.local` (local) and into GitHub repo
**Settings → Secrets and variables → Actions → Environments** `staging` / `production` as:
`FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`, `FIREBASE_STORAGE_BUCKET`.
(The web API key identifies the project; data is protected by Security Rules, not by hiding the key.)

## 4. Deploy service account (least privilege)
Google Cloud console → IAM → **Service accounts → Create** `github-deployer` with roles:
*Firebase Hosting Admin*, *Firebase Rules Admin*, *Cloud Datastore Index Admin*, and, when functions are
enabled, *Cloud Functions Admin*, *Service Account User*, *Secret Manager Viewer*, *Cloud Scheduler Admin*,
*Artifact Registry Writer*. Create a JSON key and store it as the environment secret
`FIREBASE_SERVICE_ACCOUNT`. Never commit it (`.gitignore` and the secret scan block `service-account*.json`).

## 5. Blaze plan and budget (needs your yes: it can cost money)
Cloud Functions (quote issuance, reminders, audit, PVGIS, bill extraction) require Blaze.
**Billing → Budgets & alerts**: create a budget (e.g. USD 20/month) with alerts at 50/90/100 %.
Budgets alert; they do **not** cap spending. Then set the repository variable `DEPLOY_FUNCTIONS=true`.
Without Blaze you can still deploy Hosting + Rules + Indexes, but quote issuance and reminders will not run
(the UI reports the callable error; DEMO mode is unaffected).

## 6. Secrets
`firebase functions:secrets:set ANTHROPIC_API_KEY --project staging` (only if AI bill reading is wanted; Claude
API usage is billed separately from any Claude subscription). Do **not** set `ALLOW_DEMO_QUOTES` on staging
or production unless you deliberately want watermarked DEMO quotes in staging.

## 7. First deploy
GitHub → **Actions → Deploy → Run workflow → target: staging**. The workflow runs lint/typecheck/tests,
builds with the staging web config, and deploys rules, indexes, hosting (and functions when enabled).
Protect the `production` environment with required reviewers.

## 8. Provision your company and users
Each user signs in once with Google (they will see "not a member yet"). Then an operator runs:
```bash
cd functions && GOOGLE_APPLICATION_CREDENTIALS=../sa.json node scripts/provision.mjs \
  --project <staging-project-id> --tenant hears --name "Sales Hears" \
  --member owner@example.com:admin --member cfo@example.com:cfo --member rep1@example.com:sales
```

## 9. Load approved data (replaces DEMO)
As engineer/CFO in the app (**Catalog & prices**): import the equipment catalog CSV and the pricebook CSV
(templates in `docs/DATA_MODEL.md`), confirm column mappings, and have the CFO approve the pricebook.
Tariffs and CFO finance settings (`tenants/<id>/settings/finance`) are loaded by an admin from official
sources; until then quotes are blocked (`BLOCKED_REAL_DATA`).

## 10. Smoke test on staging
Sign in as a sales user → create lead with consent → survey → options → issue quote → download PDF →
verify hash → schedule follow-up. Check **Audit log** as manager. Record results in `06_PROJECT_STATE.md`.

## Local emulators
`npm run test:rules`, `npm run test:functions`, `npm run drill:restore` (Java 21+; firebase-tools 15 needs a
JDK 25 locally). For interactive use: `VITE_USE_EMULATORS=true` in `.env.local` and
`npx firebase emulators:start --project demo-solar-ai-expert`.

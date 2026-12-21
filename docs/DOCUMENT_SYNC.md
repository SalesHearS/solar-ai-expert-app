# Document sync (Google Drive / Microsoft OneDrive)

Status in this build: **simulated only**. No OAuth, no network calls, nothing leaves the app.
The DEMO uses in-memory `SimulatedStorage` adapters; the deployed Cloud Function has
`STORAGE_ADAPTERS = []`, so a sync there records every document as `skipped`.

## What gets filed

For each lead, `serverSyncLeadDocuments` (src/domain/server.ts) collects:

| Kind | Source | File | Folder |
|---|---|---|---|
| `quote_pdf` | every issued quote version (customer edition PDF, rendered server-side) | `SAE-YYYYMMDD-XXXXXXXX-Vn.pdf` | `Quotes` |
| `meeting_notes` | all note / call / visit / meeting / message activities, oldest first | `Meeting and contact notes.txt` | `Notes` |
| `survey` | latest survey summary (JSON) | `Survey summary.json` | `Survey` |

Folder structure: `<root folder>/<Customer name (first 8 chars of lead id)>/<Quotes|Notes|Survey>`.
Names keep Vietnamese letters; characters Drive/OneDrive reject (`\ / : * ? " < > | # %`) are removed.

## Idempotency and status

- Each upload has a key `sha256(provider | kind | entity id | content sha256)`. A document whose
  content has not changed is never uploaded again (`alreadySynced`).
- Changed content (e.g. a new meeting note) uploads a new version next to the old one, named `… (v2).txt`.
- Up to 3 attempts per document; failures are recorded with the error and retried on the next sync.
- One record per document at `tenants/{t}/leads/{leadId}/doc_sync/{key}` with provider, path, size,
  SHA-256, status (`synced` / `failed` / `skipped`), attempts, last error and timestamps.
  Clients can read records for leads they can open; only the server writes them (Security Rules).
- Each successful upload adds a `file` activity to the lead timeline and an audit event `documents.sync`.

## Turning on a real provider (needs the owner's decision and accounts)

Nothing below has been done. Each step needs the person who owns the accounts.

### Google Drive
1. A Google Cloud project with the **Google Drive API** enabled (same project as Firebase is fine).
2. Either a **service account** with access to a **shared drive** (recommended for a company archive),
   or an **OAuth client** with a consent screen if files must live in a user's own Drive.
3. The **shared drive ID** (or folder ID) to use as the root.
4. Store the key/secret in **Cloud Functions secrets** (`firebase functions:secrets:set`), never in the repo.
5. Implement `StorageAdapter` (`ensureFolder`, `upload` with `appProperties.idempotency_key`) using the Drive v3 API.

### Microsoft OneDrive / SharePoint
1. A **Microsoft Entra ID app registration** in the company tenant.
2. Microsoft Graph application permission `Files.ReadWrite.All` (or `Sites.Selected` limited to one site),
   granted by a tenant admin.
3. The **drive ID** (OneDrive for Business or a SharePoint document library) and root folder.
4. Client secret or certificate in Cloud Functions secrets.
5. Implement `StorageAdapter` with Graph `driveItem` create-folder and upload (small files: simple PUT;
   larger: upload session).

### Both
- Admin chooses the provider and root folder in **Data & settings → Document storage**
  (setting `settings/document_storage`, audited).
- Replace `STORAGE_ADAPTERS = []` in `functions/src/index.ts` with the real adapter(s) and set `simulated: false`.
- Customer documents contain personal data: confirm consent wording, who can open the shared drive,
  and how long files are kept, with the person responsible for privacy, before enabling.

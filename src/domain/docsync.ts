/**
 * Document sync to Google Drive or Microsoft OneDrive (adapter layer).
 *
 * - One folder tree per tenant and customer:
 *     <root>/<customer name> (<lead id 8>)/<Quotes | Surveys | Meeting notes | Bills | Photos>/<file>
 * - Each document has a deterministic sync key (provider, kind, entity, content SHA-256). A document already synced
 *   with the same content is never uploaded twice; changed content creates a new file version.
 * - The sync record lives under the lead (`leads/{id}/doc_sync/{key}`), is written by trusted code only, and every
 *   successful upload adds a 'file' activity to the CRM timeline.
 * - This version ships SIMULATED adapters only (no OAuth, no network). See docs/DOCUMENT_SYNC.md.
 */
import { sha256Bytes } from './canonical';

export type StorageProvider = 'gdrive' | 'onedrive';
export type DocKind = 'quote_pdf' | 'survey' | 'meeting_notes' | 'bill' | 'photo' | 'other';

export const KIND_FOLDER: Record<DocKind, string> = { quote_pdf: 'Quotes', survey: 'Surveys', meeting_notes: 'Meeting notes', bill: 'Bills', photo: 'Photos', other: 'Other' };

export interface SyncDocument { kind: DocKind; entityId: string; name: string; contentType: string; bytes: Uint8Array }

export interface StorageAdapter {
  provider: StorageProvider;
  simulated: boolean;
  /** Find or create the folder path (idempotent); returns the provider's folder id. */
  ensureFolder(path: string[]): Promise<string>;
  /** Upload once per idempotency key; a repeated key returns the existing file. */
  upload(folderId: string, name: string, contentType: string, bytes: Uint8Array, idempotencyKey: string): Promise<{ fileId: string; webUrl: string | null }>;
}

export interface DocSyncRecord {
  id: string;
  tenant_id: string;
  lead_id: string;
  provider: StorageProvider;
  simulated: boolean;
  kind: DocKind;
  entity_id: string;
  name: string;
  sha256: string;
  size_bytes: number;
  path: string[];
  status: 'synced' | 'failed' | 'skipped';
  file_id: string | null;
  web_url: string | null;
  attempts: number;
  last_error: string | null;
  synced_at: string | null;
  updated_at: string;
}

/** Remove characters that Drive/OneDrive reject or that would create sub-folders; keep Vietnamese letters. */
export function safeName(s: string, max = 120): string {
  // eslint-disable-next-line no-control-regex -- strip control characters from file names
  const cleaned = s.normalize('NFC').replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  return (cleaned || 'Untitled').slice(0, max);
}

export function customerFolder(rootName: string, customerName: string, leadId: string): string[] {
  return [safeName(rootName), `${safeName(customerName, 80)} (${leadId.slice(0, 8)})`];
}

export function syncKey(provider: StorageProvider, d: Pick<SyncDocument, 'kind' | 'entityId'>, sha: string): string {
  return `${provider}_${d.kind}_${d.entityId}_${sha.slice(0, 16)}`.replace(/[^A-Za-z0-9_-]/g, '_');
}

export interface SyncPlanItem { doc: SyncDocument; sha: string; key: string; path: string[] }

export async function planSync(provider: StorageProvider, rootName: string, lead: { id: string; customer_name: string }, docs: readonly SyncDocument[]): Promise<SyncPlanItem[]> {
  const base = customerFolder(rootName, lead.customer_name, lead.id);
  const out: SyncPlanItem[] = [];
  for (const d of docs) {
    const sha = await sha256Bytes(d.bytes);
    out.push({ doc: d, sha, key: syncKey(provider, d, sha), path: [...base, KIND_FOLDER[d.kind]] });
  }
  return out;
}

/**
 * Simulated storage: an in-memory folder tree with provider-side idempotency. It has no network code.
 * `failNext` injects transient failures for tests.
 */
export class SimulatedStorage implements StorageAdapter {
  readonly simulated = true;
  readonly folders = new Map<string, string>(); // path → id
  readonly files = new Map<string, { id: string; folderId: string; name: string; size: number; key: string }>();
  failNext = 0;
  constructor(public readonly provider: StorageProvider) {}
  async ensureFolder(path: string[]): Promise<string> {
    let id = 'root';
    for (let i = 1; i <= path.length; i++) {
      const p = path.slice(0, i).join('/');
      if (!this.folders.has(p)) this.folders.set(p, `sim-${this.provider}-folder-${this.folders.size + 1}`);
      id = this.folders.get(p)!;
    }
    return id;
  }
  async upload(folderId: string, name: string, _contentType: string, bytes: Uint8Array, idempotencyKey: string): Promise<{ fileId: string; webUrl: string | null }> {
    if (this.failNext > 0) { this.failNext--; throw new Error('simulated transient storage error'); }
    const existing = [...this.files.values()].find((f) => f.key === idempotencyKey);
    if (existing) return { fileId: existing.id, webUrl: null };
    // Providers allow duplicate names; we suffix to keep names unique inside a folder, like a new version would.
    const clash = [...this.files.values()].filter((f) => f.folderId === folderId && f.name.replace(/ \(v\d+\)(\.\w+)?$/, '$1') === name).length;
    const finalName = clash ? name.replace(/(\.\w+)?$/, ` (v${clash + 1})$1`) : name;
    const id = `sim-${this.provider}-file-${this.files.size + 1}`;
    this.files.set(id, { id, folderId, name: finalName, size: bytes.length, key: idempotencyKey });
    return { fileId: id, webUrl: null };
  }
}

export const PROVIDER_LABEL: Record<StorageProvider, string> = { gdrive: 'Google Drive', onedrive: 'OneDrive' };

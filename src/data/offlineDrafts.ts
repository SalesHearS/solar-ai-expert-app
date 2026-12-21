/**
 * Offline survey drafts (P1). When saving fails (no connection, or the DEMO "simulate offline" switch), the draft is
 * kept ON THIS DEVICE ONLY, encrypted with AES-GCM under a non-extractable key held by the browser's key store, and
 * synced later with conflict detection: if the server copy changed after the draft was based on it, the person
 * chooses which version to keep (nothing is merged or overwritten silently). Drafts are wiped on sign-out.
 */
import type { Survey } from '../domain/survey';

export interface KeyValue { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void>; del(k: string): Promise<void>; keys(): Promise<string[]> }

export interface OfflineDraft { leadId: string; surveyId: string; uid: string; baseUpdatedAt: string | null; savedAt: string; survey: Survey }
interface Sealed { iv: number[]; data: number[]; leadId: string; uid: string; savedAt: string }

export class MemoryKeyValue implements KeyValue {
  private m = new Map<string, unknown>();
  async get(k: string) { return this.m.get(k); }
  async set(k: string, v: unknown) { this.m.set(k, v); }
  async del(k: string) { this.m.delete(k); }
  async keys() { return [...this.m.keys()]; }
}

/** IndexedDB-backed store (browser). Falls back to memory where IndexedDB is unavailable (tests, some private modes). */
export function browserKeyValue(dbName = 'sae-offline'): KeyValue {
  if (typeof indexedDB === 'undefined') return new MemoryKeyValue();
  const open = () => new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    return new Promise<T>((res, rej) => { const req = fn(db.transaction('kv', mode).objectStore('kv')); req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(k)),
    set: async (k, v) => { await tx('readwrite', (s) => s.put(v, k)); },
    del: async (k) => { await tx('readwrite', (s) => s.delete(k)); },
    keys: async () => (await tx('readonly', (s) => s.getAllKeys())).map(String),
  };
}

export type ConflictChoice = 'mine' | 'server';
export type SyncResult = { synced: string[]; conflicts: Array<{ draft: OfflineDraft; server: Survey }> };

export class DraftVault {
  constructor(private kv: KeyValue, private cryptoApi: Crypto = globalThis.crypto) {}

  private async key(): Promise<CryptoKey> {
    const existing = (await this.kv.get('key')) as CryptoKey | undefined;
    if (existing) return existing;
    // Non-extractable: the raw key can never be read back by page scripts or exported.
    const k = await this.cryptoApi.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await this.kv.set('key', k);
    return k;
  }
  private id(uid: string, leadId: string) { return `draft:${uid}:${leadId}`; }

  async put(d: OfflineDraft): Promise<void> {
    const iv = this.cryptoApi.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(d));
    const data = new Uint8Array(await this.cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, await this.key(), plain));
    const sealed: Sealed = { iv: [...iv], data: [...data], leadId: d.leadId, uid: d.uid, savedAt: d.savedAt };
    await this.kv.set(this.id(d.uid, d.leadId), sealed);
  }
  async get(uid: string, leadId: string): Promise<OfflineDraft | null> {
    const sealed = (await this.kv.get(this.id(uid, leadId))) as Sealed | undefined;
    if (!sealed) return null;
    const plain = await this.cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(sealed.iv) }, await this.key(), new Uint8Array(sealed.data));
    return JSON.parse(new TextDecoder().decode(plain)) as OfflineDraft;
  }
  async remove(uid: string, leadId: string): Promise<void> { await this.kv.del(this.id(uid, leadId)); }
  async list(uid: string): Promise<string[]> { return (await this.kv.keys()).filter((k) => k.startsWith(`draft:${uid}:`)).map((k) => k.split(':')[2]!); }
  /** Remove every draft and the key (sign-out on a shared device). */
  async wipe(): Promise<void> { for (const k of await this.kv.keys()) await this.kv.del(k); }
  /** Raw stored bytes, for tests that prove nothing readable is kept. */
  async raw(uid: string, leadId: string): Promise<unknown> { return this.kv.get(this.id(uid, leadId)); }
}

export interface SurveyGateway { getSurvey(leadId: string): Promise<Survey | null>; saveSurvey(s: Survey): Promise<Survey> }

/** Push one draft: saves it if the server copy has not changed since the draft was based on it, else reports a conflict. */
export async function syncDraft(gw: SurveyGateway, vault: DraftVault, uid: string, leadId: string): Promise<{ status: 'none' | 'synced' | 'conflict'; draft?: OfflineDraft; server?: Survey; saved?: Survey }> {
  const draft = await vault.get(uid, leadId);
  if (!draft) return { status: 'none' };
  const server = await gw.getSurvey(leadId);
  if (server && draft.baseUpdatedAt !== null && server.updated_at > draft.baseUpdatedAt) return { status: 'conflict', draft, server };
  if (server && draft.baseUpdatedAt === null && server.id !== draft.surveyId) return { status: 'conflict', draft, server };
  const saved = await gw.saveSurvey(draft.survey);
  await vault.remove(uid, leadId);
  return { status: 'synced', saved };
}

/** Resolve a conflict explicitly: keep the device draft (overwrites server, still audited by the server) or the server copy. */
export async function resolveConflict(gw: SurveyGateway, vault: DraftVault, uid: string, leadId: string, choice: ConflictChoice): Promise<Survey | null> {
  const draft = await vault.get(uid, leadId);
  if (!draft) return null;
  let result: Survey | null;
  if (choice === 'mine') {
    const server = await gw.getSurvey(leadId);
    result = await gw.saveSurvey({ ...draft.survey, id: server?.id ?? draft.survey.id });
  } else result = await gw.getSurvey(leadId);
  await vault.remove(uid, leadId);
  return result;
}

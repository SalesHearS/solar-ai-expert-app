/** Minimal document-store abstraction so the same service logic runs on Firestore or in DEMO (localStorage). */
export type Filter = { field: string; op: '==' | 'array-contains' | 'in'; value: unknown };

export interface DocStore {
  readonly mode: 'demo' | 'firebase';
  get<T>(path: string): Promise<T | null>;
  /** Create; rejects with AlreadyExistsError if the document exists. */
  create<T extends object>(path: string, data: T): Promise<void>;
  set<T extends object>(path: string, data: T): Promise<void>;
  update(path: string, patch: Record<string, unknown>): Promise<void>;
  list<T>(collectionPath: string, filters?: Filter[]): Promise<T[]>;
}

export class AlreadyExistsError extends Error {}
export class NotFoundError extends Error {}
export class PermissionError extends Error {}

function matches(doc: Record<string, unknown>, f: Filter): boolean {
  const v = doc[f.field];
  if (f.op === '==') return v === f.value;
  if (f.op === 'array-contains') return Array.isArray(v) && v.includes(f.value);
  return Array.isArray(f.value) && f.value.includes(v);
}

function defaultStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Browser-local store for DEMO mode. Data never leaves the device. */
export class LocalStore implements DocStore {
  readonly mode = 'demo' as const;
  private cache: Record<string, unknown>;
  constructor(private key = 'solar-ai-expert-demo-v1', private storage: Storage | null = defaultStorage()) {
    let raw: string | null = null;
    try { raw = this.storage?.getItem(key) ?? null; } catch { this.storage = null; }
    try { this.cache = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}; } catch { this.cache = {}; }
  }
  /** Storage may be unavailable (private mode, sandboxed frames, quota); DEMO data then lives in memory only. */
  private persist() { try { this.storage?.setItem(this.key, JSON.stringify(this.cache)); } catch { /* in-memory only */ } }
  async get<T>(path: string): Promise<T | null> {
    const v = this.cache[path];
    return v === undefined ? null : (structuredClone(v) as T);
  }
  async create<T extends object>(path: string, data: T): Promise<void> {
    if (path in this.cache) throw new AlreadyExistsError(path);
    this.cache[path] = structuredClone(data);
    this.persist();
  }
  async set<T extends object>(path: string, data: T): Promise<void> {
    this.cache[path] = structuredClone(data);
    this.persist();
  }
  async update(path: string, patch: Record<string, unknown>): Promise<void> {
    const cur = this.cache[path];
    if (cur === undefined) throw new NotFoundError(path);
    this.cache[path] = { ...(cur as object), ...structuredClone(patch) };
    this.persist();
  }
  async list<T>(collectionPath: string, filters: Filter[] = []): Promise<T[]> {
    const depth = collectionPath.split('/').length + 1;
    return Object.entries(this.cache)
      .filter(([p]) => p.startsWith(collectionPath + '/') && p.split('/').length === depth)
      .map(([, v]) => v as Record<string, unknown>)
      .filter((d) => filters.every((f) => matches(d, f)))
      .map((d) => structuredClone(d) as T);
  }
  reset() { this.cache = {}; this.persist(); }
}

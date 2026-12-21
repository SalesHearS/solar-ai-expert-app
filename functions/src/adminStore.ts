/** DocStore over the Firebase Admin SDK (trusted server context; bypasses Security Rules by design). */
import type { Firestore } from 'firebase-admin/firestore';
import { AlreadyExistsError, type DocStore, type Filter } from '../../src/data/store';

export class AdminStore implements DocStore {
  readonly mode = 'firebase' as const;
  constructor(private db: Firestore) {}
  async get<T>(path: string): Promise<T | null> {
    const s = await this.db.doc(path).get();
    return s.exists ? (s.data() as T) : null;
  }
  async create<T extends object>(path: string, data: T): Promise<void> {
    try {
      await this.db.doc(path).create(data as Record<string, unknown>);
    } catch (e) {
      // gRPC ALREADY_EXISTS = 6
      if ((e as { code?: number }).code === 6) throw new AlreadyExistsError(path);
      throw e;
    }
  }
  async set<T extends object>(path: string, data: T): Promise<void> { await this.db.doc(path).set(data as Record<string, unknown>); }
  async update(path: string, patch: Record<string, unknown>): Promise<void> { await this.db.doc(path).update(patch); }
  async list<T>(collectionPath: string, filters: Filter[] = []): Promise<T[]> {
    let q: FirebaseFirestore.Query = this.db.collection(collectionPath);
    for (const f of filters) q = q.where(f.field, f.op, f.value);
    return (await q.get()).docs.map((d) => d.data() as T);
  }
}

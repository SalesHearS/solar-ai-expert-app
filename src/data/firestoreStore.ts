/** Firestore implementation of DocStore (Firebase mode). Security Rules are the authority; this is a thin adapter. */
import { collection, doc, getDoc, getDocs, query, runTransaction, setDoc, updateDoc, where, type Firestore } from 'firebase/firestore';
import { AlreadyExistsError, type DocStore, type Filter } from './store';

export class FirestoreStore implements DocStore {
  readonly mode = 'firebase' as const;
  constructor(private db: Firestore) {}
  async get<T>(path: string): Promise<T | null> {
    const s = await getDoc(doc(this.db, path));
    return s.exists() ? (s.data() as T) : null;
  }
  async create<T extends object>(path: string, data: T): Promise<void> {
    const ref = doc(this.db, path);
    await runTransaction(this.db, async (tx) => {
      const s = await tx.get(ref);
      if (s.exists()) throw new AlreadyExistsError(path);
      tx.set(ref, data as Record<string, unknown>);
    });
  }
  async set<T extends object>(path: string, data: T): Promise<void> {
    await setDoc(doc(this.db, path), data as Record<string, unknown>);
  }
  async update(path: string, patch: Record<string, unknown>): Promise<void> {
    await updateDoc(doc(this.db, path), patch);
  }
  async list<T>(collectionPath: string, filters: Filter[] = []): Promise<T[]> {
    const q = query(collection(this.db, collectionPath), ...filters.map((f) => where(f.field, f.op, f.value)));
    return (await getDocs(q)).docs.map((d) => d.data() as T);
  }
}

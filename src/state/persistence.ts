import type { HLC } from '../domain/hlc';
import type { SceneDocument } from './schema';

const DB_NAME = 'valley-backlight-db';
const DB_VERSION = 1;
const STORE_DRAFTS = 'drafts';
const STORE_BLOBS = 'blobs';

export interface PersistedDraft {
  sceneId: string;
  document: SceneDocument;
  clocks: Record<string, HLC>;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) db.createObjectStore(STORE_DRAFTS, { keyPath: 'sceneId' });
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = fn(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** IndexedDB 底稿存取（文档 + HLC 台账；blob 存高程/卫星/截图）。 */
export class DraftPersistence {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= openDb();
    return this.dbPromise;
  }

  async saveDraft(draft: PersistedDraft): Promise<void> {
    const db = await this.db();
    await tx(db, STORE_DRAFTS, 'readwrite', (store) => store.put(draft));
  }

  async loadDraft(sceneId: string): Promise<PersistedDraft | undefined> {
    const db = await this.db();
    return tx(db, STORE_DRAFTS, 'readonly', (store) => store.get(sceneId) as IDBRequest<PersistedDraft | undefined>);
  }

  async listDrafts(): Promise<PersistedDraft[]> {
    const db = await this.db();
    return tx(db, STORE_DRAFTS, 'readonly', (store) => store.getAll() as IDBRequest<PersistedDraft[]>);
  }

  async putBlob(id: string, blob: Blob): Promise<void> {
    const db = await this.db();
    await tx(db, STORE_BLOBS, 'readwrite', (store) => store.put(blob, id));
  }

  async getBlob(id: string): Promise<Blob | undefined> {
    const db = await this.db();
    return tx(db, STORE_BLOBS, 'readonly', (store) => store.get(id) as IDBRequest<Blob | undefined>);
  }
}

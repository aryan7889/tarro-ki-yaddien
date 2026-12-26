/** A recording that is not saved yet, kept piece by piece on this device. It survives a closed page or a phone that runs out of
 *  battery, and it is removed as soon as the recording is saved or dropped. A browser that refuses it only loses this safety net. */
const PIECES = 'pieces';
const KEEP_MS = 30 * 24 * 3600 * 1000;
interface Piece { member: string; at: number; blob: Blob }

let opened: Promise<IDBDatabase> | undefined;
const open = () => (opened ??= new Promise((done, fail) => {
  const request = indexedDB.open('yaadein-drafts', 1);
  request.onupgradeneeded = () => request.result.createObjectStore(PIECES, { autoIncrement: true }).createIndex('member', 'member');
  request.onsuccess = () => done(request.result);
  request.onerror = () => fail(request.error);
}));

async function use<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const transaction = (await open()).transaction(PIECES, mode);
    return await new Promise((done, fail) => {
      const request = work(transaction.objectStore(PIECES));
      transaction.oncomplete = () => done(request.result);
      transaction.onabort = transaction.onerror = () => fail(transaction.error);
    });
  } catch { return undefined; }
}

function remove(range: (store: IDBObjectStore) => IDBRequest<IDBCursorWithValue | null>, which = (_: Piece) => true) {
  return use('readwrite', (store) => {
    const request = range(store);
    request.onsuccess = () => {
      const at = request.result;
      if (!at) return;
      if (which(at.value as Piece)) at.delete();
      at.continue();
    };
    return request;
  });
}

export const drafts = {
  add: (member: string, blob: Blob) => use('readwrite', (store) => store.add({ member, at: Date.now(), blob } satisfies Piece)),
  clear: (member: string) => remove((store) => store.index('member').openCursor(member)),
  /** The whole recording that was left behind, or null. */
  async load(member: string): Promise<Blob | null> {
    await remove((store) => store.openCursor(), (piece) => piece.at < Date.now() - KEEP_MS);
    const pieces = (await use<Piece[]>('readonly', (store) => store.index('member').getAll(member))) ?? [];
    return pieces.length ? new Blob(pieces.map((p) => p.blob), { type: pieces[0]!.blob.type }) : null;
  },
};

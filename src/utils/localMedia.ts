/**
 * Files the user uploads for the scene, kept in this browser's IndexedDB.
 *
 * A `blob:` URL dies with the page, so saving one in the settings lost the
 * upload on the next load. The settings hold `kwami-media:<id>` instead, and
 * whoever draws it asks here for a `blob:` URL that works now.
 */
const SCHEME = 'kwami-media:';
const DB = 'kwami-media';
const STORE = 'files';

export const isLocalMedia = (url: string) => url.startsWith(SCHEME);

function query<T>(
  mode: IDBTransactionMode,
  ask: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction(STORE, mode);
      const request = ask(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

/**
 * Keep a file, and get the URL to put in the settings.
 *
 * ponytail: nothing deletes old files, since another kwami's saved scene may
 * still use one. Sweep the ids no kwami mentions if the space ever matters.
 */
export async function saveLocalMedia(file: File): Promise<string> {
  // The same file again is the same entry, not a second copy.
  const id = `${file.size}-${file.lastModified}`;
  await query('readwrite', (store) => store.put(file, id));
  return SCHEME + id;
}

/** The URL to load. One that starts with `blob:` is the caller's to revoke. */
export async function resolveMediaUrl(url: string): Promise<string> {
  if (!isLocalMedia(url)) return url;
  const file = await query<Blob | undefined>('readonly', (store) =>
    store.get(url.slice(SCHEME.length)),
  );
  if (!file) throw new Error('This file was uploaded in another browser');
  return URL.createObjectURL(file);
}

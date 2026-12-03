// The remembered cover image (owner 2026-12-02 「桌面壁纸只能支持2MB吗？如果我想用4K壁纸…」): kept in IndexedDB
// `cutex-desktop-backdrop` instead of localStorage, so a 4K cover (up to the host's 2 MB) is remembered whole rather
// than squeezed under localStorage's ~900k characters. localStorage keeps only which background it is (backdrop.ts,
// `cutex-desktop.deskBackdrop.v2`, a few hundred bytes).
// - main.tsx imports this first: the read starts while the app loads and the first render waits for it (with a
//   deadline), so the remembered cover is drawn in the first frame, as before — no flash of the sky scene.
// - First start after the update: an image in the old key `cutex-desktop.deskBackdrop` is copied in, then the old key
//   is removed (backdrop.ts, once this store is open).
// - No IndexedDB, or it fails / misses the deadline: backdrop.ts falls back to the old localStorage way.
// No heavy imports here: it loads before the rest of the app.

export const COVER_DB_NAME = "cutex-desktop-backdrop";
const STORE = "cover";
const KEY = "current";
/** The first render waits at most this long for the remembered cover. */
const DEADLINE_MS = 400;

export interface CoverRecord {
  hostId: string;
  etag: string;
  dataUrl: string;
  exact: boolean;
}

let db: IDBDatabase | null = null;
let record: CoverRecord | null = null;
let settled = false;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(COVER_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("open failed"));
    req.onblocked = () => reject(new Error("blocked"));
  });
}

function readCurrent(d: IDBDatabase): Promise<CoverRecord | null> {
  return new Promise((resolve, reject) => {
    const req = d.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
    req.onsuccess = () => {
      const v = req.result as Partial<CoverRecord> | undefined;
      resolve(v && typeof v.hostId === "string" && typeof v.etag === "string" && typeof v.dataUrl === "string" && v.dataUrl.startsWith("data:image/") ? { hostId: v.hostId, etag: v.etag, dataUrl: v.dataUrl, exact: v.exact === true } : null);
    };
    req.onerror = () => reject(req.error ?? new Error("read failed"));
  });
}

async function load(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const opened = await open();
  db = opened;
  record = await readCurrent(opened);
}

/** Settles when the remembered cover is read, failed, or the deadline passed (never rejects). */
export function loadCoverDb(): Promise<void> {
  const deadline = new Promise<void>((resolve) => setTimeout(resolve, DEADLINE_MS));
  return Promise.race([load().catch(() => { db = null; }), deadline]).then(() => { settled = true; });
}

export const coverDbLoaded: Promise<void> = loadCoverDb();

/** Whether the store is usable this run (opened before the deadline). */
export const coverDbActive = (): boolean => settled && db !== null;
/** The remembered cover, once loaded. */
export const coverRecord = (): CoverRecord | null => record;

/** Remembers the cover image (null: forget it). Resolves true once committed. */
export function writeCoverRecord(next: CoverRecord | null): Promise<boolean> {
  record = next;
  const d = db;
  if (!d) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      if (next) store.put(next, KEY);
      else store.delete(KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/** Tests: start over (as a new window would). */
export async function resetCoverDbForTests(): Promise<void> {
  db?.close();
  db = null;
  record = null;
  settled = false;
  await loadCoverDb();
}

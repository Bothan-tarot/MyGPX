/**
 * Sauvegarde de la session (traces ouvertes, trace sélectionnée) dans le navigateur,
 * pour la retrouver après un rechargement. IndexedDB plutôt que localStorage : les
 * traces peuvent peser plusieurs Mo. Module isolé pour pouvoir le remplacer par un
 * stockage sur disque dans la future version desktop.
 */
import type { GpxDocument } from './gpx/types';

export interface Session {
  docs: GpxDocument[];
  selectedId: string | null;
}

const DB_NAME = 'mygpx';
const STORE = 'session';
const KEY = 'current';
const VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = op(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Vérifie la forme d'un document relu (données d'une ancienne version, corruption…). */
function isDocument(v: unknown): v is GpxDocument {
  return (
    isObject(v) &&
    typeof v.id === 'string' &&
    typeof v.fileName === 'string' &&
    typeof v.color === 'string' &&
    isObject(v.metadata) &&
    Array.isArray(v.tracks) &&
    Array.isArray(v.routes) &&
    Array.isArray(v.waypoints)
  );
}

/** Relit une session stockée ; les documents mal formés sont ignorés. */
export function parseSession(raw: unknown): Session | null {
  if (!isObject(raw) || !Array.isArray(raw.docs)) return null;
  const docs = raw.docs.filter(isDocument).map((d) => ({ ...d, visible: d.visible !== false }));
  const selectedId = typeof raw.selectedId === 'string' && docs.some((d) => d.id === raw.selectedId) ? raw.selectedId : null;
  return { docs, selectedId };
}

export async function loadSession(): Promise<Session | null> {
  try {
    return parseSession(await run('readonly', (s) => s.get(KEY)));
  } catch (e) {
    console.warn('Session illisible, ignorée', e);
    return null;
  }
}

export async function saveSession(session: Session): Promise<void> {
  await run('readwrite', (s) => s.put(session, KEY));
}

/**
 * Sauvegarde de la session (traces ouvertes, trace sélectionnée) dans le navigateur,
 * pour la retrouver après un rechargement. IndexedDB plutôt que localStorage : les
 * traces peuvent peser plusieurs Mo. Module isolé pour pouvoir le remplacer par un
 * stockage sur disque dans la future version desktop.
 */
import type { FileTarget } from './fileio';
import type { GpxDocument } from './gpx/types';
import { isDirty, type SavedStates } from './saved';

export interface Session {
  docs: GpxDocument[];
  selectedId: string | null;
  files: SavedStates;
}

/** Forme stockée : l'égalité de références d'isDirty ne survit pas au stockage, son résultat si. */
type StoredFiles = Record<string, { target?: FileTarget; dirty: boolean }>;

export function toStoredFiles(docs: GpxDocument[], files: SavedStates): StoredFiles {
  return Object.fromEntries(
    docs.flatMap((d) => {
      const f = files[d.id];
      return f ? [[d.id, { target: f.target, dirty: isDirty(d, f) }]] : [];
    }),
  );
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

function isTarget(v: unknown): v is FileTarget {
  if (!isObject(v) || typeof v.name !== 'string') return false;
  return v.kind === 'path' ? typeof v.path === 'string' : v.kind === 'handle' && isObject(v.handle);
}

function parseFiles(raw: unknown, docs: GpxDocument[]): SavedStates {
  const files: SavedStates = {};
  if (!isObject(raw)) return files;
  for (const doc of docs) {
    const f = raw[doc.id];
    if (!isObject(f)) continue;
    files[doc.id] = {
      target: isTarget(f.target) ? f.target : undefined,
      content: f.dirty === false ? doc : null,
    };
  }
  return files;
}

/** Relit une session stockée ; les documents mal formés sont ignorés. */
export function parseSession(raw: unknown): Session | null {
  if (!isObject(raw) || !Array.isArray(raw.docs)) return null;
  const docs = raw.docs.filter(isDocument).map((d) => ({ ...d, visible: d.visible !== false }));
  const selectedId = typeof raw.selectedId === 'string' && docs.some((d) => d.id === raw.selectedId) ? raw.selectedId : null;
  return { docs, selectedId, files: parseFiles(raw.files, docs) };
}

export async function loadSession(): Promise<Session | null> {
  try {
    return parseSession(await run('readonly', (s) => s.get(KEY)));
  } catch (e) {
    console.warn('Session illisible, ignorée', e);
    return null;
  }
}

export async function saveSession({ docs, selectedId, files }: Session): Promise<void> {
  await run('readwrite', (s) => s.put({ docs, selectedId, files: toStoredFiles(docs, files) }, KEY));
}

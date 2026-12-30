/**
 * Accès aux fichiers, seul point qui diffère entre les deux façons d'utiliser l'appli :
 * - desktop (Electron) : dialogues natifs via window.mygpxDesktop (electron/preload.cjs) ;
 * - navigateur : File System Access API (Chrome/Edge) si disponible,
 *   sinon repli sur <input type="file"> et téléchargement.
 */

import { matches, TOUCH_PRIMARY } from './useMedia';

/** Fichier dans lequel une trace peut être réenregistrée sans rien demander. */
export type FileTarget =
  | { kind: 'handle'; name: string; handle: FileSystemFileHandle }
  | { kind: 'path'; name: string; path: string };

export interface LoadedFile {
  name: string;
  text: string;
  /** Absent si le navigateur ne donne pas accès au fichier d'origine */
  target?: FileTarget;
}

const GPX_TYPES: FilePickerAcceptType[] = [
  { description: 'Fichiers GPX', accept: { 'application/gpx+xml': ['.gpx'] } },
];

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

async function readFile(file: File): Promise<LoadedFile> {
  return { name: file.name, text: await file.text() };
}

const readHandle = async (handle: FileSystemFileHandle): Promise<LoadedFile> => ({
  ...(await readFile(await handle.getFile())),
  target: { kind: 'handle', name: handle.name, handle },
});

const fromDesktop = (f: MyGpxDesktopFile): LoadedFile => ({
  name: f.name,
  text: f.text,
  target: { kind: 'path', name: f.name, path: f.path },
});

export const isDesktop = (): boolean => window.mygpxDesktop !== undefined;

/** Fichiers .gpx ouverts depuis le système (desktop seulement). Renvoie la désinscription. */
export function onExternalFiles(callback: (files: LoadedFile[]) => void): () => void {
  return window.mygpxDesktop?.onOpenFiles((files) => callback(files.map(fromDesktop))) ?? (() => {});
}

export async function pickGpxFiles(): Promise<LoadedFile[]> {
  if (window.mygpxDesktop) return (await window.mygpxDesktop.openGpxFiles()).map(fromDesktop);

  // Android et iOS ne connaissent pas le type GPX : un filtre y rendrait les fichiers .gpx
  // impossibles à choisir. On accepte tout ; un fichier invalide est signalé à la lecture.
  const mobile = matches(TOUCH_PRIMARY);

  if (window.showOpenFilePicker && !mobile) {
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, types: GPX_TYPES });
      return await Promise.all(handles.map(readHandle));
    } catch (e) {
      if (isAbort(e)) return [];
      throw e;
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (!mobile) input.accept = '.gpx,application/gpx+xml';
    input.multiple = true;
    const finish = (files: File[]) => {
      input.remove();
      resolve(Promise.all(files.map(readFile)));
    };
    input.onchange = () => finish(Array.from(input.files ?? []));
    input.oncancel = () => finish([]);
    // Rattaché à la page : isolé, il pourrait être libéré par le navigateur avant la réponse.
    input.hidden = true;
    document.body.append(input);
    input.click();
  });
}

const isGpxName = (name: string) => name.toLowerCase().endsWith('.gpx');

/** Fichiers déposés sur la fenêtre. À appeler directement dans l'événement `drop`. */
export async function readDropped(data: DataTransfer): Promise<LoadedFile[]> {
  // Le contenu du dépôt n'est lisible que pendant l'événement : tout est demandé avant d'attendre.
  const items = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => ({
      file: item.getAsFile(),
      handle: isDesktop() ? null : item.getAsFileSystemHandle?.().catch(() => null),
    }));
  const loaded = await Promise.all(
    items.map(async ({ file, handle: pending }) => {
      if (!file || !isGpxName(file.name)) return null;
      const handle = await pending;
      return handle?.kind === 'file' ? readHandle(handle as FileSystemFileHandle) : readFile(file);
    }),
  );
  return loaded.filter((f) => f !== null);
}

async function writeHandle(handle: FileSystemFileHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

/**
 * Réécrit un fichier déjà connu. Renvoie false si ce n'est pas possible (fichier déplacé,
 * autorisation refusée) : il faut alors demander un emplacement avec saveGpxFile.
 */
export async function writeToTarget(target: FileTarget, content: string): Promise<boolean> {
  if (target.kind === 'path') return (await window.mygpxDesktop?.writeGpxFile(target.path, content)) ?? false;
  const { handle } = target;
  const mode = { mode: 'readwrite' } as const;
  // Le navigateur demande une fois l'autorisation de modifier le fichier.
  if ((await handle.queryPermission?.(mode)) !== 'granted' && (await handle.requestPermission?.(mode)) !== 'granted') {
    return false;
  }
  try {
    await handle.getFile(); // échoue si le fichier n'existe plus
    await writeHandle(handle, content);
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return false;
    throw e;
  }
}

/**
 * Enregistre dans un fichier choisi par l'utilisateur. Renvoie null s'il a annulé ;
 * `target` est absent quand le navigateur ne sait que télécharger.
 */
export async function saveGpxFile(suggestedName: string, content: string): Promise<{ target?: FileTarget } | null> {
  if (window.mygpxDesktop) {
    const path = await window.mygpxDesktop.saveGpxFile(suggestedName, content);
    return path === null ? null : { target: { kind: 'path', name: path.split(/[\\/]/).pop() ?? path, path } };
  }

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName, types: GPX_TYPES });
      await writeHandle(handle, content);
      return { target: { kind: 'handle', name: handle.name, handle } };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }

  const url = URL.createObjectURL(new Blob([content], { type: 'application/gpx+xml' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {};
}

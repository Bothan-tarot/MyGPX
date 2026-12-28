/**
 * Accès aux fichiers, seul point qui diffère entre les deux façons d'utiliser l'appli :
 * - desktop (Electron) : dialogues natifs via window.mygpxDesktop (electron/preload.cjs) ;
 * - navigateur : File System Access API (Chrome/Edge) si disponible,
 *   sinon repli sur <input type="file"> et téléchargement.
 */

import { matches, TOUCH_PRIMARY } from './useMedia';

export interface LoadedFile {
  name: string;
  text: string;
}

const GPX_TYPES: FilePickerAcceptType[] = [
  { description: 'Fichiers GPX', accept: { 'application/gpx+xml': ['.gpx'] } },
];

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

async function readFile(file: File): Promise<LoadedFile> {
  return { name: file.name, text: await file.text() };
}

export const isDesktop = (): boolean => window.mygpxDesktop !== undefined;

/** Fichiers .gpx ouverts depuis le système (desktop seulement). Renvoie la désinscription. */
export function onExternalFiles(callback: (files: LoadedFile[]) => void): () => void {
  return window.mygpxDesktop?.onOpenFiles(callback) ?? (() => {});
}

export async function pickGpxFiles(): Promise<LoadedFile[]> {
  if (window.mygpxDesktop) return window.mygpxDesktop.openGpxFiles();

  // Android et iOS ne connaissent pas le type GPX : un filtre y rendrait les fichiers .gpx
  // impossibles à choisir. On accepte tout ; un fichier invalide est signalé à la lecture.
  const mobile = matches(TOUCH_PRIMARY);

  if (window.showOpenFilePicker && !mobile) {
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, types: GPX_TYPES });
      return Promise.all(handles.map(async (h) => readFile(await h.getFile())));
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

export async function readFileList(files: FileList | null): Promise<LoadedFile[]> {
  if (!files) return [];
  const gpx = Array.from(files).filter((f) => f.name.toLowerCase().endsWith('.gpx'));
  return Promise.all(gpx.map(readFile));
}

/** Enregistre un fichier GPX. Renvoie false si l'utilisateur a annulé. */
export async function saveGpxFile(suggestedName: string, content: string): Promise<boolean> {
  if (window.mygpxDesktop) return window.mygpxDesktop.saveGpxFile(suggestedName, content);

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName, types: GPX_TYPES });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return true;
    } catch (e) {
      if (isAbort(e)) return false;
      throw e;
    }
  }

  const url = URL.createObjectURL(new Blob([content], { type: 'application/gpx+xml' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

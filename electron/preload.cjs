/**
 * Pont entre l'interface et le processus principal : seules ces fonctions sont
 * exposées à la page (window.mygpxDesktop), sans accès direct à Node.
 * Le contrat est décrit dans src/types/desktop.d.ts.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mygpxDesktop', {
  platform: process.platform,
  openGpxFiles: () => ipcRenderer.invoke('mygpx:open-dialog'),
  saveGpxFile: (suggestedName, content) => ipcRenderer.invoke('mygpx:save-dialog', suggestedName, content),
  writeGpxFile: (path, content) => ipcRenderer.invoke('mygpx:write-file', path, content),
  /** Abonnement aux fichiers ouverts depuis le système ; renvoie ceux déjà en attente. */
  onOpenFiles: (callback) => {
    const listener = (_event, files) => callback(files);
    ipcRenderer.on('mygpx:open-files', listener);
    void ipcRenderer.invoke('mygpx:ready').then((files) => files.length && callback(files));
    return () => ipcRenderer.removeListener('mygpx:open-files', listener);
  },
});

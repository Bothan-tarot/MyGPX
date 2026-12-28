// API exposée par electron/preload.cjs dans la version desktop.
// Absente dans le navigateur : toujours tester window.mygpxDesktop avant usage.

interface MyGpxDesktopFile {
  name: string;
  text: string;
}

interface MyGpxDesktop {
  platform: string;
  openGpxFiles(): Promise<MyGpxDesktopFile[]>;
  saveGpxFile(suggestedName: string, content: string): Promise<boolean>;
  /** Fichiers ouverts depuis le système (double-clic, « Ouvrir avec »). Renvoie la désinscription. */
  onOpenFiles(callback: (files: MyGpxDesktopFile[]) => void): () => void;
}

interface Window {
  mygpxDesktop?: MyGpxDesktop;
}

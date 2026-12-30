// API exposée par electron/preload.cjs dans la version desktop.
// Absente dans le navigateur : toujours tester window.mygpxDesktop avant usage.

interface MyGpxDesktopFile {
  name: string;
  path: string;
  text: string;
}

interface MyGpxDesktop {
  platform: string;
  openGpxFiles(): Promise<MyGpxDesktopFile[]>;
  /** Demande où enregistrer ; renvoie le chemin choisi, ou null si l'utilisateur annule. */
  saveGpxFile(suggestedName: string, content: string): Promise<string | null>;
  /** Réécrit un fichier déjà ouvert ou enregistré par MyGpx ; false si ce n'est plus possible. */
  writeGpxFile(path: string, content: string): Promise<boolean>;
  /** Fichiers ouverts depuis le système (double-clic, « Ouvrir avec »). Renvoie la désinscription. */
  onOpenFiles(callback: (files: MyGpxDesktopFile[]) => void): () => void;
}

interface Window {
  mygpxDesktop?: MyGpxDesktop;
}

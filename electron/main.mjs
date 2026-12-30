/**
 * Processus principal Electron : fenêtre, dialogues natifs d'ouverture et
 * d'enregistrement, ouverture de fichiers .gpx passés par le système
 * (« Ouvrir avec », double-clic, glisser sur l'icône).
 *
 * En production, l'interface (dossier dist/) est servie par un protocole
 * app://mygpx/ plutôt que file:// : origine stable pour IndexedDB et
 * localStorage (la session est conservée), workers et fetch sans restriction.
 * En développement (MYGPX_DEV_URL), la fenêtre charge le serveur Vite.
 */
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(here, '..', 'dist');
const DEV_URL = process.env.MYGPX_DEV_URL;
const APP_ORIGIN = 'app://mygpx';
const GPX_FILTERS = [{ name: 'Fichiers GPX', extensions: ['gpx'] }];

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

/** @type {BrowserWindow | null} */
let win = null;
/** Fichiers demandés avant que l'interface soit prête à les recevoir. */
let pendingPaths = [];
let rendererReady = false;
let lastDir = app.getPath('documents');

/**
 * Fichiers que la page peut réécrire sans dialogue : uniquement ceux que l'utilisateur a
 * ouverts ou enregistrés lui-même. Conservés d'un lancement à l'autre, comme la session.
 */
const WRITABLE_FILE = path.join(app.getPath('userData'), 'writable-files.json');
const MAX_WRITABLE = 500;
const writablePaths = new Set();
const writableLoaded = readFile(WRITABLE_FILE, 'utf8')
  .then((text) => JSON.parse(text).forEach((p) => typeof p === 'string' && writablePaths.add(p)))
  .catch(() => {}); // premier lancement

async function allowWriting(p) {
  await writableLoaded;
  writablePaths.delete(p); // remis en fin de liste : les plus anciens sont oubliés d'abord
  writablePaths.add(p);
  try {
    await writeFile(WRITABLE_FILE, JSON.stringify([...writablePaths].slice(-MAX_WRITABLE)), 'utf8');
  } catch (e) {
    console.error('Liste des fichiers modifiables non enregistrée', e);
  }
}

/** Écrit à côté puis remplace : une coupure en cours d'écriture n'abîme pas le fichier. */
async function writeSafely(target, content) {
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, content, 'utf8');
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

const isGpxPath = (p) => typeof p === 'string' && p.toLowerCase().endsWith('.gpx');

async function loadFiles(paths) {
  const files = [];
  for (const p of paths) {
    try {
      files.push({ name: path.basename(p), path: p, text: await readFile(p, 'utf8') });
      await allowWriting(p);
      lastDir = path.dirname(p);
    } catch (e) {
      console.error(`Lecture impossible : ${p}`, e);
    }
  }
  return files;
}

/** Transmet des fichiers ouverts depuis le système, ou les met en attente. */
async function openExternal(paths) {
  const gpx = paths.filter(isGpxPath);
  if (gpx.length === 0) return;
  if (!rendererReady || !win) {
    pendingPaths.push(...gpx);
    return;
  }
  win.webContents.send('mygpx:open-files', await loadFiles(gpx));
  if (win.isMinimized()) win.restore();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    title: 'MyGpx',
    // Fenêtre et barre des tâches (l'exécutable, lui, utilise build/icon.ico).
    icon: path.join(here, '..', DEV_URL ? 'public' : 'dist', 'icon.png'),
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Liens externes (attributions des fonds de carte…) : navigateur par défaut.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const own = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith(APP_ORIGIN);
    if (own) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });

  // Rechargement de la page : l'interface redemandera les fichiers en attente.
  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });
  win.on('closed', () => {
    win = null;
    rendererReady = false;
  });

  void win.loadURL(DEV_URL ?? `${APP_ORIGIN}/index.html`);
}

ipcMain.handle('mygpx:open-dialog', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Ouvrir des fichiers GPX',
    defaultPath: lastDir,
    filters: GPX_FILTERS,
    properties: ['openFile', 'multiSelections'],
  });
  return result.canceled ? [] : loadFiles(result.filePaths);
});

ipcMain.handle('mygpx:save-dialog', async (_event, suggestedName, content) => {
  if (typeof suggestedName !== 'string' || typeof content !== 'string') throw new Error('Arguments invalides');
  const result = await dialog.showSaveDialog(win, {
    title: 'Exporter en GPX',
    defaultPath: path.join(lastDir, suggestedName),
    filters: GPX_FILTERS,
  });
  if (result.canceled || !result.filePath) return null;
  await writeSafely(result.filePath, content);
  await allowWriting(result.filePath);
  lastDir = path.dirname(result.filePath);
  return result.filePath;
});

ipcMain.handle('mygpx:write-file', async (_event, target, content) => {
  if (typeof target !== 'string' || typeof content !== 'string') throw new Error('Arguments invalides');
  await writableLoaded;
  if (!writablePaths.has(target)) return false;
  // Fichier déplacé ou supprimé entre-temps : la page proposera un nouvel emplacement.
  if (!(await stat(target).catch(() => null))?.isFile()) return false;
  await writeSafely(target, content);
  return true;
});

ipcMain.handle('mygpx:ready', async () => {
  rendererReady = true;
  const paths = pendingPaths;
  pendingPaths = [];
  return loadFiles(paths);
});

// Une seule instance : un .gpx ouvert alors que l'appli tourne arrive dans la fenêtre existante.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Chemins absolus : ils sont conservés d'un lancement à l'autre.
  pendingPaths.push(...process.argv.slice(1).filter(isGpxPath).map((p) => path.resolve(p)));

  app.on('second-instance', (_event, argv, cwd) => {
    void openExternal(argv.slice(1).filter(isGpxPath).map((p) => path.resolve(cwd, p)));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  // macOS : fichiers ouverts depuis le Finder.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    void openExternal([filePath]);
  });

  void app.whenReady().then(() => {
    protocol.handle('app', (request) => {
      const { pathname } = new URL(request.url);
      const target = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
      if (!target.startsWith(DIST)) return new Response('Interdit', { status: 403 });
      return net.fetch(pathToFileURL(target).toString());
    });
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

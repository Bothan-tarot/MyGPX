/**
 * Lance la version desktop en développement : serveur Vite (port 5180, réutilisé
 * s'il tourne déjà) puis Electron, qui charge l'interface avec rechargement à chaud.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const URL_DEV = 'http://localhost:5180/';

async function isRunning() {
  try {
    const res = await fetch(URL_DEV, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

let server = null;
if (await isRunning()) {
  console.log(`Serveur Vite déjà actif sur ${URL_DEV}, réutilisé.`);
} else {
  server = await createServer();
  await server.listen();
  server.printUrls();
}

const electronPath = createRequire(import.meta.url)('electron');
const child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, MYGPX_DEV_URL: URL_DEV },
});

child.on('exit', async (code) => {
  await server?.close();
  process.exit(code ?? 0);
});

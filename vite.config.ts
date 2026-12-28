/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Écrit dist/sw.js : pwa/sw.js complété par la liste des fichiers du build et leur empreinte. */
function serviceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'mygpx-service-worker',
    apply: 'build',
    configResolved: (config) => {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: () => {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !['_headers', 'sw.js'].includes(f.name))
        .map((f) => path.join(f.parentPath, f.name))
        .sort()
        .map((file) => {
          const url = path.relative(outDir, file).replaceAll('\\', '/');
          const hash = createHash('sha256').update(readFileSync(file)).digest('base64');
          // Cloudflare redirige /index.html vers / : c'est cette adresse qu'on garde.
          return [url === 'index.html' ? './' : `./${url}`, `sha256-${hash}`];
        });
      const template = readFileSync(path.join(import.meta.dirname, 'pwa/sw.js'), 'utf8');
      const list = JSON.stringify(files, null, 2);
      const version = createHash('sha256').update(template + list).digest('hex').slice(0, 12);
      writeFileSync(
        path.join(outDir, 'sw.js'),
        template.replace("'mygpx-__VERSION__'", `'mygpx-${version}'`).replace('= __FILES__', () => `= ${list}`),
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  // Chemins relatifs : indispensable pour charger le build depuis Electron/Tauri (file://).
  base: './',
  server: {
    // Port dédié, sans repli silencieux sur un autre port s'il est déjà pris.
    port: 5180,
    strictPort: true,
  },
  preview: {
    port: 5181,
    strictPort: true,
  },
  build: {
    // MapLibre pèse ~1 Mo à lui seul : l'avertissement par défaut (500 ko) n'est pas pertinent.
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'jsdom',
  },
});

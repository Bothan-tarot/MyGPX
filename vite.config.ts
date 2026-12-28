/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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

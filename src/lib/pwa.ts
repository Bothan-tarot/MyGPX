import { isDesktop } from './fileio';

/** Active l'utilisation hors ligne (version web en production ; voir pwa/sw.js). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isDesktop() || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .catch((e) => console.warn('Mode hors ligne indisponible :', e));
  });
}

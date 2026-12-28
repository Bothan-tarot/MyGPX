import { useCallback, useSyncExternalStore } from 'react';

/** Écran étroit : même seuil que la mise en page mobile de styles.css. */
export const NARROW = '(max-width: 760px)';
/** Le doigt est le moyen de pointage principal (téléphone, tablette). */
export const TOUCH_PRIMARY = '(pointer: coarse)';
/** Un écran tactile est disponible, même à côté d'une souris (PC hybride). */
export const TOUCH_AVAILABLE = '(any-pointer: coarse)';

export const matches = (query: string): boolean => window.matchMedia(query).matches;

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', notify);
      return () => mql.removeEventListener('change', notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matches(query));
}

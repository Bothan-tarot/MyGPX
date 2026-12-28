import { useCallback, useState } from 'react';

interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

interface Options<T> {
  limit?: number;
  /**
   * Appelé à l'annulation/au rétablissement pour reporter dans l'état restauré
   * ce qui ne doit pas faire partie de l'historique (ex. couleur, visibilité).
   */
  carry?: (restored: T, current: T) => T;
}

export function useHistory<T>(initial: T, { limit = 100, carry }: Options<T> = {}) {
  const [h, setH] = useState<HistoryState<T>>({ past: [], present: initial, future: [] });

  /** Modification enregistrée dans l'historique. */
  const commit = useCallback(
    (updater: (prev: T) => T) =>
      setH((s) => {
        const next = updater(s.present);
        if (next === s.present) return s;
        return { past: [...s.past, s.present].slice(-limit), present: next, future: [] };
      }),
    [limit],
  );

  /** Modification hors historique. */
  const replace = useCallback(
    (updater: (prev: T) => T) => setH((s) => ({ ...s, present: updater(s.present) })),
    [],
  );

  const undo = useCallback(
    () =>
      setH((s) => {
        if (!s.past.length) return s;
        const restored = s.past[s.past.length - 1];
        return {
          past: s.past.slice(0, -1),
          present: carry ? carry(restored, s.present) : restored,
          future: [s.present, ...s.future],
        };
      }),
    [carry],
  );

  const redo = useCallback(
    () =>
      setH((s) => {
        if (!s.future.length) return s;
        const restored = s.future[0];
        return {
          past: [...s.past, s.present],
          present: carry ? carry(restored, s.present) : restored,
          future: s.future.slice(1),
        };
      }),
    [carry],
  );

  return {
    present: h.present,
    commit,
    replace,
    undo,
    redo,
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
  };
}

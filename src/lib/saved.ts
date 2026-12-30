import type { FileTarget } from './fileio';
import type { GpxDocument } from './gpx/types';

/** Lien entre une trace ouverte et son fichier. */
export interface SavedState {
  /** Fichier réécrit par Ctrl+S ; absent tant que la trace n'a pas de fichier modifiable */
  target?: FileTarget;
  /** Contenu lors du dernier enregistrement ; null si l'on sait seulement qu'il a changé depuis */
  content: GpxDocument | null;
}

export type SavedStates = Record<string, SavedState>;

/**
 * La trace a-t-elle changé depuis son dernier enregistrement ? Les modifications étant
 * immuables, comparer les références suffit, et revenir en arrière avec « Annuler » jusqu'à
 * la version enregistrée est bien reconnu. Couleur et visibilité ne sont pas dans le GPX.
 */
export function isDirty(doc: GpxDocument, state: SavedState | undefined): boolean {
  const saved = state?.content;
  if (!saved) return !!state || doc.tracks.length + doc.routes.length + doc.waypoints.length > 0;
  return (
    doc.tracks !== saved.tracks ||
    doc.routes !== saved.routes ||
    doc.waypoints !== saved.waypoints ||
    doc.metadata !== saved.metadata
  );
}

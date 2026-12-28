/** Dernière vue de la carte (centre, zoom), mémorisée pour la retrouver au rechargement. */
const KEY = 'mygpx.view';

export interface MapViewState {
  center: [number, number];
  zoom: number;
}

const DEFAULT_VIEW: MapViewState = { center: [2.5, 46.6], zoom: 5 };

export function loadView(): MapViewState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<MapViewState> | null;
    const [lon, lat] = v?.center ?? [];
    if (Number.isFinite(lon) && Number.isFinite(lat) && Number.isFinite(v?.zoom)) {
      return { center: [lon as number, lat as number], zoom: v!.zoom as number };
    }
  } catch {
    /* valeur illisible : vue par défaut */
  }
  return DEFAULT_VIEW;
}

export const hasSavedView = (): boolean => localStorage.getItem(KEY) !== null;

export function saveView(view: MapViewState): void {
  localStorage.setItem(KEY, JSON.stringify(view));
}

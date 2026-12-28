import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { GpxDocument } from './types';
import { listLines } from './edit';
import { hiddenMask, isControl, nextControl, prevControl } from './control';
import { kilometerPoints, getLines } from './stats';

export interface LineProps {
  docId: string;
  /** Clé de la polyligne (voir refToKey) */
  key: string;
  color: string;
  selected: boolean;
}

export interface WaypointProps {
  docId: string;
  index: number;
  color: string;
  name: string;
  desc: string;
}

export interface VertexProps {
  key: string;
  index: number;
  /**
   * Portion remplacée pendant un glisser (aperçu) : de `from` à `to` inclus, la ligne
   * passe par le curseur. Pour un point ordinaire from = to = index ; pour un point
   * de contrôle ce sont les points de contrôle voisins (les étapes seront recalculées).
   */
  from: number;
  to: number;
}

export interface KmProps {
  icon: string;
  /** Priorité d'affichage quand les bornes se chevauchent (plus petit = prioritaire) */
  rank: number;
}

export function docsToLines(docs: GpxDocument[], selectedId: string | null): FeatureCollection<LineString, LineProps> {
  // Le document sélectionné est placé en dernier pour être dessiné au-dessus.
  const ordered = [...docs].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId));
  return {
    type: 'FeatureCollection',
    features: ordered
      .filter((d) => d.visible)
      .flatMap((doc) =>
        listLines(doc)
          .filter((l) => l.points.length >= 2)
          .map((l) => ({
            type: 'Feature' as const,
            properties: { docId: doc.id, key: l.key, color: doc.color, selected: doc.id === selectedId },
            geometry: { type: 'LineString' as const, coordinates: l.points.map((p) => [p.lon, p.lat]) },
          })),
      ),
  };
}

export function docsToWaypoints(docs: GpxDocument[]): FeatureCollection<Point, WaypointProps> {
  return {
    type: 'FeatureCollection',
    features: docs
      .filter((d) => d.visible)
      .flatMap((doc) =>
        doc.waypoints.map((w, index) => ({
          type: 'Feature' as const,
          properties: { docId: doc.id, index, color: doc.color, name: w.name ?? '', desc: w.desc ?? '' },
          geometry: { type: 'Point' as const, coordinates: [w.lon, w.lat] },
        })),
      ),
  };
}

/**
 * Sommets éditables d'un document. Dans une partie tracée en mode assisté,
 * seuls les points de contrôle sont proposés (les intermédiaires sont recalculés).
 */
export function docToVertices(doc: GpxDocument): FeatureCollection<Point, VertexProps> {
  return {
    type: 'FeatureCollection',
    features: listLines(doc).flatMap((l) => {
      const hidden = hiddenMask(l.points);
      return l.points.flatMap((p, index): Feature<Point, VertexProps>[] => {
        if (hidden[index]) return [];
        const ctrl = isControl(p);
        return [
          {
            type: 'Feature',
            properties: {
              key: l.key,
              index,
              from: ctrl ? (prevControl(l.points, index) ?? index) : index,
              to: ctrl ? (nextControl(l.points, index) ?? index) : index,
            },
            geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
          },
        ];
      });
    }),
  };
}

/**
 * Poignées d'insertion (index = position d'insertion). Une par tronçon entre deux
 * points visibles ; une seule par étape dans une partie tracée en mode assisté,
 * placée au milieu de l'étape.
 */
export function docToMidpoints(doc: GpxDocument): FeatureCollection<Point, VertexProps> {
  const features: Feature<Point, VertexProps>[] = [];
  for (const l of listLines(doc)) {
    const pts = l.points;
    const ctrlIdx = pts.flatMap((p, i) => (isControl(p) ? [i] : []));
    const first = ctrlIdx[0] ?? Infinity;
    const last = ctrlIdx[ctrlIdx.length - 1] ?? -Infinity;
    const add = (coords: [number, number], from: number, to: number) =>
      features.push({
        type: 'Feature',
        properties: { key: l.key, index: to, from, to },
        geometry: { type: 'Point', coordinates: coords },
      });

    // Tronçons ordinaires (hors des parties assistées)
    for (let i = 1; i < pts.length; i++) {
      if (i - 1 >= first && i <= last) continue;
      add([(pts[i - 1].lon + pts[i].lon) / 2, (pts[i - 1].lat + pts[i].lat) / 2], i - 1, i);
    }
    // Une poignée par étape assistée
    for (let k = 1; k < ctrlIdx.length; k++) {
      const a = ctrlIdx[k - 1];
      const b = ctrlIdx[k];
      const coords: [number, number] =
        b - a > 1
          ? [pts[(a + b) >> 1].lon, pts[(a + b) >> 1].lat]
          : [(pts[a].lon + pts[b].lon) / 2, (pts[a].lat + pts[b].lat) / 2];
      add(coords, a, b);
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Bornes kilométriques des traces visibles (icônes générées à la demande par la carte).
 * Quand elles se chevauchent, celles de la trace sélectionnée passent en premier,
 * puis les multiples de 10 et de 5.
 */
export function docsToKilometers(docs: GpxDocument[], selectedId: string | null): FeatureCollection<Point, KmProps> {
  return {
    type: 'FeatureCollection',
    features: docs
      .filter((d) => d.visible)
      .flatMap((doc) =>
        kilometerPoints(getLines(doc)).map(({ km, lat, lon }) => ({
          type: 'Feature' as const,
          properties: {
            icon: `mygpx-km-${km}`,
            rank: (doc.id === selectedId ? 0 : 3) + (km % 10 === 0 ? 0 : km % 5 === 0 ? 1 : 2),
          },
          geometry: { type: 'Point' as const, coordinates: [lon, lat] },
        })),
      ),
  };
}

export function pointFeature(coords: [number, number]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coords } }],
  };
}

import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { GpxDocument } from './types';
import { listLines } from './edit';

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

/** Sommets éditables d'un document. */
export function docToVertices(doc: GpxDocument): FeatureCollection<Point, VertexProps> {
  return {
    type: 'FeatureCollection',
    features: listLines(doc).flatMap((l) =>
      l.points.map(
        (p, index): Feature<Point, VertexProps> => ({
          type: 'Feature',
          properties: { key: l.key, index },
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        }),
      ),
    ),
  };
}

/** Poignées au milieu de chaque tronçon : les faire glisser insère un point (index = position d'insertion). */
export function docToMidpoints(doc: GpxDocument): FeatureCollection<Point, VertexProps> {
  return {
    type: 'FeatureCollection',
    features: listLines(doc).flatMap((l) =>
      l.points.slice(1).map(
        (p, i): Feature<Point, VertexProps> => ({
          type: 'Feature',
          properties: { key: l.key, index: i + 1 },
          geometry: {
            type: 'Point',
            coordinates: [(l.points[i].lon + p.lon) / 2, (l.points[i].lat + p.lat) / 2],
          },
        }),
      ),
    ),
  };
}

export function pointFeature(coords: [number, number]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coords } }],
  };
}

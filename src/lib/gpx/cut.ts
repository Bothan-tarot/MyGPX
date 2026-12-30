/**
 * Coupe d'une trace selon la distance parcourue, comme sur une ligne de temps de montage.
 * Les positions sont celles du profil (computeProfile) : mètres depuis le départ, les
 * segments et itinéraires étant mis bout à bout. Une coupe entre deux points en crée un
 * nouveau, interpolé. Opérations pures et immuables, comme dans edit.ts.
 */
import type { GpxDocument, GpxPoint, GpxRoute, GpxTrack, GpxWaypoint } from './types';
import { nextControl, prevControl } from './control';
import { listLines, type LngLat } from './edit';
import { uid } from './parse';
import { haversine } from './stats';

/** Sélection en mètres ; a = b pour une simple position. */
export interface CutRange {
  a: number;
  b: number;
}

const EPS = 0.01; // m

/** Distances cumulées de chaque point, à partir de `start`. */
function cumulate(points: GpxPoint[], start: number): number[] {
  let d = start;
  return points.map((p, i) => (i ? (d += haversine(points[i - 1], p)) : d));
}

export function totalDistance(doc: GpxDocument): number {
  return listLines(doc).reduce((d, l) => (l.points.length ? cumulate(l.points, d)[l.points.length - 1] : d), 0);
}

function interpolate<T extends GpxPoint>(a: T, b: T, t: number): GpxPoint {
  const mix = (x: number, y: number) => x + (y - x) * t;
  const p: GpxPoint = { lat: mix(a.lat, b.lat), lon: mix(a.lon, b.lon) };
  if (a.ele !== undefined && b.ele !== undefined) p.ele = mix(a.ele, b.ele);
  return p;
}

/** Portion d'une polyligne entre deux distances (vide si elle n'en contient pas). */
function clip(points: GpxPoint[], cum: number[], from: number, to: number): GpxPoint[] {
  const start = cum[0];
  const end = cum[cum.length - 1];
  if (end - start < EPS) return start >= from - EPS && start <= to + EPS ? points : [];
  const lo = Math.max(from, start);
  const hi = Math.min(to, end);
  if (hi - lo < EPS) return [];

  const first = cum.findIndex((d) => d >= lo - EPS);
  const last = cum.filter((d) => d <= hi + EPS).length - 1;
  const out = points.slice(first, last + 1);
  const at = (d: number, next: number) =>
    interpolate(points[next - 1], points[next], (d - cum[next - 1]) / (cum[next] - cum[next - 1]));
  if (cum[first] > lo + EPS) out.unshift(at(lo, first));
  if (cum[last] < hi - EPS) out.push(at(hi, last + 1));

  // Coupe au milieu d'une étape assistée : l'extrémité devient un point de contrôle, pour
  // que la portion d'étape restante reste modifiable d'un bloc.
  const anchor = (i: number, before: number, after: number) => {
    const next = nextControl(points, after - 1);
    if (out[i].ctrl === undefined && next !== undefined && prevControl(points, before + 1) !== undefined) {
      out[i] = { ...out[i], ctrl: points[next].ctrl };
    }
  };
  if (lo > start + EPS) anchor(0, cum[first] > lo + EPS ? first - 1 : first, first);
  if (hi < end - EPS) anchor(out.length - 1, last, cum[last] < hi - EPS ? last + 1 : last);
  return out;
}

/** Remplace chaque polyligne par les portions voulues ; ce qui devient vide disparaît. */
function mapLines(doc: GpxDocument, ranges: CutRange[]): GpxDocument {
  let start = 0;
  const pieces = (points: GpxPoint[]): GpxPoint[][] => {
    if (!points.length) return [];
    const cum = cumulate(points, start);
    start = cum[cum.length - 1];
    const parts = ranges.map((r) => clip(points, cum, r.a, r.b)).filter((p) => p.length);
    // Polyligne réduite à un point, pile sur une limite : ne pas la dupliquer.
    return parts.length > 1 && parts[0] === parts[1] ? [parts[0]] : parts;
  };
  const tracks = doc.tracks.flatMap((t): GpxTrack[] => {
    const segments = t.segments.flatMap(pieces);
    return segments.length ? [{ ...t, segments }] : [];
  });
  const routes = doc.routes.flatMap((r): GpxRoute[] =>
    pieces(r.points).map((points, i) => ({ ...r, id: i ? uid() : r.id, points })),
  );
  return { ...doc, tracks, routes };
}

/** Garde seulement la portion choisie. */
export const keepRange = (doc: GpxDocument, r: CutRange): GpxDocument => mapLines(doc, [r]);

/** Retire la portion choisie ; au milieu d'une trace, il reste deux segments séparés par un vide. */
export const removeRange = (doc: GpxDocument, { a, b }: CutRange): GpxDocument =>
  mapLines(doc, [
    { a: -Infinity, b: a },
    { a: b, b: Infinity },
  ]);

const named = (doc: GpxDocument, suffix: string): GpxDocument => {
  const name = `${doc.metadata.name ?? doc.tracks[0]?.name ?? doc.fileName.replace(/\.gpx$/i, '')} ${suffix}`;
  return {
    ...doc,
    metadata: { ...doc.metadata, name },
    tracks: doc.tracks.map((t) => (t.name ? { ...t, name: `${t.name} ${suffix}` } : t)),
  };
};

/** Le même contenu, comme nouveau document indépendant. */
function asNewDocument(doc: GpxDocument, color: string): GpxDocument {
  return {
    ...doc,
    id: uid(),
    color,
    fileName: `${doc.metadata.name}.gpx`,
    tracks: doc.tracks.map((t) => ({ ...t, id: uid() })),
    routes: doc.routes.map((r) => ({ ...r, id: uid() })),
  };
}

/** Copie la portion choisie dans un nouveau document (sans les points de passage). */
export const extractRange = (doc: GpxDocument, r: CutRange, color: string): GpxDocument =>
  asNewDocument({ ...named(keepRange(doc, r), '(extrait)'), waypoints: [] }, color);

/**
 * Coupe en deux nouveaux documents (le fichier de l'original n'est donc pas écrasé par une moitié). Chaque point de passage suit la partie dont il est le plus
 * proche. Renvoie null si la coupe tombe à une extrémité.
 */
export function splitAt(doc: GpxDocument, d: number, color: string): [GpxDocument, GpxDocument] | null {
  if (d < EPS || d > totalDistance(doc) - EPS) return null;
  const a = keepRange(doc, { a: -Infinity, b: d });
  const b = keepRange(doc, { a: d, b: Infinity });
  const gap = (part: GpxDocument, w: GpxWaypoint) =>
    listLines(part).reduce((min, l) => l.points.reduce((m, p) => Math.min(m, haversine(p, w)), min), Infinity);
  const inA = doc.waypoints.map((w) => gap(a, w) <= gap(b, w));
  return [
    asNewDocument({ ...named(a, '(1)'), waypoints: doc.waypoints.filter((_, i) => inA[i]) }, doc.color),
    asNewDocument({ ...named(b, '(2)'), waypoints: doc.waypoints.filter((_, i) => !inA[i]) }, color),
  ];
}

/** Position, en distance parcourue, de l'endroit de la trace le plus proche. */
export function nearestDistance(doc: GpxDocument, [lon, lat]: LngLat): number | null {
  const kx = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  let at: number | null = null;
  let start = 0;
  for (const { points } of listLines(doc)) {
    if (!points.length) continue;
    const cum = cumulate(points, start);
    start = cum[cum.length - 1];
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]];
      const ax = (p.lon - lon) * kx;
      const ay = p.lat - lat;
      const dx = (q.lon - p.lon) * kx;
      const dy = q.lat - p.lat;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const gap = Math.hypot(ax + t * dx, ay + t * dy);
      if (gap < best) {
        best = gap;
        at = cum[i - 1] + t * (cum[i] - cum[i - 1]);
      }
    }
  }
  return at;
}

/** Tracé de la sélection et ses extrémités, pour la carte. */
export function rangeGeometry(doc: GpxDocument, { a, b }: CutRange): { lines: LngLat[][]; ends: LngLat[] } {
  const ll = (p: GpxPoint): LngLat => [p.lon, p.lat];
  const position = (d: number): LngLat[] => {
    let start = 0;
    for (const { points } of listLines(doc)) {
      if (!points.length) continue;
      const cum = cumulate(points, start);
      start = cum[cum.length - 1];
      const i = cum.findIndex((c) => c >= d - EPS);
      if (i === 0 || (i > 0 && cum[i] - d < EPS)) return [ll(points[i])];
      if (i > 0) return [ll(interpolate(points[i - 1], points[i], (d - cum[i - 1]) / (cum[i] - cum[i - 1])))];
    }
    return [];
  };
  if (b - a < EPS) return { lines: [], ends: position(a) };
  const lines = listLines(keepRange(doc, { a, b })).map((l) => l.points.map(ll));
  return { lines: lines.filter((l) => l.length > 1), ends: [...position(a), ...position(b)] };
}

/**
 * Opérations d'édition, toutes pures et immuables : elles renvoient un nouveau
 * document sans modifier l'original (indispensable pour l'historique annuler/rétablir).
 */
import type { GpxDocument, GpxPoint, GpxRoute, GpxTrack, GpxWaypoint } from './types';
import { uid } from './parse';

export type LngLat = [lon: number, lat: number];

/** Désigne une polyligne éditable : un segment de trace ou un itinéraire. */
export type LineRef = { kind: 'track'; trackId: string; seg: number } | { kind: 'route'; routeId: string };

/** Désigne un point d'une polyligne, sous forme sérialisable (pour les propriétés GeoJSON). */
export interface PointRef {
  key: string;
  index: number;
}

export const refToKey = (r: LineRef): string =>
  r.kind === 'track' ? `t|${r.trackId}|${r.seg}` : `r|${r.routeId}`;

export function keyToRef(key: string): LineRef | null {
  const [kind, id, seg] = key.split('|');
  if (kind === 't' && id && seg !== undefined) return { kind: 'track', trackId: id, seg: Number(seg) };
  if (kind === 'r' && id) return { kind: 'route', routeId: id };
  return null;
}

export interface LineEntry {
  ref: LineRef;
  key: string;
  points: GpxPoint[];
}

export function listLines(doc: GpxDocument): LineEntry[] {
  const out: LineEntry[] = [];
  for (const t of doc.tracks) {
    t.segments.forEach((points, seg) => {
      const ref: LineRef = { kind: 'track', trackId: t.id, seg };
      out.push({ ref, key: refToKey(ref), points });
    });
  }
  for (const r of doc.routes) {
    const ref: LineRef = { kind: 'route', routeId: r.id };
    out.push({ ref, key: refToKey(ref), points: r.points });
  }
  return out;
}

export function getLine(doc: GpxDocument, ref: LineRef): GpxPoint[] | undefined {
  if (ref.kind === 'track') return doc.tracks.find((t) => t.id === ref.trackId)?.segments[ref.seg];
  return doc.routes.find((r) => r.id === ref.routeId)?.points;
}

export function getPoint(doc: GpxDocument, p: PointRef): GpxPoint | undefined {
  const ref = keyToRef(p.key);
  return ref ? getLine(doc, ref)?.[p.index] : undefined;
}

/** Remplace une polyligne. Une polyligne vidée est supprimée, ainsi qu'une trace sans segment. */
export function setLine(doc: GpxDocument, ref: LineRef, points: GpxPoint[]): GpxDocument {
  if (ref.kind === 'track') {
    const tracks = doc.tracks.flatMap((t): GpxTrack[] => {
      if (t.id !== ref.trackId) return [t];
      const segments = t.segments.map((s, i) => (i === ref.seg ? points : s)).filter((s) => s.length > 0);
      return segments.length ? [{ ...t, segments }] : [];
    });
    return { ...doc, tracks };
  }
  const routes = doc.routes.flatMap((r): GpxRoute[] =>
    r.id !== ref.routeId ? [r] : points.length ? [{ ...r, points }] : [],
  );
  return { ...doc, routes };
}

/** Segment par défaut pour tracer : dernier segment de la dernière trace, sinon dernier itinéraire. */
export function defaultLineRef(doc: GpxDocument): LineRef | null {
  const t = doc.tracks[doc.tracks.length - 1];
  if (t && t.segments.length) return { kind: 'track', trackId: t.id, seg: t.segments.length - 1 };
  const r = doc.routes[doc.routes.length - 1];
  return r ? { kind: 'route', routeId: r.id } : null;
}

// ---------- Points ----------

export function movePoint(doc: GpxDocument, ref: LineRef, index: number, [lon, lat]: LngLat): GpxDocument {
  const line = getLine(doc, ref);
  if (!line?.[index]) return doc;
  const pts = line.slice();
  // Altitude et heure conservées : un déplacement est en général un petit ajustement.
  pts[index] = { ...pts[index], lon, lat };
  return setLine(doc, ref, pts);
}

function interpolateTime(a?: string, b?: string): string | undefined {
  if (!a || !b) return undefined;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return undefined;
  return new Date((ta + tb) / 2).toISOString();
}

/** Insère un point avant `index`, en interpolant altitude et heure entre ses voisins. */
export function insertPoint(doc: GpxDocument, ref: LineRef, index: number, [lon, lat]: LngLat): GpxDocument {
  const line = getLine(doc, ref);
  if (!line || index < 0 || index > line.length) return doc;
  const prev = line[index - 1];
  const next = line[index];
  const p: GpxPoint = { lat, lon };
  if (prev?.ele !== undefined && next?.ele !== undefined) p.ele = (prev.ele + next.ele) / 2;
  const time = interpolateTime(prev?.time, next?.time);
  if (time) p.time = time;
  const pts = line.slice();
  pts.splice(index, 0, p);
  return setLine(doc, ref, pts);
}

export function deletePoint(doc: GpxDocument, ref: LineRef, index: number): GpxDocument {
  const line = getLine(doc, ref);
  if (!line?.[index]) return doc;
  return setLine(
    doc,
    ref,
    line.filter((_, i) => i !== index),
  );
}

/**
 * Ajoute des points au début ou à la fin d'une polyligne. Sans polyligne utilisable,
 * prend celle par défaut, ou crée une nouvelle trace si le document n'en a aucune.
 * Renvoie l'index du point ajouté le plus à l'extérieur (nouveau premier ou dernier point).
 */
export function appendPoints(
  doc: GpxDocument,
  ref: LineRef | null,
  points: GpxPoint[],
  atStart = false,
): { doc: GpxDocument; ref: LineRef; index: number } {
  let target = ref && getLine(doc, ref) ? ref : defaultLineRef(doc);
  let d = doc;
  if (!target) {
    const track: GpxTrack = { id: uid(), segments: [[]] };
    if (doc.metadata.name) track.name = doc.metadata.name;
    d = { ...doc, tracks: [...doc.tracks, track] };
    target = { kind: 'track', trackId: track.id, seg: 0 };
  }
  const line = getLine(d, target) ?? [];
  if (points.length === 0) return { doc, ref: target, index: atStart ? 0 : line.length - 1 };
  const pts = atStart ? [...points, ...line] : [...line, ...points];
  return { doc: setLine(d, target, pts), ref: target, index: atStart ? 0 : pts.length - 1 };
}

export function appendPoint(
  doc: GpxDocument,
  ref: LineRef | null,
  [lon, lat]: LngLat,
  atStart = false,
): { doc: GpxDocument; ref: LineRef; index: number } {
  return appendPoints(doc, ref, [{ lat, lon }], atStart);
}

// ---------- Polylignes ----------

const suffix = (name: string | undefined, n: number) => (name ? `${name} (${n})` : undefined);

/** Coupe une polyligne en deux au point `index` (dupliqué dans les deux parties). */
export function splitLine(doc: GpxDocument, ref: LineRef, index: number): GpxDocument {
  const line = getLine(doc, ref);
  if (!line || index <= 0 || index >= line.length - 1) return doc;

  if (ref.kind === 'track') {
    const tracks = doc.tracks.flatMap((t): GpxTrack[] => {
      if (t.id !== ref.trackId) return [t];
      const seg = t.segments[ref.seg];
      const a: GpxTrack = { ...t, name: suffix(t.name, 1), segments: [...t.segments.slice(0, ref.seg), seg.slice(0, index + 1)] };
      const b: GpxTrack = { ...t, id: uid(), name: suffix(t.name, 2), segments: [seg.slice(index), ...t.segments.slice(ref.seg + 1)] };
      return [a, b];
    });
    return { ...doc, tracks };
  }

  const routes = doc.routes.flatMap((r): GpxRoute[] => {
    if (r.id !== ref.routeId) return [r];
    return [
      { ...r, name: suffix(r.name, 1), points: r.points.slice(0, index + 1) },
      { ...r, id: uid(), name: suffix(r.name, 2), points: r.points.slice(index) },
    ];
  });
  return { ...doc, routes };
}

/**
 * Inverse une polyligne. Le profil d'une étape est porté par son point d'arrivée :
 * une fois inversé, chaque point de contrôle reprend celui de l'étape qui y arrive désormais.
 */
function reversePoints<T extends GpxPoint>(pts: T[]): T[] {
  const rev = [...pts].reverse();
  const ctrlIdx = rev.flatMap((p, i) => (p.ctrl !== undefined ? [i] : []));
  if (ctrlIdx.length < 2) return rev;
  const original = ctrlIdx.map((i) => rev[i].ctrl);
  const out = rev.slice();
  ctrlIdx.forEach((i, m) => {
    if (m > 0) out[i] = { ...rev[i], ctrl: original[m - 1] };
  });
  return out;
}

/** Inverse le sens de parcours de tout le document. */
export function reverseDocument(doc: GpxDocument): GpxDocument {
  return {
    ...doc,
    tracks: [...doc.tracks].reverse().map((t) => ({
      ...t,
      segments: [...t.segments].reverse().map(reversePoints),
    })),
    routes: [...doc.routes].reverse().map((r) => ({ ...r, points: reversePoints(r.points) })),
  };
}

/** Fusionne toutes les traces du document en une seule trace continue (un seul segment). */
export function mergeTracks(doc: GpxDocument): GpxDocument {
  if (doc.tracks.length === 0) return doc;
  const merged: GpxTrack = { ...doc.tracks[0], segments: [doc.tracks.flatMap((t) => t.segments).flat()] };
  return { ...doc, tracks: [merged] };
}

export function canMergeTracks(doc: GpxDocument): boolean {
  return doc.tracks.reduce((n, t) => n + t.segments.length, 0) > 1;
}

// ---------- Simplification (Douglas-Peucker) ----------

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/**
 * Douglas-Peucker en projection locale (mètres). Les extrémités et les points de
 * contrôle d'un tracé assisté sont toujours conservés.
 */
export function simplifyLine<T extends GpxPoint>(pts: T[], toleranceMeters: number): T[] {
  const cuts = pts.flatMap((p, i) => (p.ctrl !== undefined && i > 0 && i < pts.length - 1 ? [i] : []));
  if (cuts.length === 0) return simplifyRun(pts, toleranceMeters);
  const bounds = [0, ...cuts, pts.length - 1];
  const out: T[] = [pts[0]];
  for (let k = 1; k < bounds.length; k++) {
    out.push(...simplifyRun(pts.slice(bounds[k - 1], bounds[k] + 1), toleranceMeters).slice(1));
  }
  return out;
}

function simplifyRun<T extends GpxPoint>(pts: T[], toleranceMeters: number): T[] {
  const n = pts.length;
  if (n < 3) return pts;
  const k = (6371008.8 * Math.PI) / 180;
  const kx = k * Math.cos((pts[0].lat * Math.PI) / 180);
  const xs = pts.map((p) => p.lon * kx);
  const ys = pts.map((p) => p.lat * k);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const tol2 = toleranceMeters * toleranceMeters;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let max = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(xs[i], ys[i], xs[a], ys[a], xs[b], ys[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx > 0 && max > tol2) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Simplifie les traces (les itinéraires, déjà épurés par nature, sont laissés tels quels). */
export function simplifyDocument(doc: GpxDocument, toleranceMeters: number): GpxDocument {
  return {
    ...doc,
    tracks: doc.tracks.map((t) => ({ ...t, segments: t.segments.map((s) => simplifyLine(s, toleranceMeters)) })),
  };
}

export function countTrackPoints(doc: GpxDocument): number {
  return doc.tracks.reduce((n, t) => n + t.segments.reduce((m, s) => m + s.length, 0), 0);
}

// ---------- Points de passage ----------

export function addWaypoint(doc: GpxDocument, [lon, lat]: LngLat, name?: string): GpxDocument {
  const w: GpxWaypoint = { lat, lon };
  if (name) w.name = name;
  return { ...doc, waypoints: [...doc.waypoints, w] };
}

export function moveWaypoint(doc: GpxDocument, index: number, [lon, lat]: LngLat): GpxDocument {
  return { ...doc, waypoints: doc.waypoints.map((w, i) => (i === index ? { ...w, lon, lat } : w)) };
}

export function renameWaypoint(doc: GpxDocument, index: number, name: string): GpxDocument {
  return {
    ...doc,
    waypoints: doc.waypoints.map((w, i) => {
      if (i !== index) return w;
      const { name: _old, ...rest } = w;
      return name.trim() ? { ...rest, name: name.trim() } : rest;
    }),
  };
}

export function deleteWaypoint(doc: GpxDocument, index: number): GpxDocument {
  return { ...doc, waypoints: doc.waypoints.filter((_, i) => i !== index) };
}

// ---------- Documents ----------

export function createDocument(name = 'Nouvelle trace'): GpxDocument {
  return {
    id: uid(),
    fileName: `${name}.gpx`,
    color: '#e11d48',
    visible: true,
    metadata: { name, time: new Date().toISOString() },
    waypoints: [],
    tracks: [],
    routes: [],
  };
}

export function renameDocument(doc: GpxDocument, name: string): GpxDocument {
  const { name: _old, ...rest } = doc.metadata;
  return { ...doc, metadata: name.trim() ? { ...rest, name: name.trim() } : rest };
}

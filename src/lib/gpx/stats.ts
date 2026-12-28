import type { GpxDocument, GpxPoint } from './types';

const EARTH_RADIUS = 6371008.8; // m

/** Distance orthodromique en mètres. */
export function haversine(a: GpxPoint, b: GpxPoint): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Toutes les polylignes d'un document : segments de traces puis itinéraires. */
export function getLines(doc: GpxDocument): GpxPoint[][] {
  return [...doc.tracks.flatMap((t) => t.segments), ...doc.routes.map((r) => r.points)].filter(
    (l) => l.length > 0,
  );
}

export interface ProfilePoint {
  /** Distance cumulée depuis le départ, en mètres */
  d: number;
  ele?: number;
  lat: number;
  lon: number;
}

/** Profil distance/altitude. Les sauts entre segments ne comptent pas dans la distance. */
export function computeProfile(lines: GpxPoint[][]): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  let d = 0;
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      if (i > 0) d += haversine(line[i - 1], line[i]);
      const p = line[i];
      out.push({ d, ele: p.ele, lat: p.lat, lon: p.lon });
    }
  }
  return out;
}

/**
 * Seuil d'hystérésis pour le dénivelé : sans lui, le bruit GPS/baro gonfle
 * fortement le D+ (chaque micro-oscillation serait comptée).
 */
const ELEVATION_THRESHOLD = 3; // m

export interface DocStats {
  distance: number;
  gain: number;
  loss: number;
  minEle?: number;
  maxEle?: number;
  /** Durée en secondes, si les points sont horodatés */
  duration?: number;
  points: number;
  tracks: number;
  routes: number;
  waypoints: number;
}

export function computeStats(doc: GpxDocument): DocStats {
  const lines = getLines(doc);
  let distance = 0;
  let gain = 0;
  let loss = 0;
  let minEle: number | undefined;
  let maxEle: number | undefined;
  let points = 0;
  let firstTime: number | undefined;
  let lastTime: number | undefined;

  for (const line of lines) {
    let ref: number | undefined;
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      points++;
      if (i > 0) distance += haversine(line[i - 1], p);

      if (p.ele !== undefined) {
        minEle = minEle === undefined ? p.ele : Math.min(minEle, p.ele);
        maxEle = maxEle === undefined ? p.ele : Math.max(maxEle, p.ele);
        if (ref === undefined) ref = p.ele;
        else {
          const diff = p.ele - ref;
          if (diff >= ELEVATION_THRESHOLD) {
            gain += diff;
            ref = p.ele;
          } else if (diff <= -ELEVATION_THRESHOLD) {
            loss -= diff;
            ref = p.ele;
          }
        }
      }

      if (p.time) {
        const t = Date.parse(p.time);
        if (Number.isFinite(t)) {
          if (firstTime === undefined || t < firstTime) firstTime = t;
          if (lastTime === undefined || t > lastTime) lastTime = t;
        }
      }
    }
  }

  return {
    distance,
    gain,
    loss,
    minEle,
    maxEle,
    duration:
      firstTime !== undefined && lastTime !== undefined && lastTime > firstTime
        ? (lastTime - firstTime) / 1000
        : undefined,
    points,
    tracks: doc.tracks.length,
    routes: doc.routes.length,
    waypoints: doc.waypoints.length,
  };
}

export type Bounds = [west: number, south: number, east: number, north: number];

export function computeBounds(docs: GpxDocument[]): Bounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const doc of docs) {
    for (const p of [...getLines(doc).flat(), ...doc.waypoints]) {
      w = Math.min(w, p.lon);
      s = Math.min(s, p.lat);
      e = Math.max(e, p.lon);
      n = Math.max(n, p.lat);
    }
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

export interface KmPoint {
  /** Distance depuis le départ, en kilomètres */
  km: number;
  lat: number;
  lon: number;
}

/** Positions des bornes kilométriques (une tous les `stepMeters`), interpolées sur la trace. */
export function kilometerPoints(lines: GpxPoint[][], stepMeters = 1000): KmPoint[] {
  const out: KmPoint[] = [];
  let d = 0;
  let next = stepMeters;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const seg = haversine(a, b);
      while (seg > 0 && d + seg >= next) {
        const t = (next - d) / seg;
        out.push({
          km: Math.round(next / 1000 * 1000) / 1000,
          lat: a.lat + (b.lat - a.lat) * t,
          lon: a.lon + (b.lon - a.lon) * t,
        });
        next += stepMeters;
      }
      d += seg;
    }
  }
  return out;
}

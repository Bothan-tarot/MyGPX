/**
 * Points de contrôle d'un tracé assisté.
 *
 * Quand on trace avec un profil d'itinéraire, chaque clic crée un point de contrôle
 * (propriété `ctrl` = profil de l'étape qui y arrive) ; les points calculés entre deux
 * points de contrôle sont des intermédiaires, masqués à l'édition et recalculés quand
 * un point de contrôle voisin est déplacé, inséré ou supprimé.
 */
import type { GpxPoint } from './types';
import type { LngLat } from './edit';
import { haversine } from './stats';

export const STRAIGHT = 'straight';

/**
 * Calcule l'itinéraire complet [départ, …, arrivée] pour le profil donné,
 * ou renvoie null si le profil est une ligne droite (aucun calcul).
 */
export type Router = (from: LngLat, to: LngLat, profileId: string | undefined) => Promise<GpxPoint[] | null>;

export const isControl = (p: GpxPoint | undefined): boolean => p?.ctrl !== undefined;

export const hasControlPoints = (line: GpxPoint[]): boolean => line.some(isControl);

/** Index du point de contrôle précédent (strictement avant i). */
export function prevControl(line: GpxPoint[], i: number): number | undefined {
  for (let j = Math.min(i, line.length) - 1; j >= 0; j--) if (isControl(line[j])) return j;
  return undefined;
}

/** Index du point de contrôle suivant (strictement après i). */
export function nextControl(line: GpxPoint[], i: number): number | undefined {
  for (let j = Math.max(i + 1, 0); j < line.length; j++) if (isControl(line[j])) return j;
  return undefined;
}

/** Pour chaque point : true s'il est un intermédiaire calculé (entre deux points de contrôle). */
export function hiddenMask(line: GpxPoint[]): boolean[] {
  let first = -1;
  let last = -1;
  line.forEach((p, i) => {
    if (isControl(p)) {
      if (first < 0) first = i;
      last = i;
    }
  });
  return line.map((p, i) => i > first && i < last && !isControl(p));
}

/** Une insertion à la position `index` tombe-t-elle dans une partie tracée en mode assisté ? */
export function isRoutedInsert(line: GpxPoint[], index: number): boolean {
  return prevControl(line, index) !== undefined && nextControl(line, index - 1) !== undefined;
}

const ll = (p: GpxPoint): LngLat => [p.lon, p.lat];

/** Place `p` à la position (et à l'altitude, si connue) de `q`, en gardant ses autres propriétés. */
function placeAt(p: GpxPoint, q: GpxPoint): GpxPoint {
  const { ele: _ele, ...rest } = p;
  const out: GpxPoint = { ...rest, lat: q.lat, lon: q.lon };
  if (q.ele !== undefined) out.ele = q.ele;
  return out;
}

/**
 * Reconstruit la portion [prev … P … next] autour du point de contrôle P,
 * en calculant les deux étapes en parallèle.
 */
async function rebuild(
  line: GpxPoint[],
  prev: number | undefined,
  next: number | undefined,
  p0: GpxPoint,
  route: Router,
): Promise<GpxPoint[]> {
  const [leg1, leg2] = await Promise.all([
    prev !== undefined ? route(ll(line[prev]), ll(p0), p0.ctrl) : null,
    next !== undefined ? route(ll(p0), ll(line[next]), line[next].ctrl) : null,
  ]);
  let p = p0;
  let inter1: GpxPoint[] = [];
  let inter2: GpxPoint[] = [];
  if (leg1 && leg1.length >= 2) {
    inter1 = leg1.slice(1, -1);
    p = placeAt(p, leg1[leg1.length - 1]); // point accroché au chemin
  }
  if (leg2 && leg2.length >= 2) {
    inter2 = leg2.slice(1, -1);
    if (!leg1) p = placeAt(p, leg2[0]);
  }
  return [
    ...(prev !== undefined ? [line[prev]] : []),
    ...inter1,
    p,
    ...inter2,
    ...(next !== undefined ? [line[next]] : []),
  ];
}

/** Déplace le point de contrôle `i` et recalcule les étapes qui l'encadrent. */
export async function moveControlPoint(line: GpxPoint[], i: number, [lon, lat]: LngLat, route: Router): Promise<GpxPoint[]> {
  const prev = prevControl(line, i);
  const next = nextControl(line, i);
  const section = await rebuild(line, prev, next, { ...line[i], lon, lat }, route);
  return [...line.slice(0, prev ?? i), ...section, ...line.slice((next ?? i) + 1)];
}

/**
 * Insère un point de contrôle dans l'étape qui contient la position `index`
 * (il hérite du profil de cette étape), puis recalcule les deux nouvelles étapes.
 */
export async function insertControlPoint(line: GpxPoint[], index: number, [lon, lat]: LngLat, route: Router): Promise<GpxPoint[]> {
  const prev = prevControl(line, index);
  const next = nextControl(line, index - 1);
  if (prev === undefined || next === undefined) throw new Error('Insertion hors d\'une partie tracée en mode assisté');
  const section = await rebuild(line, prev, next, { lon, lat, ctrl: line[next].ctrl ?? STRAIGHT }, route);
  return [...line.slice(0, prev), ...section, ...line.slice(next + 1)];
}

/** Supprime le point de contrôle `i` ; ses deux voisins sont reliés par une étape recalculée. */
export async function deleteControlPoint(line: GpxPoint[], i: number, route: Router): Promise<GpxPoint[]> {
  const prev = prevControl(line, i);
  const next = nextControl(line, i);
  if (prev !== undefined && next !== undefined) {
    const leg = await route(ll(line[prev]), ll(line[next]), line[next].ctrl);
    const inter = leg && leg.length >= 2 ? leg.slice(1, -1) : [];
    return [...line.slice(0, prev + 1), ...inter, ...line.slice(next)];
  }
  // Extrémité : on retire aussi les intermédiaires de l'étape qui y menait.
  if (next !== undefined) return [...line.slice(0, i), ...line.slice(next)];
  if (prev !== undefined) return [...line.slice(0, prev + 1), ...line.slice(i + 1)];
  return line.filter((_, k) => k !== i);
}

/**
 * Prolonge une ligne d'une étape vers `target`, par la fin ou par le début.
 * `leg` est l'itinéraire calculé dans le sens de parcours ([ancre … cible] en fin,
 * [cible … ancre] en début), ou null pour une ligne droite.
 */
export function extendLine(
  line: GpxPoint[],
  leg: GpxPoint[] | null,
  [lon, lat]: LngLat,
  profileId: string,
  atStart: boolean,
): GpxPoint[] {
  if (line.length === 0) return [{ lon, lat, ctrl: profileId }];
  const usable = leg && leg.length >= 2 ? leg : null;

  if (!atStart) {
    const anchor = line[line.length - 1];
    // L'ancre devient point de contrôle (cas d'une trace importée qu'on prolonge).
    const a = isControl(anchor) ? anchor : { ...anchor, ctrl: profileId };
    if (!usable) return [...line.slice(0, -1), a, { lon, lat, ctrl: profileId }];
    // Le 1er point de l'itinéraire double l'ancre, sauf si celle-ci était hors chemin.
    const inner = usable.slice(haversine(usable[0], anchor) <= 1 ? 1 : 0, -1);
    return [...line.slice(0, -1), a, ...inner, { ...usable[usable.length - 1], ctrl: profileId }];
  }

  const anchor = line[0];
  // L'étape qui arrive maintenant sur l'ancre est la nouvelle : elle prend son profil.
  const a = { ...anchor, ctrl: profileId };
  if (!usable) return [{ lon, lat, ctrl: STRAIGHT }, a, ...line.slice(1)];
  const end = usable.length - 1;
  const inner = usable.slice(1, haversine(usable[end], anchor) <= 1 ? end : end + 1);
  return [{ ...usable[0], ctrl: STRAIGHT }, ...inner, a, ...line.slice(1)];
}

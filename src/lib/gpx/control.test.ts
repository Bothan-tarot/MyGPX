import { describe, expect, it, vi } from 'vitest';
import type { GpxPoint } from './types';
import {
  deleteControlPoint,
  extendLine,
  hiddenMask,
  insertControlPoint,
  isRoutedInsert,
  moveControlPoint,
  type Router,
} from './control';
import { reverseDocument, simplifyLine, createDocument } from './edit';
import { kilometerPoints } from './stats';

const c = (lon: number, lat: number, ctrl = 'running'): GpxPoint => ({ lon, lat, ctrl });
const m = (lon: number, lat: number, ele?: number): GpxPoint => (ele === undefined ? { lon, lat } : { lon, lat, ele });

/**
 * Calculateur factice : itinéraire [départ, milieu décalé, arrivée], avec une altitude
 * de 100 m, ou null pour une ligne droite. Il enregistre ses appels.
 */
function fakeRouter() {
  return vi.fn<Router>(async ([x1, y1], [x2, y2], profile) =>
    profile === 'straight' ? null : [m(x1, y1, 100), m((x1 + x2) / 2, (y1 + y2) / 2 + 0.001, 100), m(x2, y2, 100)],
  );
}

// Trace assistée : C0 · i · C1 · i · C2 (C = point de contrôle, i = intermédiaire)
const line = (): GpxPoint[] => [c(0, 0, 'straight'), m(0.5, 0.1), c(1, 0), m(1.5, 0.1), c(2, 0)];

describe('points de contrôle', () => {
  it('masque uniquement les intermédiaires entre deux points de contrôle', () => {
    expect(hiddenMask(line())).toEqual([false, true, false, true, false]);
    // Points libres avant le premier point de contrôle (trace importée puis prolongée)
    expect(hiddenMask([m(9, 9), m(8, 8), c(0, 0), m(1, 1), c(2, 2)])).toEqual([false, false, false, true, false]);
    expect(hiddenMask([m(0, 0), m(1, 1)])).toEqual([false, false]);
  });

  it('distingue les insertions en partie assistée', () => {
    expect(isRoutedInsert(line(), 2)).toBe(true);
    expect(isRoutedInsert([m(9, 9), c(0, 0), m(1, 1), c(2, 2)], 1)).toBe(false);
  });

  it('déplacer un point recalcule les deux étapes voisines', async () => {
    const route = fakeRouter();
    const out = await moveControlPoint(line(), 2, [1, 1], route);
    expect(route).toHaveBeenCalledTimes(2);
    expect(route.mock.calls[0]).toEqual([[0, 0], [1, 1], 'running']);
    expect(route.mock.calls[1]).toEqual([[1, 1], [2, 0], 'running']);
    // C0 · i · C1' · i · C2, le point déplacé reste un point de contrôle, avec altitude
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual(line()[0]);
    expect(out[2]).toEqual({ lon: 1, lat: 1, ele: 100, ctrl: 'running' });
    expect(out[4]).toEqual(c(2, 0));
  });

  it('déplacer une extrémité ne recalcule qu\'une étape', async () => {
    const route = fakeRouter();
    const out = await moveControlPoint(line(), 4, [3, 0], route);
    expect(route).toHaveBeenCalledTimes(1);
    expect(out.slice(0, 3)).toEqual(line().slice(0, 3));
    expect(out[out.length - 1]).toMatchObject({ lon: 3, lat: 0, ctrl: 'running' });
  });

  it('une étape en ligne droite reste droite', async () => {
    const route = fakeRouter();
    // Le 1er point déplacé : l'étape C0→C1 est en 'running' (profil porté par C1)
    const l = [c(0, 0), c(1, 0, 'straight')];
    const out = await moveControlPoint(l, 1, [1, 1], route);
    expect(out).toEqual([c(0, 0), { lon: 1, lat: 1, ctrl: 'straight' }]);
  });

  it('insérer un point dans une étape crée deux étapes du même profil', async () => {
    const route = fakeRouter();
    const out = await insertControlPoint(line(), 4, [1.5, 1], route);
    // C0 · i · C1 · i · NEW · i · C2
    expect(out).toHaveLength(7);
    expect(out[4]).toMatchObject({ lon: 1.5, lat: 1, ctrl: 'running' });
    expect(out.filter((p) => p.ctrl).length).toBe(4);
  });

  it('supprimer un point relie ses voisins par une étape recalculée', async () => {
    const route = fakeRouter();
    const out = await deleteControlPoint(line(), 2, route);
    expect(route.mock.calls[0]).toEqual([[0, 0], [2, 0], 'running']);
    expect(out).toEqual([c(0, 0, 'straight'), m(1, 0.001, 100), c(2, 0)]);
  });

  it('supprimer une extrémité retire aussi les intermédiaires de son étape', async () => {
    const route = fakeRouter();
    expect(await deleteControlPoint(line(), 4, route)).toEqual(line().slice(0, 3));
    expect(await deleteControlPoint(line(), 0, route)).toEqual(line().slice(2));
    expect(route).not.toHaveBeenCalled();
  });
});

describe('prolonger une ligne', () => {
  const leg = [m(2, 0, 10), m(2.5, 0.5, 20), m(3, 0, 30)];

  it('en fin : les points calculés sont ajoutés, le dernier devient point de contrôle', () => {
    const out = extendLine(line(), leg, [3, 0], 'hiking', false);
    expect(out).toHaveLength(7);
    expect(out[5]).toEqual(m(2.5, 0.5, 20));
    expect(out[6]).toEqual({ lon: 3, lat: 0, ele: 30, ctrl: 'hiking' });
  });

  it("garde la jonction si l'ancre était hors chemin", () => {
    const out = extendLine([m(1.9, 0)], leg, [3, 0], 'hiking', false);
    expect(out[0]).toEqual({ lon: 1.9, lat: 0, ctrl: 'hiking' });
    expect(out).toHaveLength(4);
  });

  it("en début : l'ancre prend le profil de la nouvelle étape", () => {
    const back = [m(-1, 0, 5), m(-0.5, 0.5, 6), m(0, 0, 7)];
    const out = extendLine(line(), back, [-1, 0], 'hiking', true);
    expect(out[0]).toMatchObject({ lon: -1, lat: 0, ctrl: 'straight' });
    expect(out[2]).toMatchObject({ lon: 0, lat: 0, ctrl: 'hiking' });
    expect(out).toHaveLength(7);
  });

  it('premier point, ligne droite', () => {
    expect(extendLine([], null, [5, 5], 'running', false)).toEqual([c(5, 5)]);
    expect(extendLine([c(0, 0)], null, [1, 1], 'straight', false)).toEqual([c(0, 0), c(1, 1, 'straight')]);
  });
});

describe('autres opérations sur une trace assistée', () => {
  it("l'inversion réattribue les profils d'étape", () => {
    const doc = createDocument();
    doc.tracks = [{ id: 't', segments: [[c(0, 0, 'start'), m(0.5, 0), c(1, 0, 'running'), c(2, 0, 'straight')]] }];
    const rev = reverseDocument(doc).tracks[0].segments[0];
    // Sens inverse : C2 → C1 (étape droite) → C0 (étape course)
    expect(rev.map((p) => p.ctrl)).toEqual(['straight', 'straight', undefined, 'running']);
  });

  it('la simplification conserve les points de contrôle', () => {
    const pts = [c(0, 0), m(0.0001, 0), c(0.0002, 0), m(0.0003, 0), c(0.0004, 0)];
    expect(simplifyLine(pts, 50)).toEqual([pts[0], pts[2], pts[4]]);
  });
});

describe('bornes kilométriques', () => {
  it('interpole une borne par kilomètre', () => {
    // ~3,34 km plein nord (0,03° de latitude)
    const kms = kilometerPoints([[m(6, 45), m(6, 45.03)]]);
    expect(kms.map((k) => k.km)).toEqual([1, 2, 3]);
    expect(kms[0].lat).toBeCloseTo(45 + 0.03 * (1000 / 3335.8), 4);
  });

  it('continue le décompte sur plusieurs segments', () => {
    const kms = kilometerPoints([[m(6, 45), m(6, 45.006)], [m(7, 45), m(7, 45.006)]]);
    expect(kms.map((k) => k.km)).toEqual([1]);
    expect(kms[0].lon).toBe(7);
  });
});

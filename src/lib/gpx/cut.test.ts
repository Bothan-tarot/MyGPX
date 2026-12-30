import { describe, expect, it } from 'vitest';
import { extractRange, keepRange, nearestDistance, rangeGeometry, removeRange, splitAt, totalDistance } from './cut';
import { createDocument } from './edit';
import type { GpxDocument, GpxPoint } from './types';

/** Points alignés sur un méridien, un tous les 0,01° de latitude. */
const line = (n: number, lat0 = 45, extra: (i: number) => Partial<GpxPoint> = () => ({})): GpxPoint[] =>
  Array.from({ length: n }, (_, i) => ({ lat: lat0 + i * 0.01, lon: 6, ele: i * 100, ...extra(i) }));
const make = (...segments: GpxPoint[][]): GpxDocument => ({
  ...createDocument('Sortie'),
  tracks: [{ id: 't', name: 'Sortie', segments }],
});
const lats = (d: GpxDocument) => d.tracks.flatMap((t) => t.segments.map((s) => s.map((p) => Number(p.lat.toFixed(4)))));
const step = totalDistance(make(line(2)));

describe('coupe par intervalle', () => {
  it('retire un intervalle au milieu et laisse deux segments', () => {
    const doc = make(line(5));
    const next = removeRange(doc, { a: step * 1.5, b: step * 3 });
    expect(lats(next)).toEqual([[45, 45.01, 45.015], [45.03, 45.04]]);
    expect(next.tracks[0].segments[0][2].ele).toBeCloseTo(150);
    expect(totalDistance(next)).toBeCloseTo(step * 2.5, 1);
    expect(lats(doc)).toEqual([[45, 45.01, 45.02, 45.03, 45.04]]);
  });

  it('rogne le début ou la fin', () => {
    expect(lats(removeRange(make(line(4)), { a: 0, b: step }))).toEqual([[45.01, 45.02, 45.03]]);
    expect(lats(removeRange(make(line(4)), { a: step * 2, b: step * 3 }))).toEqual([[45, 45.01, 45.02]]);
  });

  it('supprime tout si tout est sélectionné', () => {
    expect(removeRange(make(line(4)), { a: 0, b: step * 3 }).tracks).toEqual([]);
  });

  it('garde un intervalle à cheval sur deux segments', () => {
    expect(lats(keepRange(make(line(3), line(3, 46)), { a: step, b: step * 3 }))).toEqual([[45.01, 45.02], [46, 46.01]]);
  });

  it("garde modifiable une étape assistée coupée en son milieu", () => {
    const doc = make(line(5, 45, (i) => (i === 0 || i === 4 ? { ctrl: 'running' } : {})));
    const [a, b] = removeRange(doc, { a: step * 1.5, b: step * 3 }).tracks[0].segments;
    expect(a.map((p) => p.ctrl)).toEqual(['running', undefined, 'running']);
    expect(b.map((p) => p.ctrl)).toEqual(['running', 'running']);
  });

  it("n'ajoute pas de point de contrôle à une trace ordinaire ni hors de la partie assistée", () => {
    const doc = make(line(5, 45, (i) => (i < 2 ? { ctrl: 'running' } : {})));
    expect(keepRange(doc, { a: 0, b: step * 2.5 }).tracks[0].segments[0][3].ctrl).toBeUndefined();
  });

  it('coupe aussi les itinéraires', () => {
    const doc: GpxDocument = { ...createDocument('R'), routes: [{ id: 'r', points: line(5) }] };
    const next = removeRange(doc, { a: step, b: step * 2 });
    expect(next.routes.map((r) => r.points.length)).toEqual([2, 3]);
    expect(new Set(next.routes.map((r) => r.id)).size).toBe(2);
  });
});

describe('coupe en deux et extraction', () => {
  it('crée deux documents distincts et répartit les points de passage', () => {
    const doc = { ...make(line(5)), waypoints: [{ lat: 45.04, lon: 6, name: 'fin' }, { lat: 45, lon: 6, name: 'début' }] };
    const [a, b] = splitAt(doc, step * 2, '#123456')!;
    expect([lats(a), lats(b)]).toEqual([[[45, 45.01, 45.02]], [[45.02, 45.03, 45.04]]]);
    expect([a.metadata.name, b.metadata.name]).toEqual(['Sortie (1)', 'Sortie (2)']);
    expect(new Set([a.id, b.id, doc.id]).size).toBe(3);
    expect(a.color).toBe(doc.color);
    expect(b.color).toBe('#123456');
    expect([a.waypoints[0].name, b.waypoints[0].name]).toEqual(['début', 'fin']);
  });

  it('refuse de couper aux extrémités', () => {
    expect(splitAt(make(line(3)), 0, '')).toBeNull();
    expect(splitAt(make(line(3)), step * 2, '')).toBeNull();
  });

  it('extrait une copie', () => {
    const x = extractRange(make(line(4)), { a: step, b: step * 2 }, '#1');
    expect(lats(x)).toEqual([[45.01, 45.02]]);
    expect(x.fileName).toBe('Sortie (extrait).gpx');
  });
});

describe('repérage', () => {
  it("trouve la distance de l'endroit le plus proche, entre deux points", () => {
    expect(nearestDistance(make(line(4)), [6.001, 45.015])! / step).toBeCloseTo(1.5, 2);
    expect(nearestDistance(createDocument('vide'), [6, 45])).toBeNull();
  });

  it('donne le tracé et les extrémités de la sélection', () => {
    const g = rangeGeometry(make(line(4)), { a: step, b: step * 2 });
    expect(g.lines).toHaveLength(1);
    expect(g.ends.map((e) => Number(e[1].toFixed(3)))).toEqual([45.01, 45.02]);
    expect(rangeGeometry(make(line(4)), { a: step, b: step })).toMatchObject({ lines: [], ends: [[6, 45.01]] });
  });
});

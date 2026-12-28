import { describe, expect, it } from 'vitest';
import type { GpxDocument, GpxPoint } from './types';
import {
  appendPoint,
  canMergeTracks,
  createDocument,
  deletePoint,
  getLine,
  insertPoint,
  keyToRef,
  listLines,
  mergeTracks,
  movePoint,
  refToKey,
  renameWaypoint,
  reverseDocument,
  simplifyLine,
  splitLine,
  type LineRef,
} from './edit';

const pt = (lat: number, lon: number, ele?: number, time?: string): GpxPoint => {
  const p: GpxPoint = { lat, lon };
  if (ele !== undefined) p.ele = ele;
  if (time) p.time = time;
  return p;
};

function makeDoc(): GpxDocument {
  const doc = createDocument('Test');
  return {
    ...doc,
    tracks: [
      {
        id: 'T1',
        name: 'Trace',
        segments: [
          [pt(45, 6, 100, '2026-01-01T10:00:00Z'), pt(45.001, 6, 200, '2026-01-01T10:10:00Z'), pt(45.002, 6, 150)],
          [pt(46, 7), pt(46.1, 7)],
        ],
      },
    ],
    routes: [{ id: 'R1', points: [pt(1, 1), pt(2, 2)] }],
  };
}

const seg0: LineRef = { kind: 'track', trackId: 'T1', seg: 0 };

describe('références', () => {
  it('clé ⇄ référence', () => {
    for (const ref of [seg0, { kind: 'route', routeId: 'R1' } as LineRef]) {
      expect(keyToRef(refToKey(ref))).toEqual(ref);
    }
    expect(keyToRef('nimporte')).toBeNull();
  });

  it('liste tous les segments et itinéraires', () => {
    expect(listLines(makeDoc()).map((l) => l.key)).toEqual(['t|T1|0', 't|T1|1', 'r|R1']);
  });
});

describe('édition de points', () => {
  it("déplace un point sans toucher l'original", () => {
    const doc = makeDoc();
    const next = movePoint(doc, seg0, 1, [6.5, 45.5]);
    expect(getLine(next, seg0)![1]).toMatchObject({ lat: 45.5, lon: 6.5, ele: 200 });
    expect(getLine(doc, seg0)![1].lat).toBe(45.001);
  });

  it('insère un point en interpolant altitude et heure', () => {
    const next = insertPoint(makeDoc(), seg0, 1, [6, 45.0005]);
    const line = getLine(next, seg0)!;
    expect(line).toHaveLength(4);
    expect(line[1]).toEqual({ lat: 45.0005, lon: 6, ele: 150, time: '2026-01-01T10:05:00.000Z' });
  });

  it('supprime un point, puis le segment et la trace devenus vides', () => {
    let doc = deletePoint(makeDoc(), seg0, 0);
    expect(getLine(doc, seg0)).toHaveLength(2);
    const seg1: LineRef = { kind: 'track', trackId: 'T1', seg: 1 };
    doc = deletePoint(deletePoint(doc, seg1, 0), seg1, 0);
    expect(doc.tracks[0].segments).toHaveLength(1);
    doc = deletePoint(deletePoint(doc, seg0, 0), seg0, 0);
    expect(doc.tracks).toHaveLength(0);
  });

  it('ajoute en fin, en début, et crée une trace si besoin', () => {
    const doc = makeDoc();
    const end = appendPoint(doc, seg0, [6, 45.01]);
    expect(end.index).toBe(3);
    expect(getLine(end.doc, seg0)![3]).toEqual({ lat: 45.01, lon: 6 });

    const start = appendPoint(doc, seg0, [6, 44.99], true);
    expect(start.index).toBe(0);
    expect(getLine(start.doc, seg0)![0]).toEqual({ lat: 44.99, lon: 6 });

    const empty = appendPoint(createDocument('Vide'), null, [1, 2]);
    expect(empty.doc.tracks).toHaveLength(1);
    expect(empty.doc.tracks[0].name).toBe('Vide');
    expect(empty.doc.tracks[0].segments).toEqual([[{ lat: 2, lon: 1 }]]);
  });
});

describe('opérations sur les traces', () => {
  it('coupe un segment en deux traces', () => {
    const next = splitLine(makeDoc(), seg0, 1);
    expect(next.tracks).toHaveLength(2);
    expect(next.tracks[0].name).toBe('Trace (1)');
    expect(next.tracks[0].segments).toHaveLength(1);
    expect(next.tracks[0].segments[0]).toHaveLength(2);
    expect(next.tracks[1].name).toBe('Trace (2)');
    // Le point de coupe est présent des deux côtés ; le segment suivant suit la 2e partie.
    expect(next.tracks[1].segments[0][0]).toEqual(next.tracks[0].segments[0][1]);
    expect(next.tracks[1].segments).toHaveLength(2);
  });

  it('ne coupe pas aux extrémités', () => {
    const doc = makeDoc();
    expect(splitLine(doc, seg0, 0)).toBe(doc);
    expect(splitLine(doc, seg0, 2)).toBe(doc);
  });

  it('inverse le sens de parcours', () => {
    const rev = reverseDocument(makeDoc());
    expect(rev.tracks[0].segments[0]).toEqual([pt(46.1, 7), pt(46, 7)]);
    expect(rev.tracks[0].segments[1][0]).toEqual(pt(45.002, 6, 150));
    expect(rev.routes[0].points[0]).toEqual(pt(2, 2));
  });

  it('fusionne les traces en un seul segment', () => {
    const doc = makeDoc();
    expect(canMergeTracks(doc)).toBe(true);
    const merged = mergeTracks(doc);
    expect(merged.tracks[0].segments).toHaveLength(1);
    expect(merged.tracks[0].segments[0]).toHaveLength(5);
    expect(canMergeTracks(merged)).toBe(false);
  });

  it('simplifie une ligne droite bruitée', () => {
    // 101 points alignés sur ~1,1 km, avec un écart de 1 m au milieu et un pic de 50 m
    const pts = Array.from({ length: 101 }, (_, i) => pt(45 + i * 0.0001, 6 + (i === 30 ? 0.0000127 : 0)));
    pts[70] = pt(45 + 70 * 0.0001, 6.000635);
    const simple = simplifyLine(pts, 5);
    expect(simple[0]).toBe(pts[0]);
    expect(simple[simple.length - 1]).toBe(pts[100]);
    expect(simple).toContain(pts[70]);
    expect(simple).not.toContain(pts[30]);
    expect(simple.length).toBeLessThan(10);
  });
});

describe('points de passage', () => {
  it('renomme et retire le nom vide', () => {
    const doc = { ...makeDoc(), waypoints: [{ lat: 1, lon: 1, name: 'A' }] };
    expect(renameWaypoint(doc, 0, ' B ').waypoints[0].name).toBe('B');
    expect(renameWaypoint(doc, 0, '').waypoints[0]).toEqual({ lat: 1, lon: 1 });
  });
});

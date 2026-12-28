import { describe, expect, it } from 'vitest';
import { parseGpx, GpxParseError } from './parse';
import { serializeGpx } from './serialize';
import { computeStats, computeProfile, getLines, haversine } from './stats';

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Boucle &amp; test</name><author><name>Moi</name></author></metadata>
  <wpt lat="45.0" lon="6.0"><ele>1000</ele><name>Départ</name></wpt>
  <trk>
    <name>Trace 1</name>
    <trkseg>
      <trkpt lat="45.0" lon="6.0"><ele>1000</ele><time>2026-01-01T10:00:00Z</time></trkpt>
      <trkpt lat="45.001" lon="6.0"><ele>1010</ele><time>2026-01-01T10:05:00Z</time></trkpt>
      <trkpt lat="45.002" lon="6.0"><ele>1001</ele><time>2026-01-01T10:10:00Z</time></trkpt>
    </trkseg>
  </trk>
  <rte><name>Itin</name><rtept lat="45.1" lon="6.1"/><rtept lat="45.2" lon="6.2"/></rte>
</gpx>`;

describe('parseGpx', () => {
  it('lit métadonnées, waypoints, traces et itinéraires', () => {
    const doc = parseGpx(SAMPLE, 'test.gpx');
    expect(doc.metadata).toEqual({ name: 'Boucle & test', author: 'Moi' });
    expect(doc.waypoints).toEqual([{ lat: 45, lon: 6, ele: 1000, name: 'Départ' }]);
    expect(doc.tracks).toHaveLength(1);
    expect(doc.tracks[0].name).toBe('Trace 1');
    expect(doc.tracks[0].segments[0]).toHaveLength(3);
    expect(doc.tracks[0].segments[0][1]).toEqual({ lat: 45.001, lon: 6, ele: 1010, time: '2026-01-01T10:05:00Z' });
    expect(doc.routes[0].points).toHaveLength(2);
  });

  it('accepte le GPX 1.0', () => {
    const doc = parseGpx(
      '<gpx version="1.0" xmlns="http://www.topografix.com/GPX/1/0"><name>Vieux</name><trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk></gpx>',
      'old.gpx',
    );
    expect(doc.metadata.name).toBe('Vieux');
    expect(doc.tracks[0].segments[0][0]).toEqual({ lat: 1, lon: 2 });
  });

  it('rejette un XML invalide ou un autre format', () => {
    expect(() => parseGpx('<gpx><trk>', 'bad.gpx')).toThrow(GpxParseError);
    expect(() => parseGpx('<kml></kml>', 'x.kml')).toThrow(GpxParseError);
  });
});

describe('serializeGpx', () => {
  it("préserve les données lors d'un aller-retour", () => {
    const doc = parseGpx(SAMPLE, 'test.gpx');
    const again = parseGpx(serializeGpx(doc), 'test.gpx');
    expect(again.metadata).toEqual(doc.metadata);
    expect(again.waypoints).toEqual(doc.waypoints);
    expect(again.tracks.map((t) => [t.name, t.segments])).toEqual(doc.tracks.map((t) => [t.name, t.segments]));
    expect(again.routes.map((r) => [r.name, r.points])).toEqual(doc.routes.map((r) => [r.name, r.points]));
  });

  it('échappe les caractères spéciaux', () => {
    const xml = serializeGpx(parseGpx(SAMPLE, 'test.gpx'));
    expect(xml).toContain('<name>Boucle &amp; test</name>');
  });
});

describe('stats', () => {
  it('haversine : 0,001° de latitude ≈ 111 m', () => {
    expect(haversine({ lat: 45, lon: 6 }, { lat: 45.001, lon: 6 })).toBeCloseTo(111.2, 0);
  });

  it('calcule distance, dénivelé et durée', () => {
    const s = computeStats(parseGpx(SAMPLE, 'test.gpx'));
    expect(s.gain).toBe(10);
    expect(s.loss).toBe(9);
    expect(s.minEle).toBe(1000);
    expect(s.maxEle).toBe(1010);
    expect(s.duration).toBe(600);
    expect(s.points).toBe(5);
  });

  it('le profil a une distance croissante', () => {
    const profile = computeProfile(getLines(parseGpx(SAMPLE, 'test.gpx')));
    for (let i = 1; i < profile.length; i++) expect(profile[i].d).toBeGreaterThanOrEqual(profile[i - 1].d);
  });
});

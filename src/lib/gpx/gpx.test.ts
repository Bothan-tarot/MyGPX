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
    expect(doc.metadata).toEqual({ name: 'Boucle & test' });
    expect(doc.waypoints).toEqual([{ lat: 45, lon: 6, name: 'Départ' }]);
    expect(doc.tracks).toHaveLength(1);
    expect(doc.tracks[0].name).toBe('Trace 1');
    expect(doc.tracks[0].segments[0]).toHaveLength(3);
    expect(doc.tracks[0].segments[0][1]).toEqual({ lat: 45.001, lon: 6, ele: 1010 });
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

  it("n'écrit que l'utile : ni heures, ni descriptions, ni données de performance", () => {
    const rich = `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:g="urn:garmin">
      <metadata><name>N</name><desc>d</desc><author><name>a</name></author><time>2026-01-01T10:00:00Z</time></metadata>
      <wpt lat="1" lon="2"><ele>5</ele><time>2026-01-01T10:00:00Z</time><name>W</name><desc>d</desc><sym>Flag</sym></wpt>
      <rte><name>R</name><desc>d</desc><rtept lat="1" lon="2"><ele>7</ele><name>x</name></rtept></rte>
      <trk><name>T</name><desc>d</desc><type>running</type><trkseg><trkpt lat="1" lon="2"><ele>3</ele>
        <time>2026-01-01T10:00:00Z</time><extensions><g:hr>140</g:hr></extensions></trkpt></trkseg></trk></gpx>`;
    const dom = new DOMParser().parseFromString(serializeGpx(parseGpx(rich, 'x.gpx')), 'application/xml');
    const tags = Array.from(dom.getElementsByTagName('*'), (e) => e.localName);
    expect(tags).toEqual(['gpx', 'metadata', 'name', 'wpt', 'name', 'rte', 'name', 'rtept', 'ele', 'trk', 'name', 'trkseg', 'trkpt', 'ele']);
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

  it('calcule distance et dénivelé', () => {
    const s = computeStats(parseGpx(SAMPLE, 'test.gpx'));
    expect(s.gain).toBe(10);
    expect(s.loss).toBe(9);
    expect(s.minEle).toBe(1000);
    expect(s.maxEle).toBe(1010);
    expect(s.points).toBe(5);
  });

  it('le profil a une distance croissante', () => {
    const profile = computeProfile(getLines(parseGpx(SAMPLE, 'test.gpx')));
    for (let i = 1; i < profile.length; i++) expect(profile[i].d).toBeGreaterThanOrEqual(profile[i - 1].d);
  });
});

describe('points de contrôle (extension MyGpx)', () => {
  const routed = () => {
    const doc = parseGpx(SAMPLE, 'test.gpx');
    doc.tracks[0].segments[0][0].ctrl = 'running';
    doc.tracks[0].segments[0][2].ctrl = 'straight';
    doc.routes[0].points[1].ctrl = 'hiking';
    return doc;
  };

  it("sont conservés lors d'un aller-retour export / import", () => {
    const doc = routed();
    const again = parseGpx(serializeGpx(doc), 'test.gpx');
    expect(again.tracks[0].segments).toEqual(doc.tracks[0].segments);
    expect(again.routes[0].points).toEqual(doc.routes[0].points);
    expect(again.tracks[0].segments[0][1].ctrl).toBeUndefined();
  });

  it('produisent un GPX valide : espace de noms déclaré, extension en dernier', () => {
    const xml = serializeGpx(routed());
    expect(xml).toContain('xmlns:mygpx="https://github.com/Bothan-tarot/MyGPX/xmlns/1"');
    expect(xml).toMatch(/<ele>1000<\/ele>\s*<extensions><mygpx:ctrl>running<\/mygpx:ctrl><\/extensions>\s*<\/trkpt>/);
    expect(new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
  });

  it("n'ajoutent rien à un fichier sans points de contrôle", () => {
    const xml = serializeGpx(parseGpx(SAMPLE, 'test.gpx'));
    expect(xml).not.toContain('mygpx');
    expect(xml).not.toContain('<extensions>');
  });

  it("ignorent une extension « ctrl » d'un autre logiciel", () => {
    const doc = parseGpx(
      '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:x="urn:autre"><trk><trkseg>' +
        '<trkpt lat="1" lon="2"><extensions><x:ctrl>oui</x:ctrl></extensions></trkpt></trkseg></trk></gpx>',
      'autre.gpx',
    );
    expect(doc.tracks[0].segments[0][0]).toEqual({ lat: 1, lon: 2 });
  });
});

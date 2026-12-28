import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRoute, getRoutingProfile, routingProfileById, RoutingError } from './routing';
import { appendPoints, createDocument, getLine } from './gpx/edit';

const hiking = routingProfileById('hiking')!;
const running = routingProfileById('running')!;

function mockFetch(body: string, status = 200) {
  const fn = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

const GEOJSON = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[6.1, 45.1, 448], [6.2, 45.2, 460], [6.3, 45.3]] },
    },
  ],
});

describe('fetchRoute', () => {
  it('construit la requête et lit les points avec altitude', async () => {
    const fetchFn = mockFetch(GEOJSON);
    const pts = await fetchRoute([6.1, 45.1], [6.3, 45.3], hiking);
    expect(pts).toEqual([
      { lon: 6.1, lat: 45.1, ele: 448 },
      { lon: 6.2, lat: 45.2, ele: 460 },
      { lon: 6.3, lat: 45.3 },
    ]);
    const url = String((fetchFn.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('lonlats=6.100000,45.100000|6.300000,45.300000');
    expect(url).toContain('profile=hiking-mountain');
    expect(url).toContain('format=geojson');
  });

  it('transmet les réglages du profil course à pied', async () => {
    const fetchFn = mockFetch(GEOJSON);
    await fetchRoute([6.1, 45.1], [6.3, 45.3], running);
    const url = String((fetchFn.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('profile=hiking-mountain&profile:SAC_scale_limit=2&profile:SAC_scale_preferred=0');
  });

  it('refuse un profil sans calcul', async () => {
    await expect(fetchRoute([0, 0], [1, 1], routingProfileById('straight')!)).rejects.toThrow(RoutingError);
  });

  it('traduit les erreurs du serveur', async () => {
    mockFetch('from-position not mapped in existing datafile', 400);
    await expect(fetchRoute([0, 0], [1, 1], hiking)).rejects.toThrow(/Aucune route/);
    mockFetch('datafile W30_N40.rd5 not found', 400);
    await expect(fetchRoute([0, 0], [1, 1], hiking)).rejects.toThrow(/non couverte/);
    mockFetch('', 500);
    await expect(fetchRoute([0, 0], [1, 1], hiking)).rejects.toThrow(RoutingError);
  });

  it('signale un service injoignable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(fetchRoute([0, 0], [1, 1], hiking)).rejects.toThrow(/injoignable/);
  });
});

describe('jonction avec la trace', () => {
  const route = [
    { lon: 6.1, lat: 45.1 },
    { lon: 6.2, lat: 45.2 },
    { lon: 6.3, lat: 45.3 },
  ];

  it('ajoute un itinéraire en fin ou en début de trace', () => {
    const doc = appendPoints(createDocument(), null, [{ lon: 6, lat: 45 }]).doc;
    const end = appendPoints(doc, null, route);
    expect(end.index).toBe(3);
    const ref = end.ref;
    expect(getLine(end.doc, ref)).toHaveLength(4);
    const start = appendPoints(end.doc, ref, [{ lon: 5, lat: 44 }], true);
    expect(start.index).toBe(0);
    expect(getLine(start.doc, ref)![0]).toEqual({ lon: 5, lat: 44 });
  });
});

describe('profils', () => {
  it('profil inconnu → profil par défaut', () => {
    expect(getRoutingProfile('inexistant').id).toBe('running');
    expect(getRoutingProfile('car').id).toBe('running'); // ancien profil retiré
    expect(getRoutingProfile('straight').brouter).toBeNull();
  });
});

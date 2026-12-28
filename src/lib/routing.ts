/**
 * Calcul d'itinéraire qui suit les routes et sentiers, via le serveur public BRouter
 * (https://brouter.de, données OpenStreetMap, altitude SRTM). Gratuit et sans clé,
 * mais destiné à un usage raisonnable : une requête par clic, jamais en masse.
 */
import type { GpxPoint } from './gpx/types';
import type { LngLat } from './gpx/edit';
import { haversine } from './gpx/stats';

const BROUTER_URL = 'https://brouter.de/brouter';
const TIMEOUT_MS = 20000;

export interface RoutingProfile {
  id: string;
  label: string;
  /** Profil BRouter ; null pour une ligne droite (pas de calcul) */
  brouter: string | null;
}

export const ROUTING_PROFILES: RoutingProfile[] = [
  { id: 'straight', label: 'Ligne droite', brouter: null },
  { id: 'hiking', label: 'Randonnée', brouter: 'hiking-mountain' },
  { id: 'bike', label: 'Vélo', brouter: 'trekking' },
  { id: 'mtb', label: 'VTT', brouter: 'mtb' },
  { id: 'road-bike', label: 'Vélo route', brouter: 'fastbike' },
  { id: 'car', label: 'Voiture', brouter: 'car-fast' },
];

export const DEFAULT_ROUTING_ID = 'hiking';

export function getRoutingProfile(id: string | null): RoutingProfile {
  return (
    ROUTING_PROFILES.find((p) => p.id === id) ?? ROUTING_PROFILES.find((p) => p.id === DEFAULT_ROUTING_ID)!
  );
}

export class RoutingError extends Error {}

const fmt = ([lon, lat]: LngLat) => `${lon.toFixed(6)},${lat.toFixed(6)}`;

/** Traduit les messages d'erreur (texte brut) de BRouter. */
function explain(message: string, status: number): string {
  if (/not mapped|no track found|not found within/i.test(message)) {
    return 'Aucune route ni aucun sentier praticable à proximité de ce point pour ce profil';
  }
  if (/datafile .* not found/i.test(message)) return "Zone non couverte par le service d'itinéraire";
  if (status === 429) return "Trop de requêtes vers le service d'itinéraire, réessayez dans un instant";
  return `Erreur du service d'itinéraire (${status}${message ? ` : ${message.slice(0, 120)}` : ''})`;
}

/** Itinéraire de `from` à `to` (points avec altitude quand elle est connue). */
export async function fetchRoute(
  from: LngLat,
  to: LngLat,
  brouterProfile: string,
  signal?: AbortSignal,
): Promise<GpxPoint[]> {
  const url =
    `${BROUTER_URL}?lonlats=${fmt(from)}|${fmt(to)}` +
    `&profile=${encodeURIComponent(brouterProfile)}&alternativeidx=0&format=geojson`;

  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(url, { signal: combined });
  } catch (e) {
    if (signal?.aborted) throw e; // annulation volontaire : on laisse remonter l'AbortError
    if (timeout.aborted) throw new RoutingError("Le service d'itinéraire ne répond pas (délai dépassé)");
    throw new RoutingError("Service d'itinéraire injoignable (connexion internet ?)");
  }

  if (!res.ok) throw new RoutingError(explain((await res.text()).trim(), res.status));

  const data = (await res.json()) as {
    features?: { geometry?: { type?: string; coordinates?: number[][] } }[];
  };
  const coords = data.features?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new RoutingError("Réponse inattendue du service d'itinéraire");
  }
  return coords.map(([lon, lat, ele]) => (Number.isFinite(ele) ? { lat, lon, ele } : { lat, lon }));
}

/**
 * Retire de l'itinéraire le point qui double le point d'ancrage (début ou fin selon
 * le sens), pour ne pas créer de doublon à la jonction avec la trace existante.
 */
export function dropAnchorDuplicate(route: GpxPoint[], anchor: LngLat, atStart: boolean): GpxPoint[] {
  const [lon, lat] = anchor;
  const end = atStart ? route[route.length - 1] : route[0];
  if (!end || haversine(end, { lat, lon }) > 1) return route;
  return atStart ? route.slice(0, -1) : route.slice(1);
}

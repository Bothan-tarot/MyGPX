/**
 * Calcul d'itinéraire qui suit les routes et sentiers, via le serveur public BRouter
 * (https://brouter.de, données OpenStreetMap, altitude SRTM). Gratuit et sans clé,
 * mais destiné à un usage raisonnable : une requête par clic, jamais en masse.
 */
import type { GpxPoint } from './gpx/types';
import type { LngLat } from './gpx/edit';

const BROUTER_URL = 'https://brouter.de/brouter';
const TIMEOUT_MS = 20000;

export interface RoutingProfile {
  id: string;
  label: string;
  /** Profil BRouter ; null pour une ligne droite (pas de calcul) */
  brouter: string | null;
  /** Réglages du profil BRouter, passés dans l'URL (`profile:nom=valeur`) */
  params?: Record<string, string | number>;
}

export const ROUTING_PROFILES: RoutingProfile[] = [
  { id: 'straight', label: 'Ligne droite', brouter: null },
  {
    // Pas de profil « course » sur le serveur public : profil randonnée réglé pour
    // éviter les sentiers techniques (au-delà de T2) et préférer les chemins roulants.
    id: 'running',
    label: 'Course à pied',
    brouter: 'hiking-mountain',
    params: { SAC_scale_limit: 2, SAC_scale_preferred: 0, hiking_routes_preference: 0 },
  },
  { id: 'hiking', label: 'Randonnée', brouter: 'hiking-mountain' },
  { id: 'mtb', label: 'VTT', brouter: 'mtb' },
  { id: 'road-bike', label: 'Vélo route', brouter: 'fastbike' },
];

export const DEFAULT_ROUTING_ID = 'running';

/** Profil par identifiant ; undefined s'il n'existe pas (ou plus). */
export function routingProfileById(id: string | null | undefined): RoutingProfile | undefined {
  return ROUTING_PROFILES.find((p) => p.id === id);
}

/** Profil par identifiant, ou le profil par défaut. */
export function getRoutingProfile(id: string | null): RoutingProfile {
  return routingProfileById(id) ?? routingProfileById(DEFAULT_ROUTING_ID)!;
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
  profile: RoutingProfile,
  signal?: AbortSignal,
): Promise<GpxPoint[]> {
  if (!profile.brouter) throw new RoutingError('Ce profil ne calcule pas d\'itinéraire');
  const params = Object.entries(profile.params ?? {})
    .map(([k, v]) => `&profile:${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('');
  const url =
    `${BROUTER_URL}?lonlats=${fmt(from)}|${fmt(to)}` +
    `&profile=${encodeURIComponent(profile.brouter)}${params}&alternativeidx=0&format=geojson`;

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

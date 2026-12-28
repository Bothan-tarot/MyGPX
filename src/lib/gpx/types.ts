/** Modèle de données GPX 1.1 (sous-ensemble utile), indépendant de l'interface. */

export interface GpxPoint {
  lat: number;
  lon: number;
  /** Altitude en mètres */
  ele?: number;
  /** Horodatage ISO 8601, conservé tel quel */
  time?: string;
}

export interface GpxWaypoint extends GpxPoint {
  name?: string;
  desc?: string;
  sym?: string;
}

export interface GpxTrack {
  id: string;
  name?: string;
  desc?: string;
  type?: string;
  segments: GpxPoint[][];
}

export interface GpxRoute {
  id: string;
  name?: string;
  desc?: string;
  points: GpxWaypoint[];
}

export interface GpxMetadata {
  name?: string;
  desc?: string;
  author?: string;
  time?: string;
}

export interface GpxDocument {
  id: string;
  fileName: string;
  /** Couleur d'affichage (propriété d'interface, non exportée dans le GPX) */
  color: string;
  /** Visibilité sur la carte (propriété d'interface) */
  visible: boolean;
  metadata: GpxMetadata;
  waypoints: GpxWaypoint[];
  tracks: GpxTrack[];
  routes: GpxRoute[];
}

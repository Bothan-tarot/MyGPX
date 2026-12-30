/**
 * Modèle de données GPX 1.1, indépendant de l'interface. Volontairement réduit à la
 * préparation de parcours : ce qui n'est pas ici (heures, données de performance,
 * descriptions, auteur…) est ignoré à l'ouverture et absent des fichiers enregistrés.
 */

export interface GpxPoint {
  lat: number;
  lon: number;
  /** Altitude en mètres */
  ele?: number;
  /**
   * Point de contrôle (point cliqué lors d'un tracé) : vaut l'identifiant du profil
   * de l'étape qui y arrive ('straight' pour une ligne droite). Les points calculés
   * entre deux points de contrôle n'ont pas cette propriété. Exporté dans une
   * extension GPX propre à MyGpx (voir namespace.ts), ignorée par les autres logiciels.
   */
  ctrl?: string;
}

export interface GpxWaypoint {
  lat: number;
  lon: number;
  name?: string;
}

export interface GpxTrack {
  id: string;
  name?: string;
  segments: GpxPoint[][];
}

export interface GpxRoute {
  id: string;
  name?: string;
  points: GpxPoint[];
}

export interface GpxMetadata {
  name?: string;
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

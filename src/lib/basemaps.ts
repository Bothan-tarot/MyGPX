import type { StyleSpecification } from 'maplibre-gl';

export interface Basemap {
  id: string;
  name: string;
  group: 'Plans' | 'Topo' | 'Satellite';
  /** URL d'un style MapLibre (vectoriel) ou style raster construit localement */
  style: string | StyleSpecification;
}

function raster(tiles: string[], attribution: string, maxzoom = 19): StyleSpecification {
  return {
    version: 8,
    sources: {
      basemap: { type: 'raster', tiles, tileSize: 256, maxzoom, attribution },
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
  };
}

const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
const IGN_ATTR = '© <a href="https://www.ign.fr/" target="_blank">IGN</a> – Géoplateforme';

const ignWmts = (layer: string, format: 'image/png' | 'image/jpeg', style = 'normal'): string =>
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  `&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${format}` +
  '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';

export const BASEMAPS: Basemap[] = [
  // OpenFreeMap : tuiles vectorielles OSM gratuites, sans clé.
  { id: 'liberty', name: 'Liberty', group: 'Plans', style: 'https://tiles.openfreemap.org/styles/liberty' },
  { id: 'bright', name: 'Bright', group: 'Plans', style: 'https://tiles.openfreemap.org/styles/bright' },
  { id: 'positron', name: 'Positron (clair)', group: 'Plans', style: 'https://tiles.openfreemap.org/styles/positron' },
  {
    id: 'osm',
    name: 'OpenStreetMap',
    group: 'Plans',
    // Respecter la politique d'usage : https://operations.osmfoundation.org/policies/tiles/
    style: raster(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], OSM_ATTR),
  },
  {
    id: 'ign-plan',
    name: 'IGN Plan',
    group: 'Plans',
    style: raster([ignWmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png')], IGN_ATTR),
  },
  {
    id: 'opentopomap',
    name: 'OpenTopoMap',
    group: 'Topo',
    style: raster(
      ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      `Carte : © <a href="https://opentopomap.org" target="_blank">OpenTopoMap</a> (CC-BY-SA) – Données : ${OSM_ATTR}`,
      17,
    ),
  },
  {
    id: 'esri-satellite',
    name: 'Satellite (Esri)',
    group: 'Satellite',
    style: raster(
      ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      'Imagerie © Esri, Maxar, Earthstar Geographics, GIS User Community',
    ),
  },
  {
    id: 'ign-ortho',
    name: 'IGN Photos aériennes',
    group: 'Satellite',
    style: raster([ignWmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg')], IGN_ATTR),
  },
];

export const DEFAULT_BASEMAP_ID = 'liberty';

export function getBasemap(id: string | null): Basemap {
  return BASEMAPS.find((b) => b.id === id) ?? BASEMAPS.find((b) => b.id === DEFAULT_BASEMAP_ID)!;
}

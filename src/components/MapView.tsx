import { useEffect, useRef } from 'react';
import {
  Map as MlMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type MapTouchEvent,
  type PointLike,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection, LineString, Point } from 'geojson';
import type { GpxDocument } from '../lib/gpx/types';
import type { Bounds, ProfilePoint } from '../lib/gpx/stats';
import type { Basemap } from '../lib/basemaps';
import { loadView, saveView } from '../lib/mapView';
import { matches, TOUCH_PRIMARY } from '../lib/useMedia';
import { getPoint, type LngLat, type PointRef } from '../lib/gpx/edit';
import {
  docsToLines,
  docsToWaypoints,
  docToMidpoints,
  docToVertices,
  docsToKilometers,
  pointFeature,
  type LineProps,
  type VertexProps,
  type WaypointProps,
} from '../lib/gpx/geojson';

// MapLibre 6 cherche son worker à côté de son propre module, ce qui casse une fois
// regroupé par Vite : on lui indique explicitement le fichier (copié par Vite au build).
setWorkerUrl(maplibreWorkerUrl);

export type Tool = 'none' | 'edit' | 'draw' | 'cut' | 'waypoint';

/** Actions d'édition émises par la carte ; App les applique au document sélectionné. */
export type MapEdit =
  | { type: 'move'; key: string; index: number; lngLat: LngLat }
  | { type: 'insert'; key: string; index: number; lngLat: LngLat }
  | { type: 'delete'; key: string; index: number }
  | { type: 'cut-at'; lngLat: LngLat }
  | { type: 'append'; lngLat: LngLat }
  | { type: 'select-point'; key: string; index: number }
  | { type: 'clear-selection' }
  | { type: 'add-waypoint'; lngLat: LngLat }
  | { type: 'move-waypoint'; index: number; lngLat: LngLat }
  | { type: 'rename-waypoint'; index: number; name: string }
  | { type: 'delete-waypoint'; index: number }
  | { type: 'finish-draw' };

export interface FitRequest {
  bounds: Bounds;
  /** Change à chaque demande, pour pouvoir recentrer deux fois sur la même emprise */
  key: number;
}

interface Props {
  docs: GpxDocument[];
  selectedId: string | null;
  basemap: Basemap;
  hover: ProfilePoint | null;
  fitRequest: FitRequest | null;
  tool: Tool;
  selectedPoint: PointRef | null;
  /** Point auquel le prochain clic en mode « Tracer » sera relié */
  drawAnchor: LngLat | null;
  onSelect: (docId: string) => void;
  onEdit: (edit: MapEdit) => void;
  onZoom: (zoom: number) => void;
  /** Le fond de carte n'a pas pu être chargé (hors ligne…) : les traces sont affichées sans lui */
  onBasemapMissing: (missing: boolean) => void;
  /** Sélection de l'outil Couper : portions surlignées et extrémités */
  cut: { lines: LngLat[][]; ends: LngLat[] } | null;
  /** Afficher les bornes kilométriques des traces visibles */
  showKm: boolean;
  /** À incrémenter pour forcer le rafraîchissement des données (ex. après un échec) */
  renderVersion: number;
}

/** En dessous de ce zoom, les sommets ne sont pas affichés (trop denses pour être utiles). */
export const VERTEX_MIN_ZOOM = 11;
const MIDPOINT_MIN_ZOOM = 13;
const HIT_RADIUS = 6; // px
const TOUCH_HIT_RADIUS = 20; // px, un doigt est bien moins précis qu'une souris

const ID = {
  lines: 'mygpx-lines',
  casing: 'mygpx-lines-casing',
  cut: 'mygpx-cut',
  cutEnds: 'mygpx-cut-ends',
  rubber: 'mygpx-rubber',
  mid: 'mygpx-midpoints',
  vert: 'mygpx-vertices',
  selVert: 'mygpx-selected-vertex',
  wpt: 'mygpx-waypoints',
  km: 'mygpx-km',
  hover: 'mygpx-hover',
} as const;

/** Remplace un fond de carte impossible à charger, pour que les traces restent visibles. */
const BLANK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eceff1' } }],
};

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Ajoute nos sources/couches. À rappeler après chaque changement de fond de carte. */
function addOverlay(map: MlMap) {
  if (map.getSource(ID.lines)) return;
  for (const id of [ID.lines, ID.cut, ID.cutEnds, ID.km, ID.rubber, ID.mid, ID.vert, ID.selVert, ID.wpt, ID.hover]) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  const round = { 'line-join': 'round', 'line-cap': 'round' } as const;

  map.addLayer({
    id: ID.casing,
    type: 'line',
    source: ID.lines,
    layout: round,
    paint: { 'line-color': '#ffffff', 'line-width': ['case', ['get', 'selected'], 9, 6], 'line-opacity': 0.85 },
  });
  map.addLayer({
    id: ID.lines,
    type: 'line',
    source: ID.lines,
    layout: round,
    paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'selected'], 5, 3] },
  });
  map.addLayer({
    id: ID.cut,
    type: 'line',
    source: ID.cut,
    layout: round,
    paint: { 'line-color': '#facc15', 'line-width': 7 },
  });
  // Bornes km : icônes générées à la demande (voir drawKmBadge). La détection de
  // collision de MapLibre masque celles qui se chevauchent, en gardant d'abord
  // les multiples de 10 puis de 5 (symbol-sort-key).
  map.addLayer({
    id: ID.km,
    type: 'symbol',
    source: ID.km,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-padding': 3,
      'symbol-sort-key': ['get', 'rank'],
    },
  });
  map.addLayer({
    id: ID.rubber,
    type: 'line',
    source: ID.rubber,
    layout: round,
    paint: { 'line-color': '#111827', 'line-width': 2, 'line-dasharray': [2, 2] },
  });
  map.addLayer({
    id: ID.mid,
    type: 'circle',
    source: ID.mid,
    minzoom: MIDPOINT_MIN_ZOOM,
    paint: {
      'circle-radius': 4,
      'circle-color': '#ffffff',
      'circle-opacity': 0.7,
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 1,
      'circle-stroke-opacity': 0.5,
    },
  });
  map.addLayer({
    id: ID.vert,
    type: 'circle',
    source: ID.vert,
    minzoom: VERTEX_MIN_ZOOM,
    paint: {
      'circle-radius': 5,
      'circle-color': '#ffffff',
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: ID.selVert,
    type: 'circle',
    source: ID.selVert,
    paint: {
      'circle-radius': 7,
      'circle-color': '#facc15',
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: ID.wpt,
    type: 'circle',
    source: ID.wpt,
    paint: {
      'circle-radius': 7,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: ID.cutEnds,
    type: 'circle',
    source: ID.cutEnds,
    paint: {
      'circle-radius': 8,
      'circle-color': '#facc15',
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 2.5,
    },
  });
  map.addLayer({
    id: ID.hover,
    type: 'circle',
    source: ID.hover,
    paint: {
      'circle-radius': 7,
      'circle-color': '#111827',
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 3,
    },
  });
}

function setData(map: MlMap, sourceId: string, data: FeatureCollection) {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData(data);
}

/** Pastille « numéro de km » (fond blanc, fine bordure et chiffre noirs), en haute résolution. */
function drawKmBadge(text: string): ImageData {
  const r = 2; // pixelRatio
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `700 ${11 * r}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
  ctx.font = font;
  const h = 18 * r;
  const w = Math.max(h, Math.ceil(ctx.measureText(text).width) + 10 * r);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  ctx.beginPath();
  ctx.roundRect(r, r, w - 2 * r, h - 2 * r, (h - 2 * r) / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1 * r;
  ctx.strokeStyle = '#111827';
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + r * 0.5);
  return ctx.getImageData(0, 0, w, h);
}

/** La poignée d'insertion touche-t-elle ce point ? */
const touchesPoint = (mid: VertexProps, point: PointRef | null) =>
  !!point && mid.key === point.key && (mid.from === point.index || mid.to === point.index);

interface DragState {
  kind: 'vertex' | 'mid' | 'wpt';
  key: string;
  index: number;
  /** Portion de ligne remplacée par l'aperçu (voir VertexProps) */
  from: number;
  to: number;
  startX: number;
  startY: number;
  /** Écart entre le point saisi et le curseur, conservé pendant le geste */
  offsetX: number;
  offsetY: number;
  pointerId: number;
  moved: boolean;
  lngLat: LngLat | null;
}

export function MapView(props: Props) {
  const { docs, selectedId, basemap, hover, fitRequest, tool, selectedPoint, drawAnchor } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const basemapIdRef = useRef<string | null>(null);
  /** Vrai quand BLANK_STYLE remplace le fond de carte choisi */
  const blankRef = useRef(false);

  // Dernières props, lues par les gestionnaires MapLibre (évite les closures périmées).
  const latest = useRef(props);
  latest.current = props;

  // Dernières données envoyées à la carte, modifiées directement pendant un glisser
  // (aperçu fluide sans re-rendu React ; App n'est notifiée qu'au relâchement).
  const rendered = useRef<{
    lines: FeatureCollection<LineString, LineProps>;
    wpt: FeatureCollection<Point, WaypointProps>;
  }>({ lines: { type: 'FeatureCollection', features: [] }, wpt: { type: 'FeatureCollection', features: [] } });

  const refreshData = (map: MlMap) => {
    const { docs, selectedId, tool, selectedPoint, showKm } = latest.current;
    const sel = docs.find((d) => d.id === selectedId);
    const editing = sel && sel.visible && tool !== 'none' ? sel : undefined;

    rendered.current.lines = docsToLines(docs, selectedId);
    rendered.current.wpt = docsToWaypoints(docs);
    setData(map, ID.lines, rendered.current.lines);
    setData(map, ID.wpt, rendered.current.wpt);
    setData(map, ID.vert, editing && tool !== 'cut' ? docToVertices(editing) : EMPTY);
    const mid = editing && tool === 'edit' ? docToMidpoints(editing) : EMPTY;
    // Au doigt, seules les poignées du point sélectionné se glissent : on ne montre qu'elles.
    const usable = matches(TOUCH_PRIMARY)
      ? mid.features.filter((f) => touchesPoint(f.properties as VertexProps, selectedPoint))
      : mid.features;
    setData(map, ID.mid, { ...mid, features: usable });
    setData(map, ID.km, showKm ? docsToKilometers(docs, selectedId) : EMPTY);
    const sp = editing && selectedPoint ? getPoint(editing, selectedPoint) : undefined;
    setData(map, ID.selVert, sp ? pointFeature([sp.lon, sp.lat]) : EMPTY);
  };

  const refreshCut = (map: MlMap) => {
    const { cut } = latest.current;
    const features = <G extends LineString | Point>(geometries: G[]): FeatureCollection<G> => ({
      type: 'FeatureCollection',
      features: geometries.map((geometry) => ({ type: 'Feature', properties: {}, geometry })),
    });
    setData(map, ID.cut, features((cut?.lines ?? []).map((coordinates) => ({ type: 'LineString', coordinates }))));
    setData(map, ID.cutEnds, features((cut?.ends ?? []).map((coordinates) => ({ type: 'Point', coordinates }))));
  };

  const refreshHover = (map: MlMap) => {
    const h = latest.current.hover;
    setData(map, ID.hover, h ? pointFeature([h.lon, h.lat]) : EMPTY);
  };

  // Création de la carte et des interactions (une seule fois)
  useEffect(() => {
    const map = new MlMap({
      container: containerRef.current!,
      style: basemap.style,
      ...loadView(),
      attributionControl: { compact: true },
      // Un doigt bouge toujours un peu pendant un appui.
      clickTolerance: matches(TOUCH_PRIMARY) ? 8 : 3,
    });
    basemapIdRef.current = basemap.id;
    mapRef.current = map;
    const canvas = map.getCanvas();
    // Accès pour les tests de bout en bout (mode développement uniquement).
    if (import.meta.env.DEV) (window as unknown as { __mygpxMap?: MlMap }).__mygpxMap = map;

    map.addControl(new NavigationControl(), 'top-left');
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('style.load', () => {
      addOverlay(map);
      refreshData(map);
      refreshHover(map);
      refreshCut(map);
      latest.current.onBasemapMissing(blankRef.current);
    });
    // Style du fond inaccessible (hors ligne) : sans style, MapLibre n'afficherait rien,
    // pas même les traces. On passe à un fond uni, et on réessaie au retour du réseau.
    map.on('error', (e) => {
      const { style } = latest.current.basemap;
      const url = (e.error as Error & { url?: string }).url;
      if (typeof style === 'string' && url === style && !blankRef.current && !map.getSource(ID.lines)) {
        blankRef.current = true;
        map.setStyle(BLANK_STYLE, { diff: false });
      } else console.error(e.error);
    });
    const onOnline = () => {
      if (!blankRef.current) return;
      blankRef.current = false;
      map.setStyle(latest.current.basemap.style, { diff: false });
    };
    window.addEventListener('online', onOnline);

    // Dernier moyen de pointage utilisé. Après un appui, le navigateur émet aussi des
    // événements souris de compatibilité, qu'il faut distinguer d'une vraie souris.
    let touching = false;
    let pointerId = 0;
    const onPointer = (ev: PointerEvent) => {
      touching = ev.pointerType === 'touch';
      if (ev.type === 'pointerdown') pointerId = ev.pointerId;
    };
    const container = containerRef.current!;
    container.addEventListener('pointerdown', onPointer, { capture: true });
    container.addEventListener('pointermove', onPointer, { capture: true });
    map.on('zoomend', () => latest.current.onZoom(map.getZoom()));
    map.on('moveend', () => {
      const c = map.getCenter();
      saveView({ center: [c.lng, c.lat], zoom: map.getZoom() });
    });
    // La carte doit suivre la taille de son conteneur (ex. volet du profil replié).
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(containerRef.current!);
    // Icônes des bornes km, créées quand une couche en réclame une (aussi après un changement de fond).
    // MapLibre attend cette fonction avant d'afficher, contrairement à l'événement styleimagemissing.
    map.setMissingStyleImageResolver((id) => {
      const m = /^mygpx-km-([\d.]+)$/.exec(id);
      if (m && !map.hasImage(id)) map.addImage(id, drawKmBadge(m[1]), { pixelRatio: 2 });
    });

    /**
     * Élément sous le curseur (avec une petite tolérance). Parmi les points (sommets,
     * poignées, points de passage), le plus proche l'emporte : quand les sommets sont
     * serrés, une poignée d'insertion reste ainsi attrapable. Sinon, une ligne.
     * `accept` limite la recherche à certains points.
     */
    const hit = (
      p: { x: number; y: number },
      accept: (f: MapGeoJSONFeature) => boolean = () => true,
    ): MapGeoJSONFeature | undefined => {
      const radius = touching ? TOUCH_HIT_RADIUS : HIT_RADIUS;
      const pointLayers: string[] = [ID.wpt, ID.vert, ID.mid];
      const layers = [...pointLayers, ID.lines].filter((id) => map.getLayer(id));
      if (!layers.length) return undefined;
      const box: [PointLike, PointLike] = [
        [p.x - radius, p.y - radius],
        [p.x + radius, p.y + radius],
      ];
      const features = map.queryRenderedFeatures(box, { layers });
      let best: MapGeoJSONFeature | undefined;
      let bestDist = Infinity;
      for (const f of features) {
        if (!pointLayers.includes(f.layer.id) || f.geometry.type !== 'Point' || !accept(f)) continue;
        const q = map.project(f.geometry.coordinates as LngLat);
        // Léger avantage aux points de passage, dessinés au-dessus et plus gros.
        const dist = Math.hypot(q.x - p.x, q.y - p.y) - (f.layer.id === ID.wpt ? 3 : 0);
        if (dist < bestDist) {
          bestDist = dist;
          best = f;
        }
      }
      // Là où plusieurs traces se superposent, celle qui est sélectionnée d'abord.
      const lines = features.filter((f) => f.layer.id === ID.lines);
      return best ?? lines.find((f) => f.properties.selected) ?? lines[0];
    };

    const isOwnWaypoint = (f: MapGeoJSONFeature) =>
      f.layer.id === ID.wpt && f.properties.docId === latest.current.selectedId;

    // ----- Popups des points de passage -----

    let popup: Popup | null = null;
    const showPopup = (coords: LngLat, content: HTMLElement) => {
      popup?.remove();
      popup = new Popup({ offset: 12 }).setLngLat(coords).setDOMContent(content).addTo(map);
    };

    const showWaypointInfo = (f: MapGeoJSONFeature) => {
      const { name } = f.properties as WaypointProps;
      const el = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = name || 'Point de passage';
      el.append(title);
      showPopup((f.geometry as Point).coordinates as LngLat, el);
    };

    const showWaypointEditor = (f: MapGeoJSONFeature) => {
      const { index, name } = f.properties as WaypointProps;
      const el = document.createElement('div');
      el.className = 'wpt-editor';
      const input = document.createElement('input');
      input.value = name;
      input.placeholder = 'Nom du point';
      // Empêche MapLibre (zoom clavier) et les raccourcis de l'appli de capter la saisie.
      input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter' || ev.key === 'Escape') {
          if (ev.key === 'Escape') input.value = name;
          popup?.remove();
        }
      });
      let deleted = false;
      const del = document.createElement('button');
      del.textContent = 'Supprimer';
      del.className = 'danger';
      del.addEventListener('click', () => {
        deleted = true;
        popup?.remove();
        latest.current.onEdit({ type: 'delete-waypoint', index });
      });
      el.append(input, del);
      showPopup((f.geometry as Point).coordinates as LngLat, el);
      // Le nom est enregistré à la fermeture de la bulle (Entrée, clic ailleurs, croix).
      popup!.on('close', () => {
        if (!deleted && input.value !== name) {
          latest.current.onEdit({ type: 'rename-waypoint', index, name: input.value });
        }
      });
      input.focus();
      input.select();
    };

    // ----- Clic -----

    map.on('click', (e) => {
      const { tool, onEdit, onSelect } = latest.current;
      const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
      // Au doigt, une poignée voisine ne doit pas empêcher d'atteindre un point.
      // Outil Couper : seules les lignes comptent.
      const f = hit(e.point, (f) => tool !== 'cut' && (!touching || f.layer.id !== ID.mid));
      const layer = f?.layer.id;
      const vertex = f && layer === ID.vert ? (f.properties as { key: string; index: number }) : null;

      switch (tool) {
        case 'draw':
          onEdit({ type: 'append', lngLat });
          return;
        case 'waypoint':
          onEdit({ type: 'add-waypoint', lngLat });
          return;
        case 'cut':
          // N'importe où sur la trace sélectionnée, pas seulement sur un de ses points.
          if (f && layer === ID.lines && f.properties.docId === latest.current.selectedId) {
            onEdit({ type: 'cut-at', lngLat });
            return;
          }
          break;
        case 'edit':
          if (vertex) {
            onEdit({ type: 'select-point', key: vertex.key, index: vertex.index });
            return;
          }
          if (f && isOwnWaypoint(f)) {
            showWaypointEditor(f);
            return;
          }
          break;
      }

      if (f && layer === ID.wpt) showWaypointInfo(f);
      else if (f && layer === ID.lines) onSelect(f.properties.docId as string);
      else if (tool === 'edit') onEdit({ type: 'clear-selection' });
    });

    // Clic droit : termine le tracé (outil Tracer) ou supprime un sommet (outil Modifier).
    // Un appui long produit le même événement : ignoré, trop facile à déclencher sans le
    // vouloir (au doigt, ces actions ont leurs boutons).
    map.on('contextmenu', (e) => {
      if (touching) return;
      if (latest.current.tool === 'draw') {
        e.preventDefault();
        latest.current.onEdit({ type: 'finish-draw' });
        return;
      }
      if (latest.current.tool !== 'edit') return;
      const f = hit(e.point);
      if (f?.layer.id !== ID.vert) return;
      e.preventDefault();
      const { key, index } = f.properties as { key: string; index: number };
      latest.current.onEdit({ type: 'delete', key, index });
    });

    /** Le point sélectionné lui-même, ou une poignée qui le touche. */
    const nearSelection = (f: MapGeoJSONFeature) => {
      const sel = latest.current.selectedPoint;
      const p = f.properties as VertexProps;
      return f.layer.id === ID.vert ? p.key === sel?.key && p.index === sel.index : touchesPoint(p, sel);
    };

    // ----- Glisser (sommets, poignées d'insertion, points de passage) -----

    let drag: DragState | null = null;

    const previewDrag = (d: DragState) => {
      const ll = d.lngLat!;
      if (d.kind === 'wpt') {
        const { selectedId } = latest.current;
        setData(map, ID.wpt, {
          ...rendered.current.wpt,
          features: rendered.current.wpt.features.map((f) =>
            f.properties.docId === selectedId && f.properties.index === d.index
              ? { ...f, geometry: { type: 'Point', coordinates: ll } }
              : f,
          ),
        });
        return;
      }
      setData(map, ID.lines, {
        ...rendered.current.lines,
        features: rendered.current.lines.features.map((f) => {
          if (f.properties.key !== d.key) return f;
          const coords = f.geometry.coordinates.slice();
          // La portion [from … to] passe par le curseur (étapes recalculées au relâchement).
          const keepBefore = d.kind === 'vertex' && d.from === d.index ? d.index : d.from + 1;
          const keepAfter = d.kind === 'vertex' && d.to === d.index ? d.index + 1 : d.to;
          coords.splice(keepBefore, keepAfter - keepBefore, ll);
          return { ...f, geometry: { type: 'LineString', coordinates: coords } };
        }),
      });
      setData(map, ID.selVert, pointFeature(ll));
    };

    // Le glisser est suivi par des événements pointer sur le document : MapLibre 6 étant
    // basé sur les pointer events, bloquer le pointerdown (pour figer la carte) supprime
    // aussi les événements souris de compatibilité (mousemove/mouseup) qui suivraient.
    const onDragMove = (ev: PointerEvent) => {
      const d = drag;
      if (!d || ev.pointerId !== d.pointerId) return;
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left;
      const y = ev.clientY - r.top;
      if (!d.moved && Math.hypot(x - d.startX, y - d.startY) < (touching ? 8 : 3)) return;
      d.moved = true;
      const ll = map.unproject([x + d.offsetX, y + d.offsetY]);
      d.lngLat = [ll.lng, ll.lat];
      previewDrag(d);
    };

    const stopDrag = () => {
      drag = null;
      document.removeEventListener('pointermove', onDragMove);
      document.removeEventListener('pointerup', endDrag);
      document.removeEventListener('pointercancel', cancelDrag);
      canvas.style.cursor = '';
    };

    /** Geste interrompu (second doigt, geste du système) : rien n'est modifié. */
    const cancelDrag = () => {
      if (!drag) return;
      stopDrag();
      refreshData(map);
    };

    const endDrag = (ev: PointerEvent) => {
      const d = drag;
      if (d && ev.pointerId !== d.pointerId) return;
      stopDrag();
      if (!d?.moved || !d.lngLat) return;
      const { onEdit } = latest.current;
      if (d.kind === 'vertex') onEdit({ type: 'move', key: d.key, index: d.index, lngLat: d.lngLat });
      else if (d.kind === 'mid') onEdit({ type: 'insert', key: d.key, index: d.index, lngLat: d.lngLat });
      else onEdit({ type: 'move-waypoint', index: d.index, lngLat: d.lngLat });
    };

    /** Commence à glisser l'élément sous le curseur, s'il y en a un. */
    const startDrag = (e: MapMouseEvent | MapTouchEvent, accept?: (f: MapGeoJSONFeature) => boolean) => {
      const f = hit(e.point, accept);
      if (!f) return;
      let kind: DragState['kind'];
      if (f.layer.id === ID.vert) kind = 'vertex';
      else if (f.layer.id === ID.mid) kind = 'mid';
      else if (isOwnWaypoint(f)) kind = 'wpt';
      else return;
      e.preventDefault(); // empêche le déplacement de la carte pendant ce geste
      const p = f.properties as { key?: string; index: number; from?: number; to?: number };
      const at = map.project((f.geometry as Point).coordinates as LngLat);
      drag = {
        kind,
        key: p.key ?? '',
        index: p.index,
        from: p.from ?? p.index,
        to: p.to ?? p.index,
        startX: e.point.x,
        startY: e.point.y,
        offsetX: at.x - e.point.x,
        offsetY: at.y - e.point.y,
        pointerId,
        moved: false,
        lngLat: null,
      };
      canvas.style.cursor = 'grabbing';
      // Sur le document : le geste est suivi même hors de la carte.
      document.addEventListener('pointermove', onDragMove);
      document.addEventListener('pointerup', endDrag);
      document.addEventListener('pointercancel', cancelDrag);
    };

    map.on('mousedown', (e) => {
      if (touching || e.originalEvent.button !== 0 || latest.current.tool !== 'edit') return;
      startDrag(e);
    });

    // Au doigt, seuls le point sélectionné et ses deux poignées se glissent (ainsi que les
    // points de passage). Sinon, vouloir déplacer la carte modifierait une trace dense.
    map.on('touchstart', (e) => {
      if (latest.current.tool !== 'edit') return;
      if (e.points.length > 1) {
        cancelDrag();
        return;
      }
      startDrag(e, (f) => isOwnWaypoint(f) || (f.layer.id !== ID.wpt && nearSelection(f)));
    });

    // ----- Survol : ligne de guidage, curseur -----

    map.on('mousemove', (e) => {
      if (drag || touching) return;

      const { tool, drawAnchor } = latest.current;
      setData(
        map,
        ID.rubber,
        tool === 'draw' && drawAnchor
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: [drawAnchor, [e.lngLat.lng, e.lngLat.lat]] },
                },
              ],
            }
          : EMPTY,
      );

      const f = hit(e.point);
      const layer = f?.layer.id;
      let cursor = '';
      if (tool === 'draw' || tool === 'waypoint') cursor = 'crosshair';
      else if (tool === 'edit' && f && (layer === ID.vert || layer === ID.mid || isOwnWaypoint(f))) cursor = 'move';
      else if (layer === ID.lines || layer === ID.wpt) cursor = 'pointer';
      canvas.style.cursor = cursor;
    });

    map.on('mouseout', () => setData(map, ID.rubber, EMPTY));

    return () => {
      stopDrag();
      window.removeEventListener('online', onOnline);
      container.removeEventListener('pointerdown', onPointer, { capture: true });
      container.removeEventListener('pointermove', onPointer, { capture: true });
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Changement de fond de carte : diff:false force un rechargement complet,
  // donc un 'style.load' qui ré-ajoute nos couches.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || basemapIdRef.current === basemap.id) return;
    basemapIdRef.current = basemap.id;
    blankRef.current = false;
    map.setStyle(basemap.style, { diff: false });
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getSource(ID.lines)) refreshData(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, selectedId, tool, selectedPoint, props.showKm, props.renderVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getSource(ID.hover)) refreshHover(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getSource(ID.cut)) refreshCut(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.cut]);

  // Hors du mode Tracer, ou si le point d'ancrage change, la ligne de guidage est effacée.
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getSource(ID.rubber)) setData(map, ID.rubber, EMPTY);
  }, [tool, drawAnchor]);

  // Le double-clic ne doit pas zoomer pendant l'édition.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tool === 'none') map.doubleClickZoom.enable();
    else map.doubleClickZoom.disable();
  }, [tool]);

  useEffect(() => {
    if (!fitRequest || !mapRef.current) return;
    const [w, s, e, n] = fitRequest.bounds;
    mapRef.current.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: 60, maxZoom: 15, duration: 800 },
    );
  }, [fitRequest]);

  return <div ref={containerRef} className="map" />;
}

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { MapView, VERTEX_MIN_ZOOM, type FitRequest, type MapEdit, type Tool } from './components/MapView';
import { Sidebar } from './components/Sidebar';
import { BasemapSwitcher } from './components/BasemapSwitcher';
import { ElevationProfile } from './components/ElevationProfile';
import { EditToolbar } from './components/EditToolbar';
import { SimplifyPanel } from './components/SimplifyPanel';
import { RoutingPanel } from './components/RoutingPanel';
import { dropAnchorDuplicate, fetchRoute, getRoutingProfile, RoutingError } from './lib/routing';
import { getBasemap } from './lib/basemaps';
import { pickGpxFiles, readFileList, saveGpxFile, type LoadedFile } from './lib/fileio';
import { parseGpx } from './lib/gpx/parse';
import { serializeGpx } from './lib/gpx/serialize';
import { computeBounds, computeProfile, computeStats, getLines, type ProfilePoint } from './lib/gpx/stats';
import {
  addWaypoint,
  appendPoint,
  appendPoints,
  canMergeTracks,
  countTrackPoints,
  createDocument,
  defaultLineRef,
  deletePoint,
  deleteWaypoint,
  getLine,
  getPoint,
  insertPoint,
  keyToRef,
  mergeTracks,
  movePoint,
  moveWaypoint,
  refToKey,
  renameDocument,
  renameWaypoint,
  reverseDocument,
  simplifyDocument,
  splitLine,
  type LineRef,
  type LngLat,
  type PointRef,
} from './lib/gpx/edit';
import type { GpxDocument } from './lib/gpx/types';
import { useHistory } from './lib/useHistory';

const PALETTE = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];
const BASEMAP_KEY = 'mygpx.basemap';
const ROUTING_KEY = 'mygpx.routing';
const DEFAULT_TOLERANCE = 5; // m

/** Couleur et visibilité ne font pas partie de l'historique : on les conserve à l'annulation. */
function carryUiState(restored: GpxDocument[], current: GpxDocument[]): GpxDocument[] {
  const byId = new Map(current.map((d) => [d.id, d]));
  return restored.map((d) => {
    const c = byId.get(d.id);
    return c && (c.color !== d.color || c.visible !== d.visible) ? { ...d, color: c.color, visible: c.visible } : d;
  });
}

const HINTS: Record<Exclude<Tool, 'none'>, string> = {
  edit: 'Glisser : déplacer un point · glisser une poignée : insérer · clic droit / Suppr : supprimer',
  draw: 'Cliquez pour ajouter des points · Échap pour terminer',
  cut: 'Cliquez sur un point pour couper la trace en deux',
  waypoint: 'Cliquez pour placer un point de passage',
};

function safeFileName(name: string): string {
  const base = name.replace(/\.gpx$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim();
  return `${base || 'trace'}.gpx`;
}

export default function App() {
  const history = useHistory<GpxDocument[]>([], { carry: carryUiState });
  const { commit, replace, undo, redo } = history;
  const docs = history.present;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [basemapId, setBasemapId] = useState(() => localStorage.getItem(BASEMAP_KEY));
  const [hover, setHover] = useState<ProfilePoint | null>(null);
  const [fitRequest, setFitRequest] = useState<FitRequest | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [toolState, setTool] = useState<Tool>('none');
  const [pointState, setSelectedPoint] = useState<PointRef | null>(null);
  const [tolerance, setTolerance] = useState<number | null>(null);
  const [zoom, setZoom] = useState(5);
  const [routingId, setRoutingId] = useState(() => getRoutingProfile(localStorage.getItem(ROUTING_KEY)).id);
  const [routingBusy, setRoutingBusy] = useState(false);
  const routingAbort = useRef<AbortController | null>(null);
  // Documents à jour, lus à la fin d'un calcul d'itinéraire (asynchrone).
  const docsRef = useRef(docs);
  docsRef.current = docs;

  const basemap = getBasemap(basemapId);
  const selected = docs.find((d) => d.id === selectedId) ?? null;
  const tool: Tool = selected ? toolState : 'none';
  // Un point sélectionné peut disparaître (annulation, suppression…) : on le revalide.
  const selectedPoint = selected && pointState && getPoint(selected, pointState) ? pointState : null;

  // Aperçu de la simplification, affiché à la place du document tant que le panneau est ouvert.
  const preview = useMemo(
    () => (selected && tolerance !== null ? simplifyDocument(selected, tolerance) : null),
    [selected, tolerance],
  );
  const shown = preview ?? selected;
  const displayDocs = useMemo(
    () => (preview ? docs.map((d) => (d.id === preview.id ? preview : d)) : docs),
    [docs, preview],
  );

  const stats = useMemo(() => (shown ? computeStats(shown) : null), [shown]);
  const profile = useMemo(() => (shown ? computeProfile(getLines(shown)) : []), [shown]);

  /** Polyligne prolongée par l'outil Tracer, et point auquel le prochain clic sera relié. */
  const drawTarget = useMemo((): { ref: LineRef | null; atStart: boolean; anchor: LngLat | null } => {
    if (!selected) return { ref: null, atStart: false, anchor: null };
    const ref = selectedPoint ? keyToRef(selectedPoint.key) : defaultLineRef(selected);
    const line = ref ? getLine(selected, ref) : undefined;
    if (!ref || !line?.length) return { ref: null, atStart: false, anchor: null };
    // Premier point sélectionné : on prolonge par le début.
    const atStart = selectedPoint?.index === 0 && line.length > 1;
    const p = atStart ? line[0] : line[line.length - 1];
    return { ref, atStart, anchor: [p.lon, p.lat] };
  }, [selected, selectedPoint]);

  // Changement de document : on repart sans point sélectionné ni simplification en cours.
  useEffect(() => {
    setSelectedPoint(null);
    setTolerance(null);
  }, [selectedId]);

  // Changer d'outil ou de document annule un calcul d'itinéraire en cours.
  useEffect(() => () => routingAbort.current?.abort(), [tool, selectedId]);

  // ---------- Modifications ----------

  const commitDoc = useCallback(
    (next: GpxDocument) => commit((prev) => prev.map((d) => (d.id === next.id ? next : d))),
    [commit],
  );

  const updateSelected = useCallback(
    (fn: (d: GpxDocument) => GpxDocument) => {
      if (!selectedId) return;
      commit((prev) => prev.map((d) => (d.id === selectedId ? fn(d) : d)));
    },
    [commit, selectedId],
  );

  const handleEdit = (edit: MapEdit) => {
    if (!selected) return;
    const ref = 'key' in edit ? keyToRef(edit.key) : null;
    switch (edit.type) {
      case 'select-point':
        setSelectedPoint({ key: edit.key, index: edit.index });
        break;
      case 'clear-selection':
        setSelectedPoint(null);
        break;
      case 'move':
        if (ref) updateSelected((d) => movePoint(d, ref, edit.index, edit.lngLat));
        break;
      case 'insert':
        if (ref) {
          updateSelected((d) => insertPoint(d, ref, edit.index, edit.lngLat));
          setSelectedPoint({ key: edit.key, index: edit.index });
        }
        break;
      case 'delete':
        if (ref) {
          updateSelected((d) => deletePoint(d, ref, edit.index));
          setSelectedPoint(null);
        }
        break;
      case 'split':
        if (ref) {
          updateSelected((d) => splitLine(d, ref, edit.index));
          setSelectedPoint(null);
        }
        break;
      case 'append': {
        if (routingBusy) break; // un clic à la fois pendant un calcul d'itinéraire
        const profile = getRoutingProfile(routingId);
        // Premier point d'une trace, ou ligne droite : pas de calcul d'itinéraire.
        if (!profile.brouter || !drawTarget.anchor) {
          const r = appendPoint(selected, drawTarget.ref, edit.lngLat, drawTarget.atStart);
          commitDoc(r.doc);
          setSelectedPoint({ key: refToKey(r.ref), index: r.index });
        } else {
          void appendRoute(edit.lngLat, profile.brouter);
        }
        break;
      }
      case 'add-waypoint':
        updateSelected((d) => addWaypoint(d, edit.lngLat, `Point ${d.waypoints.length + 1}`));
        break;
      case 'move-waypoint':
        updateSelected((d) => moveWaypoint(d, edit.index, edit.lngLat));
        break;
      case 'rename-waypoint':
        updateSelected((d) => renameWaypoint(d, edit.index, edit.name));
        break;
      case 'delete-waypoint':
        updateSelected((d) => deleteWaypoint(d, edit.index));
        break;
    }
  };

  /** Calcule l'itinéraire depuis le point d'ancrage jusqu'au clic, puis l'ajoute en une étape. */
  const appendRoute = async (target: LngLat, brouterProfile: string) => {
    const { ref, atStart, anchor } = drawTarget;
    if (!selected || !anchor) return;
    const docId = selected.id;
    const controller = new AbortController();
    routingAbort.current = controller;
    setRoutingBusy(true);
    try {
      const route = await fetchRoute(atStart ? target : anchor, atStart ? anchor : target, brouterProfile, controller.signal);
      const doc = docsRef.current.find((d) => d.id === docId);
      if (!doc || controller.signal.aborted) return;
      const r = appendPoints(doc, ref, dropAnchorDuplicate(route, anchor, atStart), atStart);
      commitDoc(r.doc);
      setSelectedPoint({ key: refToKey(r.ref), index: r.index });
      setErrors([]);
    } catch (e) {
      if (controller.signal.aborted) return;
      setErrors([e instanceof RoutingError ? e.message : `Itinéraire impossible : ${String(e)}`]);
    } finally {
      if (routingAbort.current === controller) routingAbort.current = null;
      setRoutingBusy(false);
    }
  };

  const handleRoutingChange = (id: string) => {
    setRoutingId(id);
    localStorage.setItem(ROUTING_KEY, id);
  };

  const deleteSelectedPoint = useCallback(() => {
    const ref = selectedPoint && keyToRef(selectedPoint.key);
    if (!ref || !selectedPoint) return;
    const index = selectedPoint.index;
    updateSelected((d) => deletePoint(d, ref, index));
    setSelectedPoint(null);
  }, [selectedPoint, updateSelected]);

  const handleTool = (t: Tool) => {
    setTool(t);
    setTolerance(null);
  };

  const handleUndo = useCallback(() => {
    undo();
    setTolerance(null);
  }, [undo]);

  const handleRedo = useCallback(() => {
    redo();
    setTolerance(null);
  }, [redo]);

  const handleReverse = () => {
    updateSelected(reverseDocument);
    setSelectedPoint(null);
  };

  const handleMerge = () => {
    updateSelected(mergeTracks);
    setSelectedPoint(null);
  };

  const handleApplySimplify = () => {
    if (preview) commitDoc(preview);
    setTolerance(null);
    setSelectedPoint(null);
  };

  // ---------- Fichiers ----------

  const fitTo = useCallback((target: GpxDocument[]) => {
    const bounds = computeBounds(target);
    if (bounds) setFitRequest({ bounds, key: Date.now() });
  }, []);

  const importFiles = (files: LoadedFile[]) => {
    const parsed: GpxDocument[] = [];
    const errs: string[] = [];
    files.forEach((f, i) => {
      try {
        const doc = parseGpx(f.text, f.name);
        doc.color = PALETTE[(docs.length + i) % PALETTE.length];
        parsed.push(doc);
      } catch (e) {
        errs.push(e instanceof Error ? e.message : `${f.name} : erreur inconnue`);
      }
    });
    setErrors(errs);
    if (parsed.length === 0) return;
    commit((prev) => [...prev, ...parsed]);
    setSelectedId(parsed[parsed.length - 1].id);
    fitTo(parsed);
  };

  const handleNew = () => {
    const doc = createDocument('Nouvelle trace');
    doc.color = PALETTE[docs.length % PALETTE.length];
    commit((prev) => [...prev, doc]);
    setSelectedId(doc.id);
    setTool('draw');
  };

  const handleOpen = async () => {
    try {
      importFiles(await pickGpxFiles());
    } catch (e) {
      setErrors([`Ouverture impossible : ${e instanceof Error ? e.message : String(e)}`]);
    }
  };

  const handleExport = async () => {
    if (!selected) return;
    try {
      await saveGpxFile(safeFileName(selected.metadata.name ?? selected.fileName), serializeGpx(selected));
    } catch (e) {
      setErrors([`Export impossible : ${e instanceof Error ? e.message : String(e)}`]);
    }
  };

  const handleBasemap = (id: string) => {
    setBasemapId(id);
    localStorage.setItem(BASEMAP_KEY, id);
  };

  const handleUiUpdate = (id: string, patch: Partial<GpxDocument>) =>
    replace((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  const handleRename = (id: string, name: string) =>
    commit((prev) => prev.map((d) => (d.id === id ? renameDocument(d, name) : d)));

  const handleRemove = (id: string) => {
    commit((prev) => prev.filter((d) => d.id !== id));
    if (id === selectedId) {
      setSelectedId(null);
      setHover(null);
    }
  };

  const handleDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    importFiles(await readFileList(e.dataTransfer.files));
  };

  // ---------- Clavier ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod || e.altKey || !selected) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPoint) {
        e.preventDefault();
        deleteSelectedPoint();
      } else if (e.key === 'Escape') {
        if (tolerance !== null) setTolerance(null);
        else if (tool === 'draw') setTool('edit');
        else if (selectedPoint) setSelectedPoint(null);
        else setTool('none');
      } else {
        const shortcuts: Record<string, Tool> = { m: 'edit', t: 'draw', c: 'cut', p: 'waypoint' };
        if (shortcuts[key]) handleTool(shortcuts[key]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Avertit avant de quitter la page si des modifications ont été faites.
  useEffect(() => {
    if (!history.canUndo) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [history.canUndo]);

  // ---------- Rendu ----------

  let hint: string | null = tool !== 'none' ? HINTS[tool] : null;
  if (tool === 'draw' && getRoutingProfile(routingId).brouter && drawTarget.anchor) {
    hint = 'Cliquez : le tracé suit les routes et sentiers · Échap pour terminer';
  }
  if (routingBusy) hint = "Calcul de l'itinéraire…";
  if ((tool === 'edit' || tool === 'cut') && zoom < VERTEX_MIN_ZOOM) hint = 'Zoomez pour afficher les points de la trace';

  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <Sidebar
        docs={docs}
        selectedId={selectedId}
        selectedStats={stats}
        onNew={handleNew}
        onOpen={handleOpen}
        onExport={handleExport}
        onSelect={setSelectedId}
        onZoom={(id) => fitTo(docs.filter((d) => d.id === id))}
        onUpdate={handleUiUpdate}
        onRemove={handleRemove}
        onRename={handleRename}
      />

      <main className="main">
        <div className="map-wrap">
          <MapView
            docs={displayDocs}
            selectedId={selectedId}
            basemap={basemap}
            hover={hover}
            fitRequest={fitRequest}
            tool={tool}
            selectedPoint={selectedPoint}
            drawAnchor={tool === 'draw' ? drawTarget.anchor : null}
            onSelect={setSelectedId}
            onEdit={handleEdit}
            onZoom={setZoom}
          />

          {selected && (
            <div className="top-center">
              <EditToolbar
                tool={tool}
                onTool={handleTool}
                canUndo={history.canUndo}
                canRedo={history.canRedo}
                canMerge={canMergeTracks(selected)}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onReverse={handleReverse}
                onSimplify={() => {
                  setTool('none');
                  setTolerance((t) => (t === null ? DEFAULT_TOLERANCE : null));
                }}
                onMerge={handleMerge}
              />
              {tool === 'draw' && (
                <RoutingPanel value={routingId} busy={routingBusy} onChange={handleRoutingChange} />
              )}
              {preview && tolerance !== null && (
                <SimplifyPanel
                  tolerance={tolerance}
                  before={countTrackPoints(selected)}
                  after={countTrackPoints(preview)}
                  onChange={setTolerance}
                  onApply={handleApplySimplify}
                  onCancel={() => setTolerance(null)}
                />
              )}
              {errors.length > 0 && <ErrorToast errors={errors} onClose={() => setErrors([])} />}
            </div>
          )}
          {!selected && errors.length > 0 && (
            <div className="top-center">
              <ErrorToast errors={errors} onClose={() => setErrors([])} />
            </div>
          )}

          <BasemapSwitcher value={basemap} onChange={handleBasemap} />
          {hint && <div className="map-hint">{hint}</div>}
          {dragging && <div className="drop-overlay">Déposez vos fichiers GPX</div>}
        </div>
        {shown && (
          <ElevationProfile
            key={shown.id}
            profile={profile}
            color={shown.color}
            onHover={setHover}
          />
        )}
      </main>
    </div>
  );
}

function ErrorToast({ errors, onClose }: { errors: string[]; onClose: () => void }) {
  return (
    <div className="toast" role="alert">
      <div>
        {errors.map((err) => (
          <div key={err}>{err}</div>
        ))}
      </div>
      <button className="icon-btn" onClick={onClose} title="Fermer">
        ✕
      </button>
    </div>
  );
}

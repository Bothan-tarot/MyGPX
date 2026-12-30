import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { MapView, VERTEX_MIN_ZOOM, type FitRequest, type MapEdit, type Tool } from './components/MapView';
import { Sidebar } from './components/Sidebar';
import { BasemapSwitcher } from './components/BasemapSwitcher';
import { ElevationProfile } from './components/ElevationProfile';
import { EditToolbar } from './components/EditToolbar';
import { SimplifyPanel } from './components/SimplifyPanel';
import { RoutingPanel } from './components/RoutingPanel';
import { NewTrackDialog } from './components/NewTrackDialog';
import { CutPanel } from './components/CutPanel';
import { paletteColor } from './lib/colors';
import { loadSession, saveSession } from './lib/session';
import { hasSavedView } from './lib/mapView';
import { fetchRoute, getRoutingProfile, routingProfileById, RoutingError } from './lib/routing';
import {
  deleteControlPoint,
  extendLine,
  insertControlPoint,
  isControl,
  isRoutedInsert,
  moveControlPoint,
  type Router,
} from './lib/gpx/control';
import { getBasemap } from './lib/basemaps';
import { onExternalFiles, pickGpxFiles, readDropped, saveGpxFile, writeToTarget, type FileTarget, type LoadedFile } from './lib/fileio';
import { isDirty, type SavedStates } from './lib/saved';
import { extractRange, keepRange, nearestDistance, rangeGeometry, removeRange, splitAt, totalDistance, type CutRange } from './lib/gpx/cut';
import { parseGpx } from './lib/gpx/parse';
import { serializeGpx } from './lib/gpx/serialize';
import { computeBounds, computeProfile, computeStats, getLines, type ProfilePoint } from './lib/gpx/stats';
import {
  addWaypoint,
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
  setLine,
  keyToRef,
  mergeTracks,
  movePoint,
  moveWaypoint,
  refToKey,
  renameDocument,
  renameWaypoint,
  reverseDocument,
  simplifyDocument,
  type LineRef,
  type LngLat,
  type PointRef,
} from './lib/gpx/edit';
import type { GpxDocument, GpxPoint } from './lib/gpx/types';
import { useHistory } from './lib/useHistory';
import { matches, NARROW, TOUCH_AVAILABLE, TOUCH_PRIMARY, useMedia } from './lib/useMedia';

const BASEMAP_KEY = 'mygpx.basemap';
const ROUTING_KEY = 'mygpx.routing';
const KM_KEY = 'mygpx.showKm';
const PROFILE_KEY = 'mygpx.profileOpen';
const SAVE_DELAY = 400; // ms
const NOTICE_DELAY = 3000; // ms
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
  draw: 'Cliquez pour ajouter des points · clic droit ou Échap pour terminer',
  cut: 'Glissez sur le profil pour choisir un intervalle, ou cliquez sur la trace (une ou deux fois)',
  waypoint: 'Cliquez pour placer un point de passage',
};

const TOUCH_HINTS: Record<Exclude<Tool, 'none'>, string> = {
  edit: 'Touchez un point pour le sélectionner',
  draw: 'Touchez la carte pour ajouter des points',
  cut: 'Glissez sur le profil pour choisir un intervalle, ou touchez la trace (une ou deux fois)',
  waypoint: 'Touchez la carte pour placer un point de passage',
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
  const [renderVersion, setRenderVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [profileOpen, setProfileOpen] = useState(() => {
    const saved = localStorage.getItem(PROFILE_KEY);
    return saved === null ? !matches(NARROW) : saved !== '0'; // replié d'office sur petit écran
  });
  /** Volet des traces, sur petit écran seulement (toujours visible sinon) */
  const [menuOpen, setMenuOpen] = useState(false);
  const [basemapMissing, setBasemapMissing] = useState(false);
  const [cutState, setCut] = useState<CutRange | null>(null);
  const [files, setFiles] = useState<SavedStates>({});
  const [notice, setNotice] = useState<string | null>(null);
  const saving = useRef(false);
  const touchPrimary = useMedia(TOUCH_PRIMARY);
  const touchAvailable = useMedia(TOUCH_AVAILABLE);
  // La session n'est sauvegardée qu'une fois relue, pour ne pas écraser l'ancienne par une liste vide.
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [showKm, setShowKm] = useState(() => localStorage.getItem(KM_KEY) !== '0');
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

  const dirtyIds = useMemo(() => new Set(docs.filter((d) => isDirty(d, files[d.id])).map((d) => d.id)), [docs, files]);

  // La sélection de coupe ne vaut que pour la géométrie sur laquelle elle a été faite.
  const cut = tool === 'cut' ? cutState : null;
  useEffect(() => setCut(null), [selected?.tracks, selected?.routes, tool]);
  const cutGeometry = useMemo(() => (selected && cut ? rangeGeometry(selected, cut) : null), [selected, cut]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DELAY);
    return () => clearTimeout(timer);
  }, [notice]);

  // Changement de document : on repart sans point sélectionné ni simplification en cours.
  useEffect(() => {
    setSelectedPoint(null);
    setTolerance(null);
  }, [selectedId]);

  // Changer d'outil ou de document annule un calcul d'itinéraire en cours.
  useEffect(() => () => routingAbort.current?.abort(), [tool, selectedId]);

  // Annuler ou rétablir peut remplacer la trace sélectionnée (coupe en deux) : on suit
  // celle qui vient d'apparaître.
  const previousDocs = useRef(docs);
  useEffect(() => {
    const before = new Set(previousDocs.current.map((d) => d.id));
    previousDocs.current = docs;
    if (selectedId && !docs.some((d) => d.id === selectedId)) {
      setSelectedId(docs.find((d) => !before.has(d.id))?.id ?? null);
    }
  }, [docs, selectedId]);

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

  /**
   * Exécute un calcul d'itinéraire (une ou plusieurs requêtes), puis applique son
   * résultat s'il n'a pas été annulé entre-temps. Une seule opération à la fois.
   */
  const runRouting = async (task: (router: Router) => Promise<(() => void) | void>) => {
    const controller = new AbortController();
    routingAbort.current = controller;
    setRoutingBusy(true);
    const router: Router = async (from, to, profileId) => {
      const profile = routingProfileById(profileId);
      return profile?.brouter ? fetchRoute(from, to, profile, controller.signal) : null;
    };
    try {
      const apply = await task(router);
      if (controller.signal.aborted) return;
      apply?.();
      setErrors([]);
    } catch (e) {
      if (controller.signal.aborted) return;
      setErrors([e instanceof RoutingError ? e.message : `Itinéraire impossible : ${String(e)}`]);
      setRenderVersion((v) => v + 1); // efface l'aperçu du glisser resté sur la carte
    } finally {
      if (routingAbort.current === controller) routingAbort.current = null;
      setRoutingBusy(false);
    }
  };

  /** Remplace une polyligne du document sélectionné par le résultat d'un recalcul. */
  const rerouteLine = (ref: LineRef, compute: (line: GpxPoint[], router: Router) => Promise<GpxPoint[]>) => {
    const docId = selectedId;
    const line = selected && getLine(selected, ref);
    if (!docId || !line) return;
    setSelectedPoint(null);
    void runRouting(async (router) => {
      const next = await compute(line, router);
      return () => {
        const doc = docsRef.current.find((d) => d.id === docId);
        if (doc) commitDoc(setLine(doc, ref, next));
      };
    });
  };

  /** Ajoute une étape au tracé (calculée selon le profil choisi, ou en ligne droite). */
  const appendStep = (target: LngLat) => {
    if (!selected) return;
    const { ref, atStart, anchor } = drawTarget;
    const profile = getRoutingProfile(routingId);
    const select = (r: LineRef, line: GpxPoint[]) =>
      setSelectedPoint({ key: refToKey(r), index: atStart ? 0 : line.length - 1 });

    // Premier point d'une trace : posé tel quel, comme point de contrôle.
    if (!anchor || !ref) {
      const r = appendPoints(selected, ref, [{ lon: target[0], lat: target[1], ctrl: profile.id }], atStart);
      commitDoc(r.doc);
      setSelectedPoint({ key: refToKey(r.ref), index: r.index });
      return;
    }
    const line = getLine(selected, ref) ?? [];
    if (!profile.brouter) {
      const next = extendLine(line, null, target, profile.id, atStart);
      commitDoc(setLine(selected, ref, next));
      select(ref, next);
      return;
    }
    const docId = selected.id;
    void runRouting(async () => {
      const controller = routingAbort.current!;
      const leg = await fetchRoute(atStart ? target : anchor, atStart ? anchor : target, profile, controller.signal);
      return () => {
        const doc = docsRef.current.find((d) => d.id === docId);
        const current = doc && getLine(doc, ref);
        if (!doc || !current) return;
        const next = extendLine(current, leg, target, profile.id, atStart);
        commitDoc(setLine(doc, ref, next));
        select(ref, next);
      };
    });
  };

  /** Supprime un point ; un point de contrôle entraîne le recalcul de l'étape qui le remplace. */
  const removePoint = (ref: LineRef, index: number) => {
    const line = selected && getLine(selected, ref);
    if (!line) return;
    if (isControl(line[index])) rerouteLine(ref, (l, router) => deleteControlPoint(l, index, router));
    else {
      updateSelected((d) => deletePoint(d, ref, index));
      setSelectedPoint(null);
    }
  };

  const handleEdit = (edit: MapEdit) => {
    if (!selected) return;
    // Pendant un calcul d'itinéraire, seules la sélection et la fin du tracé restent possibles.
    if (routingBusy && !['select-point', 'clear-selection', 'finish-draw'].includes(edit.type)) return;
    const ref = 'key' in edit ? keyToRef(edit.key) : null;
    const line = ref ? getLine(selected, ref) : undefined;
    switch (edit.type) {
      case 'select-point':
        setSelectedPoint({ key: edit.key, index: edit.index });
        break;
      case 'clear-selection':
        setSelectedPoint(null);
        break;
      case 'finish-draw':
        setTool('edit');
        break;
      case 'move':
        if (!ref || !line) break;
        if (isControl(line[edit.index])) {
          rerouteLine(ref, (l, router) => moveControlPoint(l, edit.index, edit.lngLat, router));
        } else updateSelected((d) => movePoint(d, ref, edit.index, edit.lngLat));
        break;
      case 'insert':
        if (!ref || !line) break;
        if (isRoutedInsert(line, edit.index)) {
          rerouteLine(ref, (l, router) => insertControlPoint(l, edit.index, edit.lngLat, router));
        } else {
          updateSelected((d) => insertPoint(d, ref, edit.index, edit.lngLat));
          setSelectedPoint({ key: edit.key, index: edit.index });
        }
        break;
      case 'delete':
        if (ref) removePoint(ref, edit.index);
        break;
      case 'cut-at': {
        const d = nearestDistance(selected, edit.lngLat);
        if (d === null) break;
        // 1er clic : une position. 2e : un intervalle. Ensuite, la borne la plus proche suit.
        setCut((c) => {
          if (!c) return { a: d, b: d };
          const other = Math.abs(d - c.a) < Math.abs(d - c.b) ? c.b : c.a;
          return { a: Math.min(d, other), b: Math.max(d, other) };
        });
        break;
      }
      case 'append':
        appendStep(edit.lngLat);
        break;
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

  const handleRoutingChange = (id: string) => {
    setRoutingId(id);
    localStorage.setItem(ROUTING_KEY, id);
  };

  const handleShowKm = (show: boolean) => {
    setShowKm(show);
    localStorage.setItem(KM_KEY, show ? '1' : '0');
  };

  const handleSelect = (id: string) => {
    setSelectedId(id);
    setMenuOpen(false);
  };

  const deleteSelectedPoint = () => {
    const ref = selectedPoint && keyToRef(selectedPoint.key);
    if (ref && selectedPoint && !routingBusy) removePoint(ref, selectedPoint.index);
  };

  // ---------- Coupe ----------

  const handleSplit = () => {
    const parts = selected && cut && splitAt(selected, cut.a, paletteColor(docs.length));
    if (!parts) return;
    commit((prev) => prev.flatMap((d) => (d.id === selected.id ? parts : [d])));
    setSelectedId(parts[0].id);
    setNotice('Trace coupée en deux : les deux parties sont dans la liste');
  };

  const handleRemoveRange = () => {
    if (!selected || !cut || cut.a === cut.b) return;
    const next = removeRange(selected, cut);
    if (next.tracks.length + next.routes.length > 0) commitDoc(next);
  };

  const handleKeepRange = () => {
    if (selected && cut) commitDoc(keepRange(selected, cut));
  };

  const handleExtractRange = () => {
    if (!selected || !cut) return;
    const doc = extractRange(selected, cut, paletteColor(docs.length));
    commit((prev) => [...prev, doc]);
    setNotice(`Partie copiée dans « ${doc.metadata.name} »`);
  };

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
    const opened: SavedStates = {};
    files.forEach((f, i) => {
      try {
        const doc = parseGpx(f.text, f.name);
        doc.color = paletteColor(docs.length + i);
        opened[doc.id] = { target: f.target, content: doc };
        parsed.push(doc);
      } catch (e) {
        errs.push(e instanceof Error ? e.message : `${f.name} : erreur inconnue`);
      }
    });
    setErrors(errs);
    if (parsed.length === 0) return;
    setMenuOpen(false);
    setFiles((prev) => ({ ...prev, ...opened }));
    commit((prev) => [...prev, ...parsed]);
    setSelectedId(parsed[parsed.length - 1].id);
    fitTo(parsed);
  };

  /** Nom proposé pour une nouvelle trace : « Nouvelle trace », puis « Nouvelle trace 2 », etc. */
  const suggestedName = () => {
    const names = new Set(docs.map((d) => d.metadata.name));
    let name = 'Nouvelle trace';
    for (let n = 2; names.has(name); n++) name = `Nouvelle trace ${n}`;
    return name;
  };

  const handleCreate = (name: string, color: string) => {
    const doc = createDocument(name);
    doc.color = color;
    commit((prev) => [...prev, doc]);
    setSelectedId(doc.id);
    setTool('draw');
    setCreating(false);
  };

  const handleSetAllVisible = (visible: boolean) => replace((prev) => prev.map((d) => ({ ...d, visible })));

  const handleSolo = (id: string) => {
    replace((prev) => prev.map((d) => ({ ...d, visible: d.id === id })));
    setSelectedId(id);
    setMenuOpen(false);
  };

  const handleOpen = async () => {
    try {
      importFiles(await pickGpxFiles());
    } catch (e) {
      setErrors([`Ouverture impossible : ${e instanceof Error ? e.message : String(e)}`]);
    }
  };

  const saveCopy = (doc: GpxDocument) =>
    saveGpxFile(safeFileName(doc.metadata.name ?? doc.fileName), serializeGpx(doc));

  /** `target` absent : téléchargement, le navigateur ne permet pas de réécrire le fichier. */
  const markSaved = (doc: GpxDocument, target: FileTarget | undefined) => {
    setFiles((prev) => ({ ...prev, [doc.id]: { target, content: doc } }));
    setNotice(target ? `Enregistré dans ${target.name}` : 'Fichier GPX téléchargé');
  };

  /** Enregistre dans le fichier de la trace, ou demande où si elle n'en a pas encore. */
  const saveDoc = async (doc: GpxDocument) => {
    if (saving.current) return;
    const target = files[doc.id]?.target;
    saving.current = true;
    try {
      if (target && (await writeToTarget(target, serializeGpx(doc)))) {
        markSaved(doc, target);
        return;
      }
      const saved = await saveCopy(doc);
      if (saved) markSaved(doc, saved.target);
    } catch (e) {
      setErrors([`Enregistrement impossible : ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      saving.current = false;
    }
  };

  const handleSave = () => {
    if (!selected) setNotice('Sélectionnez une trace à enregistrer');
    else if (!dirtyIds.has(selected.id)) setNotice('Aucune modification à enregistrer');
    else void saveDoc(selected);
  };
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;

  const handleExport = async () => {
    if (!selected) return;
    try {
      const saved = await saveCopy(selected);
      // Une trace sans fichier adopte celui qu'on vient de créer ; sinon c'est une simple copie.
      if (saved && !files[selected.id]?.target) markSaved(selected, saved.target);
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
    importFiles(await readDropped(e.dataTransfer));
  };

  // ---------- Clavier ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Avant tout le reste : jamais la boîte « Enregistrer la page » du navigateur.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (creating || e.repeat) return;
        // Un nom en cours de saisie est validé en quittant le champ, puis enregistré.
        if (target?.closest('input')) target.blur();
        setTimeout(() => saveRef.current());
        return;
      }
      if (creating) return; // la fenêtre de création gère son propre clavier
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

      if ((e.key === 'Delete' || e.key === 'Backspace') && cut) {
        e.preventDefault();
        handleRemoveRange();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPoint) {
        e.preventDefault();
        deleteSelectedPoint();
      } else if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else if (tolerance !== null) setTolerance(null);
        else if (cut) setCut(null);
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

  // ---------- Session : traces ouvertes conservées entre deux chargements ----------

  useEffect(() => {
    let cancelled = false;
    void loadSession().then((session) => {
      if (cancelled) return;
      if (session?.docs.length) {
        // Hors historique ; fusion avec ce qui aurait été ouvert pendant le chargement.
        setFiles((prev) => ({ ...session.files, ...prev }));
        replace((prev) => [...session.docs.filter((d) => !prev.some((p) => p.id === d.id)), ...prev]);
        setSelectedId((cur) => cur ?? session.selectedId);
        if (!hasSavedView()) fitTo(session.docs);
      } else if (docsRef.current.length === 0) setMenuOpen(true); // rien à montrer : on propose d'ouvrir un fichier
      setSessionLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [replace, fitTo]);

  // Desktop : fichiers ouverts depuis le système (double-clic, « Ouvrir avec »),
  // reçus une fois la session restaurée pour ne pas être recouverts.
  const importRef = useRef(importFiles);
  importRef.current = importFiles;
  useEffect(() => {
    if (!sessionLoaded) return;
    return onExternalFiles((files) => importRef.current(files));
  }, [sessionLoaded]);

  const pendingSave = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!sessionLoaded) return;
    const save = () => {
      pendingSave.current = null;
      saveSession({ docs, selectedId, files }).catch((e) =>
        setErrors([`Sauvegarde locale impossible : ${e instanceof Error ? e.message : String(e)}`]),
      );
    };
    pendingSave.current = save;
    const timer = setTimeout(save, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [docs, selectedId, files, sessionLoaded]);

  // Page masquée ou fermée : on n'attend pas le délai pour sauvegarder.
  useEffect(() => {
    const flush = () => pendingSave.current?.();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const toggleProfile = () => {
    setProfileOpen((open) => {
      localStorage.setItem(PROFILE_KEY, open ? '0' : '1');
      return !open;
    });
    setHover(null);
  };

  // ---------- Rendu ----------

  let hint: string | null = tool !== 'none' ? (touchPrimary ? TOUCH_HINTS : HINTS)[tool] : null;
  if (touchPrimary && tool === 'edit' && selectedPoint) hint = 'Glissez le point jaune, ou une poignée voisine pour insérer un point';
  if (tool === 'draw' && getRoutingProfile(routingId).brouter && drawTarget.anchor) {
    hint = touchPrimary
      ? 'Touchez la carte : le tracé suit les chemins'
      : 'Cliquez : le tracé suit les chemins · clic droit ou Échap pour terminer';
  }
  if (routingBusy) hint = "Calcul de l'itinéraire…";
  if (tool === 'edit' && zoom < VERTEX_MIN_ZOOM) hint = 'Zoomez pour afficher les points de la trace';

  if (cut) hint = null; // le panneau de coupe prend le relais
  if (notice) hint = notice;
  // Le profil est l'établi de l'outil Couper : toujours déplié avec lui.
  const profileShown = profileOpen || tool === 'cut';
  if (!hint && basemapMissing) hint = 'Fond de carte indisponible (hors ligne ?) : vos traces restent utilisables';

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
        open={menuOpen}
        docs={docs}
        selectedId={selectedId}
        selectedStats={stats}
        onNew={() => {
          setMenuOpen(false);
          setCreating(true);
        }}
        onOpen={handleOpen}
        onExport={handleExport}
        onSave={handleSave}
        dirtyIds={dirtyIds}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSelect={handleSelect}
        onZoom={(id) => {
          setMenuOpen(false);
          fitTo(docs.filter((d) => d.id === id));
        }}
        onUpdate={handleUiUpdate}
        onRemove={handleRemove}
        onSetAllVisible={handleSetAllVisible}
        onSolo={handleSolo}
        onRename={handleRename}
      />

      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}

      <main className="main">
        <div className={selected ? 'map-wrap has-toolbar' : 'map-wrap'}>
          <MapView
            docs={displayDocs}
            selectedId={selectedId}
            basemap={basemap}
            hover={hover}
            cut={cutGeometry}
            fitRequest={fitRequest}
            tool={tool}
            selectedPoint={selectedPoint}
            drawAnchor={tool === 'draw' ? drawTarget.anchor : null}
            onSelect={setSelectedId}
            onEdit={handleEdit}
            onZoom={setZoom}
            onBasemapMissing={setBasemapMissing}
            showKm={showKm}
            renderVersion={renderVersion}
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
              {tool === 'cut' && (
                <CutPanel
                  range={cut}
                  total={totalDistance(selected)}
                  onSplit={handleSplit}
                  onRemove={handleRemoveRange}
                  onKeep={handleKeepRange}
                  onExtract={handleExtractRange}
                  onClear={() => setCut(null)}
                />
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

          <button className="map-toggle menu-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            Traces
          </button>
          <div className="map-controls-right">
            <button
              className={showKm ? 'map-toggle active' : 'map-toggle'}
              aria-pressed={showKm}
              title="Afficher les bornes kilométriques des traces affichées"
              onClick={() => handleShowKm(!showKm)}
            >
              Bornes km
            </button>
            <BasemapSwitcher value={basemap} onChange={handleBasemap} />
          </div>
          <div className="bottom-center">
            {touchAvailable && tool === 'edit' && selectedPoint && (
              <button className="map-action danger" onClick={deleteSelectedPoint} disabled={routingBusy}>
                Supprimer le point
              </button>
            )}
            {touchAvailable && tool === 'draw' && (
              <button className="map-action" onClick={() => setTool('edit')}>
                Terminer le tracé
              </button>
            )}
            {hint && <div className="map-hint">{hint}</div>}
          </div>
          {dragging && <div className="drop-overlay">Déposez vos fichiers GPX</div>}
          {creating && (
            <NewTrackDialog
              defaultName={suggestedName()}
              defaultColor={paletteColor(docs.length)}
              onCreate={handleCreate}
              onCancel={() => setCreating(false)}
            />
          )}
        </div>
        {shown && (
          <div className={profileShown ? 'profile-panel' : 'profile-panel collapsed'}>
            {tool !== 'cut' && <button
              className="profile-toggle"
              onClick={toggleProfile}
              aria-expanded={profileOpen}
              title={profileOpen ? "Masquer le profil d'altitude" : "Afficher le profil d'altitude"}
            >
              {!profileOpen && <span>Profil d'altitude</span>}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={profileOpen ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'} />
              </svg>
            </button>}
            {profileShown && (
              <ElevationProfile
                key={shown.id}
                profile={profile}
                color={shown.color}
                onHover={setHover}
                cutting={tool === 'cut'}
                range={cut}
                onRange={setCut}
              />
            )}
          </div>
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

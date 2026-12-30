import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GpxDocument } from '../lib/gpx/types';
import type { DocStats } from '../lib/gpx/stats';
import { formatDistance, formatElevation, formatInt } from '../lib/format';

interface Props {
  /** Volet ouvert (petit écran seulement ; ailleurs la barre est toujours visible) */
  open: boolean;
  docs: GpxDocument[];
  selectedId: string | null;
  selectedStats: DocStats | null;
  onNew: () => void;
  onOpen: () => void;
  onExport: () => void;
  onSave: () => void;
  /** Traces modifiées depuis leur dernier enregistrement */
  dirtyIds: Set<string>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelect: (id: string) => void;
  onZoom: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Pick<GpxDocument, 'color' | 'visible'>>) => void;
  onRemove: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onSetAllVisible: (visible: boolean) => void;
  onSolo: (id: string) => void;
}

const svg = (children: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
const EyeIcon = () =>
  svg(
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>,
  );
const EyeOffIcon = () =>
  svg(
    <>
      <path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20" />
    </>,
  );
const SoloIcon = () =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </>,
  );
const FitIcon = () => svg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />);
const UndoIcon = () => svg(<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />);
const RedoIcon = () => svg(<path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />);
const CloseIcon = () => svg(<path d="M6 6l12 12M18 6 6 18" />);

export function Sidebar(props: Props) {
  const { docs, selectedId, selectedStats } = props;
  const selected = docs.find((d) => d.id === selectedId);
  const visibleCount = docs.filter((d) => d.visible).length;

  return (
    <aside className={props.open ? 'sidebar open' : 'sidebar'}>
      <header className="sidebar-header">
        <div className="title-row">
          <h1>MyGpx</h1>
          <button className="icon-btn" title="Annuler (Ctrl+Z)" aria-label="Annuler" onClick={props.onUndo} disabled={!props.canUndo}>
            <UndoIcon />
          </button>
          <button className="icon-btn" title="Rétablir (Ctrl+Y)" aria-label="Rétablir" onClick={props.onRedo} disabled={!props.canRedo}>
            <RedoIcon />
          </button>
        </div>
        <div className="actions">
          <button className="btn" onClick={props.onNew} title="Créer une trace (nom, couleur) et commencer à tracer">
            Nouveau
          </button>
          <button className="btn primary" onClick={props.onOpen}>
            Ouvrir…
          </button>
          <button
            className="btn"
            onClick={props.onSave}
            disabled={!selectedId || !props.dirtyIds.has(selectedId)}
            title="Enregistrer les modifications dans le fichier de la trace (Ctrl+S)"
          >
            Enregistrer
          </button>
          <button className="btn" onClick={props.onExport} disabled={!selectedId} title="Enregistrer une copie dans un nouveau fichier GPX">
            Exporter…
          </button>
        </div>
      </header>

      <section className="doc-list">
        {docs.length === 0 ? (
          <p className="hint">
            Ouvrez un fichier GPX, glissez-déposez-le sur la carte, ou créez une nouvelle trace.
          </p>
        ) : (
          <>
            <div className="doc-list-header">
              <span>
                Traces <span className="muted">({visibleCount}/{docs.length} affichées)</span>
              </span>
              {docs.length > 1 && (
                <span className="doc-list-actions">
                  <button className="link-btn" onClick={() => props.onSetAllVisible(true)} disabled={visibleCount === docs.length}>
                    Tout afficher
                  </button>
                  <button className="link-btn" onClick={() => props.onSetAllVisible(false)} disabled={visibleCount === 0}>
                    Tout masquer
                  </button>
                </span>
              )}
            </div>
            {docs.map((doc) => (
              <div
                key={doc.id}
                className={['doc-item', doc.id === selectedId && 'selected', !doc.visible && 'hidden-doc'].filter(Boolean).join(' ')}
                onClick={() => props.onSelect(doc.id)}
              >
                <button
                  className="icon-btn eye"
                  title={doc.visible ? 'Masquer cette trace' : 'Afficher cette trace'}
                  aria-pressed={doc.visible}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onUpdate(doc.id, { visible: !doc.visible });
                  }}
                >
                  {doc.visible ? <EyeIcon /> : <EyeOffIcon />}
                </button>
                <input
                  type="color"
                  className="swatch"
                  value={doc.color}
                  title="Changer la couleur"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => props.onUpdate(doc.id, { color: e.target.value })}
                />
                {props.dirtyIds.has(doc.id) && <span className="dirty-dot" role="img" aria-label="Modifications non enregistrées" title="Modifications non enregistrées dans un fichier (Ctrl+S)" />}
                <DocName doc={doc} onRename={(name) => props.onRename(doc.id, name)} />
                <span className="row-actions">
                  {docs.length > 1 && (
                    <button
                      className="icon-btn"
                      title="Afficher seulement cette trace"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onSolo(doc.id);
                      }}
                    >
                      <SoloIcon />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    title="Centrer la carte sur cette trace"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onZoom(doc.id);
                    }}
                  >
                    <FitIcon />
                  </button>
                  <button
                    className="icon-btn"
                    title="Fermer"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onRemove(doc.id);
                    }}
                  >
                    <CloseIcon />
                  </button>
                </span>
              </div>
            ))}
          </>
        )}
      </section>

      {selected && selectedStats && (
        <section className="stats">
          <div className="stats-title">
            <input
              type="color"
              className="swatch large"
              value={selected.color}
              title="Changer la couleur"
              onChange={(e) => props.onUpdate(selected.id, { color: e.target.value })}
            />
            <NameField
              key={selected.id}
              value={selected.metadata.name ?? ''}
              placeholder={displayName(selected)}
              onCommit={(name) => props.onRename(selected.id, name)}
            />
          </div>
          <h2>Statistiques</h2>
          <dl>
            <Stat label="Distance" value={formatDistance(selectedStats.distance)} />
            <Stat label="Points" value={formatInt(selectedStats.points)} />
            <Stat label="D+" value={formatElevation(selectedStats.gain)} />
            <Stat label="D−" value={formatElevation(selectedStats.loss)} />
            <Stat label="Alt. min" value={formatElevation(selectedStats.minEle)} />
            <Stat label="Alt. max" value={formatElevation(selectedStats.maxEle)} />
            <Stat
              label="Contenu"
              value={`${selectedStats.tracks} trace(s), ${selectedStats.routes} itin., ${selectedStats.waypoints} wpt`}
            />
          </dl>
        </section>
      )}
    </aside>
  );
}

export function displayName(doc: GpxDocument): string {
  return doc.metadata.name ?? doc.tracks[0]?.name ?? doc.fileName;
}

/** Champ texte enregistré à la validation (Entrée ou perte du focus), pas à chaque frappe. */
function NameField(p: { value: string; placeholder: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  const cancelled = useRef(false);
  useEffect(() => setDraft(p.value), [p.value]);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(p.value);
    } else if (draft !== p.value) p.onCommit(draft);
  };
  return (
    <input
      className="name-input"
      value={draft}
      placeholder={p.placeholder}
      aria-label="Nom de la trace"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** Nom dans la liste ; double-clic pour le modifier sur place. */
function DocName({ doc, onRename }: { doc: GpxDocument; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelled = useRef(false);

  if (!editing) {
    return (
      <span
        className="doc-name"
        title={`${doc.fileName} · double-clic pour renommer`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setDraft(displayName(doc));
          setEditing(true);
        }}
      >
        {displayName(doc)}
      </span>
    );
  }
  return (
    <input
      className="doc-name-input"
      value={draft}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        if (!cancelled.current && draft.trim() && draft.trim() !== displayName(doc)) onRename(draft);
        cancelled.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

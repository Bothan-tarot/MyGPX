import { useEffect, useRef, useState } from 'react';
import type { GpxDocument } from '../lib/gpx/types';
import type { DocStats } from '../lib/gpx/stats';
import { formatDistance, formatDuration, formatElevation, formatInt } from '../lib/format';

interface Props {
  docs: GpxDocument[];
  selectedId: string | null;
  selectedStats: DocStats | null;
  onNew: () => void;
  onOpen: () => void;
  onExport: () => void;
  onSelect: (id: string) => void;
  onZoom: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Pick<GpxDocument, 'color' | 'visible'>>) => void;
  onRemove: (id: string) => void;
  onRename: (id: string, name: string) => void;
}

export function Sidebar(props: Props) {
  const { docs, selectedId, selectedStats } = props;
  const selected = docs.find((d) => d.id === selectedId);

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <h1>MyGpx</h1>
        <div className="actions">
          <button className="btn" onClick={props.onNew} title="Créer une trace vide et commencer à tracer">
            Nouveau
          </button>
          <button className="btn primary" onClick={props.onOpen}>
            Ouvrir…
          </button>
          <button className="btn" onClick={props.onExport} disabled={!selectedId}>
            Exporter
          </button>
        </div>
      </header>

      <section className="doc-list">
        {docs.length === 0 ? (
          <p className="hint">
            Ouvrez un fichier GPX, glissez-déposez-le sur la carte, ou créez une nouvelle trace.
          </p>
        ) : (
          docs.map((doc) => (
            <div
              key={doc.id}
              className={doc.id === selectedId ? 'doc-item selected' : 'doc-item'}
              onClick={() => props.onSelect(doc.id)}
            >
              <input
                type="checkbox"
                checked={doc.visible}
                title="Afficher / masquer"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => props.onUpdate(doc.id, { visible: e.target.checked })}
              />
              <input
                type="color"
                className="swatch"
                value={doc.color}
                title="Couleur"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => props.onUpdate(doc.id, { color: e.target.value })}
              />
              <span className="doc-name" title={doc.fileName}>
                {displayName(doc)}
              </span>
              <button
                className="icon-btn"
                title="Centrer la carte"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onZoom(doc.id);
                }}
              >
                ⤢
              </button>
              <button
                className="icon-btn"
                title="Fermer"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onRemove(doc.id);
                }}
              >
                ✕
              </button>
            </div>
          ))
        )}
      </section>

      {selected && selectedStats && (
        <section className="stats">
          <NameField
            key={selected.id}
            value={selected.metadata.name ?? ''}
            placeholder={displayName(selected)}
            onCommit={(name) => props.onRename(selected.id, name)}
          />
          <h2>Statistiques</h2>
          <dl>
            <Stat label="Distance" value={formatDistance(selectedStats.distance)} />
            <Stat label="Durée" value={formatDuration(selectedStats.duration)} />
            <Stat label="D+" value={formatElevation(selectedStats.gain)} />
            <Stat label="D−" value={formatElevation(selectedStats.loss)} />
            <Stat label="Alt. min" value={formatElevation(selectedStats.minEle)} />
            <Stat label="Alt. max" value={formatElevation(selectedStats.maxEle)} />
            <Stat label="Points" value={formatInt(selectedStats.points)} />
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

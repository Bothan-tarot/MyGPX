import type { CutRange } from '../lib/gpx/cut';
import { formatDistance } from '../lib/format';

interface Props {
  range: CutRange | null;
  total: number;
  onSplit: () => void;
  onRemove: () => void;
  onKeep: () => void;
  onExtract: () => void;
  onClear: () => void;
}

/** Actions de l'outil Couper sur la position ou l'intervalle choisi (carte ou profil). */
export function CutPanel({ range, total, onSplit, onRemove, onKeep, onExtract, onClear }: Props) {
  if (!range) return null;
  const { a, b } = range;
  if (a === b) {
    return (
      <div className="floating-panel cut-panel">
        <div className="panel-title">Position : {formatDistance(a)}</div>
        <div className="panel-actions">
          <button className="btn primary" onClick={onSplit} disabled={a <= 0 || a >= total}>
            Couper en deux ici
          </button>
          <button className="btn" onClick={onClear}>
            Effacer
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="floating-panel cut-panel">
      <div className="panel-title">
        Sélection : {formatDistance(a)} → {formatDistance(b)} <span className="muted">({formatDistance(b - a)})</span>
      </div>
      <div className="panel-actions">
        <button className="btn danger" onClick={onRemove} disabled={a <= 0 && b >= total} title="Retirer cette partie de la trace (Suppr)">
          Supprimer
        </button>
        <button className="btn" onClick={onKeep} title="Retirer tout le reste">
          Garder
        </button>
        <button className="btn" onClick={onExtract} title="Copier cette partie dans une nouvelle trace">
          Extraire
        </button>
        <button className="btn" onClick={onClear} title="Effacer la sélection (Échap)">
          Effacer
        </button>
      </div>
    </div>
  );
}

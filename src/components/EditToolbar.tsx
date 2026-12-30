import { useState, type ReactNode } from 'react';
import type { Tool } from './MapView';

interface Props {
  tool: Tool;
  onTool: (tool: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  canMerge: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onReverse: () => void;
  onSimplify: () => void;
  onMerge: () => void;
}

const icon = (d: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const ICONS = {
  none: icon(<path d="M5 3l14 8-6 2-3 6z" />),
  edit: icon(
    <>
      <path d="M4 18 10 8l6 6 4-8" />
      <circle cx="10" cy="8" r="2" fill="currentColor" />
    </>,
  ),
  draw: icon(
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>,
  ),
  cut: icon(
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </>,
  ),
  waypoint: icon(
    <>
      <path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>,
  ),
  reverse: icon(<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />),
  simplify: icon(<path d="M3 17c3-6 5-6 7-3s4 3 6-3 3-5 5-5" />),
  merge: icon(<path d="M6 3v6a6 6 0 0 0 6 6h0a6 6 0 0 1 6 6M18 3v6a6 6 0 0 1-6 6" />),
  undo: icon(<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />),
  more: icon(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.5" />),
  redo: icon(<path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />),
};

const TOOLS: { id: Tool; label: string; shortcut: string; help: string }[] = [
  { id: 'none', label: 'Naviguer', shortcut: 'Échap', help: 'Déplacer la carte, sélectionner une trace' },
  { id: 'edit', label: 'Modifier', shortcut: 'M', help: 'Glisser un point pour le déplacer, une poignée pour en insérer un · clic droit ou Suppr pour supprimer' },
  { id: 'draw', label: 'Tracer', shortcut: 'T', help: 'Cliquer pour ajouter des points à la fin (ou au début si le 1er point est sélectionné) · clic droit pour terminer' },
  { id: 'cut', label: 'Couper', shortcut: 'C', help: 'Choisir une position ou un intervalle, sur la carte ou le profil, pour couper, supprimer ou extraire' },
  { id: 'waypoint', label: 'Point', shortcut: 'P', help: 'Cliquer pour ajouter un point de passage' },
];

export function EditToolbar(p: Props) {
  // Petit écran : les opérations sur toute la trace sont repliées derrière « Plus ».
  const [more, setMore] = useState(false);
  return (
    <div className="edit-toolbar" role="toolbar" aria-label="Outils d'édition">
      <div className="tool-group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={p.tool === t.id ? 'tool active' : 'tool'}
            aria-pressed={p.tool === t.id}
            title={`${t.help} (${t.shortcut})`}
            onClick={() => p.onTool(t.id)}
          >
            {ICONS[t.id]}
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className={more ? 'tool-group operations open' : 'tool-group operations'}>
        <button className="tool" title="Inverser le sens de parcours" onClick={p.onReverse}>
          {ICONS.reverse}
          <span>Inverser</span>
        </button>
        <button className="tool" title="Réduire le nombre de points" onClick={p.onSimplify}>
          {ICONS.simplify}
          <span>Simplifier</span>
        </button>
        <button className="tool" title="Fusionner toutes les traces en une seule" onClick={p.onMerge} disabled={!p.canMerge}>
          {ICONS.merge}
          <span>Fusionner</span>
        </button>
      </div>
      <div className="tool-group">
        <button className="tool icon-only" title="Annuler (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
          {ICONS.undo}
        </button>
        <button className="tool icon-only" title="Rétablir (Ctrl+Y)" onClick={p.onRedo} disabled={!p.canRedo}>
          {ICONS.redo}
        </button>
        <button
          className={more ? 'tool icon-only more active' : 'tool icon-only more'}
          title="Inverser, simplifier, fusionner"
          aria-label="Autres opérations"
          aria-expanded={more}
          onClick={() => setMore((m) => !m)}
        >
          {ICONS.more}
        </button>
      </div>
    </div>
  );
}

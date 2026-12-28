import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PALETTE } from '../lib/colors';

interface Props {
  defaultName: string;
  defaultColor: string;
  onCreate: (name: string, color: string) => void;
  onCancel: () => void;
}

/** Fenêtre de création d'une trace : nom et couleur, avant de commencer à tracer. */
export function NewTrackDialog({ defaultName, defaultColor, onCreate, onCancel }: Props) {
  const [name, setName] = useState(defaultName);
  const [color, setColor] = useState(defaultColor);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCreate(name.trim() || defaultName, color);
  };

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-track-title"
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
          // Entrée valide la création même quand le focus est sur un choix de couleur
          // (par défaut, elle ne ferait que « recliquer » ce bouton).
          if (e.key === 'Enter' && (e.target as HTMLElement).closest('.color-choices')) submit(e);
        }}
      >
        <h2 id="new-track-title">Nouvelle trace</h2>

        <label className="field">
          <span>Nom</span>
          <input ref={inputRef} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>

        <div className="field">
          <span>Couleur</span>
          <div className="color-choices" role="radiogroup" aria-label="Couleur">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === color}
                aria-label={c}
                className={c === color ? 'color-choice active' : 'color-choice'}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <label className="color-custom" title="Autre couleur">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
              <span>Autre…</span>
            </label>
          </div>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Annuler
          </button>
          <button type="submit" className="btn primary">
            Créer et tracer
          </button>
        </div>
      </form>
    </div>
  );
}

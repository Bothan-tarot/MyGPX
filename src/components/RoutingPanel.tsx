import { ROUTING_PROFILES } from '../lib/routing';

interface Props {
  value: string;
  busy: boolean;
  onChange: (id: string) => void;
}

/** Choix du mode de tracé, affiché sous la barre d'outils quand l'outil Tracer est actif. */
export function RoutingPanel({ value, busy, onChange }: Props) {
  return (
    <div className="routing-panel" role="radiogroup" aria-label="Mode de tracé">
      {ROUTING_PROFILES.map((p) => (
        <button
          key={p.id}
          role="radio"
          aria-checked={p.id === value}
          className={p.id === value ? 'routing-option active' : 'routing-option'}
          onClick={() => onChange(p.id)}
          disabled={busy}
          title={p.brouter ? `Suivre les routes et sentiers (profil ${p.label.toLowerCase()})` : 'Relier les points en ligne droite'}
        >
          {p.label}
        </button>
      ))}
      {value !== 'straight' && (
        <a className="routing-credit" href="https://brouter.de" target="_blank" rel="noreferrer">
          BRouter · OSM
        </a>
      )}
    </div>
  );
}

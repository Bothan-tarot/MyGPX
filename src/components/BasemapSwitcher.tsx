import { useState } from 'react';
import { BASEMAPS, type Basemap } from '../lib/basemaps';

interface Props {
  value: Basemap;
  onChange: (id: string) => void;
}

const GROUPS: Basemap['group'][] = ['Plans', 'Topo', 'Satellite'];

export function BasemapSwitcher({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="basemap-switcher">
      <button className="basemap-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <LayersIcon />
        <span>{value.name}</span>
      </button>
      {open && (
        <div className="basemap-panel" role="listbox">
          {GROUPS.map((group) => (
            <div key={group} className="basemap-group">
              <div className="basemap-group-title">{group}</div>
              {BASEMAPS.filter((b) => b.group === group).map((b) => (
                <button
                  key={b.id}
                  role="option"
                  aria-selected={b.id === value.id}
                  className={b.id === value.id ? 'basemap-option active' : 'basemap-option'}
                  onClick={() => {
                    onChange(b.id);
                    setOpen(false);
                  }}
                >
                  {b.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LayersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 2 2 7l10 5 10-5-10-5Z" />
      <path d="m2 17 10 5 10-5" />
      <path d="m2 12 10 5 10-5" />
    </svg>
  );
}

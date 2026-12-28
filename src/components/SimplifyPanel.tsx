import { formatInt } from '../lib/format';

interface Props {
  tolerance: number;
  before: number;
  after: number;
  onChange: (tolerance: number) => void;
  onApply: () => void;
  onCancel: () => void;
}

/** Curseur logarithmique : précision fine pour les petites tolérances. */
const MIN = 0.5;
const MAX = 100;
const toSlider = (t: number) => Math.log(t / MIN) / Math.log(MAX / MIN);
const fromSlider = (v: number) => Number((MIN * (MAX / MIN) ** v).toPrecision(2));

export function SimplifyPanel({ tolerance, before, after, onChange, onApply, onCancel }: Props) {
  const ratio = before ? Math.round((1 - after / before) * 100) : 0;
  return (
    <div className="floating-panel simplify-panel">
      <div className="panel-title">Simplifier la trace</div>
      <label className="slider-row">
        <span>Tolérance</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={toSlider(tolerance)}
          onChange={(e) => onChange(fromSlider(Number(e.target.value)))}
        />
        <span className="slider-value">{tolerance} m</span>
      </label>
      <p className="panel-info">
        {formatInt(before)} → <strong>{formatInt(after)}</strong> points (−{ratio} %)
      </p>
      <div className="panel-actions">
        <button className="btn" onClick={onCancel}>
          Annuler
        </button>
        <button className="btn primary" onClick={onApply} disabled={after === before}>
          Appliquer
        </button>
      </div>
    </div>
  );
}

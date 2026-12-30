import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { CutRange } from '../lib/gpx/cut';
import type { ProfilePoint } from '../lib/gpx/stats';
import { formatDistance, formatElevation } from '../lib/format';

interface Props {
  profile: ProfilePoint[];
  color: string;
  onHover: (p: ProfilePoint | null) => void;
  /** Outil Couper : le profil sert à choisir une position ou un intervalle */
  cutting: boolean;
  range: CutRange | null;
  onRange: (r: CutRange) => void;
}

type ElePoint = ProfilePoint & { ele: number };

const HEIGHT = 170;
const PAD = { l: 52, r: 16, t: 14, b: 26 };

/** Pas « rond » (1, 2, 5 × 10^n) donnant environ `target` graduations. */
function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function nearestIndex(pts: ElePoint[], d: number): number {
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].d < d) lo = mid;
    else hi = mid;
  }
  return d - pts[lo].d < pts[hi].d - d ? lo : hi;
}

export function ElevationProfile({ profile, color, onHover, cutting, range, onRange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Sélection en cours : borne fixe, et position d'appui (un simple clic ne déplace pas tout) */
  const drag = useRef<{ fixed: number; startX: number; moved: boolean } | null>(null);

  const elevated = useMemo(() => profile.filter((p): p is ElePoint => p.ele !== undefined), [profile]);
  // Sans altitude, l'outil Couper garde une ligne plate comme repère de distance.
  const flat = elevated.length < 2 && cutting;
  const pts = useMemo(() => (flat ? profile.map((p) => ({ ...p, ele: 0 })) : elevated), [flat, profile, elevated]);

  useEffect(() => {
    setHoverIdx(null);
    onHover(null);
  }, [pts, onHover]);

  const chart = useMemo(() => {
    if (pts.length < 2 || width <= PAD.l + PAD.r) return null;
    const maxD = profile[profile.length - 1].d || 1;
    let minE = Math.min(...pts.map((p) => p.ele));
    let maxE = Math.max(...pts.map((p) => p.ele));
    if (maxE - minE < 20) {
      const mid = (maxE + minE) / 2;
      minE = mid - 10;
      maxE = mid + 10;
    }
    const yStep = niceStep(maxE - minE, 4);
    minE = Math.floor(minE / yStep) * yStep;
    maxE = Math.ceil(maxE / yStep) * yStep;

    const innerW = width - PAD.l - PAD.r;
    const innerH = HEIGHT - PAD.t - PAD.b;
    const x = (d: number) => PAD.l + (d / maxD) * innerW;
    const y = (e: number) => PAD.t + (1 - (e - minE) / (maxE - minE)) * innerH;

    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p.ele).toFixed(1)}`).join('');
    // Fermée à l'aplomb des points extrêmes : les bouts sans altitude restent vides.
    const area = `${line}L${x(pts[pts.length - 1].d).toFixed(1)},${PAD.t + innerH}L${x(pts[0].d).toFixed(1)},${PAD.t + innerH}Z`;

    const yTicks: number[] = [];
    for (let e = minE; e <= maxE + 1e-9; e += yStep) yTicks.push(e);

    const xStep = niceStep(maxD, Math.max(2, Math.floor(innerW / 90)));
    const xTicks: number[] = [];
    for (let d = 0; d <= maxD + 1e-9; d += xStep) xTicks.push(d);

    return { maxD, innerW, innerH, x, y, line, area, yTicks, xTicks };
  }, [pts, profile, width]);

  const pointerX = (e: PointerEvent<SVGSVGElement>) => e.clientX - e.currentTarget.getBoundingClientRect().left;

  const distanceAt = (px: number) =>
    chart ? Math.min(chart.maxD, Math.max(0, ((px - PAD.l) / chart.innerW) * chart.maxD)) : 0;

  const select = (d1: number, d2: number) => onRange({ a: Math.min(d1, d2), b: Math.max(d1, d2) });

  const handleDown = (e: PointerEvent<SVGSVGElement>) => {
    handleMove(e);
    if (!cutting || !chart || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const px = pointerX(e);
    const reach = e.pointerType === 'touch' ? 24 : 8;
    // Près d'une borne : on la déplace. Ailleurs : on commence une nouvelle sélection.
    if (range) {
      const [near, far] = [range.a, range.b].sort((p, q) => Math.abs(chart.x(p) - px) - Math.abs(chart.x(q) - px));
      if (Math.abs(chart.x(near) - px) <= reach) {
        drag.current = { fixed: far, startX: px, moved: false };
        return;
      }
    }
    const d = distanceAt(px);
    drag.current = { fixed: d, startX: px, moved: false };
    select(d, d);
  };

  const handleUp = () => {
    drag.current = null;
  };

  const handleMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!chart) return;
    const px = pointerX(e);
    const d = distanceAt(px);
    const g = drag.current;
    if (g) {
      if (Math.abs(px - g.startX) >= 4) g.moved = true;
      if (g.moved) select(g.fixed, d);
    }
    const i = nearestIndex(pts, d);
    setHoverIdx(i);
    onHover(pts[i]);
  };

  const handleLeave = (e: PointerEvent<SVGSVGElement>) => {
    // Au doigt, le repère reste en place une fois le doigt levé.
    if (e.pointerType === 'touch') return;
    setHoverIdx(null);
    onHover(null);
  };

  const hp = hoverIdx !== null ? pts[hoverIdx] : undefined;

  return (
    <div ref={wrapRef} className="profile">
      {!chart ? (
        <div className="profile-empty">
          {pts.length < 2 ? "Pas de données d'altitude pour ce fichier" : null}
        </div>
      ) : (
        <svg width={width} height={HEIGHT} className={cutting ? 'cutting' : undefined} onPointerDown={handleDown} onPointerUp={handleUp} onPointerCancel={handleUp} onPointerMove={handleMove} onPointerLeave={handleLeave}>
          {!flat && chart.yTicks.map((e) => (
            <g key={`y${e}`}>
              <line className="grid" x1={PAD.l} x2={width - PAD.r} y1={chart.y(e)} y2={chart.y(e)} />
              <text className="tick" x={PAD.l - 6} y={chart.y(e)} textAnchor="end" dominantBaseline="middle">
                {formatElevation(e)}
              </text>
            </g>
          ))}
          {chart.xTicks.map((d) => (
            <text key={`x${d}`} className="tick" x={chart.x(d)} y={HEIGHT - 8} textAnchor="middle">
              {formatDistance(d)}
            </text>
          ))}
          <path d={chart.area} fill={color} fillOpacity={0.18} />
          <path d={chart.line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
          {cutting && range && (
            <g pointerEvents="none">
              <rect className="cut-range" x={chart.x(range.a)} width={chart.x(range.b) - chart.x(range.a)} y={PAD.t} height={chart.innerH} />
              {[range.a, range.b].map((d, i) => (
                <g key={i} className="cut-handle" transform={`translate(${chart.x(d)} 0)`}>
                  <line y1={PAD.t - 6} y2={PAD.t + chart.innerH} />
                  <rect x={-5} y={PAD.t + chart.innerH / 2 - 14} width={10} height={28} rx={3} />
                </g>
              ))}
            </g>
          )}
          {hp && (
            <g pointerEvents="none">
              <line className="cursor" x1={chart.x(hp.d)} x2={chart.x(hp.d)} y1={PAD.t} y2={PAD.t + chart.innerH} />
              <circle cx={chart.x(hp.d)} cy={chart.y(hp.ele)} r={4} fill={color} stroke="#fff" strokeWidth={2} />
              <text
                className="cursor-label"
                x={Math.min(Math.max(chart.x(hp.d), PAD.l + 60), width - PAD.r - 60)}
                y={PAD.t + 2}
                textAnchor="middle"
              >
                {formatDistance(hp.d)}
                {!flat && ` · ${formatElevation(hp.ele)}`}
              </text>
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

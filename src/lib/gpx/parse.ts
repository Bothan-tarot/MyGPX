import type { GpxDocument, GpxMetadata, GpxPoint, GpxRoute, GpxTrack, GpxWaypoint } from './types';
import { MYGPX_NS } from './namespace';

export class GpxParseError extends Error {}

export const uid = (): string => crypto.randomUUID();

// Les GPX utilisent un namespace par défaut (1.0 ou 1.1) : on compare donc
// sur localName pour accepter les deux versions sans se soucier du namespace.
function childrenNamed(el: Element, name: string): Element[] {
  return Array.from(el.children).filter((c) => c.localName === name);
}

function child(el: Element, name: string): Element | undefined {
  return childrenNamed(el, name)[0];
}

function text(el: Element | undefined, name: string): string | undefined {
  if (!el) return undefined;
  const t = child(el, name)?.textContent?.trim();
  return t ? t : undefined;
}

function num(value: string | null | undefined): number | undefined {
  if (value == null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function parsePoint(el: Element): GpxPoint | null {
  const lat = num(el.getAttribute('lat'));
  const lon = num(el.getAttribute('lon'));
  if (lat === undefined || lon === undefined) return null;
  const p: GpxPoint = { lat, lon };
  const ele = num(text(el, 'ele'));
  if (ele !== undefined) p.ele = ele;
  // Point de contrôle d'un tracé assisté (extension MyGpx)
  const ext = child(el, 'extensions');
  const ctrl = ext && Array.from(ext.children).find((c) => c.localName === 'ctrl' && c.namespaceURI === MYGPX_NS);
  const ctrlValue = ctrl?.textContent?.trim();
  if (ctrlValue) p.ctrl = ctrlValue;
  return p;
}

function parseWaypoint(el: Element): GpxWaypoint | null {
  const p = parsePoint(el);
  if (!p) return null;
  const w: GpxWaypoint = { lat: p.lat, lon: p.lon };
  const name = text(el, 'name');
  if (name) w.name = name;
  return w;
}

function isDefined<T>(v: T | null): v is T {
  return v !== null;
}

function parseMetadata(root: Element): GpxMetadata {
  // GPX 1.1 : <metadata><name> ; GPX 1.0 : <name> directement sous <gpx>
  const name = text(child(root, 'metadata') ?? root, 'name');
  return name ? { name } : {};
}

export function parseGpx(xml: string, fileName: string): GpxDocument {
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  if (dom.getElementsByTagName('parsererror').length > 0) {
    throw new GpxParseError(`${fileName} : XML invalide`);
  }
  const root = dom.documentElement;
  if (root.localName !== 'gpx') {
    throw new GpxParseError(`${fileName} : ce n'est pas un fichier GPX`);
  }

  const waypoints = childrenNamed(root, 'wpt').map(parseWaypoint).filter(isDefined);

  const tracks: GpxTrack[] = childrenNamed(root, 'trk').map((trk) => {
    const segments = childrenNamed(trk, 'trkseg')
      .map((seg) => childrenNamed(seg, 'trkpt').map(parsePoint).filter(isDefined))
      .filter((seg) => seg.length > 0);
    const t: GpxTrack = { id: uid(), segments };
    const name = text(trk, 'name');
    if (name) t.name = name;
    return t;
  });

  const routes: GpxRoute[] = childrenNamed(root, 'rte').map((rte) => {
    const r: GpxRoute = {
      id: uid(),
      points: childrenNamed(rte, 'rtept').map(parsePoint).filter(isDefined),
    };
    const name = text(rte, 'name');
    if (name) r.name = name;
    return r;
  });

  return {
    id: uid(),
    fileName,
    color: '#e11d48',
    visible: true,
    metadata: parseMetadata(root),
    waypoints,
    tracks,
    routes,
  };
}

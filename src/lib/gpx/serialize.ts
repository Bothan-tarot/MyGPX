import type { GpxDocument, GpxPoint, GpxWaypoint } from './types';
import { MYGPX_NS, MYGPX_PREFIX } from './namespace';

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** 7 décimales ≈ 1 cm : précision largement suffisante, sans zéros inutiles. */
const coord = (n: number): string => String(Number(n.toFixed(7)));
const elev = (n: number): string => String(Number(n.toFixed(2)));

function tag(name: string, value: string | undefined, indent: string): string {
  return value === undefined ? '' : `${indent}<${name}>${esc(value)}</${name}>\n`;
}

function point(name: string, p: GpxPoint | GpxWaypoint, indent: string): string {
  const inner = indent + '  ';
  let body = '';
  if (p.ele !== undefined) body += `${inner}<ele>${elev(p.ele)}</ele>\n`;
  body += tag('time', p.time, inner);
  if ('name' in p || 'desc' in p || 'sym' in p) {
    const w = p as GpxWaypoint;
    body += tag('name', w.name, inner);
    body += tag('desc', w.desc, inner);
    body += tag('sym', w.sym, inner);
  }
  // <extensions> doit être le dernier enfant du point (schéma GPX 1.1).
  if (p.ctrl !== undefined) {
    body += `${inner}<extensions><${MYGPX_PREFIX}:ctrl>${esc(p.ctrl)}</${MYGPX_PREFIX}:ctrl></extensions>\n`;
  }
  const open = `${indent}<${name} lat="${coord(p.lat)}" lon="${coord(p.lon)}"`;
  return body ? `${open}>\n${body}${indent}</${name}>\n` : `${open}/>\n`;
}

/** Sérialise un document en GPX 1.1 valide. */
export function serializeGpx(doc: GpxDocument): string {
  const m = doc.metadata;
  let out = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const hasCtrl = [...doc.tracks.flatMap((t) => t.segments.flat()), ...doc.routes.flatMap((r) => r.points)].some(
    (p) => p.ctrl !== undefined,
  );
  out +=
    '<gpx version="1.1" creator="MyGpx" xmlns="http://www.topografix.com/GPX/1/1" ' +
    (hasCtrl ? `xmlns:${MYGPX_PREFIX}="${MYGPX_NS}" ` : '') +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n';

  // L'ordre des éléments est imposé par le schéma : metadata, wpt, rte, trk.
  if (m.name || m.desc || m.author || m.time) {
    out += '  <metadata>\n';
    out += tag('name', m.name, '    ');
    out += tag('desc', m.desc, '    ');
    if (m.author) out += `    <author>\n${tag('name', m.author, '      ')}    </author>\n`;
    out += tag('time', m.time, '    ');
    out += '  </metadata>\n';
  }

  for (const w of doc.waypoints) out += point('wpt', w, '  ');

  for (const r of doc.routes) {
    out += '  <rte>\n';
    out += tag('name', r.name, '    ');
    out += tag('desc', r.desc, '    ');
    for (const p of r.points) out += point('rtept', p, '    ');
    out += '  </rte>\n';
  }

  for (const t of doc.tracks) {
    out += '  <trk>\n';
    out += tag('name', t.name, '    ');
    out += tag('desc', t.desc, '    ');
    out += tag('type', t.type, '    ');
    for (const seg of t.segments) {
      out += '    <trkseg>\n';
      for (const p of seg) out += point('trkpt', p, '      ');
      out += '    </trkseg>\n';
    }
    out += '  </trk>\n';
  }

  out += '</gpx>\n';
  return out;
}

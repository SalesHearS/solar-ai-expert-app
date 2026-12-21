/**
 * DXF (R12, ASCII) export of a quote option's preliminary panel layout, in metres.
 * One drawing per quote version and option: each roof plane is drawn side by side with its outline,
 * walkways, obstacles and module rectangles on separate layers. Preliminary, not an engineered drawing.
 */
import type { QuoteSnapshot } from './quote';
import type { Rect } from '../engine/geometry';

const LAYERS = [
  { name: 'ROOF_OUTLINE', color: 8 },
  { name: 'WALKWAYS', color: 2 },
  { name: 'OBSTACLES', color: 1 },
  { name: 'MODULES', color: 5 },
  { name: 'TEXT', color: 7 },
] as const;
type Layer = (typeof LAYERS)[number]['name'];

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
/** Non-ASCII (Vietnamese) characters as \U+XXXX, which AutoCAD, LibreCAD and QCAD read. */
const dxfText = (s: string) => [...s.replace(/[\r\n]+/g, ' ')].map((c) => (c.charCodeAt(0) < 128 ? c : `\\U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)).join('');

class Writer {
  lines: string[] = [];
  g(code: number, value: string | number) { this.lines.push(String(code), typeof value === 'number' ? n(value) : value); }
  polyline(layer: Layer, pts: Array<{ x: number; y: number }>, dx: number) {
    this.g(0, 'POLYLINE'); this.g(8, layer); this.g(66, '1'); this.g(10, 0); this.g(20, 0); this.g(30, 0); this.g(70, '1');
    for (const p of pts) { this.g(0, 'VERTEX'); this.g(8, layer); this.g(10, p.x + dx); this.g(20, p.y); this.g(30, 0); }
    this.g(0, 'SEQEND'); this.g(8, layer);
  }
  rect(layer: Layer, r: Rect, dx: number) { this.polyline(layer, [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }], dx); }
  text(s: string, x: number, y: number, h: number) { this.g(0, 'TEXT'); this.g(8, 'TEXT'); this.g(10, x); this.g(20, y); this.g(30, 0); this.g(40, h); this.g(1, dxfText(s)); }
}

export interface DxfResult { fileName: string; content: string; planes: number; modules: number }

export function layoutDxf(s: QuoteSnapshot, tier: 'economy' | 'balanced' | 'premium'): DxfResult | null {
  const design = s.options.find((o) => o.tier === tier)?.design;
  if (!design?.layout?.length) return null;
  const w = new Writer();
  w.g(0, 'SECTION'); w.g(2, 'HEADER');
  w.g(9, '$ACADVER'); w.g(1, 'AC1009');
  w.g(9, '$INSUNITS'); w.g(70, '6'); // metres
  w.g(0, 'ENDSEC');
  w.g(0, 'SECTION'); w.g(2, 'TABLES');
  w.g(0, 'TABLE'); w.g(2, 'LAYER'); w.g(70, String(LAYERS.length));
  for (const l of LAYERS) { w.g(0, 'LAYER'); w.g(2, l.name); w.g(70, '0'); w.g(62, String(l.color)); w.g(6, 'CONTINUOUS'); }
  w.g(0, 'ENDTAB'); w.g(0, 'ENDSEC');
  w.g(0, 'SECTION'); w.g(2, 'ENTITIES');
  let dx = 0; let modules = 0; let planes = 0; let top = 0;
  for (const l of design.layout) {
    const plane = s.roofPlanes.find((p) => p.id === l.planeId);
    if (!plane) continue;
    const g = plane.geometry;
    const pts = g.kind === 'rect' ? [{ x: 0, y: 0 }, { x: g.lengthM, y: 0 }, { x: g.lengthM, y: g.widthM }, { x: 0, y: g.widthM }] : g.points;
    const maxX = Math.max(...pts.map((p) => p.x));
    const maxY = Math.max(...pts.map((p) => p.y));
    top = Math.max(top, maxY);
    w.polyline('ROOF_OUTLINE', pts, dx);
    plane.corridors.forEach((c) => w.rect('WALKWAYS', c, dx));
    plane.obstacles.forEach((o) => w.rect('OBSTACLES', o, dx));
    l.placements.forEach((r) => w.rect('MODULES', r, dx));
    w.text(`${plane.label}: ${l.placements.length} modules, ${l.orientation}, tilt ${plane.tiltDeg} deg, azimuth ${plane.azimuthDeg} deg`, dx, -0.8, 0.3);
    modules += l.placements.length; planes++;
    dx += maxX + 3;
  }
  w.text(`${s.report_id} v${s.version} ${tier} option, ${design.dcKwp} kWp. Preliminary layout in metres, not an engineered drawing.${s.demo ? ' DEMO data.' : ''}`, 0, top + 1, 0.4);
  w.g(0, 'ENDSEC'); w.g(0, 'EOF');
  return { fileName: `${s.report_id}-V${s.version}-${tier}-layout.dxf`, content: w.lines.join('\r\n') + '\r\n', planes, modules };
}

/**
 * Small, dependency-free SVG charts for the options view. Each chart has an accessible label and a
 * text equivalent nearby (the numbers are also in the option card and the PDF).
 */
import type { Rect, RoofPlaneInput } from '../engine';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

function outline(plane: RoofPlaneInput): Array<{ x: number; y: number }> {
  const g = plane.geometry;
  return g.kind === 'rect' ? [{ x: 0, y: 0 }, { x: g.lengthM, y: 0 }, { x: g.lengthM, y: g.widthM }, { x: 0, y: g.widthM }] : g.points;
}

/** Plan view of one roof plane: outline, obstacles, corridors and the preliminary module placements. */
export function RoofLayoutSvg({ plane, placements }: { plane: RoofPlaneInput; placements: readonly Rect[] }) {
  const pts = outline(plane);
  const maxX = Math.max(...pts.map((p) => p.x), 1);
  const maxY = Math.max(...pts.map((p) => p.y), 1);
  const pad = 0.4;
  const vb = `${-pad} ${-pad} ${maxX + 2 * pad} ${maxY + 2 * pad}`;
  // SVG y grows downwards; flip so that y=0 (eave) is at the bottom.
  const fy = (y: number) => maxY - y;
  return (
    <figure className="chart">
      <svg viewBox={vb} role="img" aria-label={`${plane.label}: ${placements.length} modules laid out`} preserveAspectRatio="xMidYMid meet">
        <polygon points={pts.map((p) => `${p.x},${fy(p.y)}`).join(' ')} fill="#eef2f3" stroke="#5c666b" strokeWidth={0.05} />
        {plane.corridors.map((c, i) => <rect key={`c${i}`} x={c.x} y={fy(c.y + c.h)} width={c.w} height={c.h} fill="#fff3cd" stroke="#c9a227" strokeWidth={0.03} />)}
        {plane.obstacles.map((o, i) => <rect key={`o${i}`} x={o.x} y={fy(o.y + o.h)} width={o.w} height={o.h} fill="#f8d7da" stroke="#b02a37" strokeWidth={0.03} />)}
        {placements.map((r, i) => <rect key={i} x={r.x} y={fy(r.y + r.h)} width={r.w} height={r.h} fill="#1f4e79" stroke="#fff" strokeWidth={0.03} />)}
      </svg>
      <figcaption>{plane.label}: {placements.length} modules · {maxX.toFixed(1)} × {maxY.toFixed(1)} m · red = obstacle, yellow = walkway</figcaption>
    </figure>
  );
}

/** Monthly PV production vs load (kWh). */
export function MonthlyBars({ pv, load }: { pv: readonly number[]; load: readonly number[] }) {
  const W = 360;
  const H = 140;
  const max = Math.max(1, ...pv, ...load);
  const bw = W / 12;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H + 16}`} role="img" aria-label="Monthly PV production compared with monthly load">
        {pv.map((v, m) => {
          const lh = ((load[m] ?? 0) / max) * H;
          const ph = (v / max) * H;
          return (
            <g key={m}>
              <rect x={m * bw + 3} y={H - lh} width={bw / 2 - 3} height={lh} fill="#adb5bd"><title>{`Load ${Math.round(load[m] ?? 0)} kWh`}</title></rect>
              <rect x={m * bw + bw / 2} y={H - ph} width={bw / 2 - 3} height={ph} fill="#f0a500"><title>{`PV ${Math.round(v)} kWh`}</title></rect>
              <text x={m * bw + bw / 2} y={H + 12} fontSize={10} textAnchor="middle" fill="#5c666b">{MONTHS[m]}</text>
            </g>
          );
        })}
      </svg>
      <figcaption><span className="key" style={{ background: '#f0a500' }} /> PV <span className="key" style={{ background: '#adb5bd' }} /> load (kWh/month)</figcaption>
    </figure>
  );
}

/** Cumulative cash position by year (VND), starting at -CAPEX. */
export function CashflowChart({ capexVnd, flows }: { capexVnd: number; flows: readonly number[] }) {
  const cum: number[] = [-capexVnd];
  for (const f of flows) cum.push(cum[cum.length - 1]! + f);
  const W = 360;
  const H = 140;
  const lo = Math.min(0, ...cum);
  const hi = Math.max(0, ...cum);
  const span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(1, cum.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / span) * H;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H + 16}`} role="img" aria-label="Cumulative cash flow by year">
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#5c666b" strokeWidth={1} strokeDasharray="4 3" />
        <polyline points={cum.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#198754" strokeWidth={2} />
        {cum.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={2.2} fill={v < 0 ? '#b02a37' : '#198754'}><title>{`Year ${i}: ${Math.round(v).toLocaleString('en-US')} VND`}</title></circle>)}
        <text x={0} y={H + 12} fontSize={10} fill="#5c666b">Year 0</text>
        <text x={W} y={H + 12} fontSize={10} textAnchor="end" fill="#5c666b">Year {cum.length - 1}</text>
      </svg>
      <figcaption>Cumulative cash position; crossing the dashed line is the payback point.</figcaption>
    </figure>
  );
}

/** Average stored energy by hour of the day (kWh). */
export function SocChart({ avg, capacityKwh }: { avg: readonly number[]; capacityKwh: number }) {
  const W = 360;
  const H = 100;
  const max = Math.max(capacityKwh, 1e-9);
  const bw = W / 24;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H + 16}`} role="img" aria-label="Average battery state of charge by hour of day">
        {avg.map((v, h) => <rect key={h} x={h * bw + 1} y={H - (v / max) * H} width={bw - 2} height={(v / max) * H} fill="#6f42c1"><title>{`${h}:00 ${v.toFixed(1)} kWh`}</title></rect>)}
        {[0, 6, 12, 18].map((h) => <text key={h} x={h * bw} y={H + 12} fontSize={10} fill="#5c666b">{h}:00</text>)}
      </svg>
      <figcaption>Average stored energy by hour (of {capacityKwh.toFixed(1)} kWh).</figcaption>
    </figure>
  );
}

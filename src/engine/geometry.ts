/**
 * Roof geometry and module packing.
 *
 * Coordinates are metres in the roof plane (measured along the slope), origin at the
 * lower-left corner of the plane's bounding box. Modules are packed on a regular grid in
 * portrait and landscape; a module is placed only if its rectangle, grown by the edge setback,
 * lies fully inside the roof outline and does not touch any obstacle or maintenance corridor.
 * This is a deterministic preliminary layout, NOT an engineered layout (no wind zones, no
 * structural loading, no string routing).
 */
import { issue, type EngineIssue } from './issues';

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export type RoofGeometry =
  | { kind: 'rect'; lengthM: number; widthM: number }
  | { kind: 'polygon'; points: Point[] };

export interface PackingOptions {
  moduleLengthM: number;
  moduleWidthM: number;
  setbackM: number;
  /** Gap between adjacent modules (clamps/expansion). */
  moduleGapM: number;
  /** Gap between module rows (access / thermal). */
  rowGapM: number;
  obstacles: Rect[];
  corridors: Rect[];
}

export interface PackingResult {
  orientation: 'portrait' | 'landscape' | 'none';
  count: number;
  placements: Rect[];
  grossAreaM2: number;
  /** Obstacle + corridor area that overlaps the roof (overlaps between them counted once, approximated by grid sampling). */
  excludedAreaM2: number;
  usableAreaM2: number;
  issues: EngineIssue[];
}

const EPS = 1e-9;

export function outline(geometry: RoofGeometry): Point[] {
  if (geometry.kind === 'rect') {
    const { lengthM: l, widthM: w } = geometry;
    return [{ x: 0, y: 0 }, { x: l, y: 0 }, { x: l, y: w }, { x: 0, y: w }];
  }
  return geometry.points;
}

/** Shoelace area (absolute). */
export function polygonArea(points: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

function orient(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsProperlyIntersect(p1: Point, p2: Point, q1: Point, q2: Point): boolean {
  const d1 = orient(q1, q2, p1);
  const d2 = orient(q1, q2, p2);
  const d3 = orient(p1, p2, q1);
  const d4 = orient(p1, p2, q2);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** Ray-casting point-in-polygon; points on the boundary count as inside. */
export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    // boundary check
    const cross = orient(a, b, p);
    if (Math.abs(cross) < 1e-9 && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS) {
      return true;
    }
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function rectCorners(r: Rect): Point[] {
  return [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
}

export function rectInsidePolygon(r: Rect, poly: readonly Point[]): boolean {
  const corners = rectCorners(r);
  if (!corners.every((c) => pointInPolygon(c, poly))) return false;
  // reject if any polygon edge crosses the rectangle (concave outlines)
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    for (let k = 0; k < 4; k++) {
      if (segmentsProperlyIntersect(a, b, corners[k]!, corners[(k + 1) % 4]!)) return false;
    }
    // a polygon vertex strictly inside the rectangle also means a notch
    if (a.x > r.x + EPS && a.x < r.x + r.w - EPS && a.y > r.y + EPS && a.y < r.y + r.h - EPS) return false;
  }
  return true;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
}

function grow(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d };
}

function bbox(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Validate geometry and obstacles. Errors here block packing. */
export function validateGeometry(geometry: RoofGeometry, opts: Pick<PackingOptions, 'setbackM' | 'obstacles' | 'corridors'>): EngineIssue[] {
  const out: EngineIssue[] = [];
  if (geometry.kind === 'rect') {
    if (!(geometry.lengthM > 0) || !Number.isFinite(geometry.lengthM)) out.push(issue('ROOF_LENGTH_INVALID', 'error', 'Roof length must be a finite number greater than 0 m.', 'lengthM'));
    if (!(geometry.widthM > 0) || !Number.isFinite(geometry.widthM)) out.push(issue('ROOF_WIDTH_INVALID', 'error', 'Roof width must be a finite number greater than 0 m.', 'widthM'));
  } else {
    if (geometry.points.length < 3) out.push(issue('ROOF_POLYGON_TOO_FEW_POINTS', 'error', 'A roof polygon needs at least 3 points.', 'points'));
    else if (polygonArea(geometry.points) <= EPS) out.push(issue('ROOF_POLYGON_ZERO_AREA', 'error', 'Roof polygon area must be greater than 0 m².', 'points'));
    if (geometry.points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) out.push(issue('ROOF_POLYGON_NAN', 'error', 'Polygon coordinates must be finite numbers.', 'points'));
  }
  if (!(opts.setbackM >= 0)) out.push(issue('SETBACK_NEGATIVE', 'error', 'Edge setback must be 0 m or more.', 'setbackM'));
  [...opts.obstacles, ...opts.corridors].forEach((r, i) => {
    if (!(r.w > 0) || !(r.h > 0)) out.push(issue('EXCLUSION_INVALID', 'error', `Obstacle/corridor #${i + 1} must have positive width and height.`, 'obstacles'));
  });
  return out;
}

/** Area of exclusions overlapping the roof, sampled on a 5 cm grid so overlaps are not double counted. */
function excludedArea(poly: readonly Point[], exclusions: readonly Rect[]): number {
  if (exclusions.length === 0) return 0;
  const step = 0.05;
  let cells = 0;
  for (const r of exclusions) {
    for (let x = r.x + step / 2; x < r.x + r.w; x += step) {
      for (let y = r.y + step / 2; y < r.y + r.h; y += step) {
        const p = { x, y };
        if (!pointInPolygon(p, poly)) continue;
        // count each sample once: only attribute it to the first exclusion that contains it
        const first = exclusions.find((e) => x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h);
        if (first === r) cells++;
      }
    }
  }
  return cells * step * step;
}

function packOrientation(poly: readonly Point[], modW: number, modH: number, o: PackingOptions): Rect[] {
  const box = bbox(poly);
  const blocked = [...o.obstacles, ...o.corridors];
  const placed: Rect[] = [];
  const pitchX = modW + o.moduleGapM;
  const pitchY = modH + o.rowGapM;
  for (let y = box.y + o.setbackM; y + modH <= box.y + box.h - o.setbackM + EPS; y += pitchY) {
    for (let x = box.x + o.setbackM; x + modW <= box.x + box.w - o.setbackM + EPS; x += pitchX) {
      const r = { x, y, w: modW, h: modH };
      if (!rectInsidePolygon(grow(r, o.setbackM), poly)) continue;
      if (blocked.some((b) => rectsOverlap(r, b))) continue;
      placed.push(r);
    }
  }
  return placed;
}

export function packModules(geometry: RoofGeometry, o: PackingOptions): PackingResult {
  const issues = validateGeometry(geometry, o);
  if (!(o.moduleLengthM > 0) || !(o.moduleWidthM > 0)) issues.push(issue('MODULE_DIMENSIONS_INVALID', 'error', 'Module dimensions must be greater than 0.'));
  if (!(o.moduleGapM >= 0) || !(o.rowGapM >= 0)) issues.push(issue('GAP_NEGATIVE', 'error', 'Module and row gaps must be 0 m or more.'));
  if (issues.some((i) => i.severity === 'error')) {
    return { orientation: 'none', count: 0, placements: [], grossAreaM2: 0, excludedAreaM2: 0, usableAreaM2: 0, issues };
  }
  const poly = outline(geometry);
  const gross = polygonArea(poly);
  const excluded = Math.min(gross, excludedArea(poly, [...o.obstacles, ...o.corridors]));
  if (excluded >= gross - EPS) issues.push(issue('EXCLUSIONS_COVER_ROOF', 'warning', 'Obstacles and corridors cover the whole roof; no modules can be placed.'));
  // Portrait: module long side runs up the slope (y). Landscape: long side along the eave (x).
  const portrait = packOrientation(poly, o.moduleWidthM, o.moduleLengthM, o);
  const landscape = packOrientation(poly, o.moduleLengthM, o.moduleWidthM, o);
  const best = landscape.length > portrait.length ? { orientation: 'landscape' as const, placements: landscape } : { orientation: 'portrait' as const, placements: portrait };
  if (best.placements.length === 0) issues.push(issue('NO_MODULES_FIT', 'warning', 'No modules fit on this roof plane after setbacks and exclusions.'));
  return {
    orientation: best.placements.length === 0 ? 'none' : best.orientation,
    count: best.placements.length,
    placements: best.placements,
    grossAreaM2: round(gross, 2),
    excludedAreaM2: round(excluded, 2),
    usableAreaM2: round(Math.max(0, gross - excluded), 2),
    issues,
  };
}

export function round(v: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round((v + Number.EPSILON) * f) / f;
}

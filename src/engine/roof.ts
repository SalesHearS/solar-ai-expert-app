/** Roof plane input validation (tilt/azimuth conventions per 04_SOLAR_ENGINE). */
import { issue, type EngineIssue } from './issues';
import { validateGeometry, type Rect, type RoofGeometry } from './geometry';

export type MeasurementSource = 'tape_measured' | 'laser_measured' | 'drawing' | 'map_scaled' | 'vision_unscaled' | 'customer_stated' | 'demo_fixture';

export interface RoofPlaneInput {
  id: string;
  label: string;
  geometry: RoofGeometry;
  /** Degrees from horizontal, 0..90 inclusive. */
  tiltDeg: number;
  /** Degrees clockwise from true North, 0..359 (0=N, 90=E, 180=S, 270=W). */
  azimuthDeg: number;
  heightM?: number;
  material: string;
  setbackM: number;
  obstacles: Array<Rect & { label: string }>;
  corridors: Array<Rect & { label: string }>;
  /** Fraction of annual irradiation lost to shading (0..1), as assessed on site. */
  shadingLoss: number;
  measurementSource: MeasurementSource;
  /** 0..1 confidence in the measurement. */
  confidence: number;
}

/** Sources that count as a confirmed physical measurement. A photo without scale never does. */
export const CONFIRMED_MEASUREMENT_SOURCES: readonly MeasurementSource[] = ['tape_measured', 'laser_measured', 'drawing'];

export function validateRoofPlane(r: RoofPlaneInput): EngineIssue[] {
  const out: EngineIssue[] = [];
  if (!Number.isFinite(r.tiltDeg) || r.tiltDeg < 0 || r.tiltDeg > 90) out.push(issue('TILT_OUT_OF_RANGE', 'error', 'Tilt must be between 0° and 90°.', 'tiltDeg'));
  if (!Number.isInteger(r.azimuthDeg) || r.azimuthDeg < 0 || r.azimuthDeg > 359) out.push(issue('AZIMUTH_OUT_OF_RANGE', 'error', 'Azimuth must be a whole number between 0° and 359° (0=N, 90=E, 180=S, 270=W).', 'azimuthDeg'));
  if (r.heightM !== undefined && !(r.heightM >= 0)) out.push(issue('HEIGHT_NEGATIVE', 'error', 'Height must be 0 m or more.', 'heightM'));
  if (!(r.shadingLoss >= 0 && r.shadingLoss < 1)) out.push(issue('SHADING_OUT_OF_RANGE', 'error', 'Shading loss must be between 0 and 1 (exclusive).', 'shadingLoss'));
  if (!(r.confidence >= 0 && r.confidence <= 1)) out.push(issue('CONFIDENCE_OUT_OF_RANGE', 'error', 'Confidence must be between 0 and 1.', 'confidence'));
  out.push(...validateGeometry(r.geometry, r));
  if (!CONFIRMED_MEASUREMENT_SOURCES.includes(r.measurementSource)) {
    out.push(issue('MEASUREMENT_UNCONFIRMED', 'warning', `Measurement source "${r.measurementSource}" is not a confirmed physical measurement; capacity is preliminary until verified on site.`, 'measurementSource'));
  }
  return out;
}

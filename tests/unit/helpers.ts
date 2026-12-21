import { readFileSync } from 'node:fs';
import { LocalStore } from '../../src/data/store';
import { seedDemo, DEMO_TENANT } from '../../src/data/demoSeed';
import { SalesService, demoServerApi, type Session } from '../../src/data/service';
import type { Survey } from '../../src/domain/survey';
import { emptySurvey } from '../../src/domain/survey';
import { demoYield } from '../../src/fixtures/demo';
import type { Role } from '../../src/domain/types';

const testFonts = { regular: new Uint8Array(readFileSync('public/fonts/DejaVuSans.ttf')), bold: new Uint8Array(readFileSync('public/fonts/DejaVuSans-Bold.ttf')) };

export function fixedClock(start = '2026-12-21T03:00:00.000Z') {
  let t = Date.parse(start);
  return { now: () => new Date(t).toISOString(), advance: (ms: number) => { t += ms; } };
}

export async function demoWorld(clock = fixedClock()) {
  const store = new LocalStore('test', null);
  await seedDemo(store, clock.now());
  const as = (uid: string, role: Role) => {
    const session: Session = { uid, tenantId: DEMO_TENANT, role, displayName: uid, email: `${uid}@demo.invalid` };
    return new SalesService(store, session, demoServerApi(store, () => session, clock.now, { fonts: async () => testFonts }), clock.now);
  };
  return { store, clock, as };
}

export function surveyFor(leadId: string, owner: string, now: string, over: Partial<Survey> = {}): Survey {
  const s = emptySurvey('S-' + leadId, DEMO_TENANT, leadId, owner, now);
  const plane = { id: 'P1', label: 'South roof', geometry: { kind: 'rect' as const, lengthM: 12, widthM: 7 }, tiltDeg: 10, azimuthDeg: 180, material: 'metal', setbackM: 0.5, obstacles: [], corridors: [], shadingLoss: 0.03, measurementSource: 'tape_measured' as const, confidence: 0.9 };
  return {
    ...s, site: { ...s.site, address: '1 Test St', lat: 10.78, lon: 106.7 }, roofPlanes: [plane], tariffId: 'DEMO-RES-TIERED',
    bills: Array.from({ length: 12 }, (_, m) => ({ id: `b${m}`, periodStart: `2026-${String(m + 1).padStart(2, '0')}-01`, periodEnd: `2026-${String(m + 1).padStart(2, '0')}-${[31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m]}`, kwh: 600, totalVnd: 1_800_000, tariffId: 'DEMO-RES-TIERED', source: 'manual' as const, ocrConfidence: null, confirmedBy: owner, confirmedAt: now })),
    yields: { P1: demoYield(10.78, 106.7, 10, 180) },
    ...over,
  };
}

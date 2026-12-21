import { demoWorld, fixedClock, surveyFor } from './helpers';
import { layoutDxf } from '../../src/domain/dxf';

/** Minimal DXF reader: (code, value) pairs → entity list. */
function parse(content: string) {
  const lines = content.split('\r\n');
  if (lines.at(-1) === '') lines.pop();
  expect(lines.length % 2).toBe(0);
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    expect(Number.isInteger(code)).toBe(true);
    pairs.push([code, lines[i + 1]!]);
  }
  return pairs;
}

describe('DXF layout export', () => {
  it('writes a well-formed R12 drawing: layers, one closed polyline per roof, obstacle, walkway and module, in metres', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    const lead = await s.createLead({ customer_name: 'Trịnh Thị Mai', phone: '0919 000 201' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
    const survey = surveyFor(lead.id, 'demo-sales-1', w.clock.now());
    survey.roofPlanes[0]!.obstacles = [{ x: 1, y: 1, w: 0.6, h: 0.6, label: 'Water tank' }];
    survey.roofPlanes[0]!.label = 'Mái chính';
    await s.saveSurvey(survey);
    const qv = await s.issueQuote(lead.id, 30);
    const d = layoutDxf(qv.snapshot, 'balanced')!;
    const bal = qv.snapshot.options.find((o) => o.tier === 'balanced')!.design!;
    expect(d.modules).toBe(bal.moduleCount);
    expect(d.fileName).toBe(`${qv.snapshot.report_id}-V1-balanced-layout.dxf`);
    const pairs = parse(d.content);
    expect(pairs[0]).toEqual([0, 'SECTION']);
    expect(pairs.at(-1)).toEqual([0, 'EOF']);
    const layerNames = pairs.filter(([c], i) => c === 2 && pairs[i - 1]?.[1] === 'LAYER').map(([, v]) => v);
    expect(layerNames).toEqual(['ROOF_OUTLINE', 'WALKWAYS', 'OBSTACLES', 'MODULES', 'TEXT']);
    const polylines = pairs.flatMap(([c, v], i) => (c === 0 && v === 'POLYLINE' ? [pairs[i + 1]![1]] : []));
    const count = (l: string) => polylines.filter((x) => x === l).length;
    const planes = survey.roofPlanes.length;
    expect(count('ROOF_OUTLINE')).toBe(planes);
    expect(count('OBSTACLES')).toBe(1);
    expect(count('WALKWAYS')).toBe(survey.roofPlanes.reduce((a, p) => a + p.corridors.length, 0));
    expect(count('MODULES')).toBe(bal.moduleCount);
    expect(pairs.filter(([c, v]) => c === 0 && v === 'SEQEND').length).toBe(polylines.length);
    // every module vertex lies inside its roof's bounding box (first plane at x offset 0)
    const g = survey.roofPlanes[0]!.geometry;
    if (g.kind === 'rect') {
      const firstModules = bal.layout!.find((l) => l.planeId === survey.roofPlanes[0]!.id)!.placements;
      for (const r of firstModules) { expect(r.x + r.w).toBeLessThanOrEqual(g.lengthM + 1e-6); expect(r.y + r.h).toBeLessThanOrEqual(g.widthM + 1e-6); }
    }
    // Vietnamese label escaped for CAD readers; pure ASCII file
    expect(d.content).toContain('M\\U+00E1i ch\\U+00EDnh');
    expect(/^[\x20-\x7e\r\n]*$/.test(d.content)).toBe(true);
    expect(d.content).toContain('not an engineered drawing');
  });
  it('returns null when an option has no design', () => {
    expect(layoutDxf({ options: [{ tier: 'balanced', design: null }] } as never, 'balanced')).toBeNull();
  });
});

import { demoWorld, fixedClock, surveyFor } from './helpers';
import { monthlyProduction } from '../../src/engine/yieldModel';
import { demoYield } from '../../src/fixtures/demo';

describe('shading loss per roof plane', () => {
  it('scales each month of a plane\'s production by (1 − loss)', () => {
    const y = demoYield(10.8, 106.7, 10, 180);
    const clear = monthlyProduction(5, y, 0);
    const shaded = monthlyProduction(5, y, 0.2);
    shaded.forEach((v, i) => expect(v).toBeCloseTo(clear[i]! * 0.8, 9));
  });
  it('flows into the issued quote: same design, lower specific yield on a shaded roof', async () => {
    const issue = async (loss: number) => {
      const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
      const s = w.as('demo-sales-1', 'sales');
      const lead = await s.createLead({ customer_name: 'Shading Check', phone: '0919 000 301' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
      const survey = surveyFor(lead.id, 'demo-sales-1', w.clock.now());
      survey.roofPlanes[0]!.shadingLoss = loss;
      await s.saveSurvey(survey);
      const q = await s.issueQuote(lead.id, 30);
      const d = q.snapshot.options.find((o) => o.tier === 'economy')!.design!;
      return { specific: d.energy.annualPvKwh / d.dcKwp, shading: q.snapshot.roofPlanes[0]!.shadingLoss };
    };
    const a = await issue(0);
    const b = await issue(0.25);
    expect(b.shading).toBe(0.25);
    expect(b.specific / a.specific).toBeCloseTo(0.75, 2);
  });
});

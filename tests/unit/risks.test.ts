import { describe, expect, it } from 'vitest';
import { demoWorld, surveyFor } from './helpers';
import { projectRisks } from '../../src/domain/risks';

describe('project risks before signing', () => {
  it('lists what is missing, from consent to an expired or pending quote', async () => {
    expect(projectRisks({ consentGiven: false, survey: null, latest: null, todayLocal: '2026-12-22' }).map((r) => r.code)).toEqual(['no_consent', 'no_survey']);
    const { as } = await demoWorld();
    const sales = as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Khách R', phone: '0904 444 555', address: 'Q7' }, { acknowledgedDuplicates: false, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: '2026-12-21T03:00:00.000Z', recorded_by: 'demo-sales-1' } });
    const sv = surveyFor(lead.id, 'demo-sales-1', '2026-12-21T03:00:00.000Z');
    await sales.saveSurvey(sv);
    const q = await sales.issueQuote(lead.id, 30);
    const now = projectRisks({ consentGiven: true, survey: sv, latest: q.snapshot, todayLocal: '2026-12-22' }).map((r) => r.code);
    expect(now).toContain('quote_pending');
    expect(now).toContain('demo_data');
    const later = projectRisks({ consentGiven: true, survey: sv, latest: q.snapshot, todayLocal: '2027-02-01' }).map((r) => r.code);
    expect(later).toContain('quote_expired');
  });
});

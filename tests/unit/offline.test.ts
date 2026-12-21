import { DraftVault, MemoryKeyValue, resolveConflict, syncDraft, type SurveyGateway } from '../../src/data/offlineDrafts';
import { emptySurvey, type Survey } from '../../src/domain/survey';

function gateway(initial: Survey | null) {
  let server = initial;
  const gw: SurveyGateway = { getSurvey: async () => server, saveSurvey: async (s) => { server = { ...s, updated_at: '2026-12-21T10:00:00.000Z' }; return server; } };
  return { gw, current: () => server, set: (s: Survey) => { server = s; } };
}
const survey = (id: string, updated: string, address = 'A') => ({ ...emptySurvey(id, 'T', 'L1', 'u', updated), site: { ...emptySurvey(id, 'T', 'L1', 'u', updated).site, address } });

describe('offline survey drafts', () => {
  it('stores drafts encrypted (no readable PII at rest) and round-trips them', async () => {
    const kv = new MemoryKeyValue();
    const v = new DraftVault(kv);
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'u', baseUpdatedAt: null, savedAt: 'now', survey: survey('S1', 't', '12 Lê Lợi, Quận 1, 0901234567') });
    const raw = JSON.stringify(await v.raw('u', 'L1'));
    expect(raw).not.toContain('Lê Lợi');
    expect(raw).not.toContain('0901234567');
    expect((await v.get('u', 'L1'))!.survey.site.address).toContain('Lê Lợi');
    const key = await kv.get('key') as CryptoKey;
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toBeTruthy();
  });
  it('tampered ciphertext is rejected, and wipe removes drafts and the key', async () => {
    const kv = new MemoryKeyValue();
    const v = new DraftVault(kv);
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'u', baseUpdatedAt: null, savedAt: 'now', survey: survey('S1', 't') });
    const sealed = await kv.get('draft:u:L1') as { data: number[] };
    sealed.data[0] = (sealed.data[0]! + 1) % 256;
    await expect(v.get('u', 'L1')).rejects.toBeTruthy();
    await v.wipe();
    expect(await kv.keys()).toEqual([]);
  });
  it('syncs when the server copy is unchanged; reports a conflict when it changed; resolves explicitly', async () => {
    const base = survey('S1', '2026-12-21T08:00:00.000Z');
    const g = gateway(base);
    const v = new DraftVault(new MemoryKeyValue());
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'u', baseUpdatedAt: base.updated_at, savedAt: 'x', survey: { ...base, site: { ...base.site, address: 'mine' } } });
    expect((await syncDraft(g.gw, v, 'u', 'L1')).status).toBe('synced');
    expect(g.current()!.site.address).toBe('mine');
    expect((await syncDraft(g.gw, v, 'u', 'L1')).status).toBe('none');
    // conflict: someone else saved after the draft was based on the server copy
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'u', baseUpdatedAt: '2026-12-21T09:00:00.000Z', savedAt: 'x', survey: { ...base, site: { ...base.site, address: 'offline edit' } } });
    g.set({ ...g.current()!, updated_at: '2026-12-21T09:30:00.000Z', site: { ...base.site, address: 'colleague edit' } });
    const c = await syncDraft(g.gw, v, 'u', 'L1');
    expect(c.status).toBe('conflict');
    expect(g.current()!.site.address).toBe('colleague edit'); // nothing overwritten silently
    expect((await resolveConflict(g.gw, v, 'u', 'L1', 'server'))!.site.address).toBe('colleague edit');
    expect(await v.get('u', 'L1')).toBeNull();
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'u', baseUpdatedAt: '2026-12-21T09:00:00.000Z', savedAt: 'x', survey: { ...base, site: { ...base.site, address: 'offline edit' } } });
    expect((await resolveConflict(g.gw, v, 'u', 'L1', 'mine'))!.site.address).toBe('offline edit');
  });
  it('drafts are per user: another user on the same device cannot read them', async () => {
    const v = new DraftVault(new MemoryKeyValue());
    await v.put({ leadId: 'L1', surveyId: 'S1', uid: 'a', baseUpdatedAt: null, savedAt: 'x', survey: survey('S1', 't') });
    expect(await v.get('b', 'L1')).toBeNull();
    expect(await v.list('b')).toEqual([]);
    expect(await v.list('a')).toEqual(['L1']);
  });
});

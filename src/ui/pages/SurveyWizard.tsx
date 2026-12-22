import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getLocale, t, type MessageKey } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Issues, NumberInput, Select, TextInput } from '../components';
import { fmtDateTime, vnd } from '../format';
import { stateLabel, tierLabel, tx } from '../../i18n/stored';
import { RoofPlaneEditor } from '../RoofPlaneEditor';
import { tariffName } from '../tariffLabels';
import type { TariffDoc } from '../../domain/server';
import { FollowupPanel } from '../FollowupPanel';
import { InstallChoicePanel, InstallEstimateList } from '../InstallPrices';
import { Co2Line } from '../EsgCards';
import type { GridFactor } from '../../domain/esg';
import type { InstallChoice, InstallPriceDoc } from '../../domain/installPrices';
import { QuoteVersions } from '../QuoteVersions';
import { CashflowChart, MonthlyBars, RoofLayoutSvg, SocChart } from '../charts';
import { previewOptions } from '../../data/service';
import { emptySurvey, parseMapsUrl, validateSite, validateBill, type BillEntry, type Survey } from '../../domain/survey';
import { BILL_FIELDS, INTERVAL_FIELDS, importBills, importInterval, parseCsv, suggestMapping, toHourly } from '../../domain/csv';
import { uuid, sha256Bytes } from '../../domain/canonical';
import { demoYield } from '../../fixtures/demo';
import { fetchYieldWithFallback } from '../../data/pvgisClient';
import { extractBillOnServer } from '../../data/ocrClient';
import { extractionToBill } from '../../domain/ocr';
import { addDays, localDate } from '../../engine/time';
import { last12Months, quickBills, type QuickUnit } from '../../domain/quickBills';
import type { Tariff } from '../../engine/tariff';
import { draftVault } from '../offline';
import { resolveConflict, syncDraft, type OfflineDraft } from '../../data/offlineDrafts';
import { simulatedBillOcr, simulatedPvgis, type SimulatedPvgisMode } from '../../data/simulated';
import type { EngineContext } from '../../domain/server';
import type { ModuleSpec, RoofPlaneInput } from '../../engine';

const num = (v: number, digits = 0): string => v.toLocaleString(getLocale() === 'vi' ? 'vi-VN' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Five screens for the rep: site, roof, consumption, options (with optional goals), quote. Stored steps 1 and 5 open as 2 and 6. */
const STEPS = [2, 3, 4, 6, 7] as const;
const uiStep = (n: number) => (n <= 2 ? 2 : n === 5 ? 6 : n);

export function SurveyWizard() {
  const { id = '' } = useParams();
  const { service, mode } = useApp();
  const [simMode, setSimMode] = useState<SimulatedPvgisMode>('ok');
  const [simOffline, setSimOffline] = useState(false);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ draft: OfflineDraft; server: Survey } | null>(null);
  const pending = useAsync(() => draftVault.get(service.session.uid, id).catch(() => null), [service, id, offlineNote]);
  const lead = useAsync(() => service.getLead(id), [service, id]);
  const loaded = useAsync(() => service.getSurvey(id), [service, id]);
  const catalog = useAsync(() => service.listCatalog(), [service]);
  const tariffs = useAsync(() => service.listTariffs(), [service]);
  const installs = useAsync(() => service.listInstallPrices().catch(() => []), [service]);
  const grid = useAsync(() => service.getGridFactor().catch(() => null), [service]);
  const [edited, setS] = useState<Survey | null>(null);
  const [newId] = useState(() => uuid());
  const [createdAt] = useState(() => new Date().toISOString());
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [ctx, setCtx] = useState<EngineContext | null>(null);
  const [validity, setValidity] = useState(30);
  const [discount, setDiscount] = useState<number | null>(null);
  const [discountReason, setDiscountReason] = useState('');
  const [issued, setIssued] = useState<{ report: string; hash: string } | null>(null);
  const [quoteKey, setQuoteKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<Array<{ name: string; url: string; sha: string }>>([]);

  const s: Survey | null = edited ?? (loaded.loading || !lead.data ? null : loaded.data ?? emptySurvey(newId, service.session.tenantId, id, lead.data.owner_uid, createdAt));

  if (!s || !lead.data) return <><ErrorBox error={lead.error ?? loaded.error} /><p>{t('app.loading')}</p></>;
  const module = catalog.data?.find((c) => c.approved && c.spec?.category === 'module')?.spec as ModuleSpec | undefined;
  const update = (patch: Partial<Survey>) => setS({ ...s, ...patch });

  async function keepOffline(next: Survey, why: string) {
    await draftVault.put({ leadId: id, surveyId: next.id, uid: service.session.uid, baseUpdatedAt: loaded.data?.updated_at ?? null, savedAt: new Date().toISOString(), survey: next });
    setS(next);
    setOfflineNote(t('survey.offline.saved', { why }));
  }
  async function save(next: Survey = s!) {
    setErr(null);
    const offline = simOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (offline) { await keepOffline(next, simOffline ? t('survey.offline.simulated') : t('survey.offline.noConnection')); return null; }
    try { const saved = await service.saveSurvey(next); setS(saved); setSavedAt(saved.updated_at); return saved; } catch (e) {
      const network = /network|unavailable|offline|failed to fetch/i.test(e instanceof Error ? e.message : String(e));
      if (network) { await keepOffline(next, t('survey.offline.noConnection')); return null; }
      setErr(e); return null;
    }
  }
  async function syncNow() {
    setErr(null);
    try {
      const r = await syncDraft(service, draftVault, service.session.uid, id);
      if (r.status === 'conflict') setConflict({ draft: r.draft!, server: r.server! });
      else if (r.status === 'synced') { setS(r.saved!); setSavedAt(r.saved!.updated_at); setOfflineNote(null); loaded.reload(); }
    } catch (e) { setErr(e); }
  }
  async function resolve(choice: 'mine' | 'server') {
    const r = await resolveConflict(service, draftVault, service.session.uid, id, choice);
    setConflict(null); setOfflineNote(null);
    if (r) { setS(r); setSavedAt(r.updated_at); }
    loaded.reload();
  }
  /** Fill missing roof yields automatically (DEMO: simulated PVGIS; official app: PVGIS or its cached grid). */
  async function withYields(next: Survey): Promise<Survey> {
    if (next.site.lat === null || next.site.lon === null) return next;
    const yields = { ...next.yields };
    const failed: string[] = [];
    for (const r of next.roofPlanes) {
      if (yields[r.id]) continue;
      const params = { lat: next.site.lat, lon: next.site.lon, tiltDeg: r.tiltDeg, azimuthDeg: r.azimuthDeg, lossesPct: 14 };
      const y = mode === 'firebase' ? await fetchYieldWithFallback(params) : await simulatedPvgis(params, simMode);
      if (y.ok) yields[r.id] = y.yield; else failed.push(`${r.label}: ${y.message}`);
    }
    if (failed.length) setErr(new Error(failed.join(' ')));
    return { ...next, yields };
  }
  async function go(target: number) {
    let next: Survey = { ...s!, step: target };
    if (target === 4 && !next.tariffId && next.site.buildingType === 'house') {
      const res = tariffOptions(tariffs.data ?? []).find((o) => /^(EVN-SH-|DEMO-RES)/.test(o.value));
      if (res) next = { ...next, tariffId: res.value };
    }
    if (target > 3 && next.roofPlanes.some((r) => !next.yields[r.id])) { setBusy(true); next = await withYields(next); setBusy(false); }
    const saved = await save(next);
    if (!saved) return;
    setCtx(null);
    if (uiStep(target) === 6 && saved.roofPlanes.length > 0) { setBusy(true); try { setCtx(await previewOptions(service, saved)); } catch (e) { setErr(e); } setBusy(false); }
  }
  async function runOptions() { setBusy(true); setErr(null); const saved = await save(); if (saved) { try { setCtx(await previewOptions(service, saved)); } catch (e) { setErr(e); } } setBusy(false); }

  const step = uiStep(s.step);
  const idx = STEPS.indexOf(step as (typeof STEPS)[number]);
  const siteIssues = validateSite(s.site);
  return (
    <>
      <Link to={`/leads/${id}`}>← {lead.data.customer_name}</Link>
      <h1>{t('survey.title')}</h1>
      <nav className="stepper" aria-label={t('survey.step', { n: idx + 1 })}>
        {STEPS.map((n, i) => <button key={n} aria-current={n === step ? 'step' : undefined} onClick={() => go(n)}>{i + 1}. {t(`survey.steps.${n}` as MessageKey)}</button>)}
      </nav>
      <p className="muted" role="status">{t('survey.step', { n: idx + 1 })}{busy ? ` · ${t('survey.working')}` : ''}{savedAt ? ` · ${t('survey.savedAt', { time: fmtDateTime(savedAt) })}` : ''}</p>
      <ErrorBox error={err} />
      {mode === 'demo' && <label className="check"><input type="checkbox" checked={simOffline} onChange={(e) => setSimOffline(e.target.checked)} /> {t('survey.offline.simulate')}</label>}
      {(offlineNote || pending.data) && !conflict && (
        <div className="alert warn" role="status">
          {offlineNote ?? t('survey.offline.found', { time: fmtDateTime(pending.data!.savedAt) })}
          {!simOffline && <div className="actions"><button onClick={() => void syncNow()}>{t('survey.offline.sync')}</button></div>}
        </div>
      )}
      {conflict && (
        <div className="alert error" role="alert">
          {t('survey.offline.conflict', { mine: fmtDateTime(conflict.draft.savedAt), server: fmtDateTime(conflict.server.updated_at) })}
          <div className="actions"><button onClick={() => void resolve('server')}>{t('survey.offline.keepServer')}</button><button className="danger" onClick={() => void resolve('mine')}>{t('survey.offline.keepMine')}</button></div>
        </div>
      )}

      {step === 2 && (
        <section className="card">
          <h2>{t('survey.steps.2')}</h2>
          {!lead.data.consent?.given && <p className="alert warn">{t('leads.consentMissing')} <Link to={`/leads/${id}`}>{t('leads.recordConsent')}</Link></p>}
          <TextInput label={t('survey.site.address')} value={s.site.address || lead.data.address} onChange={(v) => update({ site: { ...s.site, address: v } })} />
          <div className="row">
            <TextInput label={t('survey.site.maps')} hint={t('survey.site.mapsHint')} value={s.site.mapsUrl} onChange={(v) => { const c = parseMapsUrl(v); update({ site: { ...s.site, mapsUrl: v, ...(c ? { lat: c.lat, lon: c.lon } : {}) } }); }} />
            <button onClick={() => { const c = parseMapsUrl(s.site.mapsUrl); if (c) update({ site: { ...s.site, lat: c.lat, lon: c.lon } }); else setErr(new Error('No coordinates found in this link. Open the place in Google Maps and copy the full URL, or enter coordinates.')); }}>{t('survey.site.useMaps')}</button>
          </div>
          <button className="primary" onClick={() => navigator.geolocation?.getCurrentPosition((p) => update({ site: { ...s.site, lat: Math.round(p.coords.latitude * 1e6) / 1e6, lon: Math.round(p.coords.longitude * 1e6) / 1e6, gpsAccuracyM: Math.round(p.coords.accuracy), gpsCapturedAt: new Date().toISOString() } }), (e) => setErr(new Error(`GPS unavailable: ${e.message}. Enter coordinates or a Maps link.`)), { enableHighAccuracy: true, timeout: 15000 })}>{t('survey.site.gps')}</button>
          {s.site.gpsAccuracyM !== null && <p className="muted">{t('survey.site.accuracy', { m: s.site.gpsAccuracyM })}</p>}
          <div className="grid2">
            <NumberInput label={t('survey.site.lat')} required min={-90} max={90} value={s.site.lat} onChange={(v) => update({ site: { ...s.site, lat: v } })} />
            <NumberInput label={t('survey.site.lon')} required min={-180} max={180} value={s.site.lon} onChange={(v) => update({ site: { ...s.site, lon: v } })} />
            <Select label={t('survey.site.building')} value={s.site.buildingType} onChange={(v) => update({ site: { ...s.site, buildingType: v } })} options={['house', 'shophouse', 'factory', 'warehouse', 'office', 'farm', 'other'].map((v) => ({ value: v, label: t(`survey.site.type.${v}` as MessageKey) }))} />
            <NumberInput label={t('survey.site.exportLimit')} hint={t('survey.site.exportLimitHint')} value={s.site.exportLimitKw ?? null} min={0} step={0.1} onChange={(v) => update({ site: { ...s.site, exportLimitKw: v } })} />
            <Select label={t('survey.site.phase')} value={String(s.site.phase ?? '')} onChange={(v) => update({ site: { ...s.site, phase: v === '' ? null : (Number(v) as 1 | 3) } })} options={[{ value: '', label: '—' }, { value: '1', label: '1-phase' }, { value: '3', label: '3-phase' }]} />
          </div>
          <Issues issues={siteIssues} />
          <label className="field">{t('survey.site.photos')}<input type="file" accept="image/*" capture="environment" multiple onChange={async (e) => {
            const files = [...(e.target.files ?? [])];
            const out = [];
            for (const f of files) out.push({ name: f.name, url: URL.createObjectURL(f), sha: await sha256Bytes(new Uint8Array(await f.arrayBuffer())) });
            setPhotos([...photos, ...out]);
            update({ photos: [...s.photos, ...out.map((o) => `${o.name}#sha256=${o.sha}`)] });
          }} /><span className="hint">{t('survey.site.photoHint')}</span></label>
          <div className="thumbs">{photos.map((p) => <img key={p.sha} src={p.url} alt={p.name} />)}</div>
          {s.photos.length > 0 && <p className="muted">{s.photos.length} photo record(s) with SHA-256 fingerprints.</p>}
        </section>
      )}

      {step === 3 && (
        <section>
          <h2>{t('survey.steps.3')}</h2>
          {s.roofPlanes.map((r, i) => (
            <RoofPlaneEditor key={r.id} plane={r} module={module} yieldSource={s.yields[r.id]}
              onChange={(np) => update({ roofPlanes: s.roofPlanes.map((x, k) => (k === i ? np : x)) })}
              onRemove={() => { const y = { ...s.yields }; delete y[r.id]; update({ roofPlanes: s.roofPlanes.filter((_, k) => k !== i), yields: y }); }}
              onYieldDemo={() => update({ yields: { ...s.yields, [r.id]: demoYield(s.site.lat ?? 10.8, s.site.lon ?? 106.7, r.tiltDeg, r.azimuthDeg) } })}
              onYieldManual={(monthly, note) => update({ yields: { ...s.yields, [r.id]: { kind: 'manual', monthlyKwhPerKwp: monthly, lossesPct: 0, datasetVersion: null, fetchedAt: new Date().toISOString(), cacheKey: null, inputs: { lat: s.site.lat ?? NaN, lon: s.site.lon ?? NaN, tiltDeg: r.tiltDeg, azimuthDeg: r.azimuthDeg }, note: `Manual entry by ${service.session.displayName}: ${note}`, state: 'UNVERIFIED' } } })}
              onYieldPvgis={async () => {
                const saved = await save(); // the survey is saved BEFORE any external call
                if (!saved) return;
                const params = { lat: s.site.lat ?? NaN, lon: s.site.lon ?? NaN, tiltDeg: r.tiltDeg, azimuthDeg: r.azimuthDeg, lossesPct: 14 };
                const y = mode === 'firebase' ? await fetchYieldWithFallback(params) : await simulatedPvgis(params, simMode);
                if (y.ok) { setErr(null); update({ yields: { ...saved.yields, [r.id]: y.yield } }); } else setErr(new Error(`${y.message} The survey is saved; enter the yield manually or use DEMO.`));
              }}
              pvgisLabel={mode === 'firebase' ? undefined : t('survey.roof.yieldPvgisSim')}
            />
          ))}
          {mode === 'demo' && <Select label={t('survey.roof.simMode')} value={simMode} onChange={setSimMode} options={[{ value: 'ok', label: t('survey.roof.sim.ok') }, { value: 'timeout', label: t('survey.roof.sim.timeout') }, { value: 'server_error', label: t('survey.roof.sim.server_error') }]} />}
          <button className="primary" onClick={() => { const pid = uuid(); const plane: RoofPlaneInput = { id: pid, label: `Roof ${s.roofPlanes.length + 1}`, geometry: { kind: 'rect', lengthM: 10, widthM: 6 }, tiltDeg: 10, azimuthDeg: 180, material: 'metal sheet', setbackM: 0.5, obstacles: [], corridors: [], shadingLoss: 0, measurementSource: 'tape_measured', confidence: 0.8 }; update({ roofPlanes: [...s.roofPlanes, plane] }); }}>{t('survey.roof.add')}</button>
        </section>
      )}

      {step === 4 && <BillsStep ocr={mode === 'firebase' ? 'server' : 'simulated'} leadId={id} s={s} update={update} tariffs={tariffOptions(tariffs.data ?? [])} docs={tariffs.data ?? []} confirmer={service.session.uid} />}

      {step === 6 && (
        <section>
          <h2>{t('survey.steps.6')}</h2>
          <details className="card">
          <summary>{t('survey.goals.optional')}</summary>
          <div className="grid2">
            <NumberInput label={t('survey.goals.budget')} min={0} value={s.goals.budgetVnd} onChange={(v) => update({ goals: { ...s.goals, budgetVnd: v } })} />
            <Select label={t('survey.goals.priority')} value={s.goals.priority} onChange={(v) => update({ goals: { ...s.goals, priority: v } })} options={(['savings', 'balanced', 'backup'] as const).map((p) => ({ value: p, label: t(`survey.goals.priority.${p}`) }))} />
            <NumberInput label={t('survey.goals.critical')} min={0} value={s.goals.criticalLoadKw} onChange={(v) => update({ goals: { ...s.goals, criticalLoadKw: v } })} />
            <NumberInput label={t('survey.goals.hours')} min={0} value={s.goals.backupHours} onChange={(v) => update({ goals: { ...s.goals, backupHours: v } })} />
          </div>
          <label className="check"><input type="checkbox" checked={s.goals.wantsExpansion} onChange={(e) => update({ goals: { ...s.goals, wantsExpansion: e.target.checked } })} /> {t('survey.goals.expansion')}</label>
          <label className="field">{t('survey.goals.notes')}<textarea value={s.goals.notes} onChange={(e) => update({ goals: { ...s.goals, notes: e.target.value } })} /></label>
        </details>
          <InstallChoicePanel s={s} update={update} lines={installs.data ?? []} />
          <button className={ctx ? '' : 'primary'} disabled={busy} onClick={() => void runOptions()}>{t(ctx ? 'survey.options.rerun' : 'survey.options.run')}</button>
          {ctx && <OptionsView ctx={ctx} installs={installs.data ?? []} install={s.install} gridFactor={grid.data?.factor} />}
        </section>
      )}

      {step === 7 && (
        <section>
          <h2>{t('survey.steps.7')}</h2>
          <div className="card">
            <NumberInput label={t('survey.quote.validity')} min={1} max={90} value={validity} onChange={(v) => setValidity(v ?? 30)} />
            <div className="row">
              <NumberInput label={t('survey.quote.discount')} min={0} step={100000} value={discount} onChange={setDiscount} hint={t('survey.quote.discountHint')} />
              {(discount ?? 0) > 0 && <TextInput label={t('survey.quote.discountReason')} value={discountReason} onChange={setDiscountReason} required />}
            </div>
            <button className="primary" disabled={busy} onClick={async () => { setBusy(true); setErr(null); const saved = await save(); if (saved) { try { if (saved.status !== 'complete') await service.saveSurvey({ ...saved, status: 'complete' }); const q = await service.issueQuote(id, validity, undefined, (discount ?? 0) > 0 ? { vnd: Math.round(discount ?? 0), reason: discountReason } : null); setIssued({ report: q.snapshot.report_id, hash: q.content_hash }); setQuoteKey((k) => k + 1); lead.reload(); } catch (e) { setErr(e); } } setBusy(false); }}>{t('survey.quote.issue')}</button>
            {issued && <p className="alert ok" role="status">{t('survey.quote.issued', { report: issued.report, hash: issued.hash.slice(0, 16) + '…' })}</p>}
            <QuoteVersions leadId={id} refreshKey={quoteKey} />
          </div>
          <p>{t('survey.quote.followupHint')}</p>
          <FollowupPanel leadId={id} refreshKey={quoteKey} closed={['won', 'lost', 'disqualified'].includes(lead.data.status)} />
          {!issued && <button onClick={async () => { const saved = await save(); if (saved) { try { await service.completeSurvey(saved); lead.reload(); setSavedAt(new Date().toISOString()); } catch (e) { setErr(e); } } }}>{t('survey.complete')}</button>}
        </section>
      )}

      <div className="sticky-actions">
        <button disabled={idx <= 0 || busy} onClick={() => go(STEPS[idx - 1]!)}>{t('app.back')}</button>
        <button onClick={() => save()}>{t('app.saveDraft')}</button>
        <button className="primary" disabled={idx >= STEPS.length - 1 || busy} onClick={() => go(STEPS[idx + 1]!)}>{t('app.next')}</button>
      </div>
    </>
  );
}

function BillsStep({ s, update, tariffs, docs, confirmer, ocr, leadId }: { s: Survey; update: (p: Partial<Survey>) => void; tariffs: Array<{ value: string; label: string }>; docs: TariffDoc[]; confirmer: string; ocr: 'server' | 'simulated'; leadId: string }) {
  const [csvErr, setCsvErr] = useState<string | null>(null);
  const setBill = (i: number, patch: Partial<BillEntry>) => update({ bills: s.bills.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
  return (
    <section className="card">
      <h2>{t('survey.steps.4')}</h2>
      <Select label={t('survey.bills.tariff')} value={s.tariffId} onChange={(v) => update({ tariffId: v })} options={[{ value: '', label: '—' }, ...tariffs]} />
      <QuickBills s={s} update={update} docs={docs} uid={confirmer} />
      <details>
      <summary>{t('survey.bills.detailed', { n: s.bills.length })}</summary>
      <p className="muted">{t('survey.bills.recommend', { n: s.bills.length })}</p>
      {s.bills.map((b, i) => {
        const issues = validateBill(b);
        return (
          <div key={b.id} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
            <TextInput label={t('survey.bills.start')} type="date" value={b.periodStart} onChange={(v) => setBill(i, { periodStart: v })} />
            <TextInput label={t('survey.bills.end')} type="date" value={b.periodEnd} onChange={(v) => setBill(i, { periodEnd: v })} />
            <NumberInput label={t('survey.bills.kwh')} min={0} value={b.kwh} onChange={(v) => setBill(i, { kwh: v ?? NaN })} />
            <NumberInput label={t('survey.bills.amount')} min={0} value={b.totalVnd} onChange={(v) => setBill(i, { totalVnd: v ?? NaN })} />
            <span className="badge">{t(`survey.bills.src.${b.source}` as MessageKey)}</span>
            {b.source === 'ocr' && !b.confirmedBy && <button onClick={() => setBill(i, { confirmedBy: confirmer, confirmedAt: new Date().toISOString() })}>{t('survey.bills.confirm')}</button>}
            <button className="danger" onClick={() => update({ bills: s.bills.filter((_, k) => k !== i) })}>{t('app.remove')}</button>
            {issues.length > 0 && <div style={{ flexBasis: '100%' }}><Issues issues={issues} /></div>}
          </div>
        );
      })}
      <div className="actions">
        <button className="primary" onClick={() => update({ bills: [...s.bills, { id: uuid(), periodStart: '', periodEnd: '', kwh: NaN, totalVnd: NaN, tariffId: s.tariffId, source: 'manual', ocrConfidence: null, confirmedBy: confirmer, confirmedAt: new Date().toISOString() }] })}>{t('survey.bills.add')}</button>
      </div>
      {(
        <label className="field">{ocr === 'server' ? t('survey.bills.ocr') : t('survey.bills.ocrSim')}<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          const last = s.bills.filter((b) => b.periodEnd).map((b) => b.periodEnd).sort().pop();
          const start = last ? addDays(last, 1) : `${localDate(new Date()).slice(0, 7)}-01`;
          const r = ocr === 'server' ? await extractBillOnServer(f, leadId) : await simulatedBillOcr(f, { start, end: `${start.slice(0, 8)}28` });
          if (!r.ok) { setCsvErr(r.error); return; }
          setCsvErr(null);
          update({ bills: [...s.bills, extractionToBill(uuid(), r.value, s.tariffId)] });
        }} /><span className="hint">{t('survey.bills.ocrHint')}</span></label>
      )}
      <label className="field">{t('survey.bills.csv')}<input type="file" accept=".csv,text/csv" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        const rows = parseCsv(await f.text());
        const r = importBills(rows, suggestMapping(rows[0] ?? [], BILL_FIELDS));
        if (r.errors.length) { setCsvErr(r.errors.slice(0, 5).map((x) => `Row ${x.row} ${x.field}: ${x.message}`).join('; ')); return; }
        setCsvErr(null);
        update({ bills: [...s.bills, ...r.bills.map((b) => ({ id: uuid(), periodStart: b.periodStart, periodEnd: b.periodEnd, kwh: b.kwh, totalVnd: b.totalVnd, tariffId: b.tariffId || s.tariffId, source: 'csv' as const, ocrConfidence: null, confirmedBy: b.confirmedBy ?? confirmer, confirmedAt: new Date().toISOString() }))] });
      }} /></label>
      <label className="field">{t('survey.bills.interval')}<input type="file" accept=".csv,text/csv" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        const rows = parseCsv(await f.text());
        const r = importInterval(rows, suggestMapping(rows[0] ?? [], INTERVAL_FIELDS));
        if (!r.data) { setCsvErr(r.errors.slice(0, 5).map((x) => `Row ${x.row} ${x.field}: ${x.message}`).join('; ')); return; }
        setCsvErr(null);
        update({ interval: { startIso: r.data.startIso, intervalMinutes: r.data.intervalMinutes, hourly: toHourly(r.data.values, r.data.intervalMinutes), source: `${f.name} (${r.data.intervalMinutes}-min, ${r.data.flagged} flagged)` } });
      }} /></label>
      {csvErr && <p className="alert error" role="alert">{csvErr}</p>}
      {s.interval && <p className="muted">{t('survey.bills.intervalLoaded', { n: s.interval.hourly.length, start: s.interval.startIso })}</p>}
      </details>
    </section>
  );
}

function OptionsView({ ctx, installs, install, gridFactor }: { ctx: EngineContext; installs: InstallPriceDoc[]; install: InstallChoice | null | undefined; gridFactor: GridFactor | undefined }) {
  const out = ctx.out;
  return (
    <>
      {out.blocked && <p className="alert error">{t('survey.options.blocked')}</p>}
      <Issues issues={out.issues} />
      {out.missingData.length > 0 && <div className="alert info"><strong>{t('survey.options.missing')}:</strong><ul>{out.missingData.map((m) => <li key={m}>{tx(m)}</li>)}</ul></div>}
      {!out.blocked && <p className="muted">{t('survey.options.evaluated', { valid: out.validCandidates, evaluated: out.candidatesEvaluated })}</p>}
      <div className="options">
        {out.options.map((o) => {
          const c = o.candidate;
          return (
            <article key={o.tier} className="card option" aria-label={o.tier}>
              <h3>{tierLabel(o.tier).toUpperCase()} {(ctx.pricebook?.demo || ctx.tariffDoc.tariff.demo) && <span className="badge demo">DEMO</span>}</h3>
              <p className="muted">{tx(o.objective)}</p>
              {c && (
                <dl className="kv">
                  <dt>{t('survey.options.pv')}</dt><dd>{c.moduleCount} × {c.module.sku} = {num(c.dcKwp, 2)} kWp</dd>
                  <dt>{t('survey.options.inverter')}</dt><dd>{c.inverterCount} × {c.inverter.sku}</dd>
                  <dt>{t('survey.options.strings')}</dt><dd>{c.stringPlan.planes.map((sp) => t('survey.options.stringLine', { roof: ctx.input.planes.find((p) => p.id === sp.planeId)?.label ?? sp.planeId, strings: sp.strings, modules: sp.modulesPerString, mppts: sp.mppts })).join('; ')}</dd>
                  {c.bess && <><dt>{t('survey.options.battery')}</dt><dd>{c.bess.units} × {c.bess.spec.sku}</dd></>}
                  <dt>{t('survey.options.yield')}</dt><dd>{num(Math.round(c.annualPvKwh))} {t('survey.options.kwhPerYear')}</dd>
                  <dt>{t('survey.options.selfSufficiency')}</dt><dd>{c.selfSufficiencyRatio === null ? '—' : `${Math.round(c.selfSufficiencyRatio * 100)}%`}</dd>
                  {c.annualCurtailedKwh > 0 && <><dt>{t('survey.options.curtailed')}</dt><dd>{num(Math.round(c.annualCurtailedKwh))} {t('survey.options.kwhPerYear')}</dd></>}
                  {c.bessDispatch && <><dt>{t('survey.options.batterySavings')}</dt><dd>{vnd(c.bessDispatch.year1SavingsVnd)} <span className="badge warn">{stateLabel(c.bessDispatch.state)}</span></dd></>}
                  <dt>{t('survey.options.selfUse')}</dt><dd>{c.selfConsumptionRatio === null ? '—' : `${Math.round(c.selfConsumptionRatio * 100)}%`} {c.selfUseState !== 'VERIFIED' && <span className="badge warn">{stateLabel(c.selfUseState)}</span>}</dd>
                  <Co2Line annualSelfKwh={c.annualSelfKwh} factor={gridFactor} years={ctx.input.finance.years} degradation={ctx.input.finance.pvDegradationPctPerYear} />
                  <dt>{t('survey.options.capex')}</dt><dd>{vnd(c.capex.totalVnd)}</dd>
                  <dt>{t('survey.options.year1')}</dt><dd>{vnd(c.year1SavingsVnd)}</dd>
                  <dt>NPV</dt><dd>{vnd(c.finance.npvVnd)}</dd>
                  <dt>IRR</dt><dd>{c.finance.irr.irrPct === null ? '—' : `${num(c.finance.irr.irrPct, 1)}%`}</dd>
                  <dt>{t('survey.options.payback')}</dt><dd>{c.finance.simplePaybackYears === null ? '—' : t('survey.options.years', { n: num(c.finance.simplePaybackYears, 1) })}</dd>
                </dl>
              )}
              {c && <InstallEstimateList lines={installs} choice={install} kwp={c.dcKwp} />}
              <ul>{o.explanation.map((e, i) => <li key={i} className="muted">{tx(e)}</li>)}</ul>
              {c && (
                <details>
                  <summary>{t('survey.options.details')}</summary>
                  {c.layout.map((l) => {
                    const plane = ctx.input.planes.find((p) => p.id === l.planeId);
                    return plane ? <RoofLayoutSvg key={l.planeId} plane={plane} placements={l.placements} /> : null;
                  })}
                  <MonthlyBars pv={c.monthlyPvKwh} load={ctx.input.load.monthlyKwh} />
                  <CashflowChart capexVnd={c.capex.totalVnd} flows={c.finance.flows} />
                  {c.bessDispatch && <SocChart avg={c.bessDispatch.avgSocByHourKwh} capacityKwh={c.bessDispatch.capacityKwh} />}
                  <table className="sens">
                    <caption className="muted">{t('survey.options.sensitivity')}</caption>
                    <thead><tr><th>{t('survey.options.sensChange')}</th><th>-20%</th><th>-10%</th><th>+10%</th><th>+20%</th></tr></thead>
                    <tbody>
                      {(['yield', 'electricity_price', 'capex'] as const).map((v) => (
                        <tr key={v}><td>{t(`survey.options.sens.${v}` as MessageKey)}</td>{[-20, -10, 10, 20].map((p) => <td key={p}>{vnd(c.sensitivity.find((r) => r.variable === v && r.changePct === p)?.npvVnd ?? 0)}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </article>
          );
        })}
      </div>
      <details className="card"><summary>{t('survey.options.assumptions')}</summary><ul>{ctx.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></details>
    </>
  );
}

/** Tariffs in force today (one per customer group); the quote itself uses the version effective on its date. */
function tariffOptions(docs: TariffDoc[]): Array<{ value: string; label: string }> {
  const today = localDate(new Date());
  const live = docs.filter((d) => !d.wholesale && (!d.family || (d.tariff.effectiveFrom <= today && (d.tariff.effectiveTo === null || d.tariff.effectiveTo >= today))));
  return live.sort((a, b) => (a.tariff.demo ? 1 : 0) - (b.tariff.demo ? 1 : 0) || tariffName(a).localeCompare(tariffName(b)))
    .map((x) => ({ value: x.id, label: `${tariffName(x)}${x.tariff.demo ? ' (DEMO)' : x.tariff.reviewedBy ? '' : ` (${t('data.tariffs.unreviewed')})`}` }));
}

/** One figure per month (or one average for all), as the customer remembers it: money or kWh. */
function QuickBills({ s, update, docs, uid }: { s: Survey; update: (p: Partial<Survey>) => void; docs: TariffDoc[]; uid: string }) {
  const months = last12Months(localDate(new Date()));
  const [unit, setUnit] = useState<QuickUnit>('vnd');
  const [vals, setVals] = useState<Array<number | null>>(() => Array(12).fill(null));
  const [avg, setAvg] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const doc = docs.find((d) => d.id === s.tariffId);
  const apply = () => {
    if (!doc) { setMsg(t('survey.quick.needTariff')); return; }
    const bills = quickBills({ today: localDate(new Date()), unit, values: vals, tariff: doc.tariff as Tariff, tariffId: s.tariffId, uid, now: new Date().toISOString(), newId: uuid });
    if (!bills.length) { setMsg(t('survey.quick.empty')); return; }
    update({ bills: [...s.bills.filter((b) => !b.estimate), ...bills] });
    setMsg(t('survey.quick.done', { n: bills.length }));
  };
  return (
    <div className="card quick">
      <h3>{t('survey.quick.title')}</h3>
      <p className="muted">{t('survey.quick.hint')}</p>
      <div className="row">
        <Select label={t('survey.quick.unit')} value={unit} onChange={setUnit} options={[{ value: 'vnd' as const, label: t('survey.quick.unit.vnd') }, { value: 'kwh' as const, label: t('survey.quick.unit.kwh') }]} />
        <NumberInput label={t('survey.quick.avg')} min={0} value={avg} onChange={setAvg} />
        <button disabled={avg === null} onClick={() => setVals(Array(12).fill(avg))}>{t('survey.quick.fillAll')}</button>
      </div>
      <div className="grid-months">
        {months.map((m, i) => <NumberInput key={m.start} label={m.label} min={0} value={vals[i] ?? null} onChange={(v) => setVals(vals.map((x, k) => (k === i ? v : x)))} />)}
      </div>
      <button className="primary" onClick={apply}>{t('survey.quick.apply')}</button>
      {msg && <p className="muted" role="status">{msg}</p>}
    </div>
  );
}

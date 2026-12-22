import { useState } from 'react';
import { t, type MessageKey } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';
import type { FinanceAssumptions } from '../engine/candidates';

type Field = 'years' | 'discountRatePct' | 'priceEscalationPct' | 'pvDegradationPctPerYear' | 'opexPctOfCapexPerYear'
  | 'opexEscalationPct' | 'contingencyPct' | 'assumedDaytimeLoadShare' | 'inverterReplacementYear';
const FIELDS: { key: Field; step: string }[] = [
  { key: 'years', step: '1' },
  { key: 'discountRatePct', step: '0.1' },
  { key: 'priceEscalationPct', step: '0.1' },
  { key: 'pvDegradationPctPerYear', step: '0.05' },
  { key: 'opexPctOfCapexPerYear', step: '0.1' },
  { key: 'opexEscalationPct', step: '0.1' },
  { key: 'contingencyPct', step: '0.5' },
  { key: 'assumedDaytimeLoadShare', step: '0.05' },
  { key: 'inverterReplacementYear', step: '1' },
];

function toForm(f: FinanceAssumptions): Record<Field, string> {
  return {
    years: String(f.years), discountRatePct: String(f.discountRatePct), priceEscalationPct: String(f.priceEscalationPct),
    pvDegradationPctPerYear: String(f.pvDegradationPctPerYear), opexPctOfCapexPerYear: String(f.opexPctOfCapexPerYear),
    opexEscalationPct: String(f.opexEscalationPct), contingencyPct: String(f.contingencyPct),
    assumedDaytimeLoadShare: String(f.assumedDaytimeLoadShare), inverterReplacementYear: f.inverterReplacementYear === null ? '' : String(f.inverterReplacementYear),
  };
}

/** CFO-owned finance assumptions used by every new quote (NPV, payback, IRR). */
export function FinanceSettingsCard() {
  const { service } = useApp();
  const fin = useAsync(() => service.getFinance(), [service]);
  return (
    <section className="card">
      <h2>{t('finance.title')}</h2>
      <p className="muted">{t('finance.note')}</p>
      {fin.data && (fin.data.set
        ? <p className="muted">{t('finance.setBy', { at: (fin.data.set_at ?? '').slice(0, 16).replace('T', ' ') })}</p>
        : <div className="alert warn">{t('finance.defaults')}</div>)}
      <ErrorBox error={fin.error} />
      {fin.data && <FinanceForm key={fin.data.set_at ?? 'defaults'} initial={fin.data.finance} onSaved={fin.reload} />}
    </section>
  );
}

function FinanceForm({ initial, onSaved }: { initial: FinanceAssumptions; onSaved: () => void }) {
  const { service, session } = useApp();
  const [form, setForm] = useState<Record<Field, string>>(() => toForm(initial));
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const canEdit = ['cfo', 'admin'].includes(session.role);

  const save = async () => {
    setErr(null); setSaved(false);
    try {
      const n = (k: Field) => Number(form[k]);
      await service.setFinance({
        years: n('years'), discountRatePct: n('discountRatePct'), priceEscalationPct: n('priceEscalationPct'),
        pvDegradationPctPerYear: n('pvDegradationPctPerYear'), opexPctOfCapexPerYear: n('opexPctOfCapexPerYear'),
        opexEscalationPct: n('opexEscalationPct'), contingencyPct: n('contingencyPct'), assumedDaytimeLoadShare: n('assumedDaytimeLoadShare'),
        inverterReplacementYear: form.inverterReplacementYear.trim() === '' ? null : n('inverterReplacementYear'),
      });
      setSaved(true); onSaved();
    } catch (e) { setErr(e); }
  };

  return (
    <>
      <ErrorBox error={err} />
      <div className="grid2">
        {FIELDS.map((f) => (
          <label key={f.key}>{t(`finance.f.${f.key}` as MessageKey)}
            <input type="number" step={f.step} value={form[f.key]} disabled={!canEdit}
              onChange={(e) => { setSaved(false); setForm({ ...form, [f.key]: e.target.value }); }} />
          </label>
        ))}
      </div>
      {canEdit && <button onClick={() => void save()}>{t('finance.save')}</button>}
      {saved && <span className="badge ok">{t('finance.saved')}</span>}
    </>
  );
}

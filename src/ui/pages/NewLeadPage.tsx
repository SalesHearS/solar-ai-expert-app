import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { ErrorBox, Select, TextInput } from '../components';
import { ValidationError } from '../../data/service';
import type { Consent } from '../../domain/types';

type Dup = { lead_id: string; score: number; reasons: string[] };

export function NewLeadPage() {
  const { service } = useApp();
  const nav = useNavigate();
  const [f, setF] = useState({ customer_name: '', phone: '', email: '', address: '', contact_person: '', lead_source: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dups, setDups] = useState<Dup[] | null>(null);
  const [ack, setAck] = useState(false);
  const [consent, setConsent] = useState(false);
  const [method, setMethod] = useState<Consent['method']>('verbal_recorded');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setDups(null); setAck(false); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setErrors({}); setBusy(true);
    try {
      if (dups === null) {
        const { duplicates } = await service.checkLead(f);
        if (duplicates.length) { setDups(duplicates); return; }
      }
      const c: Consent | null = consent ? { given: true, purpose_text: t('leads.consentText'), method, recorded_at: '', recorded_by: '' } : null;
      const lead = await service.createLead(f, { acknowledgedDuplicates: ack, consent: c ? { ...c, recorded_at: new Date().toISOString(), recorded_by: service.session.uid } : null });
      nav(`/leads/${lead.id}`);
    } catch (err) {
      if (err instanceof ValidationError) setErrors(err.fieldErrors); else setError(err);
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} noValidate>
      <h1>{t('leads.new')}</h1>
      <div className="card grid2">
        <TextInput label={t('leads.name')} name="customer_name" required value={f.customer_name} onChange={set('customer_name')} error={errors.customer_name} />
        <TextInput label={t('leads.phone')} name="phone" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} error={errors.phone} />
        <TextInput label={t('leads.email')} name="email" type="email" inputMode="email" value={f.email} onChange={set('email')} error={errors.email} />
        <TextInput label={t('leads.address')} name="address" value={f.address} onChange={set('address')} />
        <TextInput label={t('leads.contact')} name="contact_person" value={f.contact_person} onChange={set('contact_person')} />
        <TextInput label={t('leads.source')} name="lead_source" value={f.lead_source} onChange={set('lead_source')} />
      </div>
      <div className="card">
        <h2>{t('leads.consentTitle')}</h2>
        <p className="muted">{t('leads.consentText')}</p>
        <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {t('leads.consentGiven')}</label>
        {consent && <Select label={t('leads.consentMethod')} value={method} onChange={setMethod} options={(['verbal_recorded', 'written', 'electronic'] as const).map((m) => ({ value: m, label: t(`leads.consent.${m}`) }))} />}
      </div>
      {dups && dups.length > 0 && (
        <div className="card alert warn" role="alert">
          <h2>{t('leads.duplicatesTitle')}</h2>
          <p>{t('leads.duplicatesHelp')}</p>
          <ul>{dups.map((d) => <li key={d.lead_id}><a href={`/leads/${d.lead_id}`} target="_blank" rel="noreferrer">{d.lead_id.slice(0, 8)}</a> – {d.reasons.join(', ')} ({Math.round(d.score * 100)}%)</li>)}</ul>
          <label className="check"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> {t('leads.duplicatesAck')}</label>
          {errors.duplicates && <p className="err">{t('leads.errors.duplicatesNotAcknowledged')}</p>}
        </div>
      )}
      <ErrorBox error={error} />
      <div className="sticky-actions">
        <button type="submit" className="primary" disabled={busy || (dups !== null && dups.length > 0 && !ack)}>{t('leads.create')}</button>
        <button type="button" onClick={() => nav('/leads')}>{t('app.cancel')}</button>
      </div>
    </form>
  );
}

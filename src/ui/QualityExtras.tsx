import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, Select, TextInput } from './components';
import { fmtDateTime } from './format';
import { addDays, localDate } from '../engine/time';
import { supplierRating, type Supplier, type SupplierCategory, type SupplierScores, type SupplierStatus } from '../domain/quality';

const CATS: SupplierCategory[] = ['equipment', 'installation', 'logistics', 'other'];
const STATUSES: SupplierStatus[] = ['approved', 'conditional', 'blocked'];
const SCORE_KEYS: Array<keyof SupplierScores> = ['quality', 'delivery', 'price', 'documents'];
const today = () => localDate(new Date().toISOString());

/** Supplier register: who supplies equipment and installation work, how they were rated, and when to re-check. */
export function SuppliersSection() {
  const { service, session } = useApp();
  const list = useAsync(() => service.listSuppliers(), [service]);
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
  const can = ['cfo', 'engineer', 'manager', 'admin'].includes(session.role);
  return (
    <div className="card" aria-label={t('supplier.title')}>
      <h2>{t('supplier.title')}</h2>
      <p className="muted">{t('supplier.intro')}</p>
      <ErrorBox error={list.error} />
      {!list.data?.length && <p className="muted">{t('supplier.none')}</p>}
      <ul className="list">{(list.data ?? []).map((s) => {
        const due = s.next_review_local_date < today();
        return (
          <li key={s.id}>
            <strong>{s.name}</strong> <span className="badge">{t(`supplier.cat.${s.category}`)}</span> <span className={`badge ${s.status === 'approved' ? 'ok' : 'warn'}`}>{t(`supplier.status.${s.status}`)}</span> {due && <span className="badge warn">{t('supplier.reviewDue')}</span>}
            <div>{s.scope}</div>
            <div className="muted">{t('supplier.scoreLine', { avg: supplierRating(s.scores).avg, q: s.scores.quality, d: s.scores.delivery, p: s.scores.price, doc: s.scores.documents })} · {t('supplier.evaluated', { at: fmtDateTime(s.evaluated_at), next: s.next_review_local_date })}</div>
            {s.note && <div className="muted">{s.note}</div>}
            {can && <button onClick={() => setEdit(s)}>{t('supplier.reevaluate')}</button>}
          </li>
        );
      })}</ul>
      {can && !edit && <button className="primary" onClick={() => setEdit('new')}>{t('supplier.add')}</button>}
      {edit && <SupplierForm initial={edit === 'new' ? null : edit} onDone={() => { setEdit(null); list.reload(); }} />}
    </div>
  );
}

function SupplierForm({ initial, onDone }: { initial: Supplier | null; onDone: () => void }) {
  const { service } = useApp();
  const [p, setP] = useState({ name: initial?.name ?? '', category: initial?.category ?? 'equipment' as SupplierCategory, scope: initial?.scope ?? '', scores: initial?.scores ?? { quality: 3, delivery: 3, price: 3, documents: 3 }, note: '', status: initial?.status ?? 'conditional' as SupplierStatus, next: addDays(today(), 180) });
  const [err, setErr] = useState<unknown>(null);
  const r = supplierRating(p.scores);
  return (
    <div className="card">
      <h3>{initial ? t('supplier.reevaluate') : t('supplier.add')}</h3>
      <ErrorBox error={err} />
      <div className="grid2">
        <TextInput label={t('supplier.name')} value={p.name} onChange={(v) => setP({ ...p, name: v })} />
        <Select label={t('supplier.category')} value={p.category} onChange={(v) => setP({ ...p, category: v })} options={CATS.map((c) => ({ value: c, label: t(`supplier.cat.${c}`) }))} />
      </div>
      <TextInput label={t('supplier.scope')} hint={t('supplier.scopeHint')} value={p.scope} onChange={(v) => setP({ ...p, scope: v })} />
      <div className="grid2">
        {SCORE_KEYS.map((k) => <Select key={k} label={t(`supplier.score.${k}`)} value={String(p.scores[k])} onChange={(v) => setP({ ...p, scores: { ...p.scores, [k]: Number(v) } })} options={['5', '4', '3', '2', '1'].map((x) => ({ value: x, label: x }))} />)}
      </div>
      <p className="muted">{t('supplier.suggested', { avg: r.avg, status: t(`supplier.status.${r.suggested}`) })}</p>
      <div className="grid2">
        <Select label={t('supplier.statusLabel')} value={p.status} onChange={(v) => setP({ ...p, status: v })} options={STATUSES.map((s) => ({ value: s, label: t(`supplier.status.${s}`) }))} />
        <TextInput label={t('supplier.next')} type="date" value={p.next} onChange={(v) => setP({ ...p, next: v })} />
      </div>
      <TextInput label={t('supplier.note')} value={p.note} onChange={(v) => setP({ ...p, note: v })} />
      <div className="actions">
        <button className="primary" disabled={p.name.trim().length < 2} onClick={async () => { setErr(null); try { await service.saveSupplierEvaluation({ id: initial?.id ?? null, name: p.name, category: p.category, scope: p.scope, status: p.status, scores: p.scores, note: p.note, next_review_local_date: p.next }); onDone(); } catch (e) { setErr(e); } }}>{t('supplier.save')}</button>
        <button onClick={onDone}>{t('esg.cancel')}</button>
      </div>
    </div>
  );
}

/** Management review: the figures are frozen at the meeting, conclusions recorded, and each action becomes an improvement item. */
export function ReviewsSection() {
  const { service, session } = useApp();
  const list = useAsync(() => service.listManagementReviews(), [service]);
  const members = useAsync(() => service.listMembers(), [service]);
  const [p, setP] = useState({ held_on: today(), attendees: '', conclusions: '', actions: [{ title: '', owner_uid: '', due: addDays(today(), 30) }] });
  const [err, setErr] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const can = ['manager', 'admin', 'cfo'].includes(session.role);
  return (
    <div className="card" aria-label={t('review.title')}>
      <h2>{t('review.title')}</h2>
      <p className="muted">{t('review.intro')}</p>
      <ErrorBox error={err ?? list.error} />
      {!list.data?.length && <p className="muted">{t('review.none')}</p>}
      <ul className="list">{(list.data ?? []).map((r) => (
        <li key={r.id}>
          <strong>{r.held_on}</strong> · {r.attendees}
          <div>{r.conclusions}</div>
          <div className="muted">{t('review.inputsLine', { win: r.inputs.win_rate_pct ?? '—', sat: r.inputs.satisfaction_avg ?? '—', open: r.inputs.quality_open ?? 0, co2: r.inputs.won_tco2_per_year ?? 0, actions: r.action_issue_ids.length })}</div>
        </li>
      ))}</ul>
      {can && !open && <button className="primary" onClick={() => setOpen(true)}>{t('review.record')}</button>}
      {can && open && (
        <div className="card">
          <p className="muted">{t('review.frozen')}</p>
          <div className="grid2">
            <TextInput label={t('review.date')} type="date" value={p.held_on} onChange={(v) => setP({ ...p, held_on: v })} />
            <TextInput label={t('review.attendees')} value={p.attendees} onChange={(v) => setP({ ...p, attendees: v })} />
          </div>
          <label className="field">{t('review.conclusions')}<textarea value={p.conclusions} onChange={(e) => setP({ ...p, conclusions: e.target.value })} /></label>
          <h3>{t('review.actions')}</h3>
          {p.actions.map((a, i) => (
            <div className="row" key={i}>
              <TextInput label={t('review.actionTitle')} value={a.title} onChange={(v) => setP({ ...p, actions: p.actions.map((x, k) => (k === i ? { ...x, title: v } : x)) })} />
              <Select label={t('quality.owner')} value={a.owner_uid || session.uid} onChange={(v) => setP({ ...p, actions: p.actions.map((x, k) => (k === i ? { ...x, owner_uid: v } : x)) })} options={(members.data ?? []).filter((m) => m.active).map((m) => ({ value: m.uid, label: m.display_name }))} />
              <TextInput label={t('tasks.due')} type="date" value={a.due} onChange={(v) => setP({ ...p, actions: p.actions.map((x, k) => (k === i ? { ...x, due: v } : x)) })} />
            </div>
          ))}
          <div className="actions">
            <button onClick={() => setP({ ...p, actions: [...p.actions, { title: '', owner_uid: '', due: addDays(today(), 30) }] })}>{t('review.addAction')}</button>
            <button className="primary" disabled={p.attendees.trim().length < 3 || p.conclusions.trim().length < 10} onClick={async () => {
              setErr(null);
              try { await service.recordManagementReview({ held_on: p.held_on, attendees: p.attendees, conclusions: p.conclusions, actions: p.actions.map((a) => ({ title: a.title, owner_uid: a.owner_uid || session.uid, due_local_date: a.due })) }); setOpen(false); list.reload(); } catch (e) { setErr(e); }
            }}>{t('review.save')}</button>
            <button onClick={() => setOpen(false)}>{t('esg.cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

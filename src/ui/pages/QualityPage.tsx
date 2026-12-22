import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { fmtDateTime } from '../format';
import { localDate, addDays } from '../../engine/time';
import { SuppliersSection, ReviewsSection } from '../QualityExtras';
import { ACTION_DAYS, canRecordAction, canVerify, overdue, qualityKpis, type QualityIssue, type QualityKind, type QualitySeverity } from '../../domain/quality';

/** Quality: complaints, nonconformities and improvements, each with root cause, corrective action and verification. */
export function QualityPage() {
  const { service, session } = useApp();
  const issues = useAsync(() => service.listQualityIssues(), [service]);
  const feedback = useAsync(() => service.listFeedback(), [service]);
  const members = useAsync(() => service.listMembers(), [service]);
  const [err, setErr] = useState<unknown>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [tab, setTab] = useState<'issues' | 'suppliers' | 'reviews'>('issues');
  const today = localDate(new Date().toISOString());
  const k = issues.data && feedback.data ? qualityKpis(issues.data, feedback.data, today) : null;
  const name = (uid: string | null) => (uid ? members.data?.find((m) => m.uid === uid)?.display_name ?? uid : '—');
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); issues.reload(); } catch (e) { setErr(e); } };
  const shown = (issues.data ?? []).filter((i) => filter === 'all' || i.status !== 'closed');
  return (
    <>
      <h1>{t('quality.title')}</h1>
      <p className="muted">{t('quality.intro')}</p>
      <ErrorBox error={err ?? issues.error ?? feedback.error} />
      {k && (
        <div className="tiles">
          <div className={`tile card${k.overdue ? ' warn' : ''}`}><span className="muted">{t('quality.kpi.open')}</span><strong>{k.open}</strong><span className="muted">{t('quality.kpi.overdue', { n: k.overdue })}</span></div>
          <div className="tile card"><span className="muted">{t('quality.kpi.closed')}</span><strong>{k.closed}</strong><span className="muted">{k.avgDaysToClose === null ? '—' : t('quality.kpi.days', { n: k.avgDaysToClose })}</span></div>
          <div className="tile card"><span className="muted">{t('quality.kpi.satisfaction')}</span><strong>{k.avgScore === null ? '—' : `${k.avgScore}/5`}</strong><span className="muted">{k.satisfiedPct === null ? t('quality.kpi.noFeedback') : t('quality.kpi.satisfied', { pct: k.satisfiedPct, n: k.feedbackCount })}</span></div>
        </div>
      )}
      <div className="tabs" role="tablist">
        {(['issues', 'suppliers', 'reviews'] as const).map((x) => <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? 'primary' : ''} onClick={() => setTab(x)}>{t(`quality.tab.${x}`)}</button>)}
      </div>
      {tab === 'suppliers' && <SuppliersSection />}
      {tab === 'reviews' && <ReviewsSection />}
      {tab === 'issues' && <RaiseIssue onDone={() => issues.reload()} />}
      {tab === 'issues' && <div className="card">
        <div className="row">
          <h2>{t('quality.list')}</h2>
          <Select label={t('quality.show')} value={filter} onChange={setFilter} options={[{ value: 'open' as const, label: t('quality.show.open') }, { value: 'all' as const, label: t('quality.show.all') }]} />
        </div>
        {!shown.length && <p className="muted">{t('quality.none')}</p>}
        <ul className="list">{shown.map((i) => (
          <li key={i.id}>
            <span className="badge">{t(`quality.kind.${i.kind}`)}</span> <span className={`badge ${i.severity === 'high' ? 'warn' : ''}`}>{t(`quality.sev.${i.severity}`)}</span> <span className={`badge ${i.status === 'closed' ? 'ok' : overdue(i, today) ? 'warn' : ''}`}>{t(`quality.status.${i.status}`)}{overdue(i, today) ? ` · ${t('quality.overdue')}` : ''}</span>
            <div><strong>{i.title}</strong>{i.lead_id && <> · <Link to={`/leads/${i.lead_id}`}>{t('quality.openLead')}</Link></>}</div>
            <div>{i.description}</div>
            <div className="muted">{t('quality.meta', { owner: name(i.owner_uid), due: i.due_local_date, by: name(i.created_by), at: fmtDateTime(i.created_at) })}</div>
            {i.root_cause && <div><strong>{t('quality.rootCause')}:</strong> {i.root_cause}</div>}
            {i.corrective_action && <div><strong>{t('quality.action')}:</strong> {i.corrective_action} <span className="muted">({name(i.action_by)})</span></div>}
            {i.verification && <div><strong>{t('quality.verified')}:</strong> {i.verification.note} <span className="muted">({name(i.verification.by)}, {fmtDateTime(i.verification.at)})</span></div>}
            <ActionForms issue={i} uid={session.uid} isManager={['manager', 'admin'].includes(session.role)} run={run} />
          </li>
        ))}</ul>
      </div>}
    </>
  );
}

function ActionForms({ issue, uid, isManager, run }: { issue: QualityIssue; uid: string; isManager: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { service } = useApp();
  const [cause, setCause] = useState('');
  const [action, setAction] = useState('');
  const [note, setNote] = useState('');
  if (!canRecordAction(issue, uid, isManager)) return (
    <details>
      <summary>{t('quality.recordAction')}</summary>
      <TextInput label={t('quality.rootCause')} hint={t('quality.rootCauseHint')} value={cause} onChange={setCause} />
      <TextInput label={t('quality.action')} hint={t('quality.actionHint')} value={action} onChange={setAction} />
      <button className="primary" disabled={cause.trim().length < 5 || action.trim().length < 5} onClick={() => void run(() => service.recordQualityAction(issue.id, cause, action))}>{t('quality.saveAction')}</button>
    </details>
  );
  if (!canVerify(issue, uid, isManager)) return (
    <details>
      <summary>{t('quality.verify')}</summary>
      <TextInput label={t('quality.verifyNote')} hint={t('quality.verifyHint')} value={note} onChange={setNote} />
      <div className="actions">
        <button className="primary" disabled={note.trim().length < 3} onClick={() => void run(() => service.verifyQualityAction(issue.id, true, note))}>{t('quality.effective')}</button>
        <button disabled={note.trim().length < 3} onClick={() => void run(() => service.verifyQualityAction(issue.id, false, note))}>{t('quality.notEffective')}</button>
      </div>
    </details>
  );
  if (issue.status === 'action' && issue.action_by === uid) return <p className="muted">{t('quality.waitVerify')}</p>;
  return null;
}

/** Raise a quality issue, from this page or from a lead. */
export function RaiseIssue({ leadId = null, onDone }: { leadId?: string | null; onDone: () => void }) {
  const { service, session } = useApp();
  const members = useAsync(() => service.listMembers(), [service]);
  const [p, setP] = useState<{ kind: QualityKind; severity: QualitySeverity; title: string; description: string; owner: string }>({ kind: 'complaint', severity: 'medium', title: '', description: '', owner: '' });
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const due = addDays(localDate(new Date().toISOString()), ACTION_DAYS[p.severity]);
  return (
    <details className="card">
      <summary>{t('quality.raise')}</summary>
      <ErrorBox error={err} />
      <div className="grid2">
        <Select label={t('quality.kind')} value={p.kind} onChange={(v) => setP({ ...p, kind: v })} options={(['complaint', 'nonconformity', 'improvement'] as const).map((k) => ({ value: k, label: t(`quality.kind.${k}`) }))} />
        <Select label={t('quality.severity')} value={p.severity} onChange={(v) => setP({ ...p, severity: v })} options={(['low', 'medium', 'high'] as const).map((k) => ({ value: k, label: t(`quality.sev.${k}`) }))} />
      </div>
      <TextInput label={t('quality.issueTitle')} value={p.title} onChange={(v) => setP({ ...p, title: v })} />
      <label className="field">{t('quality.description')}<textarea value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} /></label>
      <Select label={t('quality.owner')} value={p.owner || session.uid} onChange={(v) => setP({ ...p, owner: v })} options={(members.data ?? []).filter((m) => m.active).map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))} />
      <p className="muted">{t('quality.dueAuto', { due, days: ACTION_DAYS[p.severity] })}</p>
      <button className="primary" disabled={p.title.trim().length < 3 || p.description.trim().length < 5} onClick={async () => {
        setErr(null); setOk(false);
        try { await service.raiseQualityIssue({ kind: p.kind, severity: p.severity, title: p.title, description: p.description, lead_id: leadId, owner_uid: p.owner || session.uid, due_local_date: due }); setP({ ...p, title: '', description: '' }); setOk(true); onDone(); } catch (e) { setErr(e); }
      }}>{t('quality.raiseSave')}</button>
      {ok && <p className="alert ok" role="status">{t('quality.raised')}</p>}
    </details>
  );
}

/** Lead page: record how satisfied the customer is, and raise a complaint about this customer's project. */
export function LeadQualityCard({ leadId, onDone }: { leadId: string; onDone: () => void }) {
  const { service } = useApp();
  const [stage, setStage] = useState<'quote' | 'installation' | 'after_sales'>('quote');
  const [score, setScore] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  return (
    <div className="card" aria-label={t('quality.feedback')}>
      <h2>{t('quality.feedback')}</h2>
      <ErrorBox error={err} />
      <div className="row">
        <Select label={t('quality.stage')} value={stage} onChange={setStage} options={(['quote', 'installation', 'after_sales'] as const).map((s) => ({ value: s, label: t(`quality.stage.${s}`) }))} />
        <Select label={t('quality.score')} value={String(score)} onChange={(v) => setScore(Number(v))} options={['5', '4', '3', '2', '1'].map((s) => ({ value: s, label: t(`quality.score.${s}` as 'quality.score.5') }))} />
      </div>
      <TextInput label={t('quality.comment')} value={comment} onChange={setComment} />
      <button onClick={async () => { setErr(null); setOk(false); try { await service.addFeedback(leadId, stage, score, comment); setComment(''); setOk(true); onDone(); } catch (e) { setErr(e); } }}>{t('quality.saveFeedback')}</button>
      {ok && <p className="alert ok" role="status">{t('quality.feedbackSaved')}</p>}
      <RaiseIssue leadId={leadId} onDone={onDone} />
    </div>
  );
}

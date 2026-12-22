import { useState } from 'react';
import { tx } from '../../i18n/stored';
import { LeadPrivacyCard } from '../PrivacyCards';
import { RiskCard } from '../RiskCard';
import { LeadQualityCard } from './QualityPage';
import { Link, useParams } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { fmtDateTime, statusLabel } from '../format';
import { FollowupPanel } from '../FollowupPanel';
import { QuoteVersions } from '../QuoteVersions';
import { canTransition } from '../../domain/leads';
import { LEAD_STATUSES, type LeadStatus, type Consent } from '../../domain/types';
import { RaiseDispute } from './DisputesPage';
import { DocumentsCard } from '../DocumentsCard';

export function LeadDetailPage() {
  const { id = '' } = useParams();
  const { service, session } = useApp();
  const lead = useAsync(() => service.getLead(id), [service, id]);
  const acts = useAsync(() => service.listActivities(id), [service, id]);
  const members = useAsync(() => service.listMembers(), [service]);
  const [to, setTo] = useState<LeadStatus | ''>('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<'note' | 'call' | 'visit' | 'meeting' | 'message' | 'file'>('note');
  const [task, setTask] = useState({ title: '', assignee: '', due: '' });
  const [method, setMethod] = useState<Consent['method']>('verbal_recorded');
  const [owner, setOwner] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const reloadAll = () => { lead.reload(); acts.reload(); };
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); reloadAll(); } catch (e) { setErr(e); } };
  const l = lead.data;
  if (lead.loading && !l) return <p>{t('app.loading')}</p>;
  if (!l) return <ErrorBox error={lead.error ?? 'Lead not found or not accessible.'} />;
  const nextStatuses = LEAD_STATUSES.filter((s) => s !== l.status && canTransition(l.status, s, session.role));
  const closed = ['won', 'lost', 'disqualified'].includes(l.status);
  const needsReason = to === 'disqualified' || to === 'lost';
  const isManager = ['manager', 'admin'].includes(session.role);
  const surveyNext = ['new', 'qualified', 'surveyed'].includes(l.status);
  return (
    <>
      <Link to="/leads">← {t('nav.leads')}</Link>
      <h1>{l.customer_name} <span className="badge">{statusLabel(l.status)}</span></h1>
      <ErrorBox error={err} />
      {!closed && (
        <section className="card next-step" aria-labelledby="next-step">
          <h2 id="next-step">{t('lead.next.title')}</h2>
          {!l.consent?.given ? (
            <>
              <p>{t('lead.next.consent')}</p>
          <div className="alert warn">
            {t('leads.consentMissing')}
            <p className="muted">{t('leads.consentText')}</p>
            <div className="row">
              <Select label={t('leads.consentMethod')} value={method} onChange={setMethod} options={(['verbal_recorded', 'written', 'electronic'] as const).map((m) => ({ value: m, label: t(`leads.consent.${m}`) }))} />
              <button className="primary" onClick={() => run(() => service.recordConsent(l.id, { given: true, purpose_text: t('leads.consentText'), method }))}>{t('leads.recordConsent')}</button>
            </div>
          </div>
              {surveyNext && <Link className="btn" to={`/leads/${l.id}/survey`}>{t('lead.openSurvey')}</Link>}
            </>
          ) : surveyNext ? (
            <>
              <p>{t(l.status === 'surveyed' ? 'lead.next.quote' : 'lead.next.survey')}</p>
              <Link className="btn primary" to={`/leads/${l.id}/survey`}>{t('lead.openSurvey')}</Link>
            </>
          ) : (
            <>
              <p>{t('lead.next.followup')}</p>
              <a className="btn primary" href={`#fu-${l.id}`}>{t('lead.next.followupBtn')}</a>
            </>
          )}
        </section>
      )}
      <RiskCard leadId={l.id} consentGiven={!!l.consent?.given && !l.consent.withdrawn_at} />
      <div className="card">
        <dl className="kv">
          <dt>{t('leads.phone')}</dt><dd>{l.phone || '—'}</dd>
          <dt>{t('leads.email')}</dt><dd>{l.email || '—'}</dd>
          <dt>{t('leads.address')}</dt><dd>{l.address || '—'}</dd>
          <dt>{t('leads.contact')}</dt><dd>{l.contact_person || '—'}</dd>
          <dt>{t('leads.source')}</dt><dd>{l.lead_source || '—'}</dd>
          <dt>{t('leads.owner')}</dt><dd>{members.data?.find((m) => m.uid === l.owner_uid)?.display_name ?? l.owner_uid}</dd>
          {l.disqualification_reason && <><dt>{t('lead.reason')}</dt><dd>{l.disqualification_reason}</dd></>}
          {l.lost_reason && <><dt>{t('lead.reason')}</dt><dd>{l.lost_reason}</dd></>}
        </dl>
        {l.duplicate_warnings.length > 0 && <p className="muted">{t('leads.duplicatesTitle')}: {l.duplicate_warnings.map((d) => d.lead_id.slice(0, 8)).join(', ')}</p>}
        {l.consent?.given && <p className="muted">✓ {t('leads.consentGiven')} ({t(`leads.consent.${l.consent.method}`)}, {fmtDateTime(l.consent.recorded_at)})</p>}
      </div>

      <div className="card">
        <h2>{t('lead.quotes')}</h2>
        <QuoteVersions leadId={l.id} />
        {!surveyNext && !closed && <Link className="btn" to={`/leads/${l.id}/survey`}>{t('lead.openSurvey')}</Link>}
      </div>

      <FollowupPanel leadId={l.id} closed={closed} onChange={acts.reload} />

      <DocumentsCard leadId={l.id} onSynced={() => acts.reload()} />
      <div className="card">
        <h2>{t('lead.activities')}</h2>
        <div className="row">
          <Select label={t('lead.addNote')} value={kind} onChange={setKind} options={(['note', 'call', 'visit', 'meeting', 'message', 'file'] as const).map((k) => ({ value: k, label: t(`lead.activityKind.${k}`) }))} />
          <TextInput label={t('leads.notes')} hint={t('tasks.mentionHint')} value={note} onChange={setNote} />
          <button disabled={note.trim().length < 2} onClick={() => run(async () => { await service.addActivity(l.id, kind, note.trim(), true, { resolveMentions: true }); setNote(''); })}>{t('app.add')}</button>
        </div>
        <ol className="list timeline">
          {(acts.data ?? []).map((a) => (
            <li key={a.id}>
              <span className="badge">{t(`lead.activityKind.${a.kind}`)}</span> <span className="muted">{fmtDateTime(a.occurred_at)} · {members.data?.find((m) => m.uid === a.created_by)?.display_name ?? a.created_by}</span>
              <div>{tx(a.summary)}</div>
            </li>
          ))}
        </ol>
      </div>

      <details className="card">
        <summary>{t('lead.more')}</summary>
      {l.dispute_id ? <p className="alert warn">{t('disputes.frozenNoticeLead')} <Link to="/disputes">{t('nav.disputes')}</Link></p> : <div className="card"><RaiseDispute subject={{ type: 'lead', id: l.id }} onDone={reloadAll} /></div>}
      <div className="card">
        <h2>{t('lead.changeStatus')}</h2>
        <div className="row">
          <Select label={t('lead.status')} value={to} onChange={setTo} options={[{ value: '' as const, label: '—' }, ...nextStatuses.map((s) => ({ value: s, label: statusLabel(s) }))]} />
          {needsReason && <TextInput label={t('lead.reason') + ' *'} value={reason} onChange={setReason} hint={t('lead.reasonRequired')} />}
          <button className="primary" disabled={!to || (needsReason && reason.trim().length < 3)} onClick={() => to && run(async () => { await service.changeStatus(l.id, to, needsReason ? reason : null); setTo(''); setReason(''); })}>{t('app.confirm')}</button>
        </div>
      </div>

      {isManager && members.data && (
        <div className="card">
          <h2>{t('lead.reassign')}</h2>
          <div className="row">
            <Select label={t('leads.owner')} value={owner || l.owner_uid} onChange={setOwner} options={members.data.filter((m) => ['sales', 'manager'].includes(m.role)).map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))} />
            <button onClick={() => run(() => service.reassign(l.id, owner || l.owner_uid, l.assignee_uids))}>{t('lead.reassign')}</button>
          </div>
        </div>
      )}

      <div className="card">
        <h2>{t('lead.newTask')}</h2>
        <div className="row">
          <TextInput label={t('tasks.taskTitle')} value={task.title} onChange={(v) => setTask({ ...task, title: v })} />
          <Select label={t('tasks.assignee')} value={task.assignee || session.uid} onChange={(v) => setTask({ ...task, assignee: v })} options={(members.data ?? []).filter((m) => m.active).map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))} />
          <TextInput label={t('tasks.due')} type="date" value={task.due} onChange={(v) => setTask({ ...task, due: v })} />
          <button disabled={task.title.trim().length < 3 || !task.due} onClick={() => run(async () => { await service.createTask({ title: task.title, assignee_uid: task.assignee || session.uid, due_local_date: task.due, priority: 'normal', lead_id: l.id, checklist: [] }); setTask({ title: '', assignee: '', due: '' }); })}>{t('tasks.new')}</button>
        </div>
      </div>
      <LeadQualityCard leadId={l.id} onDone={reloadAll} />
      <LeadPrivacyCard lead={l} onDone={reloadAll} />
      </details>
    </>
  );
}

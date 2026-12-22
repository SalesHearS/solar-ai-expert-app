import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { fmtDateTime } from '../format';
import { verifyEvidence, type Dispute, type DisputeOutcome } from '../../domain/disputes';

function DisputeCard({ d, onChange }: { d: Dispute; onChange: () => void }) {
  const { service, session } = useApp();
  const members = useAsync(() => service.listMembers(), [service]);
  const [reviewer, setReviewer] = useState('');
  const [outcome, setOutcome] = useState<DisputeOutcome>('upheld');
  const [note, setNote] = useState('');
  const [why, setWhy] = useState('');
  const [verified, setVerified] = useState<boolean | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const name = (uid: string | null) => (uid ? members.data?.find((m) => m.uid === uid)?.display_name ?? uid : '—');
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); onChange(); } catch (e) { setErr(e); } };
  const isMgr = ['manager', 'admin'].includes(session.role);
  const myReview = (d.status === 'under_review' && d.reviewer_uid === session.uid) || (d.status === 'appeal_review' && d.appeal_reviewer_uid === session.uid);
  const candidates = (members.data ?? []).filter((m) => m.active && !d.parties.includes(m.uid) && (d.status !== 'appealed' || m.uid !== d.reviewer_uid));
  return (
    <article className="card" aria-label={`Dispute ${d.subject.title}`}>
      <h2>{d.subject.title} <span className={`badge${d.status === 'closed' ? ' ok' : ' warn'}`}>{t(`disputes.status.${d.status}`)}</span></h2>
      <p className="muted">{t(`disputes.subject.${d.subject.type}`)} · {t('disputes.raisedBy', { name: name(d.raised_by) })} · {fmtDateTime(d.created_at)}
        {d.subject.type === 'lead' ? <> · <Link to={`/leads/${d.subject.id}`}>{t('inbox.openLead')}</Link></> : <> · <Link to="/tasks">{t('inbox.openTasks')}</Link></>}</p>
      <p>{d.reason}</p>
      <dl className="kv">
        <dt>{t('disputes.reviewer')}</dt><dd>{name(d.reviewer_uid)}</dd>
        {d.decision && <><dt>{t('disputes.decision')}</dt><dd>{t(`disputes.outcome.${d.decision.outcome}`)}: {d.decision.note}</dd></>}
        {d.appeal && <><dt>{t('disputes.appeal')}</dt><dd>{d.appeal.reason}</dd></>}
        {d.appeal_reviewer_uid && <><dt>{t('disputes.appealReviewer')}</dt><dd>{name(d.appeal_reviewer_uid)}</dd></>}
        {d.appeal_decision && <><dt>{t('disputes.appealDecision')}</dt><dd>{t(`disputes.outcome.${d.appeal_decision.outcome}`)}: {d.appeal_decision.note}</dd></>}
        <dt>{t('disputes.evidence')}</dt><dd className="mono">{d.evidence_hash.slice(0, 16)}…</dd>
      </dl>
      <div className="actions">
        <button onClick={() => void verifyEvidence(d).then(setVerified)}>{t('disputes.verify')}</button>
        {verified !== null && <span role="status" className={verified ? 'badge ok' : 'badge err'}>{verified ? t('disputes.verified') : t('disputes.tampered')}</span>}
      </div>
      <details><summary>{t('disputes.frozen')}</summary><pre className="evidence" tabIndex={0}>{JSON.stringify(d.frozen_evidence, null, 2)}</pre></details>
      <details><summary>{t('disputes.history', { n: d.history.length })}</summary><ol className="list">{d.history.map((h, i) => <li key={i}><span className="muted">{fmtDateTime(h.at)} · {name(h.by)}</span> {h.action}{h.note ? `: ${h.note}` : ''}</li>)}</ol></details>
      <ErrorBox error={err} />
      {isMgr && (d.status === 'open' || d.status === 'appealed') && (
        <div className="row">
          <Select label={d.status === 'open' ? t('disputes.assign') : t('disputes.assignAppeal')} value={reviewer} onChange={setReviewer} options={[{ value: '', label: '—' }, ...candidates.map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))]} />
          <button className="primary" disabled={!reviewer} onClick={() => void run(() => service.assignDisputeReviewer(d.id, reviewer))}>{t('disputes.assignButton')}</button>
        </div>
      )}
      {myReview && (
        <div className="row">
          <Select label={t('disputes.outcome')} value={outcome} onChange={setOutcome} options={(['upheld', 'partially_upheld', 'rejected'] as const).map((o) => ({ value: o, label: t(`disputes.outcome.${o}`) }))} />
          <TextInput label={t('disputes.reasoning')} value={note} onChange={setNote} hint={t('disputes.min10')} />
          <button className="primary" disabled={note.trim().length < 10} onClick={() => void run(() => service.decideDispute(d.id, outcome, note))}>{t('disputes.decide')}</button>
        </div>
      )}
      {d.status === 'decided' && d.parties.includes(session.uid) && (
        <div className="row">
          <TextInput label={t('disputes.appealReason')} value={why} onChange={setWhy} hint={t('disputes.appealHint')} />
          <button disabled={why.trim().length < 10} onClick={() => void run(() => service.appealDispute(d.id, why))}>{t('disputes.appealButton')}</button>
        </div>
      )}
      {isMgr && d.status === 'decided' && <div className="actions"><button onClick={() => void run(() => service.closeDispute(d.id))}>{t('disputes.close')}</button></div>}
    </article>
  );
}

/** Dispute cases: frozen evidence, an independent reviewer, a recorded decision and one appeal. */
export function DisputesPage() {
  const { service } = useApp();
  const list = useAsync(() => service.listDisputes(), [service]);
  return (
    <>
      <h1>{t('disputes.title')}</h1>
      <p className="muted">{t('disputes.intro')}</p>
      <ErrorBox error={list.error} />
      {(list.data ?? []).map((d) => <DisputeCard key={d.id} d={d} onChange={list.reload} />)}
      {list.data && list.data.length === 0 && <p className="muted">{t('app.none')}</p>}
    </>
  );
}

/** Small form to raise a dispute on a task or lead you are a party to. */
export function RaiseDispute({ subject, onDone }: { subject: { type: 'task' | 'lead'; id: string }; onDone: () => void }) {
  const { service } = useApp();
  const [why, setWhy] = useState('');
  const [err, setErr] = useState<unknown>(null);
  return (
    <details>
      <summary>{t('disputes.raise')}</summary>
      <ErrorBox error={err} />
      <div className="row">
        <TextInput label={t('disputes.raiseReason')} value={why} onChange={setWhy} hint={t('disputes.raiseHint')} />
        <button className="danger" disabled={why.trim().length < 10} onClick={() => void (async () => { setErr(null); try { await service.raiseDispute(subject, why); setWhy(''); onDone(); } catch (e) { setErr(e); } })()}>{t('disputes.raiseButton')}</button>
      </div>
    </details>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t, type MessageKey } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, TextInput } from '../components';
import { fmtDateTime, vnd } from '../format';
import { tierLabel, tx, txAll } from '../../i18n/stored';

const rank = (s: string): number => (s === 'pending' ? 0 : 1);

export function ApprovalsPage() {
  const { service, session } = useApp();
  const { data, error, reload } = useAsync(() => service.listApprovals(), [service]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const mineKind = session.role === 'cfo' ? 'commercial' : session.role === 'engineer' ? 'technical' : null;
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('approvals.title')}</h1>
      <ErrorBox error={error ?? err} />
      <ul className="list card">
        {[...(data ?? [])].sort((a, b) => rank(a.status) - rank(b.status) || b.requested_at.localeCompare(a.requested_at)).map((a) => (
          <li key={a.id}>
            <Link to={`/leads/${a.quote_id}`}><strong>{a.report_id}</strong></Link> <span className="badge">{t(`approvals.kind.${a.kind}` as MessageKey)}</span> <span className={`badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'err' : 'warn'}`}>{t(`approvals.status.${a.status}` as MessageKey)}</span>
            <div className="muted">{fmtDateTime(a.requested_at)}{a.decision_note ? ` · ${tx(a.decision_note)}` : ''}</div>
            {(a.discount_vnd ?? 0) > 0 && <div>{t('approvals.discount')}: {vnd(a.discount_vnd ?? 0)}{a.discount_reason ? ` · ${a.discount_reason}` : ''}</div>}
            {a.policy_check && a.policy_check.options.length > 0 && <div className="muted">{a.policy_check.options.map((o) => t('approvals.optionLine', { tier: tierLabel(o.tier), discount: o.discount_pct, margin: o.margin_pct ?? '—' })).join(' · ')}</div>}
            {a.status === 'pending' && a.policy_check?.needs_cfo && <div className="alert warn">{t('approvals.policyReasons')}: {txAll(a.policy_check.reasons)}</div>}
            {a.status === 'pending' && mineKind === a.kind && (
              <div className="row">
                <TextInput label={t('approvals.note')} value={notes[a.id] ?? ''} onChange={(v) => setNotes({ ...notes, [a.id]: v })} />
                <button className="primary" onClick={() => run(() => service.decideApproval(a.id, a.kind as 'commercial' | 'technical', true, notes[a.id] ?? ''))}>{t('approvals.approve')}</button>
                <button className="danger" onClick={() => run(() => service.decideApproval(a.id, a.kind as 'commercial' | 'technical', false, notes[a.id] ?? ''))}>{t('approvals.reject')}</button>
              </div>
            )}
          </li>
        ))}
        {data && data.length === 0 && <li className="muted">{t('app.none')}</li>}
      </ul>
    </>
  );
}

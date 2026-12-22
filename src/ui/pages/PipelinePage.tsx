import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { statusLabel, vnd } from '../format';
import { filterLeads, pipelineBoard, type LeadFilter } from '../../domain/crm';
import { canTransition } from '../../domain/leads';
import { LEAD_STATUSES, type LeadStatus } from '../../domain/types';

/** Kanban pipeline: one column per stage, cards sorted overdue first; move a card with its stage menu. */
export function PipelinePage() {
  const { service, session } = useApp();
  const data = useAsync(() => service.crmData(), [service]);
  const [f, setF] = useState<LeadFilter>({ q: '', ownerUid: null, source: null, followup: null });
  const [err, setErr] = useState<unknown>(null);
  const seesAll = ['manager', 'admin', 'cfo'].includes(session.role);
  const now = new Date().toISOString();
  const board = useMemo(() => {
    if (!data.data) return [];
    const leads = filterLeads(data.data.leads, f, data.data.followupsByLead, now);
    return pipelineBoard(leads, data.data.quotes, data.data.followupsByLead, data.data.members, now);
  }, [data.data, f, now]);
  const sources = [...new Set((data.data?.leads ?? []).map((l) => l.lead_source).filter(Boolean))].sort();
  const move = async (id: string, to: LeadStatus) => { setErr(null); try { await service.changeStatus(id, to, null); data.reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('pipeline.title')}</h1>
      <ErrorBox error={data.error ?? err} />
      <div className="card row" role="search">
        <TextInput label={t('pipeline.search')} value={f.q ?? ''} onChange={(v) => setF({ ...f, q: v })} hint={t('pipeline.searchHint')} />
        <details className="filters"><summary>{t('pipeline.filters')}</summary><div className="row">
        {seesAll && <Select label={t('leads.owner')} value={f.ownerUid ?? ''} onChange={(v) => setF({ ...f, ownerUid: v || null })} options={[{ value: '', label: t('pipeline.allOwners') }, ...(data.data?.members ?? []).filter((m) => ['sales', 'manager'].includes(m.role)).map((m) => ({ value: m.uid, label: m.display_name }))]} />}
        <Select label={t('leads.source')} value={f.source ?? ''} onChange={(v) => setF({ ...f, source: v || null })} options={[{ value: '', label: t('pipeline.allSources') }, ...sources.map((s) => ({ value: s, label: s }))]} />
        <Select label={t('pipeline.followup')} value={f.followup ?? ''} onChange={(v) => setF({ ...f, followup: (v || null) as LeadFilter['followup'] })} options={[{ value: '', label: t('pipeline.any') }, { value: 'overdue', label: t('pipeline.overdue') }, { value: 'today', label: t('pipeline.today') }, { value: 'none', label: t('pipeline.noFollowup') }]} />
        </div></details>
      </div>
      <div className="board" role="region" tabIndex={0} aria-label={t('pipeline.title')}>
        {board.map((col) => (
          <section key={col.status} className="column card" aria-label={statusLabel(col.status)}>
            <h2>{statusLabel(col.status)} <span className="badge">{col.count}</span></h2>
            {col.valueVnd > 0 && <p className="muted">{vnd(col.valueVnd)}</p>}
            <ul className="list">
              {col.cards.map((c) => {
                const next = LEAD_STATUSES.filter((s) => s !== c.lead.status && !['lost', 'disqualified'].includes(s) && canTransition(c.lead.status, s, session.role));
                return (
                  <li key={c.lead.id} className="lead-card">
                    <Link to={`/leads/${c.lead.id}`}><strong>{c.lead.customer_name}</strong></Link>
                    <div className="muted">{c.ownerName}{c.lead.lead_source ? ` · ${c.lead.lead_source}` : ''}</div>
                    {c.quoteValueVnd !== null && <div>{vnd(c.quoteValueVnd)}</div>}
                    {c.nextFollowup && <div className={c.overdue ? 'badge err' : 'badge'}>{c.overdue ? t('pipeline.overdue') : t('pipeline.next')}: {c.nextFollowup}</div>}
                    {next.length > 0 && (
                      <Select label={t('pipeline.moveTo')} value={'' as LeadStatus | ''} onChange={(v) => v && void move(c.lead.id, v)} options={[{ value: '' as const, label: '—' }, ...next.map((s) => ({ value: s, label: statusLabel(s) }))]} />
                    )}
                  </li>
                );
              })}
              {col.cards.length === 0 && <li className="muted">{t('app.none')}</li>}
            </ul>
          </section>
        ))}
      </div>
      <p className="muted">{t('pipeline.lostHint')}</p>
    </>
  );
}

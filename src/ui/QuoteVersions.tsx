import { useState } from 'react';
import { t, type MessageKey } from '../i18n';
import { tierLabel } from '../i18n/stored';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';
import { fmtDateTime, vnd } from './format';
import { verifyQuote } from '../domain/quote';
import { downloadQuotePdf } from './pdfDownload';
import { layoutDxf } from '../domain/dxf';
import type { QuoteVersion } from '../domain/quote';

function downloadDxf(q: QuoteVersion): void {
  const d = layoutDxf(q.snapshot, 'balanced');
  if (!d) throw new Error('This quote has no panel layout to export.');
  const url = URL.createObjectURL(new Blob([d.content], { type: 'application/dxf' }));
  const a = document.createElement('a');
  a.href = url; a.download = d.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function QuoteVersions({ leadId, refreshKey = 0 }: { leadId: string; refreshKey?: number }) {
  const { service, session } = useApp();
  const { data, error } = useAsync(() => service.listQuoteVersions(leadId), [service, leadId, refreshKey]);
  // Live approval state; a role that cannot list approvals falls back to the state frozen in the snapshot.
  const { data: approvals } = useAsync(() => service.listApprovals().catch(() => []), [service, leadId, refreshKey]);
  const [verified, setVerified] = useState<Record<number, boolean>>({});
  const [err, setErr] = useState<unknown>(null);
  const [opened, setOpened] = useState<Record<string, string>>({});
  const pdf = (q: QuoteVersion, edition: 'customer' | 'internal') => downloadQuotePdf(q, edition).then((url) => setOpened((o) => ({ ...o, [`${q.snapshot.version}-${edition}`]: url })), setErr);
  const internalAllowed = ['cfo', 'manager', 'admin'].includes(session.role);
  if (error) return <ErrorBox error={error} />;
  if (!data?.length) return <p className="muted">{t('app.none')}</p>;
  return (
    <>
      <ErrorBox error={err} />
      <ul className="list">
        {data.map((q) => {
          const s = q.snapshot;
          const bal = s.options.find((o) => o.tier === 'balanced')?.design;
          return (
            <li key={s.version}>
              <strong>{s.report_id}</strong> {s.demo && <span className="badge demo">{t('quote.demo')}</span>}{' '}
              {(() => {
                const live = (approvals ?? []).filter((a) => a.quote_id === leadId && a.version === s.version);
                if (!live.length) return <span className="badge">{t('quote.approval')}: {t(`quote.approvalState.${s.approval_status}` as MessageKey)}</span>;
                return live.sort((a, b) => a.kind.localeCompare(b.kind)).map((a) => (
                  <span key={a.id} className={`badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'err' : 'warn'}`}>{t(`approvals.kind.${a.kind}` as MessageKey)}: {t(`approvals.status.${a.status}` as MessageKey)}</span>
                ));
              })()}
              <div className="muted">{fmtDateTime(s.issued_at)} · {s.issued_by_name} · {t('quote.validUntil')} {s.valid_until_local_date} · {t('quote.pricebook')} {s.pricebook.id} v{s.pricebook.version} · engine {s.engine_version}</div>
              {bal && <div className="muted">{tierLabel('balanced')}: {bal.dcKwp} kWp · {vnd(bal.capex.totalVnd)}</div>}
              <div className="muted" style={{ wordBreak: 'break-all' }}>SHA-256 {q.content_hash}</div>
              <div className="actions">
                <button onClick={() => pdf(q, 'customer')}>{t('quote.download')}</button>
                {internalAllowed && <button onClick={() => pdf(q, 'internal')}>{t('quote.downloadInternal')}</button>}
                {bal?.layout?.length ? <button onClick={() => { try { downloadDxf(q); } catch (e) { setErr(e); } }}>{t('quote.downloadDxf')}</button> : null}
                <button onClick={() => verifyQuote(q).then((ok) => setVerified((v) => ({ ...v, [s.version]: ok })), setErr)}>{t('quote.verify')}</button>
                {(['customer', 'internal'] as const).map((ed) => opened[`${s.version}-${ed}`] ? <a key={ed} className="btn" href={opened[`${s.version}-${ed}`]} target="_blank" rel="noreferrer">{t(ed === 'customer' ? 'quote.openCustomer' : 'quote.openInternal')}</a> : null)}
                {s.version in verified && <span className={`badge ${verified[s.version] ? 'ok' : 'err'}`} role="status">{verified[s.version] ? t('quote.verified') : t('quote.tampered')}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

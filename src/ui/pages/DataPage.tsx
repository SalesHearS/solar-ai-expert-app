import { useState } from 'react';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { CsvImport } from '../CsvImport';
import { CommercialPolicyCard, StorageSettingsCard } from '../DocumentsCard';
import { CATALOG_FIELDS, PRICEBOOK_FIELDS, importCatalog, importPricebook } from '../../domain/csv';
import type { CatalogDoc } from '../../domain/server';
import { tariffName, tariffPrices } from '../tariffLabels';
import { FinanceSettingsCard } from '../FinanceSettingsCard';
import { InstallPricesCard } from '../InstallPrices';
import { GridFactorCard } from '../EsgCards';
import { RetentionCard } from '../PrivacyCards';
import { BackupCard } from '../BackupCard';

export function DataPage() {
  const { service, session } = useApp();
  const catalog = useAsync(() => service.listCatalog(), [service]);
  const pbs = useAsync(() => service.listPricebooks(), [service]);
  const tariffs = useAsync(() => service.listTariffs(), [service]);
  const [err, setErr] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); pbs.reload(); catalog.reload(); } catch (e) { setErr(e); } };
  const canCatalog = ['engineer', 'cfo', 'admin'].includes(session.role);
  const canPrice = ['cfo', 'admin'].includes(session.role);
  return (
    <>
      <h1>{t('data.title')}</h1>
      <div className="alert warn">{t('data.blocked')}</div>
      <ErrorBox error={err} />
      <CommercialPolicyCard />
      <StorageSettingsCard />
      <FinanceSettingsCard />
      <InstallPricesCard />
      <GridFactorCard />
      <RetentionCard />
      <BackupCard />
      <section className="card">
        <h2>{t('data.catalog')}</h2>
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>{t('data.col.sku')}</th><th>{t('data.col.category')}</th><th>{t('data.col.model')}</th><th>{t('data.col.datasheet')}</th><th>{t('data.col.status')}</th></tr></thead>
          <tbody>{(catalog.data ?? []).map((c) => <tr key={c.sku}><td>{c.sku}</td><td>{c.category}</td><td>{c.spec ? `${c.spec.brand} ${c.spec.model}` : '—'}</td><td>{c.spec ? `${c.spec.version}${c.spec.demo ? ' (DEMO)' : ''}` : '—'}</td><td>{t(c.approved ? 'approvals.status.approved' : 'data.draft')}</td></tr>)}</tbody>
        </table></div>
        {canCatalog && (
          <CsvImport label={t('data.importCatalog')} fields={CATALOG_FIELDS} showDemoFlag onImport={async (rows, mapping, demo) => {
            const r = importCatalog(rows, mapping, { demo });
            if (r.errors.length) return r.errors;
            const now = new Date().toISOString();
            const extra = rows.slice(1).map((row) => ({ sku: row[mapping.sku ?? -1] ?? '', category: (row[mapping.category ?? -1] ?? '').toLowerCase() })).filter((x) => ['mounting', 'bos', 'accessory'].includes(x.category));
            const docs: CatalogDoc[] = [
              ...r.items.map((s) => ({ tenant_id: session.tenantId, sku: s.sku, category: s.category, spec: s, approved: session.role === 'engineer', approved_by: session.role === 'engineer' ? session.uid : null, approved_at: session.role === 'engineer' ? now : null })),
              ...extra.map((x) => ({ tenant_id: session.tenantId, sku: x.sku, category: x.category, spec: null, approved: session.role === 'engineer', approved_by: session.role === 'engineer' ? session.uid : null, approved_at: session.role === 'engineer' ? now : null })),
            ];
            await run(() => service.saveCatalog(docs));
            return [];
          }} />
        )}
      </section>
      <section className="card">
        <h2>{t('data.pricebooks')}</h2>
        <ul className="list">
          {(pbs.data ?? []).map((p) => {
            const docId = `${p.id}@${p.version}`;
            return (
              <li key={docId}>
                <strong>{p.id} v{p.version}</strong> <span className={`badge ${p.status === 'approved' ? 'ok' : p.status === 'retired' ? '' : 'warn'}`}>{p.status}</span> {p.demo && <span className="badge demo">DEMO</span>}
                <div className="muted">{p.validFrom} → {p.validTo} · {p.items.length} items · {p.sourceDocument}{p.approvedBy ? ` · approved by ${p.approvedBy}` : ''}</div>
                <div className="actions">
                  {session.role === 'cfo' && p.status === 'draft' && <button className="primary" onClick={() => run(() => service.approvePricebook(docId))}>{t('data.approve')}</button>}
                  {canPrice && p.status === 'approved' && <button onClick={() => run(() => service.retirePricebook(docId))}>{t('data.retire')}</button>}
                </div>
              </li>
            );
          })}
        </ul>
        {canPrice && (
          <CsvImport label={t('data.importPricebook')} fields={PRICEBOOK_FIELDS} showDemoFlag onImport={async (rows, mapping, demo) => {
            const r = importPricebook(rows, mapping, { demo });
            if (r.errors.length || !r.pricebook) return r.errors;
            await run(() => service.savePricebookDraft(r.pricebook!));
            return [];
          }} />
        )}
      </section>
      <section className="card">
        <h2>{t('data.tariffs')}</h2>
        <p className="muted">{t('data.tariffs.note')}</p>
        {canPrice && <button onClick={() => run(async () => { const r = await service.loadEvnTariffs(); setNote(t('data.tariffs.loaded', { added: r.added, kept: r.kept })); tariffs.reload(); })}>{t('data.tariffs.loadEvn')}</button>}
        {note && <p className="alert info" role="status">{note}</p>}
        <ul className="list">{[...(tariffs.data ?? [])].sort((a, b) => (a.tariff.demo ? 1 : 0) - (b.tariff.demo ? 1 : 0) || a.id.localeCompare(b.id)).map((x) => (
          <li key={x.id}>
            {x.item ? `${x.item}. ` : ''}<strong>{tariffName(x)}</strong> {x.wholesale ? <span className="badge">{t('data.tariffs.wholesale')}</span> : null} {x.tariff.demo ? <span className="badge demo">DEMO</span> : x.tariff.reviewedBy ? <span className="badge ok">{t('data.tariffs.reviewed')}</span> : <span className="badge warn">{t('data.tariffs.unreviewed')}</span>}
            <div>{tariffPrices(x)}</div>
            <div className="muted">{t('data.tariffs.validity', { from: x.tariff.effectiveFrom, to: x.tariff.effectiveTo ?? '…', vat: Math.round(x.tariff.vatRate * 100) })} · {x.tariff.sourceDocument}</div>
            {x.tariff.reviewedBy && <div className="muted">{t('data.tariffs.reviewedBy', { who: x.tariff.reviewedBy })}</div>}
            {!x.tariff.demo && !x.tariff.reviewedBy && session.role === 'cfo' && <button onClick={() => run(async () => { await service.reviewTariff(x.id); tariffs.reload(); })}>{t('data.tariffs.confirm')}</button>}
          </li>
        ))}</ul>
      </section>
    </>
  );
}

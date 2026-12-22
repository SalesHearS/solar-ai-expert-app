import { t, type MessageKey } from '../i18n';
import { tx } from '../i18n/stored';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { projectRisks } from '../domain/risks';
import { localDate } from '../engine/time';

/** Lead page: what still has to be cleared before the customer signs, and who normally clears it. */
export function RiskCard({ leadId, consentGiven }: { leadId: string; consentGiven: boolean }) {
  const { service } = useApp();
  const data = useAsync(async () => {
    const [survey, versions] = await Promise.all([service.getSurvey(leadId).catch(() => null), service.listQuoteVersions(leadId).catch(() => [])]);
    return projectRisks({ consentGiven, survey, latest: versions[0]?.snapshot ?? null, todayLocal: localDate(new Date().toISOString()) });
  }, [service, leadId, consentGiven]);
  if (!data.data) return null;
  const risks = data.data;
  return (
    <section className="card" aria-label={t('risk.title')}>
      <h2>{t('risk.title')}</h2>
      {!risks.length ? <p className="alert ok">{t('risk.none')}</p> : (
        <ul className="list">{risks.map((r, i) => (
          <li key={i}>
            <span className={`badge ${r.level === 'high' ? 'err' : 'warn'}`}>{t(`risk.level.${r.level}`)}</span> {t(`risk.${r.code}` as MessageKey, { detail: r.detail ? tx(r.detail) : '' })} <span className="muted">· {t('risk.owner', { role: t(`role.${r.owner}` as MessageKey) })}</span>
          </li>
        ))}</ul>
      )}
    </section>
  );
}

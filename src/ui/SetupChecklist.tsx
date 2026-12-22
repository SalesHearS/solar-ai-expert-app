import { Link } from 'react-router-dom';
import { t, type MessageKey } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';

/** Dashboard (admin, manager): what still stands between the app and real quoting, each with where to fix it. */
export function SetupChecklist() {
  const { service, session } = useApp();
  const list = useAsync(() => (['admin', 'manager'].includes(session.role) ? service.setupChecklist() : Promise.resolve([])), [service, session.role]);
  if (!list.data?.length) return null;
  const left = list.data.filter((x) => !x.done).length;
  return (
    <section className="card" aria-label={t('setup.title')}>
      <h2>{t('setup.title')}</h2>
      <p className="muted">{left ? t('setup.left', { n: left, total: list.data.length }) : t('setup.allDone')}</p>
      <ul className="checklist">{list.data.map((x) => (
        <li key={x.key} className={x.done ? 'done' : ''}>
          <span aria-hidden="true">{x.done ? '✓' : '○'}</span>{' '}
          <span>{t(`setup.${x.key}` as MessageKey)}{!x.done && x.count ? ` (${x.count})` : ''}</span>{' '}
          {!x.done && <Link to={x.path}>{t('setup.fix')}</Link>}
        </li>
      ))}</ul>
    </section>
  );
}

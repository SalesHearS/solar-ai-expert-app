import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t, type MessageKey } from '../i18n';
import { useApp } from './AppContext';
import { NAV_PATH, ROLE_GUIDE } from './roleNav';

const key = (uid: string) => `sae.guide.done.${uid}`;
const read = (uid: string) => { try { return localStorage.getItem(key(uid)) === '1'; } catch { return false; } };

/** Short, role-specific "how to start" card. Shown on the role's first page until dismissed; always on /guide. */
export const GUIDE_VERSION = '2026-12-22';

export function RoleGuide({ always = false }: { always?: boolean }) {
  const { session, service } = useApp();
  const [done, setDone] = useState(() => read(session.uid));
  if (done && !always) return null;
  const steps = ROLE_GUIDE[session.role];
  const hide = () => { try { localStorage.setItem(key(session.uid), '1'); } catch { /* private mode */ } setDone(true); };
  const ack = async () => { try { await service.acknowledgeGuide(GUIDE_VERSION); } catch { /* recorded next time */ } hide(); };
  return (
    <section className="card guide" aria-labelledby="guide-title">
      <h2 id="guide-title">{t('guide.title', { role: t(`role.${session.role}` as MessageKey) })}</h2>
      <p className="muted">{t(`guide.${session.role}.intro` as MessageKey)}</p>
      <ol className="guide-steps">
        {steps.map((to, i) => (
          <li key={i}>
            <span>{t(`guide.${session.role}.${i + 1}` as MessageKey)}</span>
            <Link className="btn" to={NAV_PATH[to]}>{t('guide.open', { page: t(`nav.${to}` as MessageKey) })}</Link>
          </li>
        ))}
      </ol>
      <div className="actions">
        <button className="primary" onClick={() => void ack()}>{t('guide.ack')}</button>
        {!always && <button onClick={hide}>{t('guide.hide')}</button>}
      </div>
    </section>
  );
}

export function GuidePage() {
  return (<><h1>{t('guide.page')}</h1><RoleGuide always /></>);
}

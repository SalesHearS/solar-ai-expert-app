import { useEffect } from 'react';
import { useApp } from './AppContext';
import { firebasePlan } from '../data/config';

const KEY = 'sae.reminders.lastRun';

/**
 * Free Spark plan has no scheduled server job, so reminders run when someone opens the app:
 * at most once an hour per device and person, for that person's own leads. Failures stay silent here;
 * the Follow-ups page has a manual "Run reminders" button that shows errors.
 */
export function AutoReminders() {
  const { service, session } = useApp();
  useEffect(() => {
    if (firebasePlan !== 'spark') return;
    const k = `${KEY}.${session.uid}`;
    let last = 0;
    try { last = Number(localStorage.getItem(k) ?? 0); } catch { /* storage blocked */ }
    if (Date.now() - last < 3_600_000) return;
    service.runReminders().then(() => { try { localStorage.setItem(k, String(Date.now())); } catch { /* ignore */ } }, () => undefined);
  }, [service, session.uid]);
  return null;
}

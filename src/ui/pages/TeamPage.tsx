import { useState } from 'react';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { fmtDateTime } from '../format';
import { ROLES, type Role } from '../../domain/types';
import { TrainingCard } from '../TrainingCard';

/** Team: members and invitations. Admins invite Google accounts with a role, change roles and deactivate people. */
export function TeamPage() {
  const { service, session, mode } = useApp();
  const training = useAsync(() => service.listTrainingRecords().catch(() => []), [service]);
  const signIns = useAsync(() => service.lastSignIns().catch(() => ({} as Record<string, string>)), [service]);
  const members = useAsync(() => service.listMembers(), [service]);
  const invites = useAsync(() => service.listInvites(), [service]);
  const [f, setF] = useState({ email: '', display_name: '', role: 'sales' as Role });
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const isAdmin = session.role === 'admin';
  const roleOptions = ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }));
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setErr(null); setMsg(null);
    try { await fn(); if (done) setMsg(done); members.reload(); invites.reload(); } catch (e) { setErr(e); }
  };
  const open = (invites.data ?? []).filter((i) => !i.accepted_uid);
  return (
    <>
      <h1>{t('team.page.title')}</h1>
      <ErrorBox error={members.error ?? invites.error ?? err} />
      {msg && <p className="alert info" role="status">{msg}</p>}
      {isAdmin && (
        <section className="card" aria-label={t('team.invite.title')}>
          <h2>{t('team.invite.title')}</h2>
          <p className="muted">{t(mode === 'demo' ? 'team.invite.demoNote' : 'team.invite.note')}</p>
          <div className="row">
            <TextInput label={t('team.invite.email')} type="email" inputMode="email" required value={f.email} onChange={(v) => setF({ ...f, email: v })} />
            <TextInput label={t('team.invite.name')} value={f.display_name} onChange={(v) => setF({ ...f, display_name: v })} />
            <Select label={t('team.invite.role')} value={f.role} onChange={(v) => setF({ ...f, role: v })} options={roleOptions} />
          </div>
          <button className="primary" disabled={!f.email.trim()} onClick={() => run(async () => { await service.inviteMember(f); setF({ email: '', display_name: '', role: f.role }); }, t('team.invite.sent', { email: f.email.trim().toLowerCase() }))}>{t('team.invite.send')}</button>
        </section>
      )}
      {open.length > 0 && (
        <section className="card" aria-label={t('team.invite.pending')}>
          <h2>{t('team.invite.pending')}</h2>
          <ul className="list">
            {open.map((i) => <li key={i.email}><strong>{i.display_name}</strong> · {i.email} · {t(`role.${i.role}`)} <span className="muted">{fmtDateTime(i.invited_at)}</span></li>)}
          </ul>
        </section>
      )}
      <section className="card" aria-label={t('team.members')}>
        <h2>{t('team.members')}</h2>
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>{t('team.col.name')}</th><th>{t('team.col.email')}</th><th>{t('team.col.role')}</th><th>{t('team.col.status')}</th><th>{t('team.col.guide')}</th>{mode === 'firebase' && ['manager', 'admin'].includes(session.role) && <th>{t('team.col.lastSignIn')}</th>}</tr></thead>
          <tbody>
            {(members.data ?? []).sort((a, b) => a.display_name.localeCompare(b.display_name)).map((m) => (
              <tr key={m.uid}>
                <td>{m.display_name}{isAdmin && m.uid !== session.uid && <>{' '}<button onClick={() => { const v = window.prompt(t('team.renamePrompt'), m.display_name); if (v !== null && v.trim() && v.trim() !== m.display_name) run(() => service.setMember(m.uid, { display_name: v }), t('team.saved')); }}>{t('team.rename')}</button></>}</td>
                <td>{m.email}</td>
                <td>{isAdmin && m.uid !== session.uid
                  ? <Select label={t('team.col.role')} value={m.role} onChange={(v) => run(() => service.setMember(m.uid, { role: v }), t('team.saved'))} options={roleOptions} />
                  : t(`role.${m.role}`)}</td>
                <td>{m.active ? t('team.active') : t('team.inactive')}{' '}
                  {isAdmin && m.uid !== session.uid && <button onClick={() => run(() => service.setMember(m.uid, { active: !m.active }), t('team.saved'))}>{t(m.active ? 'team.deactivate' : 'team.reactivate')}</button>}
                </td>
                <td>{(() => { const r = training.data?.find((x) => x.uid === m.uid); return r ? fmtDateTime(r.acknowledged_at) : <span className="badge warn">{t('team.guideNotYet')}</span>; })()}</td>
                {mode === 'firebase' && ['manager', 'admin'].includes(session.role) && <td>{signIns.data?.[m.uid] ? fmtDateTime(signIns.data[m.uid]!) : '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <TrainingCard />
    </>
  );
}

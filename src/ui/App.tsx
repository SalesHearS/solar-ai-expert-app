import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, HashRouter, MemoryRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { getLocale, initialLocale, setLocale, t, type Locale } from '../i18n';
import { AppContext, LocaleContext, type AppCtx } from './AppContext';
import { LocalStore, type DocStore } from '../data/store';
import { SalesService, demoServerApi, type Session } from '../data/service';
import { DEMO_TENANT, DEMO_USERS, seedDemo } from '../data/demoSeed';
import { firebaseEnabled } from '../data/config';
import { LeadsPage } from './pages/LeadsPage';
import { NewLeadPage } from './pages/NewLeadPage';
import { LeadDetailPage } from './pages/LeadDetailPage';
import { SurveyWizard } from './pages/SurveyWizard';
import { FollowupsPage } from './pages/FollowupsPage';
import { TasksPage } from './pages/TasksPage';
import { draftVault } from './offline';
import { InboxPage } from './pages/InboxPage';
import { DashboardPage } from './pages/DashboardPage';
import { PipelinePage } from './pages/PipelinePage';
import { DisputesPage } from './pages/DisputesPage';
import { DataPage } from './pages/DataPage';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { AuditPage } from './pages/AuditPage';
import { QualityPage } from './pages/QualityPage';
import { TeamPage } from './pages/TeamPage';
import { AutoReminders } from './AutoReminders';
import { IdleSignOut, SignInLog } from './IdleSignOut';
import { HearsWordmark } from './BrandLogo';
import { NAV_PATH, ROLE_NAV } from './roleNav';
import { GuidePage, RoleGuide } from './RoleGuide';
import type { MessageKey } from '../i18n';
const FirebaseGate = lazy(() => import('./FirebaseGate').then((m) => ({ default: m.FirebaseGate })));

const DEMO_USER_KEY = 'solar-ai-expert-demo-user';
const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : import.meta.env.VITE_ROUTER === 'hash' ? HashRouter : BrowserRouter;
/** sessionStorage can be missing or throw in sandboxed frames; the app must still work. */
const sess = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

/** Language switch: re-renders the whole app in the chosen language and remembers it on this device. */
export function LanguageSwitch({ onChange }: { onChange: (l: Locale) => void }) {
  const cur = getLocale();
  return (
    <span className="lang" role="group" aria-label={t('app.language')}>
      {(['vi', 'en'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={cur === l} onClick={() => { setLocale(l); onChange(l); }}>{l === 'vi' ? 'Tiếng Việt' : 'English'}</button>
      ))}
    </span>
  );
}

export function App(props: { store?: DocStore; clock?: () => string } = {}) {
  const [loc, setLoc] = useState<Locale>(() => { const l = initialLocale(); setLocale(l); return l; });
  return <LocaleContext.Provider value={setLoc}><AppInner key={loc} {...props} /></LocaleContext.Provider>;
}

function AppInner({ store: injected, clock }: { store?: DocStore; clock?: () => string }) {
  if (firebaseEnabled && !injected) return <Suspense fallback={<p>{t('app.loading')}</p>}><FirebaseGate render={(ctx) => <Shell ctx={ctx} />} /></Suspense>;
  return <DemoApp store={injected} clock={clock} />;
}

function DemoApp({ store: injected, clock }: { store?: DocStore | undefined; clock?: (() => string) | undefined }) {
  const store = useMemo(() => injected ?? new LocalStore(), [injected]);
  const now = useMemo(() => clock ?? (() => new Date().toISOString()), [clock]);
  const [ready, setReady] = useState(false);
  const [uid, setUid] = useState<string | null>(() => sess.get(DEMO_USER_KEY));
  useEffect(() => { void seedDemo(store, now()).then(() => setReady(true)); }, [store, now]);
  const ctx = useMemo<AppCtx | null>(() => {
    const u = DEMO_USERS.find((x) => x.uid === uid);
    if (!u) return null;
    const session: Session = { uid: u.uid, tenantId: DEMO_TENANT, role: u.role, displayName: u.name, email: `${u.uid}@demo.invalid` };
    const service = new SalesService(store, session, demoServerApi(store, () => session, now), now);
    return { service, session, mode: 'demo', signOut: () => { sess.del(DEMO_USER_KEY); void draftVault.wipe(); setUid(null); } };
  }, [uid, store, now]);
  if (!ready) return <p>{t('app.loading')}</p>;
  if (!ctx) {
    return (
      <>
        <div className="demo-banner">{t('app.demoBanner')}</div>
        <main>
          <h1 className="brand-title"><HearsWordmark height={40} className="brand-mark" /><span>{t('app.name')}</span></h1>
          <LocaleContext.Consumer>{(set) => <LanguageSwitch onChange={set} />}</LocaleContext.Consumer>
          <div className="card">
            <h2>{t('auth.title')}</h2>
            <p>{t('auth.demoIntro')}</p>
            <div className="actions">
              {DEMO_USERS.map((u) => (
                <button key={u.uid} className="primary" onClick={() => { sess.set(DEMO_USER_KEY, u.uid); setUid(u.uid); }}>
                  {t('auth.demoAs', { name: u.name, role: t(`role.${u.role}`) })}
                </button>
              ))}
            </div>
          </div>
        </main>
      </>
    );
  }
  return <Shell ctx={ctx} />;
}

function Shell({ ctx }: { ctx: AppCtx }) {
  const r = ctx.session.role;
  return (
    <AppContext.Provider value={ctx}>
      <Router>
        {ctx.mode === 'demo' && <div className="demo-banner" role="note">{t('app.demoBanner')}</div>}
        {ctx.mode === 'firebase' && <AutoReminders />}
        {ctx.mode === 'firebase' && <IdleSignOut signOut={ctx.signOut} />}
        {ctx.mode === 'firebase' && <SignInLog />}
        <header className="topbar">
          <span className="brand"><HearsWordmark height={22} /><span className="brand-app">{t('app.name')}</span></span>
          <nav aria-label="Main">
            <RoleNav role={r} />
            <button onClick={ctx.signOut}>{t('nav.signOut')}</button>
            <LocaleContext.Consumer>{(set) => <LanguageSwitch onChange={set} />}</LocaleContext.Consumer>
          </nav>
          <span className="who">{t('auth.signedInAs', { name: ctx.session.displayName, role: t(`role.${r}`) })}</span>
        </header>
        <main>
          <HomeGuide role={r} />
          <Routes>
            <Route path="/" element={<Navigate to={NAV_PATH[ROLE_NAV[r].home]} replace />} />
            <Route path="/guide" element={<GuidePage />} />
            <Route path="/leads" element={<LeadsPage />} />
            <Route path="/leads/new" element={<NewLeadPage />} />
            <Route path="/leads/:id" element={<LeadDetailPage />} />
            <Route path="/leads/:id/survey" element={<SurveyWizard />} />
            <Route path="/followups" element={<FollowupsPage />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/pipeline" element={<PipelinePage />} />
            <Route path="/disputes" element={<DisputesPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/data" element={<DataPage />} />
            <Route path="/approvals" element={<ApprovalsPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="/quality" element={<QualityPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="*" element={<Navigate to={NAV_PATH[ROLE_NAV[r].home]} replace />} />
          </Routes>
        </main>
      </Router>
    </AppContext.Provider>
  );
}

/** Primary links for the role, the rest behind More (expands inline so it also works in the scrolling mobile bar). */
function RoleNav({ role }: { role: AppCtx['session']['role'] }) {
  const cfg = ROLE_NAV[role];
  const loc = useLocation();
  const inMore = cfg.more.some((k) => loc.pathname.startsWith(NAV_PATH[k]));
  const [open, setOpen] = useState(false);
  const show = open || inMore;
  const link = (k: (typeof cfg.primary)[number]) => <NavLink key={k} to={NAV_PATH[k]}>{t(`nav.${k}` as MessageKey)}</NavLink>;
  return (
    <>
      {cfg.primary.map(link)}
      {show && cfg.more.map(link)}
      {!inMore && <button type="button" aria-expanded={show} onClick={() => setOpen(!open)}>{t(show ? 'nav.less' : 'nav.more')}</button>}
      <NavLink to="/guide">{t('nav.guide')}</NavLink>
    </>
  );
}

function HomeGuide({ role }: { role: AppCtx['session']['role'] }) {
  const loc = useLocation();
  return loc.pathname === NAV_PATH[ROLE_NAV[role].home] ? <RoleGuide /> : null;
}

import type { Role } from '../domain/types';

export type NavKey = 'inbox' | 'dashboard' | 'pipeline' | 'leads' | 'followups' | 'tasks' | 'disputes' | 'data' | 'approvals' | 'team' | 'audit' | 'quality';
export const NAV_PATH: Record<NavKey, string> = {
  inbox: '/inbox', dashboard: '/dashboard', pipeline: '/pipeline', leads: '/leads', followups: '/followups', tasks: '/tasks',
  disputes: '/disputes', data: '/data', approvals: '/approvals', team: '/team', audit: '/audit', quality: '/quality',
};

/** What each role sees first (primary, at most five) and behind "More". Access itself is enforced by the rules. */
export const ROLE_NAV: Record<Role, { home: NavKey; primary: NavKey[]; more: NavKey[] }> = {
  sales: { home: 'inbox', primary: ['inbox', 'leads', 'pipeline', 'followups', 'tasks'], more: ['dashboard', 'quality', 'disputes'] },
  manager: { home: 'dashboard', primary: ['dashboard', 'inbox', 'pipeline', 'leads', 'approvals'], more: ['quality', 'tasks', 'followups', 'disputes', 'data', 'team', 'audit'] },
  admin: { home: 'dashboard', primary: ['dashboard', 'leads', 'team', 'data', 'approvals'], more: ['quality', 'inbox', 'pipeline', 'tasks', 'followups', 'disputes', 'audit'] },
  cfo: { home: 'approvals', primary: ['approvals', 'data', 'dashboard', 'quality'], more: ['leads', 'pipeline', 'inbox', 'tasks', 'followups', 'disputes'] },
  engineer: { home: 'approvals', primary: ['approvals', 'data', 'tasks', 'quality'], more: ['leads', 'inbox', 'pipeline', 'dashboard', 'followups', 'disputes'] },
};

/** First-run guide: numbered steps per role, each with the page it opens. Text lives in i18n as guide.<role>.<n>. */
export const ROLE_GUIDE: Record<Role, NavKey[]> = {
  sales: ['inbox', 'leads', 'leads', 'leads', 'pipeline'],
  manager: ['dashboard', 'dashboard', 'approvals', 'pipeline'],
  admin: ['team', 'dashboard', 'data', 'approvals'],
  cfo: ['data', 'data', 'data', 'approvals'],
  engineer: ['data', 'approvals', 'tasks'],
};

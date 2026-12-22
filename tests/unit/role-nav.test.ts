import { ROLE_GUIDE, ROLE_NAV } from '../../src/ui/roleNav';
import { ROLES } from '../../src/domain/types';
import { en } from '../../src/i18n/en';
import { vi } from '../../src/i18n/vi';

const ALLOWED: Record<string, string[]> = { data: ['engineer', 'cfo', 'manager', 'admin'], approvals: ['engineer', 'cfo', 'manager', 'admin'], team: ['manager', 'admin'], audit: ['manager', 'admin'] };

describe('role-based menu and first-run guide', () => {
  it.each(ROLES)('%s: home is first, at most five main items, no duplicates, nothing the role may not open', (role) => {
    const c = ROLE_NAV[role];
    expect(c.primary[0]).toBe(c.home);
    expect(c.primary.length).toBeLessThanOrEqual(5);
    const all = [...c.primary, ...c.more];
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) if (ALLOWED[k]) expect(ALLOWED[k]).toContain(role);
  });
  it.each(ROLES)('%s: every guide step has English and Vietnamese text', (role) => {
    const keys = [`guide.${role}.intro`, ...ROLE_GUIDE[role].map((_, i) => `guide.${role}.${i + 1}`)];
    for (const k of keys) { expect((en as Record<string, string>)[k]).toBeTruthy(); expect((vi as Record<string, string>)[k]).toBeTruthy(); }
  });
});

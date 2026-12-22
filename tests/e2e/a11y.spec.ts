/**
 * Automated accessibility check (WCAG 2.2 A/AA rules in axe-core) on the main pages, in English and Vietnamese.
 * Fails on serious or critical violations.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { navLink } from './nav';

async function axe(page: Page, name: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(bad, `${name}: serious/critical accessibility violations`).toEqual([]);
}

for (const locale of ['en', 'vi'] as const) {
  test(`accessibility ${locale}: main pages for manager`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('sae.locale', l), locale);
    await page.goto('/');
    await axe(page, 'sign-in');
    await page.getByRole('button', { name: /Demo Manager/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axe(page, 'dashboard');
    const pages = locale === 'en' ? ['Leads', 'Pipeline', 'Quality', 'Catalog & prices', 'Team'] : ['Khách hàng', 'Phễu bán hàng', 'Chất lượng', 'Thiết bị & giá', 'Thành viên'];
    for (const name of pages) {
      const l = await navLink(page, name);
      if ((await l.count()) === 0) continue;
      await l.click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await axe(page, name);
    }
  });
}

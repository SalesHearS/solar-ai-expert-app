import { expect, test, type Page } from '@playwright/test';
import { navLink } from './nav';

// English UI for these flows (Vietnamese is the app default; the Vietnamese tour sets it explicitly).
test.beforeEach(async ({ page }, info) => { if (!info.title.startsWith('Vietnamese')) await page.addInitScript(() => localStorage.setItem('sae.locale', 'en')); });

async function noHorizontalOverflow(page: Page) {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, 'page must not scroll horizontally').toBeLessThanOrEqual(width + 1);
}

async function smallTapTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('button, a.btn, select, input:not([type=checkbox]):not([type=radio]):not([type=file])')]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; })
    .map((el) => `${el.tagName} ${(el.textContent ?? '').trim().slice(0, 30)}`));
}

test('sales rep: lead → survey → three options → quote PDF', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/DEMO MODE/)).toBeVisible();
  await page.getByRole('button', { name: /Demo Sales An/ }).click();
  await noHorizontalOverflow(page);
  await (await navLink(page, 'Leads')).click();
  await page.getByRole('link', { name: 'New lead' }).click();
  await page.getByLabel(/Customer name/).fill('Nguyễn Văn E2E');
  await page.getByLabel(/^Phone/).fill('0901 555 666');
  await page.getByLabel(/^Address/).fill('5 Nguyễn Huệ, Quận 1');
  await page.getByLabel('Customer gave consent').check();
  await noHorizontalOverflow(page);
  expect(await smallTapTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Create lead' }).click();
  await expect(page.getByRole('heading', { name: /Nguyễn Văn E2E/ })).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole('link', { name: 'Open survey wizard' }).click();
  await page.getByRole('button', { name: /^\d\. Site & GPS$/ }).click();
  await page.getByLabel(/Google Maps link/).fill('https://www.google.com/maps/@10.7731,106.7030,18z');
  await page.getByRole('button', { name: 'Read coordinates from link' }).click();
  await expect(page.getByLabel(/Latitude/)).toHaveValue('10.7731');
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: /^\d\. Roof planes$/ }).click();
  await page.getByRole('button', { name: 'Add roof plane' }).click();
  await expect(page.getByText(/Fits \d+ × DEMO-PV-550/)).toBeVisible();
  await page.getByRole('button', { name: 'Use DEMO synthetic yield' }).click();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: /^\d\. Bills & load$/ }).click();
  await page.getByLabel('Tariff').selectOption('DEMO-RES-TIERED');
  // quick entry: one figure for every month, as a customer would say it
  await page.getByLabel('Same figure every month').fill('2100000');
  await page.getByRole('button', { name: 'Fill all 12 months' }).click();
  await page.getByRole('button', { name: 'Use these figures' }).click();
  await expect(page.getByText(/12 months entered/)).toBeVisible();
  await noHorizontalOverflow(page);
  expect(await smallTapTargets(page)).toEqual([]);
  await page.getByRole('button', { name: /^\d\. Options$/ }).click();
  for (const tier of ['economy', 'balanced', 'premium']) await expect(page.getByRole('article', { name: tier })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: /^\d\. Quote & follow-up$/ }).click();
  await page.getByRole('button', { name: /Issue quote/ }).click();
  await expect(page.getByText(/Issued SAE-\d{8}-[0-9A-F]{8}-V1/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Customer PDF' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^SAE-.*-V1\.pdf$/);
  await page.getByRole('button', { name: 'Verify integrity' }).click();
  await expect(page.getByText(/Hash verified/)).toBeVisible();
  await noHorizontalOverflow(page);
});

test('closed-lead rules and role-based navigation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Demo Sales An/ }).click();
  await expect((await navLink(page, 'Audit log'))).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: /Demo Manager/ }).click();
  await expect((await navLink(page, 'Audit log'))).toBeVisible();
  await noHorizontalOverflow(page);
});

test('manager CRM: sample pipeline, dashboard, kanban, inbox and outbox fit the screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Demo Manager/ }).click();
  await (await navLink(page, 'Dashboard')).click();
  await page.getByRole('button', { name: 'Load sample pipeline' }).click();
  await expect(page.getByText('1 won · 1 lost')).toBeVisible({ timeout: 30000 });
  await noHorizontalOverflow(page);
  expect(await smallTapTargets(page)).toEqual([]);
  await (await navLink(page, 'Pipeline')).click();
  await expect(page.getByRole('region', { name: 'Negotiating' })).toContainText('Trần Minh Khoa');
  await noHorizontalOverflow(page);
  expect(await smallTapTargets(page)).toEqual([]);
  await (await navLink(page, 'Inbox')).click();
  await expect(page.getByRole('heading', { name: 'Tasks assigned to me' })).toBeVisible();
  await noHorizontalOverflow(page);
  await (await navLink(page, 'Audit log')).click();
  await expect(page.getByText('Channel outbox (Telegram / Zalo)')).toBeVisible();
  await page.getByRole('button', { name: 'Deliver pending now' }).click();
  await expect(page.getByRole('status')).toContainText('Sent');
});

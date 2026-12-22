/**
 * Visual tour: every page for each role, with full-page screenshots (uploaded by CI as an artifact for review),
 * and hard failures for console errors, uncaught page errors, horizontal overflow and small tap targets.
 */
import { expect, test, type Page } from '@playwright/test';

// English UI for these flows (Vietnamese is the app default; the Vietnamese tour sets it explicitly).
test.beforeEach(async ({ page }, info) => { if (!info.title.startsWith('Vietnamese')) await page.addInitScript(() => localStorage.setItem('sae.locale', 'en')); });

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function shot(page: Page, name: string) {
  const project = test.info().project.name;
  await page.screenshot({ path: `screenshots/${project}/${name}.png`, fullPage: true });
  // small JPEG copy that CI prints into the job log for reviewers who cannot download artifacts
  await page.screenshot({ path: `screenshots-log/${project}/${name}.jpg`, fullPage: true, type: 'jpeg', quality: 30 });
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `${name}: page must not scroll horizontally`).toBeLessThanOrEqual(width + 1);
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a.btn, select, input:not([type=checkbox]):not([type=radio]):not([type=file]), summary')]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; })
    .map((el) => `${el.tagName} ${(el.textContent ?? '').trim().slice(0, 30)}`));
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
}

test('manager tour: every page after loading the sample pipeline', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await shot(page, '00-sign-in');
  await page.getByRole('button', { name: /Demo Manager/ }).click();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('button', { name: 'Load sample pipeline' }).click();
  await expect(page.getByText('1 won · 1 lost')).toBeVisible({ timeout: 30000 });
  await shot(page, '01-dashboard');
  for (const [link, name, marker] of [['Inbox', '02-inbox', 'Tasks assigned to me'], ['Pipeline', '03-pipeline', 'Pipeline'], ['Leads', '04-leads', 'Trần Minh Khoa'], ['Follow-ups', '05-followups', null], ['Tasks', '06-tasks', 'Confirm roof structure photos'], ['Catalog & prices', '07-data', null], ['Approvals', '08-approvals', null], ['Disputes', '09a-disputes', null], ['Audit log', '09-audit', 'Channel outbox']] as const) {
    const l = page.getByRole('link', { name: link, exact: true });
    if ((await l.count()) === 0) continue;
    await l.click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (marker) await expect(page.locator('main').getByText(marker, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await shot(page, name);
  }
  await page.getByRole('link', { name: 'Leads', exact: true }).click();
  await page.getByRole('link', { name: /Nguyễn Thị Hoa/ }).first().click();
  await expect(page.getByRole('heading', { name: /Nguyễn Thị Hoa/ })).toBeVisible();
  await shot(page, '10-lead-detail');
  await page.getByRole('link', { name: 'Open survey wizard' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (let step = 1; step <= 7; step++) {
    await shot(page, `11-survey-step-${step}`);
    const next = page.getByRole('button', { name: /^Next/ });
    if ((await next.count()) === 0 || !(await next.isEnabled())) break;
    await next.click();
  }
  const details = page.getByText('Layout, charts and sensitivity').first();
  if (await details.count()) { await details.click(); await shot(page, '12-options-charts'); }
  expect(errors).toEqual([]);
});

test('sales tour: inbox, pipeline and tasks as a sales rep', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Demo Manager/ }).click();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('button', { name: 'Load sample pipeline' }).click();
  await expect(page.getByText('1 won · 1 lost')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: /Demo Sales An/ }).click();
  for (const [link, name] of [['Inbox', '20-sales-inbox'], ['Dashboard', '21-sales-dashboard'], ['Pipeline', '22-sales-pipeline'], ['Tasks', '23-sales-tasks']] as const) {
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, name);
  }
  // a sales rep sees only their own customers in the pipeline
  await page.getByRole('link', { name: 'Pipeline', exact: true }).click();
  await expect(page.getByText(/Hoàng Gia Bảo/)).toHaveCount(0);
  // documents: file a lead's notes to the simulated Drive
  await page.getByRole('link', { name: 'Leads', exact: true }).click();
  await page.locator('main a[href*="/leads/"]:not([href$="/new"])').first().click();
  await expect(page.getByRole('heading', { name: 'Documents (Drive / OneDrive)' })).toBeVisible();
  await page.getByRole('button', { name: 'Sync documents' }).click();
  await expect(page.getByText(/Uploaded \d+, already synced/)).toBeVisible({ timeout: 30000 });
  await shot(page, '24-sales-lead-documents');
  // CFO: commercial policy and approvals
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: /Demo CFO/ }).click();
  await page.getByRole('link', { name: 'Catalog & prices', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Commercial approval policy (CFO)' })).toBeVisible();
  await shot(page, '25-cfo-policy');
  await page.getByRole('link', { name: 'Approvals', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await shot(page, '26-cfo-approvals');
  expect(errors).toEqual([]);
});

test('Vietnamese tour: default language, key pages fit the screen', async ({ page }) => {
  const errors = watch(page);
  await page.addInitScript(() => localStorage.removeItem('sae.locale'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
  await shot(page, '30-vi-sign-in');
  await page.getByRole('button', { name: /Demo Manager/ }).click();
  await page.getByRole('link', { name: 'Tổng quan' }).click();
  await page.getByRole('button', { name: 'Nạp dữ liệu mẫu' }).click();
  await expect(page.getByText('1 thắng · 1 mất')).toBeVisible({ timeout: 30000 });
  await shot(page, '31-vi-dashboard');
  for (const [link, name] of [['Hộp việc', '32-vi-inbox'], ['Phễu bán hàng', '33-vi-pipeline'], ['Công việc', '34-vi-tasks']] as const) {
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, name);
  }
  await page.getByRole('link', { name: 'Khách hàng', exact: true }).click();
  await page.locator('main a[href*="/leads/"]:not([href$="/new"])').first().click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ (Drive / OneDrive)' })).toBeVisible();
  await shot(page, '35-vi-lead-detail');
  expect(errors).toEqual([]);
});

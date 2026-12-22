// Opens the live GitHub Pages DEMO in Chromium at phone size: sign in, open key screens, fail on page errors.
import { chromium } from '@playwright/test';
const url = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url, { waitUntil: 'networkidle' });
await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor({ timeout: 20000 });
await page.getByRole('button', { name: /Demo Sales An/ }).click();
const nav = page.getByRole('navigation', { name: 'Main' });
for (const name of ['Việc hôm nay', 'Phễu bán hàng', 'Khách hàng', 'Công việc', 'Tổng quan']) {
  const link = nav.getByRole('link', { name, exact: true });
  if ((await link.count()) === 0) await nav.getByRole('button', { name: 'Thêm' }).click();
  await link.click();
  await page.getByRole('heading', { level: 1 }).waitFor();
  console.log(`ok: ${name} -> ${page.url()}`);
}
await page.reload({ waitUntil: 'networkidle' });
await page.getByRole('heading', { level: 1 }).waitFor();
console.log(`ok: reload keeps the screen -> ${page.url()}`);
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('LIVE SMOKE PASS');

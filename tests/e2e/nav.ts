import type { Locator, Page } from '@playwright/test';

/** A main-menu link by its exact label; opens "More" first when the link sits behind it for this role. */
export async function navLink(page: Page, name: string): Promise<Locator> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const l = nav.getByRole('link', { name, exact: true });
  if ((await l.count()) === 0) {
    const more = nav.getByRole('button', { name: /^(More|Thêm)$/ });
    if (await more.count()) await more.click();
  }
  return l;
}

/** Seeds DEMO mode with a tenant, one user per role and the labelled DEMO catalog/pricebook/tariffs. */
import type { DocStore } from './store';
import type { Member, Role } from '../domain/types';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFFS } from '../fixtures/demo';
import type { CatalogDoc, PricebookDoc, TariffDoc } from '../domain/server';

export const DEMO_TENANT = 'demo-tenant';
export const DEMO_USERS: Array<{ uid: string; role: Role; name: string }> = [
  { uid: 'demo-sales-1', role: 'sales', name: 'Demo Sales An' },
  { uid: 'demo-sales-2', role: 'sales', name: 'Demo Sales Binh' },
  { uid: 'demo-engineer', role: 'engineer', name: 'Demo Engineer' },
  { uid: 'demo-cfo', role: 'cfo', name: 'Demo CFO' },
  { uid: 'demo-manager', role: 'manager', name: 'Demo Manager' },
  { uid: 'demo-admin', role: 'admin', name: 'Demo Admin' },
];

export async function seedDemo(store: DocStore, now: string): Promise<void> {
  if (await store.get(`tenants/${DEMO_TENANT}`)) return;
  await store.set(`tenants/${DEMO_TENANT}`, { id: DEMO_TENANT, name: 'Demo Solar Co. (synthetic)', demo: true, created_at: now });
  for (const u of DEMO_USERS) {
    const m: Member = { uid: u.uid, tenant_id: DEMO_TENANT, email: `${u.uid}@demo.invalid`, display_name: u.name, role: u.role, active: true };
    await store.set(`tenants/${DEMO_TENANT}/members/${u.uid}`, m);
  }
  const approved = { approved: true, approved_by: 'demo-engineer', approved_at: now };
  for (const s of [...DEMO_MODULES, ...DEMO_INVERTERS, ...DEMO_BESS]) {
    const c: CatalogDoc = { tenant_id: DEMO_TENANT, sku: s.sku, category: s.category, spec: s, ...approved };
    await store.set(`tenants/${DEMO_TENANT}/catalog/${s.sku}`, c);
  }
  await store.set(`tenants/${DEMO_TENANT}/catalog/${DEMO_MOUNTING_SKU}`, { tenant_id: DEMO_TENANT, sku: DEMO_MOUNTING_SKU, category: 'mounting', spec: null, ...approved } satisfies CatalogDoc);
  await store.set(`tenants/${DEMO_TENANT}/catalog/${DEMO_BOS_SKU}`, { tenant_id: DEMO_TENANT, sku: DEMO_BOS_SKU, category: 'bos', spec: null, ...approved } satisfies CatalogDoc);
  const pb: PricebookDoc = { ...DEMO_PRICEBOOK, tenant_id: DEMO_TENANT, created_at: now, created_by: 'demo-cfo', updated_at: now, updated_by: 'demo-cfo', schema_version: 1 };
  await store.set(`tenants/${DEMO_TENANT}/pricebooks/${DEMO_PRICEBOOK.id}@${DEMO_PRICEBOOK.version}`, pb);
  for (const t of DEMO_TARIFFS) await store.set(`tenants/${DEMO_TENANT}/tariffs/${t.id}`, { tenant_id: DEMO_TENANT, id: t.id, tariff: t } satisfies TariffDoc);
}

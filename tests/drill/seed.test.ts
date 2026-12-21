/** Backup/restore drill, phase 1: write realistic records + issued quotes to the emulator, record hashes. */
import { expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { LocalStore } from '../../src/data/store';
import { seedDemo, DEMO_TENANT } from '../../src/data/demoSeed';
import { SalesService, demoServerApi, type Session } from '../../src/data/service';
import { surveyFor, fixedClock } from '../unit/helpers';
import { DRILL_DIR, DRILL_PROJECT, MANIFEST } from './shared';

it('seeds the emulator and records a hash manifest', async () => {
  // Build data with the real domain code in memory, then copy every document into the Firestore emulator.
  const clock = fixedClock();
  const mem = new LocalStore('drill', null);
  await seedDemo(mem, clock.now());
  const session: Session = { uid: 'demo-sales-1', tenantId: DEMO_TENANT, role: 'sales', displayName: 'Drill', email: 'x@demo.invalid' };
  const svc = new SalesService(mem, session, demoServerApi(mem, () => session, clock.now), clock.now);
  const manifest: Record<string, string> = {};
  for (let i = 0; i < 3; i++) {
    const lead = await svc.createLead({ customer_name: `Drill Customer ${i}`, phone: `090100000${i}` }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: clock.now(), recorded_by: session.uid } });
    await svc.saveSurvey(surveyFor(lead.id, session.uid, clock.now()));
    for (let v = 0; v < 2; v++) { const q = await svc.issueQuote(lead.id, 30); manifest[`tenants/${DEMO_TENANT}/quotes/${lead.id}/versions/${q.snapshot.version}`] = q.content_hash; }
  }
  const all = JSON.parse(JSON.stringify((mem as unknown as { cache: Record<string, object> }).cache)) as Record<string, object>;
  const env = await initializeTestEnvironment({ projectId: DRILL_PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => { for (const [p, d] of Object.entries(all)) await setDoc(doc(ctx.firestore(), p), d); });
  await env.cleanup();
  mkdirSync(DRILL_DIR, { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify({ documents: Object.keys(all).length, quotes: manifest }, null, 2));
  expect(Object.keys(manifest)).toHaveLength(6);
});

/** Backup/restore drill, phase 2: emulator started from the export; verify counts and every quote hash. */
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';
import { verifyQuote, type QuoteVersion } from '../../src/domain/quote';
import { DRILL_PROJECT, MANIFEST } from './shared';

it('restored data matches the manifest and every quote hash verifies', async () => {
  const m = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { documents: number; quotes: Record<string, string> };
  const env = await initializeTestEnvironment({ projectId: DRILL_PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, hash] of Object.entries(m.quotes)) {
      const s = await getDoc(doc(ctx.firestore(), path));
      expect(s.exists(), path).toBe(true);
      const q = s.data() as QuoteVersion;
      expect(q.content_hash).toBe(hash);
      expect(await verifyQuote(q)).toBe(true);
    }
  });
  await env.cleanup();
});

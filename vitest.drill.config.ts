import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { environment: 'node', include: [process.env.DRILL_PHASE === 'verify' ? 'tests/drill/verify.test.ts' : 'tests/drill/seed.test.ts'], testTimeout: 60000 } });

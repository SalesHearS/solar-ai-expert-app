import { describe, expect, it } from 'vitest';
import { IDLE_LIMIT_MS, idleExpired } from '../../src/ui/idle';

describe('sign-out after inactivity', () => {
  it('expires only after 8 hours without input', () => {
    expect(IDLE_LIMIT_MS).toBe(8 * 3600 * 1000);
    expect(idleExpired(null, Date.now())).toBe(false);
    expect(idleExpired(0 + 1, 1 + IDLE_LIMIT_MS)).toBe(false);
    expect(idleExpired(1, 2 + IDLE_LIMIT_MS)).toBe(true);
  });
});

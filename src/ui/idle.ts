/** Signs the user out after this long with no keyboard, mouse or touch input in any tab (shared device protection). */
export const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000;

export function idleExpired(lastActive: number | null, now: number, limit = IDLE_LIMIT_MS): boolean {
  return lastActive !== null && now - lastActive > limit;
}

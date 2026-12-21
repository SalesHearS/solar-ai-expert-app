/** English message catalog (source of truth). Keys are stable; values may change. */
export const en = {
  'app.name': 'Solar AI Expert',
  'app.demoBanner': 'DEMO MODE – synthetic data stored only in this browser. Not for real customers.',
} as const;
export type MessageKey = keyof typeof en;

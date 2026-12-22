/** Lightweight runtime config (no Firebase SDK import) so DEMO builds do not load Firebase. */
export const firebaseEnabled = Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID);
/** Firebase plan: 'spark' (free, no Cloud Functions: server steps run in the browser) or 'blaze' (Cloud Functions). */
export const firebasePlan: 'spark' | 'blaze' = import.meta.env.VITE_FIREBASE_PLAN === 'spark' ? 'spark' : 'blaze';
/** The company's tenant id; invitations live under tenants/<id>/invites. */
export const defaultTenantId: string = (import.meta.env.VITE_TENANT_ID as string | undefined) || 'hears';
/** Watermarked DEMO quotes in a real tenant are off unless deliberately enabled for a trial. */
export const allowDemoQuotes = import.meta.env.VITE_ALLOW_DEMO_QUOTES === 'true';

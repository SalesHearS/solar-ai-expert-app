/** Lightweight runtime config (no Firebase SDK import) so DEMO builds do not load Firebase. */
export const firebaseEnabled = Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID);

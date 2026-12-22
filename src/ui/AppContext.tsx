import { createContext, useContext } from 'react';
import type { SalesService, Session } from '../data/service';

export interface AppCtx { service: SalesService; session: Session; mode: 'demo' | 'firebase'; signOut: () => void }
export const AppContext = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error('AppContext missing');
  return c;
}

/** Setter for the active language; changing it re-renders the app. */
export const LocaleContext = createContext<(l: import('../i18n').Locale) => void>(() => undefined);

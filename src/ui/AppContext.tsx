import { createContext, useContext } from 'react';
import type { SalesService, Session } from '../data/service';

export interface AppCtx { service: SalesService; session: Session; mode: 'demo' | 'firebase'; signOut: () => void }
export const AppContext = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error('AppContext missing');
  return c;
}

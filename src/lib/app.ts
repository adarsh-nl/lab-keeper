import { createContext, useContext } from 'react';
import type { Id } from '../../convex/_generated/dataModel';

export type Tab = 'home' | 'ask' | 'inventory' | 'mine' | 'admin';

export type Me = { _id: Id<'users'>; name: string; email: string; role: 'pending' | 'member' | 'admin' };

type AppContextValue = {
  me: Me;
  go: (tab: Tab) => void;
  openItem: (itemId: Id<'items'>) => void;
};

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (value === null) throw new Error('useApp must be used inside the signed-in app');
  return value;
}

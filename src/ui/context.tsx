import { type ReactNode } from 'react';
import { AppContext, type AppContextValue } from './app-context';

export function AppProvider({
  store,
  controller,
  children
}: AppContextValue & { children: ReactNode }) {
  return <AppContext.Provider value={{ store, controller }}>{children}</AppContext.Provider>;
}

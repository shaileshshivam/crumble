import { createContext, useContext } from 'react';
import { useStore, type Store } from '../core/store';
import type { AppState } from '../state/app-state';
import type { AppController } from '../state/controller';

export interface AppContextValue {
  store: Store<AppState>;
  controller: AppController;
}

export const AppContext = createContext<AppContextValue | null>(null);

function useAppContext(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppProvider is missing.');
  return value;
}

/** Subscribes to a slice of app state. */
export function useAppState<S>(selector: (state: AppState) => S): S {
  return useStore(useAppContext().store, selector);
}

export function useController(): AppController {
  return useAppContext().controller;
}

export function useAppStore(): Store<AppState> {
  return useAppContext().store;
}

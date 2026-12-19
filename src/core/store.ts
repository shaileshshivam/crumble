import { useSyncExternalStore } from 'react';

/**
 * A minimal external store: one immutable state object, synchronous
 * updates, subscribers notified after each change. React reads it through
 * `useStore` (useSyncExternalStore), so updates never tear.
 */
export interface Store<T> {
  getState(): T;
  setState(update: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();

  return {
    getState: () => state,
    setState(update) {
      const patch = typeof update === 'function' ? update(state) : update;
      const keys = Object.keys(patch) as Array<keyof T>;
      if (keys.every((key) => Object.is(patch[key], state[key]))) return;
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

/**
 * Subscribes a component to a slice of the store. The selector must return
 * a stable reference for unchanged data (select fields, or memoize derived
 * arrays with `createSelector`).
 */
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState())
  );
}

/**
 * Memoizes a derived value on the identity of its inputs, so selectors that
 * build arrays return the same array until an input changes.
 */
export function createSelector<T, I extends readonly unknown[], R>(
  inputs: (state: T) => readonly [...I],
  compute: (...args: I) => R
): (state: T) => R {
  let lastInputs: readonly unknown[] | null = null;
  let lastResult: R;
  return (state: T) => {
    const next = inputs(state);
    if (
      lastInputs &&
      next.length === lastInputs.length &&
      next.every((value, i) => Object.is(value, lastInputs![i]))
    ) {
      return lastResult;
    }
    lastInputs = next;
    lastResult = compute(...(next as unknown as I));
    return lastResult;
  };
}

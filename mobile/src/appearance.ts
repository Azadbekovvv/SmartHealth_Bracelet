import { useSyncExternalStore } from 'react';

export type Appearance = 'light' | 'contrast';
let current: Appearance = 'light';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function read() { return current; }

export function setAppearance(theme: Appearance = 'light') {
  if (current === theme) return;
  current = theme;
  listeners.forEach((listener) => listener());
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, read, read);
}

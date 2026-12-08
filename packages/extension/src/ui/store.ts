import type { CapturedElement, Target } from '@pinpoint/shared';
import { useSyncExternalStore } from 'react';
import type { HistoryEntry } from '../lib/history';
import type { PopupContext, SubmitErrorCode } from '../lib/messages';
import type { Box } from './anchor';

export type ComposeState = {
  key: number;
  element: Element;
  captured: CapturedElement;
  shortLabel: string;
  target: Target;
  context: PopupContext | null;
  /** Bumped when the panel comes back after changing the element: refocus the note. */
  refocus: number;
};

export type ToastItem = {
  id: string;
  target: Target;
  note: string;
  entry: HistoryEntry | null;
  sending: boolean;
  error?: { code: SubmitErrorCode; message: string };
};

/**
 * `picking`/`capturing` with `compose` set means the user is changing the element of an
 * open panel: the panel stays mounted (hidden), so everything typed in it survives.
 */
export type UiState = {
  mode: 'idle' | 'picking' | 'capturing' | 'composing';
  pickTarget?: Target;
  hover?: { rect: Box; label: string };
  compose?: ComposeState;
  toasts: ToastItem[];
  theme: 'system' | 'light' | 'dark';
};

export type Store = {
  get: () => UiState;
  set: (patch: Partial<UiState> | ((s: UiState) => Partial<UiState>)) => void;
  subscribe: (fn: () => void) => () => void;
};

export function createStore(initial: UiState): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (patch) => {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      for (const l of listeners) l();
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function useStore(store: Store): UiState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export function upsertToast(toasts: ToastItem[], toast: ToastItem): ToastItem[] {
  const rest = toasts.filter((t) => t.id !== toast.id);
  return [...rest, toast].slice(-3);
}

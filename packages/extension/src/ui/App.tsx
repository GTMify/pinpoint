import { useCallback } from 'react';
import type { PinpointRequest, Target } from '@pinpoint/shared';
import type { HistoryEntry } from '../lib/history';
import type { SubmitResult } from '../lib/messages';
import { Panel, type PanelProps } from './Panel';
import { useAnchorRect } from './useAnchorRect';
import { upsertToast, useStore, type Store, type ToastItem } from './store';
import { useResolvedTheme } from './theme';
import { Toast } from './Toast';

/** Root of the in-page UI (rendered inside the shadow root). */
export function App({
  store,
  onCancel,
  onChangeElement,
}: {
  store: Store;
  onCancel: () => void;
  /** Re-pick the element of the open panel (keeps everything typed in it). */
  onChangeElement: () => void;
}) {
  const state = useStore(store);
  const theme = useResolvedTheme(state.theme);

  const updateToast = useCallback(
    (t: ToastItem) => store.set((s) => ({ toasts: upsertToast(s.toasts, t) })),
    [store],
  );
  const mergeEntry = useCallback(
    (id: string, entry: HistoryEntry) =>
      store.set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, entry } : t)) })),
    [store],
  );
  const onTargetChange = useCallback(
    (target: Target) => store.set((s) => (s.compose ? { compose: { ...s.compose, target } } : {})),
    [store],
  );
  const dismiss = useCallback(
    (id: string) => store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    [store],
  );

  const onSending = useCallback(
    (request: PinpointRequest) => {
      // Collapse the popup into a toast straight away.
      store.set((s) => ({
        mode: 'idle',
        compose: undefined,
        toasts: upsertToast(s.toasts, {
          id: request.id,
          target: request.target,
          note: request.note,
          entry: null,
          sending: true,
        }),
      }));
      onCancel();
    },
    [store, onCancel],
  );

  const onResult = useCallback(
    (request: PinpointRequest, result: SubmitResult) => {
      const base: ToastItem = {
        id: request.id,
        target: request.target,
        note: request.note,
        entry: null,
        sending: false,
      };
      updateToast(
        result.ok
          ? { ...base, entry: result.entry }
          : {
              ...base,
              entry: result.entry ?? null,
              error: { code: result.code, message: result.error },
            },
      );
    },
    [updateToast],
  );

  // While the screenshot is taken everything is hidden but stays mounted: when the
  // element of an open panel is being changed, the panel keeps its state.
  const changing = state.compose !== undefined && state.mode !== 'composing';

  return (
    <div
      className={`pp-root pp-theme-${theme}`}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 2147483647,
        visibility: state.mode === 'capturing' ? 'hidden' : undefined,
      }}
    >
      {state.mode === 'picking' && (
        <div className={`pp-accent-${state.pickTarget ?? 'claude'}`}>
          {state.hover && (
            <div
              className="pp-pick-box"
              style={{
                top: state.hover.rect.y,
                left: state.hover.rect.x,
                width: state.hover.rect.width,
                height: state.hover.rect.height,
              }}
              data-testid="pp-pick-box"
            />
          )}
          <div
            className="pp-glass pp-panel pp-fade fixed top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 text-sm"
            role="status"
            aria-live="polite"
          >
            <span className="pp-medium">
              {state.compose ? 'Pick a different element' : 'Pick an element'}
            </span>
            <span className="pp-muted">
              {' '}
              {state.hover ? (
                <code className="pp-mono">{state.hover.label}</code>
              ) : (
                'hover and click'
              )}{' '}
              · ↑ parent · {state.compose ? 'Esc to keep the current one' : 'Esc to exit'}
            </span>
          </div>
        </div>
      )}

      {state.compose && (
        <div
          className={`pp-accent-${state.compose.target}`}
          style={changing ? { display: 'none' } : undefined}
          data-testid="pp-composer"
        >
          <Composer
            key={state.compose.key}
            compose={state.compose}
            onCancel={onCancel}
            onSending={onSending}
            onResult={onResult}
            onTargetChange={onTargetChange}
            onChangeElement={onChangeElement}
          />
        </div>
      )}

      <div className="fixed right-3 bottom-3 flex flex-col items-end gap-2" data-testid="pp-toasts">
        {state.toasts.map((t) => (
          <Toast
            key={t.id}
            toast={t}
            onDismiss={() => dismiss(t.id)}
            onUpdate={updateToast}
            onEntry={mergeEntry}
          />
        ))}
      </div>
    </div>
  );
}

/** Dimmed backdrop with a cut-out around the element, plus the popup anchored to it. */
function Composer(props: Omit<PanelProps, 'rect'>) {
  const rect = useAnchorRect(props.compose.element, props.compose.captured.rect);
  return (
    <>
      <div
        style={{ position: 'fixed', inset: 0, pointerEvents: 'auto' }}
        aria-hidden="true"
        data-testid="pp-backdrop"
      />
      <div
        className="pp-cutout"
        style={{ top: rect.y, left: rect.x, width: rect.width, height: rect.height }}
        data-testid="pp-cutout"
      />
      <Panel {...props} rect={rect} />
    </>
  );
}

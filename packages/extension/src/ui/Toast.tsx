import { useEffect, useState } from 'react';
import type { HistoryEntry } from '../lib/history';
import { sendToBg } from '../lib/bg';
import { isFinal } from '../lib/history';
import { BrandMark } from './BrandMark';
import { AlertIcon, CheckIcon, CloseIcon } from './icons';
import type { ToastItem } from './store';

export const POLL_MS = 2000;

const STATE_LABEL = {
  queued: 'Queued',
  delivered: 'Delivered to Claude Code',
  in_progress: 'Claude is working on it',
  done: 'Done',
  failed: 'Failed',
} as const;

function headline(t: ToastItem): string {
  if (t.sending)
    return t.target === 'linear' ? 'Creating Linear issue…' : 'Sending to Claude Code…';
  if (t.error)
    return t.target === 'linear' ? 'Could not create the issue' : 'Could not reach Claude Code';
  const state = t.entry?.status.state ?? 'queued';
  if (t.target === 'linear' && state === 'done')
    return `Created ${t.entry?.status.linearIssue?.identifier ?? 'issue'}`;
  return STATE_LABEL[state];
}

/** Live status for one request. Polls the channel server (via background) every 2s while visible. */
export function Toast({
  toast,
  onDismiss,
  onUpdate,
  onEntry,
}: {
  toast: ToastItem;
  onDismiss: () => void;
  onUpdate: (t: ToastItem) => void;
  onEntry: (id: string, entry: HistoryEntry) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const state = toast.entry?.status.state;
  const final = !!toast.error || (state !== undefined && isFinal(state));
  const failed = !!toast.error || state === 'failed';

  useEffect(() => {
    if (
      toast.target !== 'claude' ||
      toast.sending ||
      final ||
      document.visibilityState === 'hidden'
    )
      return;
    let cancelled = false;
    const poll = async () => {
      const entry = await sendToBg({ type: 'get-status', id: toast.id }).catch(() => null);
      if (!cancelled && entry) onEntry(toast.id, entry);
    };
    const timer = setInterval(() => void poll(), POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [toast.id, toast.target, toast.sending, final, onEntry]);

  // Auto-dismiss successful toasts after a while (paused on hover).
  useEffect(() => {
    if (!final || failed || hovered) return;
    const timer = setTimeout(onDismiss, toast.target === 'linear' ? 8000 : 20000);
    return () => clearTimeout(timer);
  }, [final, failed, hovered, onDismiss, toast.target]);

  const retry = async () => {
    onUpdate({ ...toast, sending: true, error: undefined });
    const result = await sendToBg({ type: 'retry', id: toast.id }).catch(() => null);
    if (!result)
      onUpdate({ ...toast, sending: false, error: { code: 'server', message: 'Retry failed.' } });
    else if (result.ok)
      onUpdate({ ...toast, sending: false, error: undefined, entry: result.entry });
    else
      onUpdate({
        ...toast,
        sending: false,
        error: { code: result.code, message: result.error },
        entry: result.entry ?? toast.entry,
      });
  };

  const message = toast.error?.message ?? toast.entry?.status.message;
  const issue = toast.entry?.status.linearIssue;
  const needsSettings =
    toast.error &&
    ['auth', 'not_configured', 'unauthorized', 'forbidden'].includes(toast.error.code);

  return (
    <div
      role={failed ? 'alert' : 'status'}
      aria-live={failed ? 'assertive' : 'polite'}
      className={`pp-glass pp-panel pp-toast-enter pp-accent-${toast.target} flex w-[340px] max-w-[calc(100vw-24px)] gap-2.5 p-3`}
      style={{ pointerEvents: 'auto' }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-testid="pp-toast"
      data-state={toast.sending ? 'sending' : toast.error ? 'error' : (state ?? 'queued')}
    >
      <span
        className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full"
        style={{
          background: failed ? 'var(--pp-danger)' : 'var(--pp-accent)',
          color: failed ? 'var(--pp-opaque)' : 'var(--pp-on-accent)',
        }}
        aria-hidden="true"
      >
        {toast.sending || (!final && toast.target === 'claude') ? (
          <span className="pp-spinner" style={{ width: 12, height: 12 }} />
        ) : failed ? (
          <AlertIcon size={13} />
        ) : final ? (
          <CheckIcon size={13} />
        ) : (
          // Only reached for Linear (Claude shows a spinner until final): white mark on Linear's colour.
          <BrandMark target="linear" tone="on-dark" size={13} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="pp-medium m-0 text-sm" data-testid="pp-toast-title">
          {headline(toast)}
        </p>
        {message && !(toast.target === 'linear' && state === 'done') && (
          <p
            className="pp-muted pp-scroll m-0 mt-0.5 max-h-40 overflow-auto text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"
            data-testid="pp-toast-message"
          >
            {message}
          </p>
        )}
        {!message && <p className="pp-muted m-0 mt-0.5 truncate text-sm">{toast.note}</p>}
        <div className="mt-1.5 flex flex-wrap gap-3 text-sm">
          {issue && (
            <a
              className="pp-link pp-focusable"
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="pp-toast-issue"
            >
              Open {issue.identifier}
            </a>
          )}
          {toast.error && !needsSettings && (
            <button type="button" className="pp-link pp-focusable" onClick={() => void retry()}>
              Retry
            </button>
          )}
          {needsSettings && (
            <button
              type="button"
              className="pp-link pp-focusable"
              onClick={() => void sendToBg({ type: 'open-options' })}
            >
              Open options
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        className="pp-button pp-button-ghost pp-focusable h-6 w-6 flex-none p-1"
        onClick={onDismiss}
      >
        <CloseIcon size={12} />
      </button>
    </div>
  );
}

import { Select } from './Select';
import { LIMITS, type LinearPriority, type PinpointRequest, type Target } from '@pinpoint/shared';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { sendToBg } from '../lib/bg';
import { titleFromNote } from '../lib/linear-description';
import type { SubmitResult } from '../lib/messages';
import { computePanelPosition, type Box, type Position } from './anchor';
import { AutoTextarea } from './AutoTextarea';
import { ElementChip } from './ElementChip';
import { trapTab } from './focus';
import { CloseIcon } from './icons';
import { LabelPicker } from './LabelPicker';
import { SegmentedToggle } from './SegmentedToggle';
import type { ComposeState } from './store';

export const PRIORITIES: { value: LinearPriority; label: string }[] = [
  { value: 0, label: 'No priority' },
  { value: 1, label: 'Urgent' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' },
];

const PANEL_WIDTH = 368;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export type PanelProps = {
  compose: ComposeState;
  rect: Box;
  onCancel: () => void;
  /** The toggle changed (the backdrop outline follows the accent). */
  onTargetChange?: (target: Target) => void;
  /** Pick a different element without losing what's been typed. */
  onChangeElement?: () => void;
  onSending: (request: PinpointRequest) => void;
  onResult: (request: PinpointRequest, result: SubmitResult) => void;
};

export function Panel({
  compose,
  rect,
  onCancel,
  onSending,
  onResult,
  onTargetChange,
  onChangeElement,
}: PanelProps) {
  const { captured, context } = compose;
  const settings = context?.settings;
  const initialChoices = settings?.linearLast ?? settings?.linearDefaults;
  const [target, setTarget] = useState<Target>(compose.target);
  const [note, setNote] = useState('');
  // null until the user edits the title; until then it follows the note's first line.
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<string | undefined>(undefined);
  const [priority, setPriority] = useState<LinearPriority>(0);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [port, setPort] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const noteId = useId();
  const catalog = context?.linear ?? null;

  // Seed Linear choices once the context arrives (last used → defaults → first team).
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !context) return;
    seeded.current = true;
    const teams = context.linear?.teams ?? [];
    const wanted = initialChoices?.teamId;
    setTeamId(teams.some((t) => t.id === wanted) ? wanted : teams[0]?.id);
    setPriority(initialChoices?.priority ?? 0);
    setLabelIds(initialChoices?.labelIds ?? []);
    setPort(context.routedPort ?? undefined);
  }, [context, initialChoices]);

  // On open, and again when the panel comes back after changing the element.
  useEffect(() => {
    noteRef.current?.focus();
  }, [compose.refocus]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const size = { width: el.offsetWidth || PANEL_WIDTH, height: el.offsetHeight };
    setPosition(
      computePanelPosition(rect, size, { width: window.innerWidth, height: window.innerHeight }),
    );
  }, [rect, target, error, context, note]);

  useEffect(() => {
    const onResize = () => setPosition((p) => (p ? { ...p } : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const title = titleOverride ?? titleFromNote(note, LIMITS.linearTitle);

  const labels = useMemo(
    () => (catalog?.labels ?? []).filter((l) => l.teamId === null || l.teamId === teamId),
    [catalog, teamId],
  );
  const sessions = context?.sessions ?? [];
  const linearMissing = target === 'linear' && context !== null && !settings?.linearConfigured;
  const canSend =
    !sending &&
    note.trim().length > 0 &&
    (target === 'claude' || (!linearMissing && !!teamId && title.trim().length > 0));

  const send = async () => {
    if (!canSend) {
      if (!note.trim()) setError('Describe the change first.');
      else if (target === 'linear' && !teamId) setError('Pick a Linear team.');
      return;
    }
    setError(null);
    setSending(true);
    const request: PinpointRequest = {
      id: crypto.randomUUID(),
      target,
      note: note.trim(),
      element: captured,
      createdAt: new Date().toISOString(),
    };
    if (target === 'linear' && teamId) {
      request.linear = {
        teamId,
        title: title.trim().slice(0, LIMITS.linearTitle),
        priority,
        labelIds: labelIds.filter((id) => labels.some((l) => l.id === id)),
      };
    }
    // Only an explicit choice in the session picker overrides the routing table.
    const pickedPort =
      target === 'claude' &&
      sessions.length > 1 &&
      port !== undefined &&
      port !== context?.routedPort
        ? port
        : undefined;
    onSending(request);
    try {
      const result = await sendToBg({
        type: 'submit',
        request,
        ...(pickedPort !== undefined ? { port: pickedPort } : {}),
      });
      onResult(request, result);
    } catch {
      onResult(request, {
        ok: false,
        code: 'server',
        error: 'The extension was reloaded. Refresh the page and try again.',
      });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send();
    } else if (panelRef.current) {
      trapTab(e.nativeEvent, panelRef.current);
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className={`pp-glass pp-panel pp-enter pp-accent-${target} fixed flex flex-col gap-3 p-3`}
      style={{
        width: PANEL_WIDTH,
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: 'calc(100vh - 24px)',
        top: position?.top ?? -9999,
        left: position?.left ?? -9999,
        pointerEvents: 'auto',
      }}
      data-testid="pp-panel"
      data-placement={position?.placement}
    >
      <div className="flex items-center gap-2">
        <h2 id={titleId} className="sr-only">
          Send this element to {target === 'linear' ? 'Linear' : 'Claude'}
        </h2>
        <div className="flex-1">
          <SegmentedToggle
            value={target}
            onChange={(t) => {
              setTarget(t);
              onTargetChange?.(t);
            }}
          />
        </div>
        <button
          type="button"
          aria-label="Cancel"
          className="pp-button pp-button-ghost pp-focusable p-1.5"
          onClick={onCancel}
        >
          <CloseIcon />
        </button>
      </div>

      <ElementChip
        element={captured}
        shortLabel={compose.shortLabel}
        {...(onChangeElement ? { onChange: onChangeElement } : {})}
      />

      {/* Padded (and pulled back by the same amount) so focus rings aren't clipped by the scroll box. */}
      <div className="pp-scroll -m-1.5 flex min-h-0 flex-col gap-3 overflow-auto p-1.5">
        <label htmlFor={noteId} className="sr-only">
          What should change?
        </label>
        <AutoTextarea
          id={noteId}
          ref={noteRef}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What should change?"
          maxLength={LIMITS.note}
          className="w-full px-2.5 py-2"
          data-testid="pp-note"
        />

        {target === 'linear' && (
          <div className="flex flex-col gap-2" data-testid="pp-linear-fields">
            {linearMissing ? (
              <p className="pp-muted text-sm">
                Add your Linear API key in{' '}
                <button
                  type="button"
                  className="pp-link pp-focusable"
                  onClick={() => void sendToBg({ type: 'open-options' })}
                >
                  Pinpoint options
                </button>{' '}
                to send issues.
              </p>
            ) : (
              <>
                <label className="flex flex-col gap-1">
                  <span className="pp-muted text-xs">Title</span>
                  <input
                    className="pp-control px-2.5 py-1.5"
                    value={title}
                    maxLength={LIMITS.linearTitle}
                    onChange={(e) => setTitleOverride(e.target.value)}
                    data-testid="pp-title"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="pp-muted text-xs">Team</span>
                    <Select
                      value={teamId ?? ''}
                      onChange={(e) => {
                        setTeamId(e.target.value);
                        setLabelIds([]);
                      }}
                      disabled={!catalog}
                      data-testid="pp-team"
                    >
                      {!catalog && (
                        <option value="">
                          {context?.linearError ? 'Unavailable' : 'Loading…'}
                        </option>
                      )}
                      {catalog?.teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="pp-muted text-xs">Priority</span>
                    <Select
                      value={priority}
                      onChange={(e) => setPriority(Number(e.target.value) as LinearPriority)}
                      data-testid="pp-priority"
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="pp-muted text-xs" aria-hidden="true">
                    Labels
                  </span>
                  <LabelPicker labels={labels} value={labelIds} onChange={setLabelIds} />
                </div>
                {context?.linearError && (
                  <p
                    role="alert"
                    className="text-xs"
                    style={{ color: 'var(--pp-danger)' }}
                    data-testid="pp-linear-error"
                  >
                    {context.linearError}{' '}
                    <button
                      type="button"
                      className="pp-link pp-focusable"
                      onClick={() => void sendToBg({ type: 'open-options' })}
                    >
                      Open options
                    </button>
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {target === 'claude' && sessions.length > 1 && (
          <label className="flex flex-col gap-1" data-testid="pp-session">
            <span className="pp-muted text-xs">Claude Code session</span>
            <Select value={port ?? ''} onChange={(e) => setPort(Number(e.target.value))}>
              {sessions.map((s) => (
                <option key={s.port} value={s.port}>
                  {s.projectName} · port {s.port}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--pp-danger)' }}>
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <span className="pp-muted flex-1 text-xs">
          <kbd className="pp-kbd">{isMac ? '⌘' : 'Ctrl'}</kbd> <kbd className="pp-kbd">↵</kbd> send
          · <kbd className="pp-kbd">Esc</kbd> cancel
        </span>
        <button
          type="button"
          className="pp-button pp-button-primary pp-focusable flex items-center gap-2 px-3.5 py-1.5"
          onClick={() => void send()}
          disabled={!canSend}
          data-testid="pp-send"
        >
          {sending && <span className="pp-spinner" aria-hidden="true" />}
          Send to {target === 'linear' ? 'Linear' : 'Claude'}
        </button>
      </div>
    </div>
  );
}

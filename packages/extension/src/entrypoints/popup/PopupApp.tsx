import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { sendToBg } from '../../lib/bg';
import { ChannelClient, ChannelError } from '../../lib/channel-client';
import { getHistory, isFinal, type HistoryEntry } from '../../lib/history';
import { grantedOrigins } from '../../background/registration';
import { ALL_SITES, siteToEnable } from '../../lib/site-access';
import { updateSettings } from '../../lib/settings';
import { LinearClient, LinearError } from '../../lib/linear';
import { useSettings, relativeTime } from '../../pages/hooks';
import { BrandMark } from '../../ui/BrandMark';
import { useResolvedTheme } from '../../ui/theme';
import { MadeBy } from '../../ui/MadeBy';
import { guideUrl } from '../../lib/guide';

type Check =
  | { state: 'checking' }
  | { state: 'ok'; detail: string }
  | { state: 'error'; detail: string }
  | { state: 'off'; detail: string };

const DOT: Record<Check['state'], string> = {
  checking: 'var(--pp-text-muted)',
  ok: 'var(--pp-success)',
  error: 'var(--pp-danger)',
  off: 'var(--pp-text-muted)',
};

function StatusRow({ label, check }: { label: string; check: Check }) {
  return (
    <li className="flex items-center gap-2 py-1">
      <span className="pp-status-dot" style={{ background: DOT[check.state] }} aria-hidden="true" />
      <span className="pp-medium">{label}</span>
      <span className="pp-muted ml-auto truncate text-xs">
        {check.state === 'checking' ? 'Checking…' : check.detail}
      </span>
    </li>
  );
}

const STATE_TEXT: Record<HistoryEntry['status']['state'], string> = {
  queued: 'Queued',
  delivered: 'Delivered',
  in_progress: 'In progress',
  done: 'Done',
  failed: 'Failed',
};

function HistoryItem({ entry }: { entry: HistoryEntry }) {
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const issue = entry.status.linearIssue;
  let path = entry.url;
  try {
    const u = new URL(entry.url);
    path = `${u.host}${u.pathname}`;
  } catch {
    // keep raw
  }
  const onClick = () => {
    if (issue) void browser.tabs.create({ url: issue.url });
    else setOpen((v) => !v);
  };
  return (
    <li className={`pp-accent-${entry.target}`}>
      <button
        type="button"
        className="pp-chip pp-focusable flex w-full items-start gap-2 px-2.5 py-2 text-left"
        onClick={onClick}
        aria-expanded={issue ? undefined : open}
        data-testid="pp-history-item"
      >
        <span className="mt-0.5 flex" title={entry.target === 'linear' ? 'Linear' : 'Claude'}>
          <BrandMark target={entry.target} size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{entry.note}</span>
          <span className="pp-muted block truncate text-xs">
            {path} · {relativeTime(entry.createdAt)}
          </span>
        </span>
        <span
          className="flex-none text-xs pp-medium"
          style={{
            color:
              entry.status.state === 'failed'
                ? 'var(--pp-danger)'
                : entry.status.state === 'done'
                  ? 'var(--pp-success)'
                  : 'var(--pp-text-muted)',
          }}
        >
          {issue ? issue.identifier : STATE_TEXT[entry.status.state]}
        </span>
      </button>
      {open && !issue && (
        <div className="pp-fade px-2.5 pt-1.5 pb-2 text-sm">
          <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {entry.status.message ?? entry.error ?? 'No reply yet.'}
          </p>
          {entry.status.state === 'failed' && entry.error && (
            <button
              type="button"
              className="pp-link pp-focusable mt-1"
              disabled={retrying}
              onClick={() => {
                setRetrying(true);
                void sendToBg({ type: 'retry', id: entry.id }).finally(() => setRetrying(false));
              }}
            >
              {retrying ? 'Retrying…' : 'Retry'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function PopupApp() {
  const settings = useSettings();
  const theme = useResolvedTheme(settings?.theme ?? 'system');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [linearResult, setLinearResult] = useState<{ key: string; check: Check } | null>(null);
  const [channelResults, setChannelResults] = useState<
    Record<string, { sig: string; check: Check }>
  >({});

  const [activeUrl, setActiveUrl] = useState<string | undefined>();
  const [enableState, setEnableState] = useState<'idle' | 'denied' | 'enabled'>('idle');

  const loadHistory = useCallback(() => void getHistory().then(setHistory), []);

  // The toolbar click grants activeTab, so the active tab's URL is readable here.
  useEffect(() => {
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => setActiveUrl(tab?.url))
      .catch(() => undefined);
  }, []);
  // Offer "Enable" against what Chrome actually grants, not just the saved list: an update
  // that drops a built-in site revokes its permission but leaves it in settings.
  const [granted, setGranted] = useState<string[] | null>(null);
  useEffect(() => {
    if (settings) void grantedOrigins(settings).then(setGranted);
  }, [settings]);
  const enablePattern = granted ? siteToEnable(activeUrl, granted) : null;
  const enableSites = async (patterns: string[]) => {
    // Must run inside the click handler (user gesture) for the permission prompt. The
    // background also adopts the grant, in case the prompt closes this popup first.
    const ok = await browser.permissions.request({ origins: patterns }).catch(() => false);
    if (!ok) {
      setEnableState('denied');
      return;
    }
    // Added as asked: adoptGrantedOrigins skips our own hosts, but a local dev site on
    // 127.0.0.1 is a real site when the user enables it here.
    const enabled = settings?.enabledOrigins ?? [];
    const fresh = patterns.filter((p) => !enabled.includes(p));
    if (fresh.length > 0) await updateSettings({ enabledOrigins: [...enabled, ...fresh] });
    setEnableState('enabled');
  };

  useEffect(() => {
    loadHistory();
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && 'history' in changes) loadHistory();
    };
    browser.storage.onChanged.addListener(listener);
    return () => browser.storage.onChanged.removeListener(listener);
  }, [loadHistory]);

  // Refresh in-flight Claude requests while the popup is open.
  useEffect(() => {
    const pending = history.filter((h) => h.target === 'claude' && !isFinal(h.status.state));
    if (pending.length === 0) return;
    const timer = setInterval(() => {
      for (const h of pending) void sendToBg({ type: 'get-status', id: h.id });
    }, 2000);
    return () => clearInterval(timer);
  }, [history]);

  const apiKey = settings?.linearApiKey;
  const routes = settings?.routes;
  useEffect(() => {
    if (!apiKey) return;
    let cancelled = false;
    void new LinearClient(apiKey)
      .viewer()
      .then((v): Check => ({ state: 'ok', detail: v.name }))
      .catch((err: unknown): Check => ({
        state: 'error',
        detail: err instanceof LinearError && err.code === 'auth' ? 'Invalid key' : 'Unreachable',
      }))
      .then((check) => {
        if (!cancelled) setLinearResult({ key: apiKey, check });
      });
    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  useEffect(() => {
    if (!routes) return;
    let cancelled = false;
    for (const r of routes) {
      if (!r.token) continue;
      const sig = `${r.port}|${r.token}`;
      void new ChannelClient({ port: r.port, token: r.token })
        .health()
        .then((h): Check => ({ state: 'ok', detail: h.projectName }))
        .catch((err: unknown): Check => ({
          state: 'error',
          detail:
            err instanceof ChannelError && err.code === 'unauthorized'
              ? 'Wrong token'
              : 'Not running',
        }))
        .then((check) => {
          if (!cancelled) setChannelResults((c) => ({ ...c, [r.id]: { sig, check } }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [routes]);

  const linear: Check =
    apiKey === undefined
      ? { state: 'checking' }
      : !apiKey
        ? { state: 'off', detail: 'No API key' }
        : linearResult?.key === apiKey
          ? linearResult.check
          : { state: 'checking' };
  const channelCheck = (r: { id: string; port: number; token: string }): Check => {
    if (!r.token) return { state: 'off', detail: 'No token' };
    const result = channelResults[r.id];
    return result?.sig === `${r.port}|${r.token}` ? result.check : { state: 'checking' };
  };

  const pick = async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) {
      await browser.tabs.sendMessage(tab.id, { type: 'pick' }).catch(() => undefined);
      window.close();
    }
  };

  return (
    <main
      className={`pp-root pp-theme-${theme} pp-accent-linear flex w-[360px] flex-col gap-3 p-3`}
    >
      <header className="flex items-center gap-2">
        <h1 className="pp-medium m-0 flex flex-1 items-center gap-2 text-base">
          <img src="/icon/32.png" width={20} height={20} alt="" />
          Pinpoint
        </h1>
        <button
          type="button"
          className="pp-button pp-button-ghost pp-focusable px-2 py-1"
          onClick={() => void pick()}
        >
          Pick element
        </button>
        <button
          type="button"
          className="pp-button pp-button-ghost pp-focusable px-2 py-1"
          onClick={() => void browser.runtime.openOptionsPage()}
        >
          Options
        </button>
      </header>

      {(enablePattern ?? enableState === 'enabled') && (
        <section className="pp-glass pp-card p-3" data-testid="pp-enable-site" aria-live="polite">
          {enableState === 'enabled' ? (
            <p className="m-0 text-sm">Enabled. Right-click any element on this page to send it.</p>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <p className="m-0 text-sm [overflow-wrap:anywhere]">
                Pinpoint is off on{' '}
                <span className="pp-medium">{activeUrl ? new URL(activeUrl).hostname : ''}</span>.
                {enableState === 'denied' && (
                  <span className="pp-muted block">Permission was not granted.</span>
                )}
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="pp-button pp-button-primary pp-focusable px-3 py-1.5"
                  onClick={() => {
                    if (enablePattern) void enableSites([enablePattern]);
                  }}
                >
                  Enable on this site
                </button>
                <button
                  type="button"
                  className="pp-link pp-focusable text-sm"
                  onClick={() => void enableSites([...ALL_SITES])}
                >
                  or on all websites
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="pp-glass pp-card p-3" aria-labelledby="pp-status">
        <h2 id="pp-status" className="pp-section-title">
          Connections
        </h2>
        <ul className="m-0 list-none p-0" data-testid="pp-connections">
          <StatusRow label="Linear" check={linear} />
          {routes?.map((r) => (
            <StatusRow
              key={r.id}
              label={`Claude · ${r.originPattern || '*'} → :${r.port}`}
              check={channelCheck(r)}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="pp-history">
        <h2 id="pp-history" className="pp-section-title">
          Recent requests
        </h2>
        {history.length === 0 ? (
          <p className="pp-muted m-0 text-sm">
            Nothing yet. Right-click an element and choose “Send to Claude” or “Send to Linear”.
          </p>
        ) : (
          <ul
            className="pp-scroll -m-1.5 flex max-h-[360px] list-none flex-col gap-1.5 overflow-auto p-1.5"
            data-testid="pp-history"
          >
            {history.map((h) => (
              <HistoryItem key={h.id} entry={h} />
            ))}
          </ul>
        )}
      </section>

      <footer className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="pp-link pp-focusable pp-muted text-xs"
          onClick={() => void browser.tabs.create({ url: guideUrl() })}
        >
          Setup guide
        </button>
        <MadeBy />
      </footer>
    </main>
  );
}

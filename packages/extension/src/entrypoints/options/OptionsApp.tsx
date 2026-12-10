import { Select } from '../../ui/Select';
import { DEFAULT_PORT, type LinearPriority, type Target } from '@pinpoint/shared';
import { BrandMark } from '../../ui/BrandMark';
import { MadeBy } from '../../ui/MadeBy';
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { sendToBg } from '../../lib/bg';
import { ChannelClient, ChannelError } from '../../lib/channel-client';
import { LinearClient, LinearError, type LinearCatalog } from '../../lib/linear';
import { toMatchPattern } from '../../lib/origins';
import { ALL_SITES, canRevoke, coversAllSites } from '../../lib/site-access';
import { updateSettings, type Route, type Settings, type Theme } from '../../lib/settings';
import { useSettings } from '../../pages/hooks';
import { PRIORITIES } from '../../ui/Panel';
import { useResolvedTheme } from '../../ui/theme';

function Section({
  title,
  mark,
  description,
  children,
}: {
  title: string;
  /** The target's official logo, shown before the title. */
  mark?: Target;
  description?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="pp-glass pp-card flex flex-col gap-3 p-4" aria-labelledby={id}>
      <div>
        <h2 id={id} className="pp-medium m-0 flex items-center gap-2 text-base">
          {mark && <BrandMark target={mark} size={16} />}
          {title}
        </h2>
        {description && <p className="pp-muted m-0 mt-1 text-sm">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Notice({ tone, children }: { tone: 'ok' | 'error' | 'info'; children: ReactNode }) {
  const color =
    tone === 'ok'
      ? 'var(--pp-success)'
      : tone === 'error'
        ? 'var(--pp-danger)'
        : 'var(--pp-text-muted)';
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className="m-0 text-sm" style={{ color }}>
      {children}
    </p>
  );
}

function LinearSection({ settings }: { settings: Settings }) {
  const [key, setKey] = useState(settings.linearApiKey);
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const [catalog, setCatalog] = useState<LinearCatalog | null>(null);
  const keyId = useId();

  const loadCatalog = useCallback(
    async (force: boolean) => {
      if (!settings.linearApiKey) return;
      const res = await sendToBg({ type: 'linear-catalog', force });
      if (res && 'teams' in res) setCatalog(res);
      else if (res && 'error' in res) setStatus({ tone: 'error', text: res.error });
    },
    [settings.linearApiKey],
  );

  useEffect(() => {
    let cancelled = false;
    if (settings.linearApiKey) {
      void sendToBg({ type: 'linear-catalog', force: false }).then((res) => {
        if (!cancelled && res && 'teams' in res) setCatalog(res);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [settings.linearApiKey]);

  const save = async () => {
    const trimmed = key.trim();
    if (!trimmed) {
      await updateSettings({ linearApiKey: '' });
      setStatus({ tone: 'info', text: 'Linear key removed.' });
      setCatalog(null);
      return;
    }
    setStatus({ tone: 'info', text: 'Checking key…' });
    try {
      const viewer = await new LinearClient(trimmed).viewer();
      await updateSettings({ linearApiKey: trimmed });
      setStatus({ tone: 'ok', text: `Connected as ${viewer.name}.` });
    } catch (err) {
      setStatus({
        tone: 'error',
        text:
          err instanceof LinearError && err.code === 'auth'
            ? 'Linear rejected this key.'
            : 'Could not reach Linear.',
      });
    }
  };

  const d = settings.linearDefaults;
  const labels = (catalog?.labels ?? []).filter((l) => l.teamId === null || l.teamId === d.teamId);

  return (
    <Section
      title="Linear"
      mark="linear"
      description={
        <>
          Personal API key from Linear → Settings → Security &amp; access. Stored only in this
          browser (chrome.storage.local), never synced.
        </>
      }
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={keyId} className="pp-muted text-xs">
          Personal API key
        </label>
        <div className="flex gap-2">
          <input
            id={keyId}
            type={show ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            className="pp-control flex-1 px-2.5 py-1.5 pp-mono"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="lin_api_…"
            data-testid="opt-linear-key"
          />
          <button
            type="button"
            className="pp-button pp-button-ghost pp-focusable px-2.5"
            onClick={() => setShow((v) => !v)}
          >
            {show ? 'Hide' : 'Show'}
          </button>
          <button
            type="button"
            className="pp-button pp-button-primary pp-focusable px-3 py-1.5"
            onClick={() => void save()}
            data-testid="opt-linear-save"
          >
            Save
          </button>
        </div>
        {status && <Notice tone={status.tone}>{status.text}</Notice>}
      </div>

      {settings.linearApiKey && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="pp-muted text-xs">Default team</span>
            <Select
              value={d.teamId ?? ''}
              onChange={(e) =>
                void updateSettings({
                  linearDefaults: { ...d, teamId: e.target.value || undefined, labelIds: [] },
                })
              }
            >
              <option value="">First team</option>
              {catalog?.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="pp-muted text-xs">Default priority</span>
            <Select
              value={d.priority ?? 0}
              onChange={(e) =>
                void updateSettings({
                  linearDefaults: { ...d, priority: Number(e.target.value) as LinearPriority },
                })
              }
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex flex-col gap-1">
            <span className="pp-muted text-xs">Data</span>
            <button
              type="button"
              className="pp-button pp-button-ghost pp-focusable px-2.5 py-1.5"
              onClick={() => void loadCatalog(true)}
            >
              Refresh teams &amp; labels
            </button>
          </div>
          <fieldset className="col-span-full m-0 flex flex-wrap gap-x-4 gap-y-1 border-0 p-0">
            <legend className="pp-muted mb-1 p-0 text-xs">Default labels</legend>
            {labels.length === 0 && (
              <span className="pp-muted text-sm">No labels for this team.</span>
            )}
            {labels.map((l) => (
              <label key={l.id} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={d.labelIds.includes(l.id)}
                  onChange={(e) =>
                    void updateSettings({
                      linearDefaults: {
                        ...d,
                        labelIds: e.target.checked
                          ? [...d.labelIds, l.id]
                          : d.labelIds.filter((x) => x !== l.id),
                      },
                    })
                  }
                />
                {l.name}
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </Section>
  );
}

function OriginsSection({ settings }: { settings: Settings }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [allNote, setAllNote] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [granted, setGranted] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void (async () => {
      const out: Record<string, boolean> = {};
      for (const o of settings.enabledOrigins)
        out[o] = await browser.permissions.contains({ origins: [o] }).catch(() => false);
      setGranted(out);
    })();
  }, [settings.enabledOrigins]);

  const allSites =
    coversAllSites(settings.enabledOrigins) && ALL_SITES.every((o) => granted[o] !== false);
  const sites = settings.enabledOrigins.filter(
    (o) => !(ALL_SITES as readonly string[]).includes(o),
  );

  const add = async () => {
    const pattern = toMatchPattern(input);
    if (!pattern) {
      setError(
        'Enter a domain like staging.example.com or a match pattern like https://*.example.com/*',
      );
      return;
    }
    // Must run inside the click handler (user gesture) for the permission prompt.
    const ok = await browser.permissions.request({ origins: [pattern] }).catch(() => false);
    if (!ok) {
      setError('Permission was not granted.');
      return;
    }
    setError(null);
    setInput('');
    if (!settings.enabledOrigins.includes(pattern))
      await updateSettings({ enabledOrigins: [...settings.enabledOrigins, pattern] });
  };

  const remove = async (patterns: readonly string[]) => {
    const kept = settings.enabledOrigins.filter((o) => !patterns.includes(o));
    await updateSettings({ enabledOrigins: kept });
    const revocable = patterns.filter((p) => canRevoke(p, kept));
    if (revocable.length > 0)
      await browser.permissions.remove({ origins: revocable }).catch(() => false);
  };

  const setAllSites = async (on: boolean) => {
    if (!on) {
      // Not revoked in Chrome: that would take Linear and the channel with it.
      await remove(ALL_SITES);
      setAllNote({
        tone: 'info',
        text: 'Pinpoint now runs only on the sites listed below. Chrome keeps the wider permission it granted, but Pinpoint no longer uses it.',
      });
      return;
    }
    // Must run inside the click handler (user gesture) for the permission prompt.
    const ok = await browser.permissions.request({ origins: [...ALL_SITES] }).catch(() => false);
    if (!ok) {
      setAllNote({ tone: 'error', text: 'Permission was not granted.' });
      return;
    }
    setAllNote(null);
    const missing = ALL_SITES.filter((o) => !settings.enabledOrigins.includes(o));
    if (missing.length > 0)
      await updateSettings({ enabledOrigins: [...settings.enabledOrigins, ...missing] });
    else setGranted((g) => ({ ...g, ...Object.fromEntries(ALL_SITES.map((o) => [o, true])) }));
  };

  return (
    <Section
      title="Enabled sites"
      description="The context menu, shortcut and in-page UI only run on these sites."
    >
      <label className="pp-chip flex cursor-pointer items-start gap-2.5 px-2.5 py-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={allSites}
          onChange={(e) => void setAllSites(e.target.checked)}
          data-testid="pp-all-sites"
        />
        <span className="text-sm">
          <span className="pp-medium block">All websites</span>
          <span className="pp-muted block">
            Pinpoint only reads a page when you right-click an element or press the shortcut. Chrome
            asks once.
          </span>
        </span>
      </label>
      {allNote && <Notice tone={allNote.tone}>{allNote.text}</Notice>}
      {sites.length === 0 && !allSites && (
        <p className="pp-muted m-0 text-sm">
          No sites yet. Open a site, click the Pinpoint icon in the toolbar and choose{' '}
          <b>Enable on this site</b>, or add one below.
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {sites.map((o) => (
          <li key={o} className="pp-chip flex items-center gap-2 px-2.5 py-1.5">
            <code className="pp-mono flex-1">{o}</code>
            {granted[o] === false && (
              <button
                type="button"
                className="pp-link pp-focusable text-sm"
                onClick={() =>
                  void browser.permissions
                    .request({ origins: [o] })
                    .then(() => setGranted((g) => ({ ...g, [o]: true })))
                }
              >
                Grant access
              </button>
            )}
            <button
              type="button"
              className="pp-link pp-focusable text-sm"
              onClick={() => void remove([o])}
              aria-label={`Remove ${o}`}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          className="pp-control flex-1 px-2.5 py-1.5"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="staging.example.com or https://*.example.com/*"
          aria-label="Origin to enable"
        />
        <button type="submit" className="pp-button pp-button-primary pp-focusable px-3 py-1.5">
          Add
        </button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </Section>
  );
}

function RouteRow({
  route,
  onChange,
  onRemove,
}: {
  route: Route;
  onChange: (r: Route) => void;
  onRemove: () => void;
}) {
  const [test, setTest] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const run = async () => {
    setTest({ tone: 'info', text: 'Testing…' });
    try {
      const client = new ChannelClient({ port: route.port, token: route.token });
      const health = await client.health();
      const sessions = await client.sessions().catch(() => []);
      setTest({
        tone: 'ok',
        text: `Connected to “${health.projectName}” (v${health.version}). ${sessions.length} session${sessions.length === 1 ? '' : 's'} running.`,
      });
    } catch (err) {
      setTest({
        tone: 'error',
        text: err instanceof ChannelError ? err.message : 'Connection failed.',
      });
    }
  };
  return (
    <li className="pp-chip flex flex-col gap-2 p-2.5" data-testid="opt-route">
      <div className="grid grid-cols-[1fr_96px_1.2fr] gap-2">
        <label className="flex flex-col gap-1">
          <span className="pp-muted text-xs">Origin pattern</span>
          <input
            className="pp-control px-2 py-1.5 pp-mono"
            value={route.originPattern}
            onChange={(e) => onChange({ ...route, originPattern: e.target.value })}
            placeholder="* or http://localhost:*"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="pp-muted text-xs">Port</span>
          <input
            className="pp-control px-2 py-1.5"
            type="number"
            min={1024}
            max={65535}
            value={route.port}
            onChange={(e) => onChange({ ...route, port: Number(e.target.value) || DEFAULT_PORT })}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="pp-muted text-xs">Shared secret</span>
          <input
            className="pp-control px-2 py-1.5 pp-mono"
            type="password"
            autoComplete="off"
            value={route.token}
            onChange={(e) => onChange({ ...route, token: e.target.value.trim() })}
            placeholder="from pinpoint-channel token"
            data-testid="opt-route-token"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="pp-button pp-button-ghost pp-focusable px-2.5 py-1"
          onClick={() => void run()}
          data-testid="opt-route-test"
        >
          Test connection
        </button>
        <button type="button" className="pp-link pp-focusable text-sm" onClick={onRemove}>
          Remove
        </button>
        {test && <Notice tone={test.tone}>{test.text}</Notice>}
      </div>
    </li>
  );
}

function RoutingSection({ settings }: { settings: Settings }) {
  // Re-mounted (via key) whenever the saved routes change, so local edits start fresh.
  const [routes, setRoutes] = useState<Route[]>(settings.routes);
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(routes) !== JSON.stringify(settings.routes);
  return (
    <Section
      title="Claude Code channels"
      mark="claude"
      description={
        <>
          Rows are matched top to bottom against the page origin. Start Claude Code in your project
          with{' '}
          <code className="pp-mono">
            claude --dangerously-load-development-channels plugin:pinpoint@gtmify
          </code>{' '}
          and get the secret with <code className="pp-mono">/pinpoint:setup</code>.
        </>
      }
    >
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {routes.map((r, i) => (
          <RouteRow
            key={r.id}
            route={r}
            onChange={(next) => setRoutes(routes.map((x, j) => (j === i ? next : x)))}
            onRemove={() => setRoutes(routes.filter((_, j) => j !== i))}
          />
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="pp-button pp-button-ghost pp-focusable px-2.5 py-1.5"
          onClick={() =>
            setRoutes([
              ...routes,
              {
                id: crypto.randomUUID(),
                originPattern: '*',
                port: Math.max(DEFAULT_PORT - 1, ...routes.map((r) => r.port)) + 1,
                token: routes[0]?.token ?? '',
              },
            ])
          }
        >
          Add route
        </button>
        <button
          type="button"
          className="pp-button pp-button-primary pp-focusable px-3 py-1.5"
          disabled={!dirty}
          onClick={() =>
            void updateSettings({ routes }).then(() => {
              setSaved(true);
              setTimeout(() => setSaved(false), 2000);
            })
          }
          data-testid="opt-routes-save"
        >
          Save routes
        </button>
        {saved && <Notice tone="ok">Saved.</Notice>}
      </div>
    </Section>
  );
}

function AppearanceSection({ settings }: { settings: Settings }) {
  return (
    <Section title="Appearance">
      <div role="radiogroup" aria-label="Theme" className="flex gap-4 text-sm">
        {(['system', 'light', 'dark'] as Theme[]).map((t) => (
          <label key={t} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="theme"
              checked={settings.theme === t}
              onChange={() => void updateSettings({ theme: t })}
            />
            {t === 'system' ? 'Match system' : t === 'light' ? 'Light' : 'Dark'}
          </label>
        ))}
      </div>
    </Section>
  );
}

export function OptionsApp() {
  const settings = useSettings();
  const theme = useResolvedTheme(settings?.theme ?? 'system');
  return (
    <main
      className={`pp-root pp-theme-${theme} pp-accent-linear mx-auto flex max-w-[760px] flex-col gap-4 px-5 py-8`}
    >
      <header>
        <div className="flex items-center gap-2">
          <h1
            className="pp-medium m-0 flex flex-1 items-center gap-2.5 text-base"
            style={{ fontSize: 20, lineHeight: '28px' }}
          >
            <img src="/icon/48.png" width={28} height={28} alt="" />
            Pinpoint
          </h1>
          <a
            href="/guide.html"
            target="_blank"
            className="pp-button pp-button-ghost pp-focusable px-2.5 py-1 text-sm no-underline"
            data-testid="pp-guide-link"
          >
            Setup guide
          </a>
        </div>
        <p className="pp-muted m-0 text-sm">
          Right-click any element → send it to Linear or to your running Claude Code session.
        </p>
      </header>
      {settings ? (
        <>
          <LinearSection settings={settings} />
          <RoutingSection key={JSON.stringify(settings.routes)} settings={settings} />
          <OriginsSection settings={settings} />
          <AppearanceSection settings={settings} />
        </>
      ) : (
        <p className="pp-muted">Loading…</p>
      )}
      <footer className="pt-2">
        <MadeBy />
      </footer>
    </main>
  );
}

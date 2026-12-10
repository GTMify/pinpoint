import { useEffect, useId, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { ChannelClient, ChannelError } from '../../lib/channel-client';
import { grantedOrigins } from '../../background/registration';
import { updateSettings, type Settings } from '../../lib/settings';
import { ALL_SITES, coversAllSites } from '../../lib/site-access';
import { useSettings } from '../../pages/hooks';
import { BrandMark } from '../../ui/BrandMark';
import { MadeBy } from '../../ui/MadeBy';
import { useResolvedTheme } from '../../ui/theme';

const LAUNCH = 'claude --dangerously-load-development-channels plugin:pinpoint@gtmify';
const INSTALL = '/plugin install pinpoint --marketplace GTMify/pinpoint';
const ALIAS = `grep -q "alias claude-pinpoint=" ~/.zshrc 2>/dev/null || echo "alias claude-pinpoint='${LAUNCH}'" >> ~/.zshrc; source ~/.zshrc`;

type Status = { tone: 'ok' | 'waiting' | 'error'; text: string };

function Step({
  n,
  title,
  status,
  children,
}: {
  n?: number;
  title: ReactNode;
  status?: Status;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="pp-glass pp-card flex flex-col gap-3 p-4" aria-labelledby={id}>
      <div className="flex items-center gap-2.5">
        {n !== undefined && (
          <span
            className="pp-medium flex size-6 shrink-0 items-center justify-center rounded-full text-xs"
            style={{
              background: status?.tone === 'ok' ? 'var(--pp-success)' : '#E34657',
              color: '#fff',
            }}
            aria-hidden="true"
          >
            {status?.tone === 'ok' ? '✓' : n}
          </span>
        )}
        <h2 id={id} className="pp-medium m-0 flex flex-1 items-center gap-2 text-base">
          {title}
        </h2>
        {status && (
          <span
            className="text-sm"
            role="status"
            style={{
              color:
                status.tone === 'ok'
                  ? 'var(--pp-success)'
                  : status.tone === 'error'
                    ? 'var(--pp-danger)'
                    : 'var(--pp-text-muted)',
            }}
          >
            {status.text}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-2.5 text-sm">{children}</div>
    </section>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <code className="pp-chip pp-mono flex-1 px-2.5 py-2 text-[13px] break-all">{text}</code>
      <button
        type="button"
        className="pp-button pp-button-ghost pp-focusable shrink-0 px-2.5 py-1.5"
        aria-label={`Copy: ${text}`}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** Live check of the catch-all channel route, re-run every few seconds. */
function useChannelStatus(settings: Settings | null): Status | undefined {
  const route = settings?.routes.find((r) => r.originPattern.trim() === '*') ?? settings?.routes[0];
  const sig = route?.token ? `${route.port}|${route.token}` : '';
  const [result, setResult] = useState<{ sig: string; status: Status } | null>(null);
  useEffect(() => {
    if (!route?.token) return;
    let cancelled = false;
    const client = new ChannelClient({ port: route.port, token: route.token });
    const check = () =>
      void client
        .health()
        .then((h): Status => ({ tone: 'ok', text: `Connected to ${h.projectName}` }))
        .catch((err: unknown): Status =>
          err instanceof ChannelError && err.code === 'unauthorized'
            ? { tone: 'error', text: 'Wrong token' }
            : { tone: 'waiting', text: 'Waiting for Claude Code…' },
        )
        .then((status) => {
          if (!cancelled) setResult({ sig, status });
        });
    check();
    const timer = setInterval(check, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [route?.port, route?.token, sig]);
  if (!settings) return undefined;
  if (!sig) return { tone: 'waiting', text: 'No token yet' };
  return result?.sig === sig ? result.status : { tone: 'waiting', text: 'Checking…' };
}

function TokenField({ settings }: { settings: Settings }) {
  const index = Math.max(
    0,
    settings.routes.findIndex((r) => r.originPattern.trim() === '*'),
  );
  const current = settings.routes[index]?.token ?? '';
  const [value, setValue] = useState(current);
  const save = async () => {
    const token = value.trim();
    const routes = settings.routes.length
      ? settings.routes.map((r, i) => (i === index ? { ...r, token } : r))
      : [{ id: crypto.randomUUID(), originPattern: '*', port: 4877, token }];
    await updateSettings({ routes });
  };
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input
        className="pp-control pp-mono flex-1 px-2.5 py-1.5"
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Paste the token from /pinpoint:setup"
        aria-label="Connection token"
        autoComplete="off"
        data-testid="pp-guide-token"
      />
      <button
        type="submit"
        className="pp-button pp-button-primary pp-focusable px-3 py-1.5"
        disabled={!value.trim() || value.trim() === current}
      >
        Save
      </button>
    </form>
  );
}

function useSitesStatus(settings: Settings | null): Status | undefined {
  const [granted, setGranted] = useState<string[] | null>(null);
  useEffect(() => {
    if (settings) void grantedOrigins(settings).then(setGranted);
  }, [settings]);
  if (!granted) return undefined;
  if (coversAllSites(granted)) return { tone: 'ok', text: 'On for all websites' };
  const sites = granted.filter((o) => !(ALL_SITES as readonly string[]).includes(o));
  return sites.length
    ? { tone: 'ok', text: `On for ${sites.length} site${sites.length === 1 ? '' : 's'}` }
    : { tone: 'waiting', text: 'No sites yet' };
}

export function GuideApp() {
  const settings = useSettings();
  const theme = useResolvedTheme(settings?.theme ?? 'system');
  const channel = useChannelStatus(settings);
  const sites = useSitesStatus(settings);
  const linear: Status | undefined = settings
    ? settings.linearApiKey
      ? { tone: 'ok', text: 'Key saved' }
      : { tone: 'waiting', text: 'Optional' }
    : undefined;
  const options = () => void browser.runtime.openOptionsPage();

  return (
    <main
      className={`pp-root pp-theme-${theme} pp-accent-linear mx-auto flex max-w-[760px] flex-col gap-4 px-5 py-8`}
    >
      <header>
        <h1
          className="pp-medium m-0 flex items-center gap-2.5 text-base"
          style={{ fontSize: 20, lineHeight: '28px' }}
        >
          <img src="/icon/48.png" width={28} height={28} alt="" />
          Pinpoint setup
        </h1>
        <p className="pp-muted m-0 text-sm">
          About 5 minutes, once per computer. You'll need Claude Code 2.1.275 or later, signed in,
          and Node.js 20 or later.
        </p>
      </header>

      <Step n={1} title="Add Pinpoint to Chrome" status={{ tone: 'ok', text: 'Done' }}>
        <p className="m-0">
          You're reading this inside Pinpoint. Click the puzzle-piece icon in Chrome's toolbar and
          pin <b>Pinpoint</b> so it's always one click away.
        </p>
      </Step>

      <Step n={2} title="Add Pinpoint to Claude Code">
        <p className="m-0">
          Open Terminal, run <code className="pp-mono">claude</code>, then paste this and confirm if
          it asks:
        </p>
        <Command text={INSTALL} />
        <p className="pp-muted m-0">
          On an older Claude Code:{' '}
          <code className="pp-mono">/plugin marketplace add GTMify/pinpoint</code>, then{' '}
          <code className="pp-mono">/plugin install pinpoint@gtmify</code>.
        </p>
      </Step>

      <Step n={3} title="Start Claude Code with Pinpoint">
        <p className="m-0">
          Pinpoint only reaches a Claude Code session started in your project folder with Pinpoint
          switched on. In Terminal, type <code className="pp-mono">cd </code> and drag your project
          folder onto the window, press Return, then use either option.
        </p>
        <h3 className="pp-medium m-0 mt-1 text-sm">Option A: the full command, each time</h3>
        <Command text={LAUNCH} />
        <h3 className="pp-medium m-0 mt-1 text-sm">Option B: a claude-pinpoint shortcut</h3>
        <p className="m-0">
          Paste this once. From then on, run <code className="pp-mono">claude-pinpoint</code>.
        </p>
        <Command text={ALIAS} />
        <p className="pp-muted m-0">
          The first time, Claude Code asks whether to load the Pinpoint channel. Choose yes.
        </p>
      </Step>

      <Step n={4} title="Connect Claude Code" status={channel}>
        <p className="m-0">In that Claude Code session, run this and copy the token it shows:</p>
        <Command text="/pinpoint:setup" />
        <p className="m-0">Paste it here. This turns green once Claude Code is running.</p>
        {settings && <TokenField key={settings.routes[0]?.token ?? ''} settings={settings} />}
      </Step>

      <Step n={5} title="Switch Pinpoint on for your site" status={sites}>
        <p className="m-0">
          Pinpoint starts switched off everywhere. Open the site you work on (production, staging or{' '}
          <code className="pp-mono">localhost</code>), click the Pinpoint icon and choose{' '}
          <b>Enable on this site</b>. To have it on every site, click <b>or on all websites</b>{' '}
          instead, or tick <b>All websites</b> in{' '}
          <button type="button" className="pp-link pp-focusable" onClick={options}>
            Options
          </button>
          .
        </p>
      </Step>

      <Step
        title={
          <>
            <BrandMark target="linear" size={16} /> Linear (optional)
          </>
        }
        status={linear}
      >
        <p className="m-0">
          To send issues to Linear, create a personal API key in Linear under{' '}
          <b>Settings → Security &amp; access</b>, then paste it under <b>Linear</b> in{' '}
          <button type="button" className="pp-link pp-focusable" onClick={options}>
            Options
          </button>{' '}
          and pick a default team.
        </p>
      </Step>

      <Step title="Using Pinpoint">
        <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5">
          <li>
            Right-click an element and choose <b>Send to Claude</b> or <b>Send to Linear</b>.
            Describe the change and press <b>⌘ Return</b>.
          </li>
          <li>
            <b>Alt Shift P</b> picks an element with the keyboard. <b>Change</b> picks a different
            one, and ↑ selects the parent.
          </li>
          <li>Claude's reply shows on the page and in the toolbar popup.</li>
        </ul>
      </Step>

      <Step title="If something's wrong">
        <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5">
          <li>
            <b>No "Send to Claude" in the menu:</b> Pinpoint isn't on for that site (step 5).
          </li>
          <li>
            <b>"No Pinpoint channel server":</b> start Claude Code as in step 3.
          </li>
          <li>
            <b>"Wrong token" or "rejected the shared secret":</b> run{' '}
            <code className="pp-mono">/pinpoint:setup</code> again and paste the token in step 4.
          </li>
          <li>
            <b>Claude doesn't react:</b> that session was started with plain{' '}
            <code className="pp-mono">claude</code>. Restart it as in step 3.
          </li>
          <li>
            <b>Updating:</b> run <code className="pp-mono">/plugin marketplace update gtmify</code>{' '}
            in Claude Code. The extension updates itself.
          </li>
        </ul>
      </Step>

      <footer className="pt-2">
        <MadeBy />
      </footer>
    </main>
  );
}

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXT_ORIGIN, makeRequest, TOKEN } from './helpers.js';

const PKG = path.join(import.meta.dirname, '..');
const BUNDLE = path.join(PKG, 'dist/pinpoint-channel.mjs');
const FIXTURE = path.join(import.meta.dirname, 'fixtures/pos-project');

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

/** Launches the bundled server exactly like Claude Code does (stdio), then drives it over HTTP. */
describe('bundled server over stdio', () => {
  let project: string;
  let home: string;
  let port: number;
  let client: Client;
  const events: { content: string; meta: Record<string, string> }[] = [];

  beforeAll(async () => {
    execFileSync(process.execPath, [path.join(PKG, 'scripts/build.mjs')], { stdio: 'ignore' });
    project = await mkdtemp(path.join(tmpdir(), 'pinpoint-stdio-'));
    home = await mkdtemp(path.join(tmpdir(), 'pinpoint-stdio-home-'));
    await cp(FIXTURE, project, { recursive: true });
    port = await freePort();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [BUNDLE],
      cwd: project,
      env: {
        ...process.env,
        PINPOINT_PORT: String(port),
        PINPOINT_TOKEN: TOKEN,
        PINPOINT_HOME: home,
        // The test runner isn't Claude Code started with the channel flag.
        PINPOINT_LISTEN: 'always',
      },
      stderr: 'pipe',
    });
    client = new Client({ name: 'claude-code-sim', version: '0' });
    client.fallbackNotificationHandler = async (n) => {
      if (n.method === 'notifications/claude/channel') {
        events.push(n.params as { content: string; meta: Record<string, string> });
      }
    };
    await client.connect(transport);
  }, 30_000);

  afterAll(async () => {
    await client.close();
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  });

  it('registers the session and delivers a request end to end', async () => {
    expect(client.getServerCapabilities()?.experimental?.['claude/channel']).toEqual({});
    const headers = {
      'X-Pinpoint-Token': TOKEN,
      Origin: EXT_ORIGIN,
      'Content-Type': 'application/json',
    };

    await expect
      .poll(async () => {
        const r = await fetch(`http://127.0.0.1:${port}/health`, { headers }).catch(() => null);
        return r?.status;
      })
      .toBe(200);

    const sessions = (await (
      await fetch(`http://127.0.0.1:${port}/sessions`, { headers })
    ).json()) as {
      sessions: { port: number; projectPath: string }[];
    };
    expect(sessions.sessions.some((s) => s.port === port)).toBe(true);

    const req = makeRequest();
    const t0 = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/requests`, {
      method: 'POST',
      headers,
      body: JSON.stringify(req),
    });
    expect(res.status).toBe(201);
    await expect
      .poll(() => events.find((e) => e.meta.request_id === req.id), { timeout: 2000 })
      .toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(events[0]?.content).toContain('app/views/partials/pricing/card.liquid');
  });

  it('unregisters the session on exit', async () => {
    await client.close();
    await expect
      .poll(
        async () =>
          JSON.parse(await readFile(path.join(home, 'sessions.json'), 'utf8')) as {
            sessions: unknown[];
          },
      )
      .toEqual({ sessions: [] });
  });
});

/** Start the bundle in a fresh, non-platformOS folder; returns the client and its port. */
async function startPlain(env: Record<string, string>, port?: number) {
  const project = await mkdtemp(path.join(tmpdir(), 'pinpoint-plain-'));
  const home = await mkdtemp(path.join(tmpdir(), 'pinpoint-plain-home-'));
  const p = port ?? (await freePort());
  const events: { content: string }[] = [];
  const client = new Client({ name: 'claude-code-sim', version: '0' });
  client.fallbackNotificationHandler = async (n) => {
    if (n.method === 'notifications/claude/channel') events.push(n.params as { content: string });
  };
  const { PINPOINT_LISTEN: _omit, ...parentEnv } = process.env;
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [BUNDLE],
      cwd: project,
      env: {
        ...(parentEnv as Record<string, string>),
        PINPOINT_PORT: String(p),
        PINPOINT_TOKEN: TOKEN,
        PINPOINT_HOME: home,
        CLAUDE_PROJECT_DIR: project,
        ...env,
      },
      stderr: 'pipe',
    }),
  );
  const cleanup = async () => {
    await client.close();
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  };
  return { client, port: p, events, cleanup };
}

const health = (port: number) =>
  fetch(`http://127.0.0.1:${port}/health`, {
    headers: { 'X-Pinpoint-Token': TOKEN, Origin: EXT_ORIGIN },
  })
    .then((r) => r.status)
    .catch(() => 'closed' as const);

describe('bundled server: which session listens', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(PKG, 'scripts/build.mjs')], { stdio: 'ignore' });
  }, 30_000);

  it('works in any project, not just platformOS ones', async () => {
    const s = await startPlain({ PINPOINT_LISTEN: 'always' });
    try {
      await expect.poll(() => health(s.port)).toBe(200);
      const req = makeRequest();
      const res = await fetch(`http://127.0.0.1:${s.port}/requests`, {
        method: 'POST',
        headers: {
          'X-Pinpoint-Token': TOKEN,
          Origin: EXT_ORIGIN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(req),
      });
      expect(res.status).toBe(201);
      await expect.poll(() => s.events.length, { timeout: 2000 }).toBe(1);
      expect(s.events[0]?.content).toContain('Likely source: find the element in this project');
    } finally {
      await s.cleanup();
    }
  });

  it('a session started without the channel flag stays connected but leaves the port', async () => {
    // The test runner is the parent here: no --dangerously-load-development-channels.
    const s = await startPlain({});
    try {
      expect(s.client.getServerCapabilities()?.experimental?.['claude/channel']).toEqual({});
      expect((await s.client.listTools()).tools.map((t) => t.name)).toContain('reply');
      await new Promise((r) => setTimeout(r, 500));
      expect(await health(s.port)).toBe('closed');
    } finally {
      await s.cleanup();
    }
  });

  it('a second session on a busy port stays connected instead of failing', async () => {
    const first = await startPlain({ PINPOINT_LISTEN: 'always' });
    try {
      await expect.poll(() => health(first.port)).toBe(200);
      const second = await startPlain({ PINPOINT_LISTEN: 'always' }, first.port);
      try {
        expect((await second.client.listTools()).tools.length).toBeGreaterThan(0);
        expect(await health(first.port)).toBe(200);
      } finally {
        await second.cleanup();
      }
    } finally {
      await first.cleanup();
    }
  });
});

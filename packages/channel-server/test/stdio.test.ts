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

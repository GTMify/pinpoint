import type { PinpointRequest, RequestStatus, ResolveResult } from '@pinpoint/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { factories, popupContext, refreshStatus, retry, submit } from '../src/background/submit';
import { ChannelError, type ChannelClient } from '../src/lib/channel-client';
import { getHistory, HISTORY_LIMIT, upsertHistory } from '../src/lib/history';
import { LinearError, type LinearClient } from '../src/lib/linear';
import { getSettings, updateSettings } from '../src/lib/settings';
import { request } from './fixtures';

type FakeChannel = Pick<ChannelClient, 'send' | 'status' | 'resolve' | 'sessions' | 'health'>;
type FakeLinear = Pick<LinearClient, 'uploadPng' | 'createIssue' | 'catalog' | 'viewer'>;

function fakeChannel(overrides: Partial<FakeChannel> = {}): FakeChannel {
  return {
    send: vi.fn(async (r: PinpointRequest) => r.id),
    status: vi.fn(async (id: string): Promise<RequestStatus> => ({
      id,
      state: 'delivered',
      updatedAt: new Date().toISOString(),
    })),
    resolve: vi.fn(async (): Promise<ResolveResult> => ({
      pathname: '/pricing',
      page: { file: 'app/views/pages/pricing.liquid', slug: 'pricing', match: 'exact', params: {} },
      candidates: [
        { file: 'app/views/partials/pricing/card.liquid', kind: 'partial', score: 9, reasons: [] },
      ],
    })),
    sessions: vi.fn(async () => []),
    health: vi.fn(async () => ({
      ok: true as const,
      name: 'pinpoint' as const,
      version: '0.1.0',
      projectName: 'site',
      port: 4877,
    })),
    ...overrides,
  };
}

function fakeLinear(overrides: Partial<FakeLinear> = {}): FakeLinear {
  return {
    uploadPng: vi.fn(async () => 'https://uploads.linear.app/asset.png'),
    createIssue: vi.fn(async () => ({
      id: 'i1',
      identifier: 'ENG-42',
      url: 'https://linear.app/acme/issue/ENG-42',
    })),
    catalog: vi.fn(async () => ({
      fetchedAt: Date.now(),
      teams: [{ id: 't1', name: 'Eng', key: 'ENG' }],
      labels: [],
      projects: [],
    })),
    viewer: vi.fn(async () => ({ id: 'u', name: 'Ada' })),
    ...overrides,
  };
}

let channel: FakeChannel;
let linear: FakeLinear;

beforeEach(async () => {
  fakeBrowser.reset();
  channel = fakeChannel();
  linear = fakeLinear();
  vi.spyOn(factories, 'channel').mockImplementation(() => channel as ChannelClient);
  vi.spyOn(factories, 'linear').mockImplementation(() => linear as LinearClient);
  await updateSettings({
    linearApiKey: 'lin_api_test',
    routes: [{ id: 'default', originPattern: '*', port: 4877, token: 'secret-token-123456' }],
  });
});

describe('submit → Claude', () => {
  it('posts to the routed server and records history', async () => {
    const req = request();
    const result = await submit(req);
    expect(result.ok).toBe(true);
    expect(channel.send).toHaveBeenCalledWith(req);
    expect(factories.channel).toHaveBeenCalledWith({ port: 4877, token: 'secret-token-123456' });
    const [entry] = await getHistory();
    expect(entry).toMatchObject({
      id: req.id,
      target: 'claude',
      port: 4877,
      status: { state: 'delivered' },
    });
  });

  it('routes to an explicitly picked session port', async () => {
    await submit(request(), 4890);
    expect(factories.channel).toHaveBeenCalledWith({ port: 4890, token: 'secret-token-123456' });
    expect((await getSettings()).lastSessionPort).toBe(4890);
  });

  it('records failures with a retry payload, and retry succeeds later', async () => {
    channel.send = vi.fn(async () => {
      throw new ChannelError('unreachable', 'No Pinpoint channel server on port 4877.');
    });
    const req = request();
    const result = await submit(req);
    expect(result).toMatchObject({ ok: false, code: 'unreachable' });
    expect((await getHistory())[0]).toMatchObject({
      id: req.id,
      status: { state: 'failed' },
      errorCode: 'unreachable',
    });

    channel.send = vi.fn(async (r: PinpointRequest) => r.id);
    const again = await retry(req.id);
    expect(again.ok).toBe(true);
    expect((await getHistory())[0]?.status.state).toBe('delivered');
    expect((await retry(req.id)).ok).toBe(false); // payload dropped after success
  });

  it('treats 409 (already delivered) as success', async () => {
    channel.send = vi.fn(async () => {
      throw new ChannelError('conflict', 'dup');
    });
    expect((await submit(request())).ok).toBe(true);
  });

  it('requires a token', async () => {
    await updateSettings({ routes: [{ id: 'd', originPattern: '*', port: 4877, token: '' }] });
    expect(await submit(request())).toMatchObject({ ok: false, code: 'not_configured' });
  });

  it('refreshStatus pulls Claude replies into history', async () => {
    const req = request();
    await submit(req);
    channel.status = vi.fn(async (id: string) => ({
      id,
      state: 'done' as const,
      message: 'Updated card.liquid',
      updatedAt: new Date().toISOString(),
    }));
    const entry = await refreshStatus(req.id);
    expect(entry?.status).toMatchObject({ state: 'done', message: 'Updated card.liquid' });
    expect((await getHistory())[0]?.status.message).toBe('Updated card.liquid');
  });
});

describe('submit → Linear', () => {
  const linearReq = () =>
    request({
      target: 'linear',
      linear: { teamId: 't1', title: 'Make the CTA bigger', priority: 2, labelIds: ['l1'] },
    });

  it('uploads the screenshot, enriches with the likely file and creates the issue', async () => {
    const req = linearReq();
    const result = await submit(req);
    expect(result).toMatchObject({
      ok: true,
      status: { state: 'done', linearIssue: { identifier: 'ENG-42' } },
    });
    const input = vi.mocked(linear.createIssue).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      teamId: 't1',
      title: 'Make the CTA bigger',
      priority: 2,
      labelIds: ['l1'],
    });
    expect(input?.description).toContain('![screenshot](https://uploads.linear.app/asset.png)');
    expect(input?.description).toContain(
      '**Likely file:** `app/views/partials/pricing/card.liquid`',
    );
    expect((await getSettings()).linearLast).toMatchObject({
      teamId: 't1',
      priority: 2,
      labelIds: ['l1'],
    });
  });

  it('still creates the issue when upload or resolve fail', async () => {
    linear.uploadPng = vi.fn(async () => {
      throw new LinearError('upload', 'nope');
    });
    channel.resolve = vi.fn(async () => {
      throw new ChannelError('unreachable', 'down');
    });
    const result = await submit(linearReq());
    expect(result.ok).toBe(true);
    const input = vi.mocked(linear.createIssue).mock.calls[0]?.[0];
    expect(input?.description).not.toContain('![screenshot]');
    expect(input?.description).not.toContain('Likely file');
  });

  it('maps a bad key to auth and keeps a failed history entry', async () => {
    linear.createIssue = vi.fn(async () => {
      throw new LinearError('auth', 'Linear rejected the API key.');
    });
    const result = await submit(linearReq());
    expect(result).toMatchObject({ ok: false, code: 'auth' });
    expect((await getHistory())[0]?.status.state).toBe('failed');
  });

  it('requires an API key', async () => {
    await updateSettings({ linearApiKey: '' });
    expect(await submit(linearReq())).toMatchObject({ ok: false, code: 'auth' });
  });
});

describe('history', () => {
  it('keeps the latest 50, newest first, updating in place', async () => {
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      await upsertHistory({
        id: `id-${i}`,
        target: 'claude',
        note: `n${i}`,
        url: 'http://localhost/',
        pageTitle: '',
        selector: 'a',
        createdAt: new Date().toISOString(),
        status: { id: `id-${i}`, state: 'queued', updatedAt: new Date().toISOString() },
      });
    }
    const h = await getHistory();
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.id).toBe(`id-${HISTORY_LIMIT + 4}`);
    const target = h[3];
    if (!target) throw new Error('missing');
    await upsertHistory({ ...target, note: 'changed' });
    expect((await getHistory())[3]?.note).toBe('changed');
  });
});

describe('popupContext', () => {
  it('returns public settings only (never the API key)', async () => {
    const ctx = await popupContext('http://localhost:3000/');
    expect(JSON.stringify(ctx)).not.toContain('lin_api_test');
    expect(ctx.settings.linearConfigured).toBe(true);
    expect(ctx.linear?.teams[0]?.name).toBe('Eng');
    expect(ctx.routedPort).toBe(4877);
  });
});

describe('retry after fixing routing', () => {
  it('replays only an explicitly picked port, otherwise re-routes', async () => {
    channel.send = vi.fn(async () => {
      throw new ChannelError('unreachable', 'down');
    });
    const req = request();
    await submit(req);
    await updateSettings({
      routes: [{ id: 'd', originPattern: '*', port: 4999, token: 'secret-token-123456' }],
    });
    channel.send = vi.fn(async (r: PinpointRequest) => r.id);
    await retry(req.id);
    expect(factories.channel).toHaveBeenLastCalledWith({
      port: 4999,
      token: 'secret-token-123456',
    });
  });
});

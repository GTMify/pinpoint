import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  LIMITS,
  PinpointRequestSchema,
  TOKEN_HEADER,
  type HealthResponse,
  type ResolveResult,
  type SessionInfo,
} from '@pinpoint/shared';
import { z } from 'zod';
import type { ElementHints } from './resolver/rank.js';
import type { RequestStore, StoredRequest } from './store.js';
import { tokensEqual } from './token.js';

export type HttpDeps = {
  port: number;
  token: string;
  allowedOrigins: readonly string[];
  projectName: string;
  version: string;
  store: RequestStore;
  resolve: (url: string, element?: ElementHints) => Promise<ResolveResult>;
  sessions: () => SessionInfo[];
  /** Called after a request is stored; pushes it into the Claude session. */
  deliver: (item: StoredRequest) => Promise<void>;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const ResolveBodySchema = z.object({
  url: z.string().min(1).max(LIMITS.url),
  element: PinpointRequestSchema.shape.element.partial().optional(),
});

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? '0');
    if (declared > limit) {
      reject(new HttpError(413, `Body exceeds ${limit} bytes`));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, `Body exceeds ${limit} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json')
    throw new HttpError(415, 'Content-Type must be application/json');
  const raw = await readBody(req, LIMITS.bodyBytes);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, 'Body is not valid JSON');
  }
}

/**
 * The localhost HTTP API used by the extension. Defence in depth:
 * 127.0.0.1 bind (done by the caller), Host check against DNS rebinding,
 * Origin allow-list (extension only), shared token on every request,
 * JSON-only bodies with a size limit, zod validation.
 */
export function createHttpServer(deps: HttpDeps): Server {
  const hostOk = (host: string | undefined): boolean =>
    !!host && new RegExp(`^(127\\.0\\.0\\.1|localhost)(:${deps.port})?$`, 'i').test(host);

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    const json = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(json);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!hostOk(req.headers.host)) throw new HttpError(403, 'Forbidden host');

    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!deps.allowedOrigins.includes(origin)) throw new HttpError(403, 'Forbidden origin');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      if (origin === undefined) throw new HttpError(403, 'Forbidden');
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': `Content-Type, ${TOKEN_HEADER}`,
        'Access-Control-Max-Age': '600',
        ...(req.headers['access-control-request-private-network'] === 'true'
          ? { 'Access-Control-Allow-Private-Network': 'true' }
          : {}),
      });
      res.end();
      return;
    }

    const provided = req.headers[TOKEN_HEADER.toLowerCase()];
    if (!tokensEqual(Array.isArray(provided) ? provided[0] : provided, deps.token)) {
      throw new HttpError(401, `Missing or invalid ${TOKEN_HEADER}`);
    }

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${deps.port}`);
    const route = `${req.method ?? 'GET'} ${url.pathname.replace(/\/+$/, '') || '/'}`;

    if (route === 'GET /health') {
      const body: HealthResponse = {
        ok: true,
        name: 'pinpoint',
        version: deps.version,
        projectName: deps.projectName,
        port: deps.port,
      };
      send(res, 200, body);
      return;
    }

    if (route === 'GET /sessions') {
      send(res, 200, { sessions: deps.sessions() });
      return;
    }

    if (route === 'POST /requests') {
      const parsed = PinpointRequestSchema.safeParse(await readJson(req));
      if (!parsed.success)
        throw new HttpError(400, 'Invalid request payload', z.treeifyError(parsed.error));
      if (parsed.data.target !== 'claude')
        throw new HttpError(422, 'Only target "claude" is accepted here');
      if (deps.store.has(parsed.data.id)) throw new HttpError(409, 'Duplicate request id');
      let item: StoredRequest;
      try {
        item = await deps.store.add(parsed.data);
      } catch (err) {
        throw new HttpError(400, err instanceof Error ? err.message : 'Could not store request');
      }
      send(res, 201, { id: item.request.id });
      void deps.deliver(item);
      return;
    }

    const statusMatch = /^GET \/requests\/([0-9a-fA-F-]{36})$/.exec(route);
    if (statusMatch?.[1]) {
      const item = await deps.store.get(statusMatch[1]);
      if (!item) throw new HttpError(404, 'Unknown request');
      send(res, 200, item.status);
      return;
    }

    if (route === 'GET /resolve') {
      const target = url.searchParams.get('url');
      if (!target || target.length > LIMITS.url)
        throw new HttpError(400, 'Query parameter "url" is required');
      send(res, 200, await deps.resolve(target));
      return;
    }

    if (route === 'POST /resolve') {
      const parsed = ResolveBodySchema.safeParse(await readJson(req));
      if (!parsed.success)
        throw new HttpError(400, 'Invalid resolve payload', z.treeifyError(parsed.error));
      send(res, 200, await deps.resolve(parsed.data.url, parsed.data.element));
      return;
    }

    throw new HttpError(404, 'Not found');
  };

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        send(res, err.status, {
          error: err.message,
          ...(err.details ? { details: err.details } : {}),
        });
      } else {
        console.error('[pinpoint] request failed', err);
        send(res, 500, { error: 'Internal error' });
      }
    });
  });
}

/** Listen on 127.0.0.1 only. Rejects with a readable message when the port is taken. */
export function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException): void => {
      server.off('listening', onListening);
      if (err.code === 'EADDRINUSE') {
        reject(
          new Error(
            `Port ${port} on 127.0.0.1 is already in use (another Pinpoint session?). ` +
              `Give this project its own port by setting PINPOINT_PORT, e.g. in .mcp.json: ` +
              `"env": { "PINPOINT_PORT": "${port + 1}" }, then add a matching row in the extension's channel routing table.`,
          ),
        );
      } else {
        reject(err);
      }
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

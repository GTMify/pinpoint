import { z } from 'zod';

export const LINEAR_ENDPOINT = 'https://api.linear.app/graphql';

export type LinearErrorCode = 'auth' | 'rate_limit' | 'network' | 'graphql' | 'upload';

export class LinearError extends Error {
  constructor(
    readonly code: LinearErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LinearError';
  }
}

const GraphQLErrorSchema = z.object({
  message: z.string(),
  extensions: z
    .object({
      code: z.string().optional(),
      type: z.string().optional(),
      userPresentableMessage: z.string().optional(),
    })
    .loose()
    .optional(),
});
const EnvelopeSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(GraphQLErrorSchema).optional(),
});

export const TeamSchema = z.object({ id: z.string(), name: z.string(), key: z.string() });
export const LabelSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullish(),
  teamId: z.string().nullable(),
});
export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  teamIds: z.array(z.string()),
});
export const CatalogSchema = z.object({
  fetchedAt: z.number(),
  teams: z.array(TeamSchema),
  labels: z.array(LabelSchema),
  projects: z.array(ProjectSchema),
});
export type LinearTeam = z.infer<typeof TeamSchema>;
export type LinearLabel = z.infer<typeof LabelSchema>;
export type LinearProject = z.infer<typeof ProjectSchema>;
export type LinearCatalog = z.infer<typeof CatalogSchema>;

const ViewerData = z.object({ viewer: z.object({ id: z.string(), name: z.string() }) });
const CatalogData = z.object({
  teams: z.object({ nodes: z.array(TeamSchema) }),
  issueLabels: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        color: z.string().nullish(),
        team: z.object({ id: z.string() }).nullish(),
      }),
    ),
  }),
  projects: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        teams: z.object({ nodes: z.array(z.object({ id: z.string() })) }),
      }),
    ),
  }),
});
const UploadData = z.object({
  fileUpload: z.object({
    success: z.boolean(),
    uploadFile: z
      .object({
        uploadUrl: z.string(),
        assetUrl: z.string(),
        headers: z.array(z.object({ key: z.string(), value: z.string() })),
      })
      .nullish(),
  }),
});
const IssueData = z.object({
  issueCreate: z.object({
    success: z.boolean(),
    issue: z.object({ id: z.string(), identifier: z.string(), url: z.string() }).nullish(),
  }),
});
export type CreatedIssue = { id: string; identifier: string; url: string };

export type IssueInput = {
  teamId: string;
  title: string;
  description: string;
  priority?: number;
  labelIds?: string[];
  projectId?: string;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type LinearClientOptions = {
  fetch?: FetchLike;
  endpoint?: string;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
};

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function isAuthError(e: z.infer<typeof GraphQLErrorSchema>): boolean {
  const tag = `${e.extensions?.code ?? ''} ${e.extensions?.type ?? ''}`;
  return /auth/i.test(tag);
}
function isRateLimit(e: z.infer<typeof GraphQLErrorSchema>): boolean {
  return /RATELIMITED|rate.?limit/i.test(`${e.extensions?.code ?? ''} ${e.message}`);
}

/** Minimal Linear GraphQL client with retry/backoff for rate limits and transient network errors. */
export class LinearClient {
  private readonly fetch: FetchLike;
  private readonly endpoint: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxRetries: number;

  constructor(
    private readonly apiKey: string,
    opts: LinearClientOptions = {},
  ) {
    this.fetch = opts.fetch ?? ((i, init) => fetch(i, init));
    this.endpoint = opts.endpoint ?? LINEAR_ENDPOINT;
    this.sleep = opts.sleep ?? defaultSleep;
    this.maxRetries = opts.maxRetries ?? 3;
  }

  async request<T>(
    query: string,
    variables: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    if (!this.apiKey) throw new LinearError('auth', 'No Linear API key configured.');
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetch(this.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: this.apiKey },
          body: JSON.stringify({ query, variables }),
        });
      } catch {
        if (attempt < 1) {
          await this.sleep(400);
          continue;
        }
        throw new LinearError('network', 'Could not reach Linear. Check your connection.');
      }

      if (res.status === 401 || res.status === 403) {
        throw new LinearError('auth', 'Linear rejected the API key.');
      }
      const json: unknown = await res.json().catch(() => ({}));
      const envelope = EnvelopeSchema.safeParse(json);
      const errors = envelope.success ? (envelope.data.errors ?? []) : [];

      if (errors.some(isAuthError)) throw new LinearError('auth', 'Linear rejected the API key.');
      if (res.status === 429 || errors.some(isRateLimit)) {
        if (attempt >= this.maxRetries)
          throw new LinearError('rate_limit', 'Linear rate limit reached. Try again shortly.');
        const retryAfter = Number(res.headers.get('retry-after'));
        const wait =
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
        await this.sleep(Math.min(wait, 10_000) + Math.floor(Math.random() * 100));
        continue;
      }
      if (res.status >= 500 && attempt < this.maxRetries) {
        await this.sleep(500 * 2 ** attempt);
        continue;
      }
      if (errors.length > 0) {
        const first = errors[0];
        throw new LinearError(
          'graphql',
          first?.extensions?.userPresentableMessage ?? first?.message ?? 'Linear error',
        );
      }
      if (!res.ok) throw new LinearError('graphql', `Linear responded with HTTP ${res.status}.`);
      const data = schema.safeParse(envelope.success ? envelope.data.data : undefined);
      if (!data.success) throw new LinearError('graphql', 'Unexpected response from Linear.');
      return data.data;
    }
  }

  async viewer(): Promise<{ id: string; name: string }> {
    return (await this.request('query Viewer { viewer { id name } }', {}, ViewerData)).viewer;
  }

  async catalog(): Promise<LinearCatalog> {
    const data = await this.request(
      `query PinpointCatalog {
        teams(first: 100) { nodes { id name key } }
        issueLabels(first: 250) { nodes { id name color team { id } } }
        projects(first: 100) { nodes { id name teams { nodes { id } } } }
      }`,
      {},
      CatalogData,
    );
    return {
      fetchedAt: Date.now(),
      teams: [...data.teams.nodes].sort((a, b) => a.name.localeCompare(b.name)),
      labels: data.issueLabels.nodes
        .map((l) => ({
          id: l.id,
          name: l.name,
          color: l.color ?? null,
          teamId: l.team?.id ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      projects: data.projects.nodes
        .map((p) => ({ id: p.id, name: p.name, teamIds: p.teams.nodes.map((t) => t.id) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Upload a PNG via `fileUpload` + signed PUT; returns the asset URL to embed. */
  async uploadPng(bytes: Uint8Array, filename: string): Promise<string> {
    const data = await this.request(
      `mutation PinpointUpload($contentType: String!, $filename: String!, $size: Int!) {
        fileUpload(contentType: $contentType, filename: $filename, size: $size) {
          success
          uploadFile { uploadUrl assetUrl headers { key value } }
        }
      }`,
      { contentType: 'image/png', filename, size: bytes.byteLength },
      UploadData,
    );
    const file = data.fileUpload.uploadFile;
    if (!data.fileUpload.success || !file)
      throw new LinearError('upload', 'Linear did not return an upload URL.');
    const headers = new Headers({
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000',
    });
    for (const h of file.headers) headers.set(h.key, h.value);
    let put: Response;
    try {
      put = await this.fetch(file.uploadUrl, {
        method: 'PUT',
        headers,
        body: new Blob([bytes as BlobPart], { type: 'image/png' }),
      });
    } catch {
      throw new LinearError('network', 'Screenshot upload failed (network).');
    }
    if (!put.ok) throw new LinearError('upload', `Screenshot upload failed (HTTP ${put.status}).`);
    return file.assetUrl;
  }

  async createIssue(input: IssueInput): Promise<CreatedIssue> {
    const data = await this.request(
      `mutation PinpointIssue($input: IssueCreateInput!) {
        issueCreate(input: $input) { success issue { id identifier url } }
      }`,
      { input },
      IssueData,
    );
    if (!data.issueCreate.success || !data.issueCreate.issue)
      throw new LinearError('graphql', 'Linear did not create the issue.');
    return data.issueCreate.issue;
  }
}

/** Decode a PNG data URL into bytes. */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

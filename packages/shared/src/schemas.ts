import { z } from 'zod';
import { LIMITS } from './constants.js';

const finite = z.number();

export const RectSchema = z.object({
  x: finite,
  y: finite,
  width: finite.nonnegative(),
  height: finite.nonnegative(),
});

export const CapturedElementSchema = z.object({
  url: z.string().max(LIMITS.url),
  pathname: z.string().max(LIMITS.url),
  title: z.string().max(LIMITS.title),
  selector: z.string().min(1).max(LIMITS.selector),
  outerHTML: z.string().max(LIMITS.outerHTML + 64),
  text: z.string().max(LIMITS.text + 8),
  tag: z.string().min(1).max(64),
  id: z.string().max(256).optional(),
  classes: z.array(z.string().max(LIMITS.className)).max(LIMITS.classes),
  dataAttributes: z
    .record(z.string().max(128), z.string().max(LIMITS.dataAttributeValue))
    .refine((r) => Object.keys(r).length <= LIMITS.dataAttributes, 'too many data attributes'),
  ancestry: z.array(z.string().max(LIMITS.ancestorSummary)).max(LIMITS.ancestry),
  rect: RectSchema,
  viewport: z.object({
    width: finite.nonnegative(),
    height: finite.nonnegative(),
    dpr: finite.positive(),
  }),
  screenshot: z
    .string()
    .max(LIMITS.screenshot)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'screenshot must be a PNG data URL')
    .optional(),
  /** True when the element was taller/wider than the viewport and only the visible part was captured. */
  screenshotPartial: z.boolean().optional(),
});
export type CapturedElement = z.infer<typeof CapturedElementSchema>;

export const LinearPrioritySchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type LinearPriority = z.infer<typeof LinearPrioritySchema>;

export const LinearOptionsSchema = z.object({
  teamId: z.string().min(1).max(128),
  title: z.string().min(1).max(LIMITS.linearTitle),
  priority: LinearPrioritySchema.optional(),
  labelIds: z.array(z.string().max(128)).max(32).optional(),
  projectId: z.string().max(128).optional(),
});
export type LinearOptions = z.infer<typeof LinearOptionsSchema>;

export const TargetSchema = z.enum(['linear', 'claude']);
export type Target = z.infer<typeof TargetSchema>;

export const PinpointRequestSchema = z.object({
  id: z.uuid(),
  target: TargetSchema,
  note: z.string().trim().min(1).max(LIMITS.note),
  element: CapturedElementSchema,
  createdAt: z.iso.datetime(),
  linear: LinearOptionsSchema.optional(),
});
export type PinpointRequest = z.infer<typeof PinpointRequestSchema>;

export const RequestStateSchema = z.enum(['queued', 'delivered', 'in_progress', 'done', 'failed']);
export type RequestState = z.infer<typeof RequestStateSchema>;

export const RequestStatusSchema = z.object({
  id: z.string(),
  state: RequestStateSchema,
  message: z.string().max(LIMITS.statusMessage).optional(),
  linearIssue: z.object({ identifier: z.string(), url: z.string() }).optional(),
  updatedAt: z.iso.datetime(),
});
export type RequestStatus = z.infer<typeof RequestStatusSchema>;

export const SessionInfoSchema = z.object({
  projectPath: z.string(),
  projectName: z.string(),
  port: z.number().int().positive(),
  pid: z.number().int().positive(),
  startedAt: z.iso.datetime(),
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const SessionsResponseSchema = z.object({ sessions: z.array(SessionInfoSchema) });
export type SessionsResponse = z.infer<typeof SessionsResponseSchema>;

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  name: z.literal('pinpoint'),
  version: z.string(),
  projectName: z.string(),
  port: z.number(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ResolveCandidateSchema = z.object({
  file: z.string(),
  kind: z.enum(['page', 'partial', 'layout']),
  score: z.number(),
  reasons: z.array(z.string()),
});
export type ResolveCandidate = z.infer<typeof ResolveCandidateSchema>;

export const ResolveResultSchema = z.object({
  pathname: z.string(),
  page: z
    .object({
      file: z.string(),
      slug: z.string(),
      match: z.enum(['exact', 'dynamic', 'wildcard', 'prefix']),
      params: z.record(z.string(), z.string()),
    })
    .nullable(),
  candidates: z.array(ResolveCandidateSchema),
});
export type ResolveResult = z.infer<typeof ResolveResultSchema>;

export const CreateRequestResponseSchema = z.object({ id: z.string() });

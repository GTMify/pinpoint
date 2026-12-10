import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILES } from './resolver/config.js';
import { VIEW_ROOTS } from './resolver/slug.js';

/**
 * True when `dir` looks like a platformOS project (views or a config.yml in `app/` or
 * `marketplace_builder/`). There, requests come with the likely Liquid files.
 */
export function isPlatformOsProject(dir: string): boolean {
  return [...VIEW_ROOTS, ...CONFIG_FILES].some((rel) => existsSync(path.join(dir, rel)));
}

/** One process: its parent's pid and its command line. */
export type ProcInfo = { ppid: number; args: string };
export type ReadProc = (pid: number) => ProcInfo | null;

const CHANNEL_FLAG = /(?:^|\s)--(?:dangerously-load-development-)?channels(?:=|\s|$)/;
const PINPOINT_CHANNEL = /(?:^|[\s=,])(?:plugin:pinpoint@[\w.-]+|server:pinpoint)(?=$|[\s,])/;

/** Does this command line start Claude Code with the Pinpoint channel on? */
export function hasPinpointChannel(args: string): boolean {
  return CHANNEL_FLAG.test(args) && PINPOINT_CHANNEL.test(args);
}

const readProcWithPs: ReadProc = (pid) => {
  try {
    const out = execFileSync('ps', ['-o', 'ppid=,args=', '-p', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
    const m = /^(\d+)\s+(.*)$/s.exec(out);
    return m?.[1] && m[2] !== undefined ? { ppid: Number(m[1]), args: m[2] } : null;
  } catch {
    return null;
  }
};

/**
 * Was the Claude Code session that started this server launched with the Pinpoint
 * channel on? As a plugin, this server starts in every session, but only sessions
 * started with `--dangerously-load-development-channels plugin:pinpoint@…` (or
 * `--channels`) receive its events, so only those should take the extension's port.
 * Walks up a few ancestors (Claude Code may start the server through a shell).
 * Returns null when the process table can't be read (e.g. Windows): the caller listens.
 */
export function startedWithPinpointChannel(
  pid = process.ppid,
  readProc: ReadProc = readProcWithPs,
): boolean | null {
  let current = pid;
  for (let depth = 0; depth < 4 && current > 1; depth++) {
    const info = readProc(current);
    if (!info) return depth === 0 ? null : false;
    if (hasPinpointChannel(info.args)) return true;
    current = info.ppid;
  }
  return false;
}

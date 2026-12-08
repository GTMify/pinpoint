import { homedir } from 'node:os';
import path from 'node:path';
import { DEFAULT_PORT, DEV_EXTENSION_ID } from '@pinpoint/shared';

export type Config = {
  port: number;
  /** Allowed extension origins, e.g. `chrome-extension://abc…`. */
  allowedOrigins: string[];
  /** Absolute path of the project Claude Code was started in. */
  projectDir: string;
  projectName: string;
  /** ~/.pinpoint (token + sessions registry). */
  home: string;
};

export class ConfigError extends Error {}

/** Read configuration from the environment. Throws ConfigError with a readable message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Config {
  const rawPort = env.PINPOINT_PORT?.trim();
  const port = rawPort ? Number(rawPort) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new ConfigError(
      `PINPOINT_PORT must be an integer between 1024 and 65535 (got "${rawPort ?? ''}").`,
    );
  }
  const ids = (env.PINPOINT_EXTENSION_ID ?? DEV_EXTENSION_ID)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const id of ids) {
    if (!/^[a-p]{32}$/.test(id)) {
      throw new ConfigError(
        `PINPOINT_EXTENSION_ID "${id}" is not a valid Chrome extension ID (32 letters a–p).`,
      );
    }
  }
  // Claude Code sets CLAUDE_PROJECT_DIR for the MCP servers it spawns (plugin servers
  // included); the working directory isn't documented, so it's only the last resort.
  // An unsubstituted `${VAR}` from a config file is ignored rather than used as a path.
  const usable = (v: string | undefined): string | undefined =>
    v?.trim() && !v.includes('${') ? v : undefined;
  const projectDir = path.resolve(
    usable(env.PINPOINT_PROJECT_DIR) ?? usable(env.CLAUDE_PROJECT_DIR) ?? cwd,
  );
  return {
    port,
    allowedOrigins: ids.map((id) => `chrome-extension://${id}`),
    projectDir,
    projectName: env.PINPOINT_PROJECT_NAME ?? path.basename(projectDir),
    home: path.resolve(env.PINPOINT_HOME ?? path.join(homedir(), '.pinpoint')),
  };
}

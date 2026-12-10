import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createApp, type App } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { listen } from './http.js';
import { isPlatformOsProject, startedWithPinpointChannel } from './project.js';
import { loadOrCreateToken, setupInstructions } from './token.js';

// stdout belongs to the MCP stdio transport: everything human-readable goes to stderr.
const log = (msg: string): void => console.error(`[pinpoint] ${msg}`);

const LAUNCH_COMMAND = 'claude --dangerously-load-development-channels plugin:pinpoint@gtmify';

/** Stay connected to Claude Code (so the session shows no error) without taking the port. */
async function connectWithoutListening(app: App): Promise<void> {
  const transport = new StdioServerTransport();
  let quitting = false;
  const quit = (): void => {
    if (quitting) return;
    quitting = true;
    void app.mcp.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  transport.onclose = quit;
  process.stdin.on('end', quit);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, quit);
  await app.mcp.connect(transport);
}

/**
 * Should this session take the extension's port? Installed as a plugin, the server
 * starts in every Claude Code session, but only sessions started with the Pinpoint
 * channel on receive its events. PINPOINT_LISTEN=always|never overrides.
 */
function shouldListen(): { listen: boolean; why: string } {
  const mode = process.env.PINPOINT_LISTEN?.trim().toLowerCase();
  if (mode === 'always') return { listen: true, why: 'PINPOINT_LISTEN=always' };
  if (mode === 'never') return { listen: false, why: 'PINPOINT_LISTEN=never' };
  const started = startedWithPinpointChannel();
  if (started === null) return { listen: true, why: 'could not read the process table' };
  return started
    ? { listen: true, why: 'started with the Pinpoint channel' }
    : {
        listen: false,
        why:
          'this Claude Code session was not started with the Pinpoint channel, so it would ' +
          `never receive requests. Start it with: ${LAUNCH_COMMAND}`,
      };
}

async function serve(): Promise<void> {
  const config = loadConfig();
  const token = loadOrCreateToken(config.home);
  if (token.created) {
    log(`Generated a new shared token in ${token.file}.`);
    console.error(setupInstructions(token.token, config.port));
  }

  const platformOs = isPlatformOsProject(config.projectDir);
  const app = createApp(config, token.token, { platformOs });

  const decision = shouldListen();
  if (!decision.listen) {
    log(`Not listening for the extension: ${decision.why}`);
    await connectWithoutListening(app);
    return;
  }

  try {
    await listen(app.http, config.port);
  } catch (err) {
    // Another session already has the port: stay connected so this one shows no error.
    log(`Not listening for the extension: ${err instanceof Error ? err.message : String(err)}`);
    await connectWithoutListening(app);
    return;
  }
  if (platformOs) {
    app.resolver.watch();
    void app.resolver.stats().then(
      (s) =>
        log(
          `indexed ${s.pages} platformOS pages / ${s.files} Liquid files in ${config.projectDir}`,
        ),
      (err: unknown) => log(`could not index views: ${String(err)}`),
    );
  }

  app.sessions.register({
    projectPath: config.projectDir,
    projectName: config.projectName,
    port: config.port,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  });

  let closing = false;
  const shutdown = (code = 0): void => {
    if (closing) return;
    closing = true;
    app.sessions.unregister(process.pid);
    app.resolver.close();
    app.http.close();
    void app.mcp.close().finally(() => process.exit(code));
    setTimeout(() => process.exit(code), 500).unref();
  };
  process.on('exit', () => app.sessions.unregister(process.pid));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => shutdown(0));
  process.stdin.on('end', () => shutdown(0));
  process.stdin.on('close', () => shutdown(0));

  const transport = new StdioServerTransport();
  transport.onclose = () => shutdown(0);
  await app.mcp.connect(transport);
  log(
    `listening on http://127.0.0.1:${config.port} for ${config.projectName} (${decision.why}` +
      `${platformOs ? ', platformOS project' : ''})`,
  );
}

function printToken(withSteps: boolean): void {
  const config = loadConfig();
  const token = loadOrCreateToken(config.home);
  if (withSteps) {
    console.error(setupInstructions(token.token, config.port));
    console.error(
      [
        'Easiest: install the Claude Code plugin instead (see the README), no config needed.',
        'For a manual setup, add this to the .mcp.json of your project:',
        JSON.stringify(
          {
            mcpServers: {
              pinpoint: { command: 'node', args: [process.argv[1] ?? 'pinpoint-channel.mjs'] },
            },
          },
          null,
          2,
        ),
        '',
        'and start Claude Code with:',
        '  claude --dangerously-load-development-channels server:pinpoint',
        `(with the plugin installed: ${LAUNCH_COMMAND})`,
        '',
      ].join('\n'),
    );
  } else {
    process.stdout.write(`${token.token}\n`);
  }
}

const command = process.argv[2];
try {
  if (command === 'init') printToken(true);
  else if (command === 'token') printToken(false);
  else if (command === undefined || command === 'serve') await serve();
  else {
    console.error('Usage: pinpoint-channel [serve|init|token]');
    process.exit(2);
  }
} catch (err) {
  log(err instanceof ConfigError || err instanceof Error ? err.message : String(err));
  process.exit(1);
}

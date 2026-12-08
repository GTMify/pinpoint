import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { listen } from './http.js';
import { isPlatformOsProject } from './project.js';
import { loadOrCreateToken, setupInstructions } from './token.js';

// stdout belongs to the MCP stdio transport: everything human-readable goes to stderr.
const log = (msg: string): void => console.error(`[pinpoint] ${msg}`);

async function serve(): Promise<void> {
  const config = loadConfig();
  const token = loadOrCreateToken(config.home);
  if (token.created) {
    log(`Generated a new shared token in ${token.file}.`);
    console.error(setupInstructions(token.token, config.port));
  }

  const app = createApp(config, token.token);

  if (process.env.PINPOINT_LISTEN !== 'always' && !isPlatformOsProject(config.projectDir)) {
    // Installed as a plugin, this server starts in every Claude Code session. Stay
    // connected (so the session shows no error) but leave the port to a session that's
    // actually in a platformOS checkout.
    log(
      `${config.projectDir} isn't a platformOS project (no app/views or marketplace_builder/views), ` +
        'so this session is not listening for the extension. Start Claude Code in your GTMify ' +
        'checkout instead, or set PINPOINT_LISTEN=always.',
    );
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
    return;
  }

  // Bind HTTP first so a busy port fails fast with a clear message.
  await listen(app.http, config.port);
  app.resolver.watch();
  void app.resolver.stats().then(
    (s) =>
      log(`indexed ${s.pages} platformOS pages / ${s.files} Liquid files in ${config.projectDir}`),
    (err: unknown) => log(`could not index views: ${String(err)}`),
  );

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
  log(`listening on http://127.0.0.1:${config.port} for ${config.projectName}`);
}

function printToken(withSteps: boolean): void {
  const config = loadConfig();
  const token = loadOrCreateToken(config.home);
  if (withSteps) {
    console.error(setupInstructions(token.token, config.port));
    console.error(
      [
        'Teammates: install the Claude Code plugin instead (TEAM-SETUP.md), no config needed.',
        'For a manual setup, add this to the .mcp.json of your platformOS project:',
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
        '(with the plugin installed: --dangerously-load-development-channels plugin:pinpoint@gtmify)',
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

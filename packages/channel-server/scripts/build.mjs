// Bundles the channel server into one self-contained ESM file runnable on Node 20+.
import { context, build } from 'esbuild';
import { chmod, copyFile, mkdir } from 'node:fs/promises';

const outfile = new URL('../dist/pinpoint-channel.mjs', import.meta.url).pathname;
// The Claude Code plugin ships the prebuilt bundle, so teammates never build anything.
const pluginCopy = new URL('../../../plugin/server/pinpoint-channel.mjs', import.meta.url).pathname;
const options = {
  entryPoints: [new URL('../src/index.ts', import.meta.url).pathname],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: true,
  legalComments: 'none',
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __pinpointCreateRequire } from 'node:module';",
      'const require = __pinpointCreateRequire(import.meta.url);',
    ].join('\n'),
  },
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
  await chmod(outfile, 0o755);
  await mkdir(new URL('.', `file://${pluginCopy}`).pathname, { recursive: true });
  await copyFile(outfile, pluginCopy);
  await chmod(pluginCopy, 0o755);
}

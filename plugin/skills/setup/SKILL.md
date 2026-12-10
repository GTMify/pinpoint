---
name: setup
description: Show the Pinpoint connection token and the steps to connect the Pinpoint Chrome extension to this Claude Code session. Use when the user runs /pinpoint:setup or asks how to connect Pinpoint.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

The user wants to connect the Pinpoint Chrome extension to Claude Code. Below is this machine's Pinpoint token (generated on first use and stored in `~/.pinpoint/token`) and the server's status. Show the token to the user in a code block, then the steps, briefly. Don't add anything else.

!`node "${CLAUDE_PLUGIN_ROOT}/server/pinpoint-channel.mjs" token`

Steps for the user:

1. Install the Pinpoint extension from the Chrome Web Store (https://chromewebstore.google.com/detail/hgdjannedignncfhkkamldeaenolnnlf) and pin it to the toolbar.
2. Click the Pinpoint icon → **Options** → **Claude Code channels**. In the `*` → `4877` row, paste the token, click **Save routes**, then **Test connection**. It goes green once Claude Code is running with the channel.
3. Claude Code must be started with the channel enabled, every time:
   `claude --dangerously-load-development-channels plugin:pinpoint@gtmify`
   (tip: `alias claude-pinpoint='claude --dangerously-load-development-channels plugin:pinpoint@gtmify'`). If this session wasn't started that way, requests won't arrive: quit and restart with that command.
4. Open the site you work on, click the Pinpoint icon → **Enable on this site** (once per site). Then right-click any element → **Send to Claude**, type the change, press ⌘↵.

The token is the same for every session on this machine, so this is a one-time step. If the user runs two sessions at once, the second needs its own port: they can start it with `PINPOINT_PORT=4878` set and add a second routing row in Options.

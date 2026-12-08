# Pinpoint: setup for GTMify teammates

Right-click anything on a GTMify site and send it straight to Claude Code (or to Linear). There's nothing to build: about 5 minutes, once per machine. The download includes the same steps as a readable page, `Pinpoint setup guide.html`, with copy buttons.

**You need:**

- Chrome.
- Claude Code 2.1.275 or later, signed in with your claude.ai account.
- Node 20+. Run `node -v` to check; you already have it if you use `pos-cli`.
- A checkout of the GTMify repo.

## 1. Install the Chrome extension

Open the **Pinpoint** listing on the Chrome Web Store (link in the team channel) and click **Add to Chrome**. Then pin it with the puzzle-piece icon. It's only visible to gtmify.io Google accounts.

<details><summary>Before the store listing is live</summary>

Download `Pinpoint-<version>.zip` from the [latest release](https://github.com/GTMify/pinpoint/releases) and unzip it. Move the `pinpoint-extension` folder somewhere permanent. Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick that folder. The zip's `Pinpoint setup guide.html` walks through the whole setup.
</details>

## 2. Install the Claude Code plugin

In any Claude Code session:

```
/plugin install pinpoint --marketplace GTMify/pinpoint
```

On an older Claude Code, use two steps instead: `/plugin marketplace add GTMify/pinpoint`, then `/plugin install pinpoint@gtmify`.

## 3. Start Claude Code with Pinpoint

Pinpoint only reaches a Claude Code session started in your GTMify checkout with Pinpoint switched on. In Terminal, `cd` into your GTMify checkout, then use either option.

**Option A: type the full command** each time:

```sh
claude --dangerously-load-development-channels plugin:pinpoint@gtmify
```

**Option B: add a `claude-pinpoint` shortcut.** Paste this once. It adds the alias to `~/.zshrc` (only if it isn't there yet) and loads it:

```sh
grep -q "alias claude-pinpoint=" ~/.zshrc 2>/dev/null || echo "alias claude-pinpoint='claude --dangerously-load-development-channels plugin:pinpoint@gtmify'" >> ~/.zshrc; source ~/.zshrc
```

From then on, run `claude-pinpoint`.

Pinpoint is a custom channel, so Claude Code asks you to confirm loading it the first time. Answer yes.

## 4. Connect the extension (once)

1. In your GTMify checkout, start Claude Code with Pinpoint (step 3).
2. Type `/pinpoint:setup`. It shows your connection token.
3. Click the Pinpoint icon → **Options** → **Claude Code channels**.
4. Paste the token into the `*` → `4877` row, click **Save routes**, then **Test connection**. It turns green and shows your checkout's folder name.

## 5. Use it

- **Send to Claude:** on a GTMify site, right-click an element → **Send to Claude**, describe the change and press ⌘↵. Claude gets the element, a screenshot and the likely Liquid file, and its reply shows up in the page and in the toolbar popup.
- **Send to Linear:** **Send to Linear** works the same way. Paste a Linear personal API key in Options first (Linear → Settings → Security & access).
- **Keyboard:** **Alt+Shift+P** picks an element with the keyboard.
- **Dev and staging sites:** Pinpoint works on gtmify.io and its subdomains straight away. For any other site whose address contains `gtmify`, open it, click the Pinpoint icon and choose **Enable on this site** (once per site). The setup guide in the download lists the team's dev environments.

Claude edits your local checkout. The site you click on shows the change once you deploy it as usual, and suggestions are most accurate when your checkout is on the branch that site runs.

## Updating

```
/plugin marketplace update gtmify
```

To have this happen on its own, turn on auto-update under `/plugin` → **Marketplaces** → gtmify. The Chrome extension updates itself from the store.

## Troubleshooting

| Problem                                          | Fix                                                                                                                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toast: "No Pinpoint channel server on port 4877" | No Claude session is running with `claude-pinpoint` in your GTMify checkout. Sessions in other folders don't listen for the extension.                                        |
| "rejected the shared secret"                     | Run `/pinpoint:setup` again and paste the token into Options.                                                                                                                 |
| Request delivered but Claude doesn't react       | That session was started without `claude-pinpoint`. Restart it with the alias.                                                                                                |
| Two Claude sessions at once                      | Start the second one with `PINPOINT_PORT=4878 claude-pinpoint`, then add a routing row for `4878` in Options. If more than one session is running, the popup lets you choose. |
| `/plugin install` can't clone                    | Check `ssh -T git@github.com`, or run `gh auth setup-git`.                                                                                                                    |

# Chrome Web Store listing: Pinpoint

Everything needed to fill in the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole). Images are in this folder, and you can regenerate them with `pnpm --filter @pinpoint/extension store:screenshots`.

## 0. One-time account setup

1. Sign in to the developer dashboard with the Google account that publishes Pinpoint.
2. Pay the one-time $5 registration fee and verify the contact email.

## 1. Upload

```sh
pnpm build && pnpm --filter @pinpoint/extension zip:store
```

Upload `packages/extension/.output/pinpoint-<version>-chrome-web-store.zip`. This build has no `key` field, because the store assigns the ID.

**After the first upload, before publishing:**

1. Open the **Package** tab and copy the **public key**.
2. Copy the **item ID** from the URL.
3. Hand both to whoever maintains Pinpoint. They set `DEV_MANIFEST_KEY` and `DEV_EXTENSION_ID` in `packages/shared/src/constants.ts` to those values, rebuild, and push. From then on, the store install, unpacked builds and the channel server all use the same ID.

Done for item `hgdjannedignncfhkkamldeaenolnnlf`. Only redo this if the listing is ever deleted and recreated, because a new item gets a new ID.

## 2. Store listing tab

- **Name:** Pinpoint
- **Summary (≤132 chars):** Right-click any element on a web page and send it to your Claude Code session or to Linear, with a screenshot and selector.
- **Category:** Developer Tools
- **Language:** English
- **Icon:** included in the package (128×128)
- **Screenshots (1280×800):** `screenshot-1-claude.png`, `screenshot-2-linear.png`, `screenshot-3-reply.png`, `screenshot-4-options.png`
- **Small promo tile (440×280):** `promo-tile-440x280.png`
- **Description:**

```
Pinpoint turns "this, here, change it" into work.

Right-click any element on a site you're building and choose:

• Send to Claude: the element, a cropped screenshot, a stable CSS selector and your note go straight into your running Claude Code session, which edits your project. Claude's reply shows up right on the page. On platformOS projects, Pinpoint also points Claude at the Liquid files that render the element.
• Send to Linear: creates an issue in your Linear workspace with the screenshot, selector, page URL and your note, already filled in.

Also: keyboard pick mode (Alt+Shift+P), a history of your last 50 requests with retry, light and dark themes.

Privacy: Pinpoint starts switched off everywhere and only runs on sites you switch it on for. It only sends what you explicitly choose, and talks only to Linear (with your own API key) and to Claude Code on your own computer (127.0.0.1). No analytics, no tracking. Open source: https://github.com/GTMify/pinpoint

Send to Claude needs the free Pinpoint plugin for Claude Code. Setup steps: https://github.com/GTMify/pinpoint#install
```

## 3. Privacy practices tab

**Single purpose:**

> Send a web page element the user selects (with a screenshot, its selector and context) to the user's own Claude Code session on their computer or to their own Linear workspace.

**Permission justifications:**

| Permission                                              | Justification                                                                                                                                                                                                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contextMenus`                                          | Adds "Send to Claude" and "Send to Linear" to the right-click menu on enabled sites.                                                                                                                                                                        |
| `activeTab`                                             | Captures a screenshot of the visible tab (`captureVisibleTab`) when the user picks an element from the menu, the shortcut or the toolbar.                                                                                                                   |
| `scripting`                                             | Registers the in-page panel (content script) only on the sites the user has enabled, and injects it on demand.                                                                                                                                              |
| `storage`                                               | Saves settings, the user's Linear API key (local only, never synced) and request history.                                                                                                                                                                   |
| `unlimitedStorage`                                      | Request history keeps the screenshot of each failed request so it can be retried. Screenshots can exceed the default quota.                                                                                                                                 |
| Host: `api.linear.app`, `uploads.linear.app`            | Creating Linear issues and uploading their screenshot through Linear's signed upload URL.                                                                                                                                                                   |
| Host: `127.0.0.1`                                       | Talking to the Pinpoint server that Claude Code runs on the user's own computer.                                                                                                                                                                            |
| Optional host permissions (`https://*/*`, `http://*/*`) | Only requested when the user asks: for one exact host when they click "Enable on this site", or for every site if they turn on "All websites" in the options. Even then, a page is only read when the user right-clicks an element or presses the shortcut. |

**Remote code:** No. All code is in the package.

**Data usage.** Tick these categories:

- **Website content:** the selected element's text, HTML, screenshot and URL. Sent only when the user chooses Send.
- **Authentication information:** the user's Linear API key, stored locally and sent only to Linear.

Then tick all three certifications: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

**Privacy policy URL:** `https://github.com/GTMify/pinpoint/blob/main/PRIVACY.md` (the repo is public).

## 4. Distribution tab

- **Visibility:** Public. Use Unlisted instead to keep it out of search, so that only people with the link can install it.
- **Regions:** all

Submit for review. Review usually takes a few days; updates to an approved item are often faster. To ship later versions, bump `version` in `packages/extension/package.json`, run `zip:store` and upload the new zip.

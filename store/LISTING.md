# Chrome Web Store listing: Pinpoint

Everything needed to fill in the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole). Images are in this folder, and you can regenerate them with `pnpm --filter @pinpoint/extension store:screenshots`.

## 0. One-time account setup

1. Sign in to the developer dashboard with your **gtmify.io Google Workspace account**. Only a publisher on the domain can restrict a listing to "everyone at gtmify.io".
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
- **Summary (≤132 chars):** Right-click any element on GTMify and send it to your Claude Code session or to Linear, with a screenshot, selector and source file.
- **Category:** Developer Tools
- **Language:** English
- **Icon:** included in the package (128×128)
- **Screenshots (1280×800):** `screenshot-1-claude.png`, `screenshot-2-linear.png`, `screenshot-3-reply.png`, `screenshot-4-options.png`
- **Small promo tile (440×280):** `promo-tile-440x280.png`
- **Description:**

```
Pinpoint is GTMify's internal tool for turning "this, here, change it" into work.

Right-click any element on gtmify.io or a GTMify dev site and choose:

• Send to Claude: the element, a cropped screenshot, a stable CSS selector and the most likely Liquid source file go straight into your running Claude Code session. Claude's reply shows up right on the page.
• Send to Linear: creates an issue in your Linear workspace with the screenshot, selector, page URL and your note, already filled in.

Also: keyboard pick mode (Alt+Shift+P), a history of your last 50 requests with retry, light and dark themes.

Privacy: Pinpoint only runs on sites you enable, only sends what you explicitly choose, and talks only to Linear (with your own API key) and to Claude Code on your own computer (127.0.0.1). No analytics, no tracking.

Requires the Pinpoint Claude Code plugin. See the team setup guide.
```

## 3. Privacy practices tab

**Single purpose:**

> Send a web page element the user selects (with a screenshot, its selector and context) to the user's own Claude Code session on their computer or to their own Linear workspace.

**Permission justifications:**

| Permission                                              | Justification                                                                                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contextMenus`                                          | Adds "Send to Claude" and "Send to Linear" to the right-click menu on enabled sites.                                                               |
| `activeTab`                                             | Captures a screenshot of the visible tab (`captureVisibleTab`) when the user picks an element from the menu, the shortcut or the toolbar.          |
| `scripting`                                             | Registers the in-page panel (content script) only on the sites the user has enabled, and injects it on demand.                                     |
| `storage`                                               | Saves settings, the user's Linear API key (local only, never synced) and request history.                                                          |
| `unlimitedStorage`                                      | Request history keeps the screenshot of each failed request so it can be retried. Screenshots can exceed the default quota.                        |
| Host: `gtmify.io`, `*.gtmify.io`                        | The sites Pinpoint works on by default (GTMify production).                                                                                        |
| Host: `api.linear.app`, `uploads.linear.app`            | Creating Linear issues and uploading their screenshot through Linear's signed upload URL.                                                          |
| Host: `127.0.0.1`                                       | Talking to the Pinpoint server that Claude Code runs on the user's own computer.                                                                   |
| Optional host permissions (`https://*/*`, `http://*/*`) | Requested for one exact host at a time, only when the user clicks "Enable on this site" (other GTMify staging instances). Never requested in bulk. |

**Remote code:** No. All code is in the package.

**Data usage.** Tick these categories:

- **Website content:** the selected element's text, HTML, screenshot and URL. Sent only when the user chooses Send.
- **Authentication information:** the user's Linear API key, stored locally and sent only to Linear.

Then tick all three certifications: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

**Privacy policy URL:** this needs a **public** URL, and the `GTMify/pinpoint` repo is private. The easiest option is to paste [`../PRIVACY.md`](../PRIVACY.md) into a Google Doc and use _File → Share → Publish to web_. A page on gtmify.io also works.

## 4. Distribution tab

- **Visibility:** Private
- **Audience:** everyone at gtmify.io (the domain option). Users outside the domain can't see or install it.
- **Regions:** all

Submit for review. Review usually takes a few days; updates to an approved item are often faster. To ship later versions, bump `version` in `packages/extension/package.json`, run `zip:store` and upload the new zip.

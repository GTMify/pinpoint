# Pinpoint privacy policy

_Last updated: 10 December 2026_

Pinpoint is an open-source browser extension. It lets a user send a web page element they choose to their own Linear workspace or to Claude Code running on their own computer.

## What Pinpoint handles

When you explicitly choose **Send to Claude** or **Send to Linear** on an element, Pinpoint collects:

- the page URL and title;
- a CSS selector for the element;
- the element's text and a truncated copy of its HTML, with scripts, styles, event handlers and password or hidden field values removed;
- its position, and a screenshot of the visible area around it;
- the note you typed.

Pinpoint stores:

- your Linear personal API key, if you enter one;
- your settings;
- a history of your last 50 requests.

All of these are kept in your browser's local extension storage (`chrome.storage.local`). They're never synced and never sent anywhere except as described below.

## Where data goes

- **Claude Code:** sent to the Pinpoint server on your own computer at `127.0.0.1`, which Claude Code starts. It never leaves your machine through Pinpoint. What Claude Code then does with it is governed by your Claude account's terms.
- **Linear:** sent directly from your browser to Linear's API (`api.linear.app`, and `uploads.linear.app` for the screenshot) using your own API key, to create an issue in your workspace.

Pinpoint has no servers of its own. It doesn't collect analytics, doesn't track browsing, and doesn't read pages you haven't explicitly sent. It only runs on sites you switch it on for (none by default). Nothing is sold or shared with third parties, and data isn't used for any purpose other than the request you made.

## Removing your data

Removing the extension deletes its local storage. Screenshots that Claude Code received are saved in `.pinpoint/` inside your project folder, which git ignores, and you can delete them at any time.

## Contact

Questions or concerns: open an issue at https://github.com/GTMify/pinpoint/issues.

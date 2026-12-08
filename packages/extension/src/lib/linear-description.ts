import type { CapturedElement } from '@pinpoint/shared';

/** A code fence longer than any backtick run in the content, so captured HTML can't close it. */
export function fenceFor(content: string): string {
  const longest = Math.max(0, ...Array.from(content.matchAll(/`+/g), (m) => m[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/** Inline code span that survives backticks in the value. */
export function inlineCode(value: string): string {
  const longest = Math.max(0, ...Array.from(value.matchAll(/`+/g), (m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  const pad = value.startsWith('`') || value.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${value}${pad}${ticks}`;
}

function excerpt(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** First line of the note, trimmed to Linear's title budget. */
export function titleFromNote(note: string, max = 80): string {
  const first =
    note
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? '';
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

export type DescriptionInput = {
  note: string;
  element: CapturedElement;
  assetUrl?: string | null;
  likelyFile?: string | null;
};

/** Markdown issue description (see the Pinpoint spec template). */
export function buildIssueDescription({
  note,
  element,
  assetUrl,
  likelyFile,
}: DescriptionInput): string {
  const lines = [
    note.trim(),
    '',
    '---',
    `**Page:** ${element.url}`,
    `**Element:** ${inlineCode(element.selector)}`,
    `**Text:** "${excerpt(element.text).replace(/"/g, '\\"')}"`,
  ];
  if (likelyFile) lines.push(`**Likely file:** ${inlineCode(likelyFile)}`);
  if (assetUrl) {
    lines.push('', `![screenshot](${assetUrl})`);
    if (element.screenshotPartial)
      lines.push('_Screenshot shows only the visible part of the element._');
  }
  const fence = fenceFor(element.outerHTML);
  lines.push(
    '',
    '<details><summary>Captured HTML</summary>',
    '',
    `${fence}html`,
    element.outerHTML,
    fence,
    '</details>',
  );
  return lines.join('\n');
}

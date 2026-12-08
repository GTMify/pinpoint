import type { CapturedElement } from '@pinpoint/shared';
import { useId, useState } from 'react';
import { ChevronIcon, PickIcon } from './icons';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] gap-2">
      <dt className="pp-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** Tag + short selector + thumbnail; expands to the full captured details. */
export function ElementChip({
  element,
  shortLabel,
  onChange,
}: {
  element: CapturedElement;
  shortLabel: string;
  /** Pick a different element (shown as a button next to the chip). */
  onChange?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const dataEntries = Object.entries(element.dataAttributes);
  return (
    <div>
      <div className="flex items-stretch gap-1.5">
        <button
          type="button"
          className="pp-chip pp-focusable flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          data-testid="pp-element-chip"
        >
          {element.screenshot ? (
            <img src={element.screenshot} alt="" className="pp-thumb h-8 w-12 flex-none" />
          ) : (
            <span className="pp-thumb flex h-8 w-12 flex-none items-center justify-center pp-mono pp-muted">
              &lt;/&gt;
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="pp-mono pp-medium block truncate">{shortLabel}</span>
            <span className="pp-muted block truncate text-xs">
              {element.text || element.pathname}
            </span>
          </span>
          <ChevronIcon open={open} />
        </button>
        {onChange && (
          <button
            type="button"
            className="pp-chip pp-focusable flex flex-none flex-col items-center justify-center gap-0.5 px-2 text-xs"
            onClick={onChange}
            title="Pick a different element (↑ selects the parent)"
            data-testid="pp-change-element"
          >
            <PickIcon />
            Change
          </button>
        )}
      </div>
      {open && (
        <dl
          id={id}
          className="pp-fade pp-scroll mt-2 grid max-h-48 gap-1.5 overflow-auto px-1 text-xs"
          data-testid="pp-element-details"
        >
          <Row label="Selector">
            <code className="pp-mono">{element.selector}</code>
          </Row>
          <Row label="Page">{element.url}</Row>
          {element.text && <Row label="Text">“{element.text.slice(0, 200)}”</Row>}
          {element.classes.length > 0 && <Row label="Classes">{element.classes.join(' ')}</Row>}
          {dataEntries.length > 0 && (
            <Row label="Data">{dataEntries.map(([k, v]) => `${k}="${v}"`).join(' ')}</Row>
          )}
          {element.ancestry.length > 0 && <Row label="Inside">{element.ancestry.join(' › ')}</Row>}
          <Row label="Size">
            {Math.round(element.rect.width)}×{Math.round(element.rect.height)}
            {element.screenshotPartial ? ' (screenshot shows the visible part)' : ''}
          </Row>
        </dl>
      )}
    </div>
  );
}

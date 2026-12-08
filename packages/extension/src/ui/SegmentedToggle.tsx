import type { Target } from '@pinpoint/shared';
import { useRef, type KeyboardEvent } from 'react';
import { BrandMark } from './BrandMark';

const OPTIONS: { value: Target; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'claude', label: 'Claude' },
];

/** Two-option radiogroup with roving tabindex and arrow-key selection. */
export function SegmentedToggle({
  value,
  onChange,
}: {
  value: Target;
  onChange: (t: Target) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = OPTIONS.findIndex((o) => o.value === value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? OPTIONS.length - 1
          : (index + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + OPTIONS.length) %
            OPTIONS.length;
    const option = OPTIONS[next];
    if (option) {
      onChange(option.value);
      refs.current[next]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="Send to"
      className="pp-segmented grid grid-cols-2"
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden="true"
        className="pp-segment-thumb"
        style={{ left: 2, width: 'calc(50% - 2px)', transform: `translateX(${index * 100}%)` }}
      />
      {OPTIONS.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="pp-segment pp-focusable flex items-center justify-center gap-1.5 px-3 py-1.5"
          onClick={() => onChange(o.value)}
          data-testid={`pp-toggle-${o.value}`}
        >
          <BrandMark target={o.value} size={14} />
          {o.label}
        </button>
      ))}
    </div>
  );
}

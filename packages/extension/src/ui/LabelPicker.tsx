import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { LinearLabel } from '../lib/linear';
import { CheckIcon, ChevronIcon } from './icons';

/** Multi-select listbox for Linear labels (keyboard: arrows, Space/Enter toggles, Esc closes). */
export function LabelPicker({
  labels,
  value,
  onChange,
}: {
  labels: LinearLabel[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selected = labels.filter((l) => value.includes(l.id));

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, labels.length - 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (e.key === ' ' || e.key === 'Enter') {
      const l = labels[active];
      if (l) toggle(l.id);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    } else return;
    e.preventDefault();
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        className="pp-control flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        disabled={labels.length === 0}
      >
        <span className="min-w-0 flex-1 truncate">
          {selected.length ? (
            selected.map((l) => l.name).join(', ')
          ) : (
            <span className="pp-muted">{labels.length ? 'Labels' : 'No labels'}</span>
          )}
        </span>
        <ChevronIcon open={open} />
      </button>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-label="Labels"
          aria-activedescendant={`${listId}-${active}`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={(e) => {
            if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setOpen(false);
          }}
          className="pp-glass pp-scroll pp-fade pp-focusable absolute right-0 left-0 z-10 mt-1 max-h-48 list-none overflow-auto rounded-[10px] p-1"
        >
          {labels.map((l, i) => (
            <li
              key={l.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={value.includes(l.id)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1"
              style={{ background: i === active ? 'var(--pp-chip)' : undefined }}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggle(l.id)}
            >
              <span className="pp-status-dot" style={{ background: l.color ?? 'currentColor' }} />
              <span className="flex-1 truncate">{l.name}</span>
              {value.includes(l.id) && <CheckIcon />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

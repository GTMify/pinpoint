import type { SelectHTMLAttributes } from 'react';
import { ChevronIcon } from './icons';

/**
 * A native <select> (keyboard, screen readers and the OS picker for free) drawn like
 * our other controls: Chrome's own arrow sits flush against the right edge, so it's
 * hidden and replaced with the chevron the label picker uses, at the same inset.
 */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative flex">
      <select
        {...rest}
        className={`pp-control pp-select w-full min-w-0 py-1.5 pr-8 pl-2.5 ${className ?? ''}`}
      >
        {children}
      </select>
      <span className="pp-muted pointer-events-none absolute top-1/2 right-2.5 flex -translate-y-1/2">
        <ChevronIcon />
      </span>
    </span>
  );
}

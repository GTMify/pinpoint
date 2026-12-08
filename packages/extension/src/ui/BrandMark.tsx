import type { Target } from '@pinpoint/shared';
import claudeSpark from './brand/claude-spark-clay.svg?raw';
import linearDark from './brand/linear-logomark-dark.svg?raw';
import linearWhite from './brand/linear-logomark-white.svg?raw';

/**
 * The official Linear logomark / Claude Spark, unmodified (see brand/SOURCES.md).
 * Inlined as SVG markup rather than <img>: host pages' CSP can block data: images in
 * the injected UI. The Linear mark comes in two official colours; `tone` picks one,
 * and `auto` follows the surrounding theme (.pp-theme-dark → white).
 */
export function BrandMark({
  target,
  size = 14,
  tone = 'auto',
}: {
  target: Target;
  size?: number;
  tone?: 'auto' | 'on-light' | 'on-dark';
}) {
  const box = { width: size, height: size };
  if (target === 'claude') {
    return (
      <span
        aria-hidden="true"
        className="pp-brand-mark"
        style={box}
        dangerouslySetInnerHTML={{ __html: claudeSpark }}
      />
    );
  }
  const variants =
    tone === 'auto'
      ? [
          { markup: linearDark, className: 'pp-brand-on-light' },
          { markup: linearWhite, className: 'pp-brand-on-dark' },
        ]
      : [{ markup: tone === 'on-dark' ? linearWhite : linearDark, className: '' }];
  return (
    <>
      {variants.map((v) => (
        <span
          key={v.className || 'only'}
          aria-hidden="true"
          className={`pp-brand-mark ${v.className}`}
          style={box}
          dangerouslySetInnerHTML={{ __html: v.markup }}
        />
      ))}
    </>
  );
}

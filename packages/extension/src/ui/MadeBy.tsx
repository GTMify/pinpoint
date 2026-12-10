/** "Built with ♥ by GTMify": a credit line for the options page and toolbar popup. */
export function MadeBy() {
  return (
    <p className="pp-muted m-0 text-center text-xs" data-testid="pp-made-by">
      Built with{' '}
      <span role="img" aria-label="love" style={{ color: '#E34657' }}>
        ♥
      </span>{' '}
      by{' '}
      <a
        href="https://gtmify.io"
        target="_blank"
        rel="noopener noreferrer"
        className="pp-link pp-focusable"
      >
        GTMify
      </a>
    </p>
  );
}

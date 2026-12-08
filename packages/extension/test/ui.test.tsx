import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { PopupContext } from '../src/lib/messages';
import { Panel } from '../src/ui/Panel';
import { SegmentedToggle } from '../src/ui/SegmentedToggle';
import type { ComposeState } from '../src/ui/store';
import { element, PNG } from './fixtures';

const context: PopupContext = {
  settings: { theme: 'system', linearDefaults: { labelIds: [] }, linearConfigured: true },
  linear: {
    fetchedAt: Date.now(),
    teams: [
      { id: 't1', name: 'Eng', key: 'ENG' },
      { id: 't2', name: 'Design', key: 'DES' },
    ],
    labels: [
      { id: 'l1', name: 'Bug', color: '#f00', teamId: null },
      { id: 'l2', name: 'Design-only', color: '#0f0', teamId: 't2' },
    ],
    projects: [],
  },
  sessions: [],
  routedPort: 4877,
};

function compose(target: 'linear' | 'claude', ctx: PopupContext | null = context): ComposeState {
  const el = document.createElement('a');
  document.body.append(el);
  return {
    key: 1,
    element: el,
    captured: element({ screenshot: PNG }),
    shortLabel: 'a#cta',
    target,
    context: ctx,
    refocus: 0,
  };
}

const rect = { x: 10, y: 10, width: 100, height: 30 };

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('SegmentedToggle', () => {
  it('is a radiogroup with arrow-key selection', () => {
    const onChange = vi.fn();
    render(<SegmentedToggle value="linear" onChange={onChange} />);
    const group = screen.getByRole('radiogroup');
    const radios = screen.getAllByRole('radio');
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[1]?.tabIndex).toBe(-1);
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('claude');
  });
});

describe('Panel', () => {
  it('is a labelled modal dialog with an autofocused note', () => {
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('pp-note'));
  });

  it('Esc cancels', () => {
    const onCancel = vi.fn();
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={onCancel}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    fireEvent.keyDown(screen.getByTestId('pp-note'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('Cmd/Ctrl+Enter sends a Claude request', async () => {
    const onSending = vi.fn();
    const onResult = vi.fn();
    fakeBrowser.runtime.onMessage.addListener(() =>
      Promise.resolve({ ok: false, code: 'unreachable', error: 'down' }),
    );
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={onSending}
        onResult={onResult}
      />,
    );
    fireEvent.change(screen.getByTestId('pp-note'), { target: { value: 'Bigger button' } });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('pp-note'), { key: 'Enter', ctrlKey: true });
    });
    expect(onSending).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'claude', note: 'Bigger button' }),
    );
    expect(onResult).toHaveBeenCalled();
  });

  it('does not send an empty note', () => {
    const onSending = vi.fn();
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={onSending}
        onResult={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLButtonElement>('pp-send').disabled).toBe(true);
    fireEvent.keyDown(screen.getByTestId('pp-note'), { key: 'Enter', metaKey: true });
    expect(onSending).not.toHaveBeenCalled();
  });

  it('Linear mode prefills the title from the first line and filters labels by team', () => {
    render(
      <Panel
        compose={compose('linear')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId('pp-note'), {
      target: { value: 'Fix the pricing CTA\nIt is too small' },
    });
    expect(screen.getByTestId<HTMLInputElement>('pp-title').value).toBe('Fix the pricing CTA');
    expect(screen.getByTestId<HTMLSelectElement>('pp-team').value).toBe('t1');
    fireEvent.click(screen.getByRole('button', { name: /labels/i }));
    expect(screen.queryByText('Design-only')).toBeNull();
    expect(screen.getByText('Bug')).toBeTruthy();
  });

  it('switching target updates the button and shows Linear fields', () => {
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('pp-linear-fields')).toBeNull();
    fireEvent.click(screen.getByTestId('pp-toggle-linear'));
    expect(screen.getByTestId('pp-linear-fields')).toBeTruthy();
    expect(screen.getByTestId('pp-send').textContent).toContain('Send to Linear');
  });

  it('shows the session picker only with more than one session', () => {
    const s = (port: number) => ({
      port,
      pid: port,
      projectName: `site-${port}`,
      projectPath: '/',
      startedAt: new Date().toISOString(),
    });
    const { unmount } = render(
      <Panel
        compose={compose('claude', { ...context, sessions: [s(4877)] })}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('pp-session')).toBeNull();
    unmount();
    render(
      <Panel
        compose={compose('claude', { ...context, sessions: [s(4877), s(4878)] })}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pp-session')).toBeTruthy();
  });

  it('expands element details from the chip', () => {
    render(
      <Panel
        compose={compose('claude')}
        rect={rect}
        onCancel={vi.fn()}
        onSending={vi.fn()}
        onResult={vi.fn()}
      />,
    );
    const chip = screen.getByTestId('pp-element-chip');
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('pp-element-details').textContent).toContain('#cta');
  });
});

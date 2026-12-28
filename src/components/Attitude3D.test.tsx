import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Attitude3D from './Attitude3D';

describe('Attitude3D enlarged view', () => {
  it('opens as a modal dialog, keeps focus inside and closes on Esc', async () => {
    // jsdom has no WebGL: the component shows its fallback message, which is enough for the dialog.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Before</button>
        <Attitude3D valid noseSign={1} />
        <button type="button">After</button>
      </>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enlarge 3D view' }));
    const dialog = screen.getByRole('dialog', { name: 'Rocket attitude, enlarged' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const shrink = screen.getByRole('button', { name: 'Shrink 3D view' });
    expect(shrink).toHaveFocus();

    await user.tab();
    expect(shrink).toHaveFocus();
    await user.tab({ shift: true });
    expect(shrink).toHaveFocus();

    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    await user.keyboard('{Escape}');
    window.removeEventListener('keydown', outside);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(outside).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Enlarge 3D view' })).toHaveFocus();
    quiet.mockRestore();
  });
});

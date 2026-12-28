import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import WelcomeMessage from './WelcomeMessage';
import { welcomeMessages } from './welcomeMessages';

describe('WelcomeMessage', () => {
  it('keeps the same greeting after navigating away from Overview', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <WelcomeMessage />
        <Link to="/settings">Settings</Link>
        <Link to="/">Overview</Link>
      </MemoryRouter>,
    );
    const greeting = screen.getByRole('paragraph');
    const message = greeting.getAttribute('aria-label');
    expect(welcomeMessages).toContain(message);
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(screen.getByRole('paragraph')).toHaveAttribute('aria-label', message);
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    expect(screen.getByRole('paragraph')).toHaveAttribute('aria-label', message);
  });
});

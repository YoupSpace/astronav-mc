import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import Sidebar from './Sidebar';

describe('Sidebar', () => {
  it('opens the about dialog with credits and project links', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.getByRole('heading', { name: 'AstroNav Mission Control' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Wiki/ })).toHaveAttribute(
      'href',
      'https://wiki.youpspace.com/software/astronav-mc/',
    );
    expect(screen.getByText('Built with')).toBeInTheDocument();
    expect(screen.getByText('Third-party licenses')).toBeInTheDocument();
    expect(screen.getByText('© 2026 YoupSpace · GPL-3.0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Third-party licenses' }));
    expect(screen.getByRole('heading', { name: 'Third-party licenses' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Loading licenses…')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: 'AstroNav Mission Control' })).not.toBeInTheDocument();
  });
});

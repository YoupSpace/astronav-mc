import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import UpdateBanner from './UpdateBanner';
import UpdatePreferences from './UpdatePreferences';
import { useUpdateStore } from './store';

vi.mock('../api', () => ({
  api: { checkForUpdate: vi.fn(), installUpdate: vi.fn() },
  message: (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)),
  errorCode: (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String(e.code) : undefined),
}));
vi.mock('../diagnostics', () => ({ reportFrontend: vi.fn() }));

const initial = useUpdateStore.getState();

describe('UpdateBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useUpdateStore.setState(initial, true);
  });
  afterEach(() => vi.useRealTimers());

  it('checks automatically after startup delay', async () => {
    vi.useFakeTimers();
    vi.mocked(api.checkForUpdate).mockResolvedValue(null);
    render(<UpdateBanner />);
    expect(api.checkForUpdate).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(api.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not check when automatic checks are off', async () => {
    vi.useFakeTimers();
    localStorage.setItem('astronav.updates.autoCheck', 'false');
    render(<UpdateBanner />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(api.checkForUpdate).not.toHaveBeenCalled();
  });

  it('renders nothing when idle', () => {
    const { container } = render(<UpdateBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers install for an available update', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    vi.mocked(api.installUpdate).mockResolvedValue();
    const u = userEvent.setup();
    render(<UpdateBanner />);
    expect(screen.getByText(/Version 0\.2\.0 is available/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Install' }));
    expect(api.installUpdate).toHaveBeenCalled();
  });

  it('shows download percentage', () => {
    useUpdateStore.setState({
      status: 'downloading',
      update: { version: '0.2.0' },
      progress: { downloaded: 25, total: 100 },
    });
    render(<UpdateBanner />);
    expect(screen.getByText(/Downloading 0\.2\.0 \(25%\)/)).toBeInTheDocument();
  });

  it('explains a blocked install and allows retry', () => {
    useUpdateStore.setState({
      status: 'blocked',
      update: { version: '0.2.0' },
      error: 'Finish the running video export or settings save before installing the update',
    });
    render(<UpdateBanner />);
    expect(screen.getByText(/Finish the running video export/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('hides after dismiss', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    const u = userEvent.setup();
    render(<UpdateBanner />);
    await u.click(screen.getByRole('button', { name: 'Dismiss update notice' }));
    expect(screen.queryByText(/is available/)).not.toBeInTheDocument();
  });
});

describe('UpdatePreferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useUpdateStore.setState(initial, true);
  });

  it('toggles automatic checks', async () => {
    const u = userEvent.setup();
    render(<UpdatePreferences />);
    const toggle = screen.getByRole('checkbox', { name: /Automatically check for updates/ });
    expect(toggle).toBeChecked();
    await u.click(toggle);
    expect(localStorage.getItem('astronav.updates.autoCheck')).toBe('false');
  });

  it('runs a manual check and reports up to date', async () => {
    vi.mocked(api.checkForUpdate).mockResolvedValue(null);
    const u = userEvent.setup();
    render(<UpdatePreferences />);
    await u.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('You have the latest version.')).toBeInTheDocument();
  });
});

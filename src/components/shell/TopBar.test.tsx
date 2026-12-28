import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TopBar from './TopBar';
import { api } from '../../api';
import { useUnappliedSettings } from '../../devices/unappliedSettings';
import { useUnsavedSettings } from '../../devices/unsavedSettings';

vi.mock('../../api', () => ({
  api: { ejectDevice: vi.fn() },
  message: (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)),
}));

const device = {
  connectionId: 'nano-1',
  model: 'AstroNav Nano',
  mountLabel: 'D:',
  profile: { serialNumber: 'AN-1' },
  debug: { checks: [] },
  health: 'healthy' as const,
};
const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
const wrap = (node: ReactNode) => <QueryClientProvider client={client}>{node}</QueryClientProvider>;

describe('TopBar eject', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUnsavedSettings.setState({ dirty: false });
    useUnappliedSettings.setState({ connectionId: undefined });
  });

  it('ejects the connected device and says it is safe to unplug once it is gone', async () => {
    vi.mocked(api.ejectDevice).mockResolvedValue(undefined);
    const user = userEvent.setup();
    const { rerender } = render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    await user.click(screen.getByRole('button', { name: /Eject/ }));
    expect(api.ejectDevice).toHaveBeenCalledWith('nano-1');
    rerender(wrap(<TopBar device={undefined} scanning={false} multiple={false} />));
    expect(await screen.findByText('Safe to unplug')).toBeInTheDocument();
    rerender(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    expect(screen.queryByText('Safe to unplug')).not.toBeInTheDocument();
  });

  it('names the device once, with its serial number', () => {
    render(wrap(<TopBar device={{ ...device, mountLabel: device.model }} scanning={false} multiple={false} />));
    expect(screen.getAllByText(/AstroNav Nano/)).toHaveLength(1);
    expect(screen.getByText('AN-1')).toBeInTheDocument();
  });

  it('shows why an eject was refused and keeps the device connected', async () => {
    vi.mocked(api.ejectDevice).mockRejectedValue({
      code: 'DRIVE_IN_USE',
      message: 'D: is still in use by another program.',
    });
    const user = userEvent.setup();
    render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    await user.click(screen.getByRole('button', { name: /Eject/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('D: is still in use');
    expect(screen.getByText('Connected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks before ejecting with unsaved settings changes', async () => {
    vi.mocked(api.ejectDevice).mockResolvedValue(undefined);
    useUnsavedSettings.setState({ dirty: true });
    const user = userEvent.setup();
    render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    await user.click(screen.getByRole('button', { name: /Eject/ }));
    expect(screen.getByRole('heading', { name: 'Eject with unsaved settings?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(api.ejectDevice).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Eject with unsaved settings?' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Eject/ }));
    await user.click(screen.getByRole('button', { name: 'Eject anyway' }));
    expect(api.ejectDevice).toHaveBeenCalledWith('nano-1');
  });

  it('shows Select device instead of the eject notice when several devices reconnect', async () => {
    vi.mocked(api.ejectDevice).mockResolvedValue(undefined);
    const user = userEvent.setup();
    const { rerender } = render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    await user.click(screen.getByRole('button', { name: /Eject/ }));
    rerender(wrap(<TopBar device={undefined} scanning={false} multiple={false} />));
    expect(await screen.findByText('Safe to unplug')).toBeInTheDocument();
    rerender(wrap(<TopBar device={undefined} scanning={false} multiple />));
    expect(screen.getByText('Select device')).toBeInTheDocument();
    rerender(wrap(<TopBar device={undefined} scanning={false} multiple={false} />));
    expect(screen.getByText('No device')).toBeInTheDocument();
  });

  it('offers no eject without a device', () => {
    render(wrap(<TopBar device={undefined} scanning={false} multiple={false} />));
    expect(screen.queryByRole('button', { name: /Eject/ })).not.toBeInTheDocument();
  });

  it('asks for an eject after a save, keeps asking when it fails and stops when it worked', async () => {
    vi.mocked(api.ejectDevice).mockRejectedValueOnce({ message: 'D: is in use.' }).mockResolvedValue(undefined);
    useUnappliedSettings.setState({ connectionId: 'nano-1' });
    const user = userEvent.setup();
    render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    expect(screen.getByText('Settings not applied yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Eject to apply' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Eject to apply' }));
    expect(await screen.findByRole('button', { name: 'Eject' })).toBeInTheDocument();
    expect(useUnappliedSettings.getState().connectionId).toBeUndefined();
  });

  it('does not ask for an eject on another device', () => {
    useUnappliedSettings.setState({ connectionId: 'nano-2' });
    render(wrap(<TopBar device={device} scanning={false} multiple={false} />));
    expect(screen.getByRole('button', { name: 'Eject' })).toBeInTheDocument();
  });

  it('names a health problem', () => {
    render(wrap(<TopBar device={{ ...device, health: 'warning' }} scanning={false} multiple={false} />));
    expect(screen.getByText('Warning')).toBeInTheDocument();
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();
  });
});

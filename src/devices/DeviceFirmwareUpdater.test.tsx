import { act, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { DeviceInfo } from '../types';
import Updater, { newer } from './DeviceFirmwareUpdater';

vi.mock('../api', () => ({
  api: { checkDeviceFirmware: vi.fn(), updateDeviceFirmware: vi.fn(), recoverDeviceFirmware: vi.fn() },
  message: (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)),
  errorCode: (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String(e.code) : undefined),
}));

const nano = (version: string | null, vin = 5) =>
  ({
    connectionId: 'nano-1',
    model: 'AstroNav Nano',
    mountLabel: 'E:',
    profile: { serialNumber: 'NANO-1', version, currentFirmwareVersion: null },
    debug: { checks: [], vinVoltage: vin },
    health: 'healthy',
  }) as unknown as DeviceInfo;

const rescan = vi.fn<() => Promise<DeviceInfo[] | undefined>>();
const DeviceFirmwareUpdater = (props: Omit<ComponentProps<typeof Updater>, 'rescan'>) => (
  <Updater rescan={rescan} {...props} />
);

describe('newer', () => {
  it('compares semantic versions', () => {
    expect(newer('1.2.0', 'v1.1.9')).toBe(true);
    expect(newer('1.2.0', '1.2.0')).toBe(false);
    expect(newer('1.2.0', '2.0.0')).toBe(false);
  });
  it('never offers an update over an unknown or development build', () => {
    expect(newer('1.2.0', null)).toBe(false);
    expect(newer('1.2.0', 'dev-build')).toBe(false);
  });
});

describe('DeviceFirmwareUpdater', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rescan.mockResolvedValue([]);
  });

  it('keeps the release check when the device poll returns a new object', async () => {
    let resolve!: (value: string | null) => void;
    vi.mocked(api.checkDeviceFirmware).mockReturnValue(
      new Promise(r => {
        resolve = r;
      }),
    );
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    rerender(<DeviceFirmwareUpdater device={nano('1.0.0', 4.9)} />);
    resolve('1.1.0');
    expect(await screen.findByText(/firmware 1.1.0 is available/)).toBeInTheDocument();
    expect(api.checkDeviceFirmware).toHaveBeenCalledTimes(1);
  });

  it('installs the confirmed version for the connected Nano', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockResolvedValue();
    render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    expect(api.updateDeviceFirmware).toHaveBeenCalledWith('nano-1', '1.1.0');
    await waitFor(() => expect(screen.queryByText(/is available/)).not.toBeInTheDocument());
  });

  it('does not offer a retry for a rejected release', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({
      code: 'DEVICE_UPDATE_REJECTED',
      message: 'checksum did not match',
      retryable: false,
    });
    render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    expect(await screen.findByText('checksum did not match')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('never offers a bootloader drive when the update did not reach the bootloader', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({ message: 'No flight computer was found' });
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    const update = await screen.findByRole('button', { name: 'Update device' });
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    await userEvent.click(update);
    expect(await screen.findByText('No flight computer was found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Install to bootloader drive' })).not.toBeInTheDocument();
    expect(api.recoverDeviceFirmware).not.toHaveBeenCalled();
  });

  it('finishes on the bootloader drive when the Nano is left in BOOTSEL mode', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({
      code: 'DEVICE_IN_BOOTLOADER',
      message: 'the RP2350 bootloader volume did not appear',
      retryable: true,
    });
    vi.mocked(api.recoverDeviceFirmware).mockResolvedValue();
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Install to bootloader drive' }));
    expect(api.recoverDeviceFirmware).toHaveBeenCalledWith('nano-1', '1.1.0');
  });

  it('keeps the recovery of a running update when another Nano is connected, and offers that one later', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    let fail!: (reason: unknown) => void;
    vi.mocked(api.updateDeviceFirmware).mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    rerender(<DeviceFirmwareUpdater device={{ ...nano('1.0.0'), connectionId: 'nano-2' }} />);
    expect(api.checkDeviceFirmware).toHaveBeenCalledTimes(1);
    await act(async () => fail({ code: 'DEVICE_IN_BOOTLOADER', message: 'no volume', retryable: true }));
    expect(screen.getByRole('button', { name: 'Install to bootloader drive' })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    expect(api.updateDeviceFirmware).toHaveBeenLastCalledWith('nano-2', '1.1.0');
  });

  it('still offers the bootloader drive when the Nano reconnected before it was reset', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    let fail!: (reason: unknown) => void;
    vi.mocked(api.updateDeviceFirmware).mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    rerender(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    await act(async () => fail({ code: 'DEVICE_IN_BOOTLOADER', message: 'write failed', retryable: true }));
    expect(screen.getByRole('button', { name: 'Install to bootloader drive' })).toBeInTheDocument();
  });

  it('stops offering the bootloader drive when the Nano is back next to another one', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({
      code: 'DEVICE_IN_BOOTLOADER',
      message: 'write failed',
      retryable: true,
    });
    const other = { ...nano('1.0.0'), connectionId: 'nano-2' };
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    rerender(<DeviceFirmwareUpdater device={other} mounted={[other]} />);
    expect(await screen.findByRole('button', { name: 'Install to bootloader drive' })).toBeInTheDocument();
    rerender(<DeviceFirmwareUpdater device={undefined} mounted={[other, nano('1.0.0')]} />);
    expect(screen.queryByRole('button', { name: 'Install to bootloader drive' })).not.toBeInTheDocument();
  });

  it.each([
    ['is back', [nano('1.0.0')]],
    ['cannot be looked up', undefined],
  ])('never offers the bootloader drive when the Nano %s at the time of the error', async (_, found) => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({
      code: 'DEVICE_IN_BOOTLOADER',
      message: 'write failed',
      retryable: true,
    });
    rescan.mockResolvedValue(found);
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    expect(await screen.findByText('write failed')).toBeInTheDocument();
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    expect(screen.queryByRole('button', { name: 'Install to bootloader drive' })).not.toBeInTheDocument();
  });

  it('stops offering the bootloader drive once the Nano is back', async () => {
    vi.mocked(api.checkDeviceFirmware).mockResolvedValue('1.1.0');
    vi.mocked(api.updateDeviceFirmware).mockRejectedValue({
      code: 'DEVICE_IN_BOOTLOADER',
      message: 'the RP2350 bootloader volume did not appear',
      retryable: true,
    });
    const { rerender } = render(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update device' }));
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    expect(await screen.findByRole('button', { name: 'Install to bootloader drive' })).toBeInTheDocument();
    rerender(<DeviceFirmwareUpdater device={nano('1.0.0')} />);
    rerender(<DeviceFirmwareUpdater device={undefined} />);
    expect(screen.queryByRole('button', { name: 'Install to bootloader drive' })).not.toBeInTheDocument();
  });
});

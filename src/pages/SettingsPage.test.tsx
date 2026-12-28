import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from './SettingsPage';
import { useUnappliedSettings } from '../devices/unappliedSettings';
import { useUnsavedSettings } from '../devices/unsavedSettings';
import { api } from '../api';
import { useUnitStore } from '../units/units';
vi.mock('../api', () => ({
  api: { device: vi.fn(), settings: vi.fn(), saveSettings: vi.fn() },
  message: (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)),
  errorCode: (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String(e.code) : undefined),
}));
const doc = {
  settings: {
    estimatedHeightM: 800,
    heightMarginM: 100,
    estimatedSpeedMps: 180,
    speedMarginMps: 25,
    launchThresholdG: 2,
    firePyroApogee: true,
    minPyroFireHeightM: 5,
    ledBrightnessPct: 16,
    ledMode: 'BOTH',
    apogeePyroDelayS: 0,
    rocketName: '',
  },
  profile: {
    version: 'V1.0.0',
    currentFirmwareVersion: 'V2.3.4',
    serialNumber: 'AN-90GJX95L',
    flashStamp: '05-08-2026 00:20:55',
    lastFlashStamp: '04-09-2026 20:42:26',
  },
  debug: { checks: [] },
  revision: 'abc',
};
const device = {
  connectionId: '1',
  model: 'AstroNav Nano',
  mountLabel: 'E:',
  profile: { serialNumber: 'NANO-1' },
  debug: { checks: [] },
  health: 'healthy' as const,
};
const renderPage = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>,
  );
describe('Settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  it('tracks changes and validates range', async () => {
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '9');
    expect(screen.getAllByText('1 unsaved change').length).toBeGreaterThan(0);
    expect(screen.getByText(/finite value from 1.15 to 4/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeDisabled();
  });
  it('accepts comma decimals and saves normalized values', async () => {
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '2,5');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ launchThresholdG: 2.5 }));
    await waitFor(() => expect(useUnappliedSettings.getState().connectionId).toBeTruthy());
  });
  it('drops unsaved edits when another flight computer replaces this one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const u = userEvent.setup();
    renderPage(client);
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    vi.mocked(api.device).mockResolvedValue({ ...device, connectionId: '2' });
    vi.mocked(api.settings).mockResolvedValue({
      ...doc,
      revision: 'def',
      profile: { ...doc.profile, serialNumber: 'AN-OTHER' },
      settings: { ...doc.settings, launchThresholdG: 1.5 },
    });
    await act(() => client.invalidateQueries({ queryKey: ['device'] }));
    await act(() => client.resetQueries({ queryKey: ['settings'] }));
    await waitFor(() => expect(screen.getByLabelText('Launch threshold')).toHaveValue('1.5'));
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
  });
  it('saves an edit with the revision it was made on, and reloads the device values on request', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(api.saveSettings).mockRejectedValue({ code: 'SETTINGS_CONFLICT', message: 'Settings changed' });
    const u = userEvent.setup();
    renderPage(client);
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    vi.mocked(api.settings).mockResolvedValue({
      ...doc,
      revision: 'def',
      settings: { ...doc.settings, ledBrightnessPct: 75 },
    });
    await act(() => client.invalidateQueries({ queryKey: ['settings'] }));
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ launchThresholdG: 3 }));
    await u.click(await screen.findByRole('button', { name: 'Reload device values' }));
    await waitFor(() => expect(screen.getByLabelText('Launch threshold')).toHaveValue('2'));
    expect(screen.getByLabelText('Status LED brightness')).toHaveValue('75');
    expect(screen.queryByText('Settings changed')).not.toBeInTheDocument();
  });
  it('does not bring an edit back when the same flight computer reconnects', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const u = userEvent.setup();
    renderPage(client);
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    vi.mocked(api.settings).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'gone' });
    await act(() => client.resetQueries({ queryKey: ['settings'] }));
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    vi.mocked(api.settings).mockResolvedValue(doc);
    await act(() => client.resetQueries({ queryKey: ['settings'] }));
    expect(await screen.findByLabelText('Launch threshold')).toHaveValue('2');
  });
  it('drops an edit when the reconnected flight computer answers at once', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const u = userEvent.setup();
    renderPage(client);
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    vi.mocked(api.device).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'gone' });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['device'] });
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue({ ...doc });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['device'] });
      await client.resetQueries({ queryKey: ['settings'] });
    });
    await waitFor(() => expect(screen.getByLabelText('Launch threshold')).toHaveValue('2'));
  });
  it('drops an edit when a settings read finds no device before the device poll does', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const u = userEvent.setup();
    renderPage(client);
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    vi.mocked(api.settings).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'gone' });
    await act(() => client.invalidateQueries({ queryKey: ['settings'] }));
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    await waitFor(() => expect(useUnsavedSettings.getState().dirty).toBe(false));
    vi.mocked(api.settings).mockResolvedValue(doc);
    await act(() => client.invalidateQueries({ queryKey: ['settings'] }));
    expect(await screen.findByLabelText('Launch threshold')).toHaveValue('2');
  });
  it('blocks editing while the device values are reloaded', async () => {
    vi.mocked(api.saveSettings).mockRejectedValue({ code: 'SETTINGS_CONFLICT', message: 'Settings changed' });
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '3');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    let finish!: (value: typeof doc) => void;
    vi.mocked(api.settings).mockReturnValue(new Promise(resolve => (finish = resolve)));
    const reload = await screen.findByRole('button', { name: 'Reload device values' });
    await u.click(reload);
    expect(field.closest('form')).toHaveAttribute('inert');
    expect(reload).toBeDisabled();
    await act(async () => finish({ ...doc, revision: 'def' }));
    await waitFor(() => expect(field.closest('form')).not.toHaveAttribute('inert'));
    expect(field).toHaveValue('2');
  });
  it('uses the current firmware version and last flash timestamp for active device metadata', async () => {
    renderPage();
    expect(await screen.findByText('V2.3.4')).toBeInTheDocument();
    expect(screen.getByText('Current firmware version')).toBeInTheDocument();
    expect(screen.getByText('Last flash stamp')).toBeInTheDocument();
  });
  it('uses device diagnostics when the settings response has unknown values', async () => {
    vi.mocked(api.device).mockResolvedValue({
      ...device,
      debug: {
        runtimeMode: 'usb-storage',
        state: 'storage',
        powerMode: 'USB',
        vinVoltage: 5.04,
        healthBits: 0,
        healthy: true,
        warning: false,
        critical: false,
        checks: [{ name: 'CORE_TICK_OK', value: true }],
      },
    });
    vi.mocked(api.settings).mockResolvedValue({ ...doc, debug: { checks: [{ name: 'CORE_TICK_OK', value: null }] } });
    renderPage();
    expect(await screen.findByText('usb-storage')).toBeInTheDocument();
    expect(screen.getByText('Pass')).toBeInTheDocument();
  });
  it('offers device reload after a revision conflict', async () => {
    vi.mocked(api.saveSettings).mockRejectedValue({
      code: 'SETTINGS_CONFLICT',
      message: 'Settings changed on the device',
    });
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    await u.clear(field);
    await u.type(field, '2.5');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    await u.click(await screen.findByRole('button', { name: 'Reload device values' }));
    expect(api.settings).toHaveBeenCalledTimes(2);
  });
  it('keeps update preferences reachable when no device is connected', async () => {
    vi.mocked(api.device).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No flight computer was found' });
    vi.mocked(api.settings).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No flight computer was found' });
    const u = userEvent.setup();
    renderPage();
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    await u.click(screen.getByRole('tab', { name: /Application/ }));
    expect(screen.getByRole('checkbox', { name: /Automatically check for updates/ })).toBeInTheDocument();
  });
  it('does not mark an unconfigured pyro setting as dirty on load', async () => {
    vi.mocked(api.settings).mockResolvedValue({ ...doc, settings: { ...doc.settings, firePyroApogee: null } });
    renderPage();
    await screen.findByLabelText('Launch threshold');
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save changes/ })).not.toBeInTheDocument();
  });
});

describe('Settings accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  it('explains the selected setting and only references rendered ids', async () => {
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    expect(screen.getByText('Select a setting to see what it does.')).toBeInTheDocument();
    const referenced = () => (field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    expect(referenced()).toEqual([]);
    await u.click(field);
    expect(screen.getByRole('heading', { name: 'Launch threshold' })).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription(/used to detect launch\. Allowed: 1\.15 to 4\.00 g\./);
    await u.clear(field);
    expect(referenced()).toEqual(['setting-help', 'launchThresholdG-error']);
    referenced().forEach(id => expect(document.getElementById(id)).not.toBeNull());
    await u.tab();
    expect(screen.queryByRole('heading', { name: 'Launch threshold' })).not.toBeInTheDocument();
  });
  it('explains a disabled setting after a click on its row', async () => {
    vi.mocked(api.settings).mockResolvedValue({ ...doc, settings: { ...doc.settings, firePyroApogee: false } });
    const u = userEvent.setup();
    renderPage();
    await u.click(
      await screen.findByText('Not used while Fire apogee pyro is disabled.', {
        selector: '#minPyroFireHeightM-inactive',
      }),
    );
    expect(screen.getByRole('heading', { name: 'Minimum pyro height' })).toBeInTheDocument();
  });
  it('draws the values that are being typed, and the stored one while a value is not valid', async () => {
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Estimated altitude');
    await u.clear(field);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Apogee at about 800 m/);
    await u.type(field, '500');
    expect(screen.getByRole('img')).toHaveAccessibleName(/Apogee at about 500 m, expected range 400 to 600 m/);
  });
  it('shows an unset apogee pyro as not configured and lets the user choose a value', async () => {
    vi.mocked(api.settings).mockResolvedValue({ ...doc, settings: { ...doc.settings, firePyroApogee: null } });
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    const u = userEvent.setup();
    renderPage();
    const pyro = await screen.findByLabelText('Fire apogee pyro');
    expect(pyro).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Not configured' })).toBeInTheDocument();
    expect(screen.getByText(/Choose Enabled or Disabled before saving/)).toBeInTheDocument();
    await u.selectOptions(pyro, 'false');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ firePyroApogee: false }));
  });
});

describe('Minimum pyro height', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  it('validates the range and saves a higher value', async () => {
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Minimum pyro height');
    expect(field).toHaveValue('5');
    await u.clear(field);
    await u.type(field, '10001');
    expect(screen.getByText(/finite value from 5 to 10000/)).toBeInTheDocument();
    await u.clear(field);
    await u.type(field, '12');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ minPyroFireHeightM: 12 }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
  it('sets a value below 5 m back to 5 m and explains why', async () => {
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Minimum pyro height');
    await u.clear(field);
    await u.type(field, '2');
    await u.tab();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Minimum pyro height is 5 m');
    expect(dialog).toHaveTextContent('2 m');
    expect(field).toHaveValue('5');
    await u.click(screen.getByRole('button', { name: /OK, keep 5 m/ }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.saveSettings).not.toHaveBeenCalled();
  });
  it('hides the setting when the firmware does not write it', async () => {
    vi.mocked(api.settings).mockResolvedValue({
      ...doc,
      settings: { ...doc.settings, minPyroFireHeightM: null },
      missingSettings: ['minPyroFireHeightM'],
    });
    renderPage();
    await screen.findByLabelText('Launch threshold');
    expect(screen.queryByLabelText('Minimum pyro height')).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
  });
  it('shows the LED settings in the Board section and saves them', async () => {
    const u = userEvent.setup();
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    renderPage();
    const brightness = await screen.findByLabelText('Status LED brightness');
    expect(screen.getByRole('heading', { name: 'Board' })).toBeInTheDocument();
    expect(screen.getByLabelText('Status LEDs')).toHaveValue('BOTH');
    await u.clear(brightness);
    await u.type(brightness, '150');
    expect(screen.getByText(/finite value from 1 to 100/)).toBeInTheDocument();
    await u.clear(brightness);
    await u.type(brightness, '40');
    await u.selectOptions(screen.getByLabelText('Status LEDs'), 'OFF');
    expect(screen.getByText(/shows no status light/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({ ledBrightnessPct: 40, ledMode: 'OFF' }),
    );
  });
  it('offers only On and Off on a board with one status LED', async () => {
    const u = userEvent.setup();
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    vi.mocked(api.settings).mockResolvedValue({
      ...doc,
      settings: { ...doc.settings, ledMode: 'LED2' },
      statusLedCount: 1,
    });
    renderPage();
    const mode = await screen.findByLabelText('Status LED');
    expect(screen.getAllByRole('option', { name: /LED|On|Off/ }).map(option => option.textContent)).toEqual([
      'On',
      'Off',
    ]);
    expect(mode).toHaveValue('LED2');
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
    await u.selectOptions(mode, 'OFF');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ ledMode: 'OFF' }));
  });
  it('hides the Board section when the firmware has none of its settings', async () => {
    vi.mocked(api.settings).mockResolvedValue({
      ...doc,
      settings: { ...doc.settings, ledBrightnessPct: null, ledMode: null, rocketName: null, apogeePyroDelayS: null },
      missingSettings: ['ledBrightnessPct', 'ledMode', 'rocketName', 'apogeePyroDelayS'],
    });
    renderPage();
    await screen.findByLabelText('Launch threshold');
    expect(screen.queryByRole('heading', { name: 'Board' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Pyro delay after apogee')).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
  });
  it('validates the pyro delay and warns that the rocket must still be high enough', async () => {
    const u = userEvent.setup();
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    renderPage();
    const delay = await screen.findByLabelText('Pyro delay after apogee');
    expect(screen.queryByText(/after apogee, and only if/)).not.toBeInTheDocument();
    await u.clear(delay);
    await u.type(delay, '12');
    expect(screen.getByText(/finite value from 0 to 10/)).toBeInTheDocument();
    await u.clear(delay);
    await u.type(delay, '1,5');
    expect(screen.getByText(/fires 1.5 s after apogee, and only if/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ apogeePyroDelayS: 1.5 }));
  });
  it('limits the rocket name to the characters and length the firmware keeps', async () => {
    const u = userEvent.setup();
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    renderPage();
    const name = await screen.findByLabelText('Rocket name');
    expect(name).toHaveAttribute('maxLength', '24');
    await u.type(name, 'Bad;name');
    expect(screen.getByText(/“;” is not allowed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeDisabled();
    await u.clear(name);
    await u.type(name, '  Falcon 9 (Block-5)  ');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(api.saveSettings).toHaveBeenCalledWith('abc', expect.objectContaining({ rocketName: 'Falcon 9 (Block-5)' }));
  });
});

describe('Settings help links', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  it('links the page and the settings to the wiki', async () => {
    renderPage();
    await screen.findByLabelText('Launch threshold');
    expect(screen.getByRole('link', { name: 'Help: Settings (opens the wiki)' })).toHaveAttribute(
      'href',
      'https://wiki.youpspace.com/software/device-settings/',
    );
    expect(screen.getByRole('link', { name: 'All settings explained' })).toHaveAttribute(
      'href',
      'https://wiki.youpspace.com/configuration/#available-settings',
    );
  });
  it('points a missing device to the detection guide', async () => {
    vi.mocked(api.settings).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No flight computer was found' });
    renderPage();
    expect(await screen.findByRole('link', { name: 'Flight computer not detected?' })).toHaveAttribute(
      'href',
      'https://wiki.youpspace.com/software/installation/#if-the-nano-is-not-detected',
    );
  });
});

describe('Settings unsaved state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  it('reports unsaved edits so eject can warn, and clears them on reset', async () => {
    const u = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText('Launch threshold');
    expect(useUnsavedSettings.getState().dirty).toBe(false);
    await u.clear(field);
    await u.type(field, '2.5');
    expect(useUnsavedSettings.getState().dirty).toBe(true);
    await u.click(screen.getByRole('button', { name: /Reset changes/ }));
    expect(useUnsavedSettings.getState().dirty).toBe(false);
  });
  it('renders no empty warning for a normal minimum pyro height', async () => {
    renderPage();
    await screen.findByLabelText('Minimum pyro height');
    expect(document.querySelector('.setting-field__warning')).toBeNull();
  });
});

describe('Flight estimator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
  });
  const estimate = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.click(screen.getByRole('button', { name: /Help me estimate/ }));
    await u.type(screen.getByLabelText('Liftoff weight'), '60');
    await u.type(screen.getByLabelText('Total impulse'), '10');
    await u.click(screen.getByRole('button', { name: 'Use these values' }));
  };
  it('fills the estimation fields without saving', async () => {
    const u = userEvent.setup();
    renderPage();
    await screen.findByLabelText('Estimated altitude');
    await estimate(u);
    expect(screen.getByLabelText('Estimated altitude')).not.toHaveValue('800');
    expect(screen.getAllByText('4 unsaved changes').length).toBeGreaterThan(0);
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Use these values' })).not.toBeInTheDocument();
  });
  it('keeps other unsaved edits', async () => {
    const u = userEvent.setup();
    renderPage();
    const threshold = await screen.findByLabelText('Launch threshold');
    await u.clear(threshold);
    await u.type(threshold, '2,5');
    await estimate(u);
    expect(screen.getByLabelText('Launch threshold')).toHaveValue('2,5');
  });
  it('opens the helper without submitting the form', async () => {
    const u = userEvent.setup();
    renderPage();
    await u.click(await screen.findByRole('button', { name: /Help me estimate/ }));
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Estimate flight values' })).toBeInTheDocument();
  });

  it('rejects estimates above the flight computer limits', async () => {
    const u = userEvent.setup();
    renderPage();
    const altitude = await screen.findByLabelText('Estimated altitude');
    await u.clear(altitude);
    await u.type(altitude, '200000');
    expect(screen.getByText(/finite value from 0 to 100000/)).toBeInTheDocument();
    const speed = screen.getByLabelText('Estimated speed');
    await u.clear(speed);
    await u.type(speed, '4000');
    expect(screen.getByText(/finite value from 0 to 3000/)).toBeInTheDocument();
  });
});

describe('Settings with the apogee pyro disabled', () => {
  const off = { ...doc, settings: { ...doc.settings, firePyroApogee: false } };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(off);
  });
  it('greys out the pyro height and delay until the pyro is enabled', async () => {
    const u = userEvent.setup();
    renderPage();
    const height = await screen.findByLabelText('Minimum pyro height');
    const delay = screen.getByLabelText('Pyro delay after apogee');
    expect(height).toBeDisabled();
    expect(delay).toBeDisabled();
    expect(screen.getAllByText('Not used while Fire apogee pyro is disabled.')).toHaveLength(2);
    expect(screen.getByLabelText('Launch threshold')).toBeEnabled();
    await u.selectOptions(screen.getByLabelText('Fire apogee pyro'), 'true');
    expect(height).toBeEnabled();
    expect(delay).toBeEnabled();
    expect(screen.queryByText('Not used while Fire apogee pyro is disabled.')).not.toBeInTheDocument();
  });
  it('keeps a field with an error editable', async () => {
    vi.mocked(api.settings).mockResolvedValue({ ...off, settings: { ...off.settings, apogeePyroDelayS: null } });
    renderPage();
    expect(await screen.findByLabelText('Pyro delay after apogee')).toBeEnabled();
    expect(screen.getByLabelText('Minimum pyro height')).toBeDisabled();
  });
});

describe('Settings in imperial units', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.settings).mockResolvedValue(doc);
    useUnitStore.setState({ system: 'imperial' });
  });
  afterEach(() => {
    useUnitStore.setState({ system: 'metric' });
  });
  it('shows heights in feet without marking the rounded values as changes', async () => {
    renderPage();
    expect(await screen.findByLabelText('Estimated altitude')).toHaveValue('2624.7');
    expect(screen.getByLabelText('Minimum pyro height')).toHaveValue('16.4');
    expect(screen.getByLabelText('Estimated speed')).toHaveValue('590.6');
    expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument();
  });
  it('saves typed feet as metres and keeps the 5 m floor', async () => {
    const u = userEvent.setup();
    vi.mocked(api.saveSettings).mockResolvedValue(doc);
    renderPage();
    const height = await screen.findByLabelText('Estimated altitude');
    await u.clear(height);
    await u.type(height, '1000');
    const pyro = screen.getByLabelText('Minimum pyro height');
    await u.clear(pyro);
    await u.type(pyro, '16.4');
    await u.click(screen.getByRole('button', { name: /Save changes/ }));
    const saved = vi.mocked(api.saveSettings).mock.calls[0]![1];
    expect(saved.estimatedHeightM).toBeCloseTo(304.8, 6);
    expect(saved.minPyroFireHeightM).toBe(5);
    expect(saved.estimatedSpeedMps).toBe(180);
  });
  it('sets a pyro height below the floor back to 16.4 ft and says 5 m', async () => {
    const u = userEvent.setup();
    renderPage();
    const pyro = await screen.findByLabelText('Minimum pyro height');
    await u.clear(pyro);
    await u.type(pyro, '10');
    await u.tab();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('5 m (16.4 ft)');
    expect(pyro).toHaveValue('16.4');
  });
});

describe('Without a flight computer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
  });
  it.each(['EJECT_IN_PROGRESS', 'DEVICE_NOT_FOUND'])('shows no error for %s', async code => {
    vi.mocked(api.settings).mockRejectedValue({ code, message: 'backend text' });
    renderPage();
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    expect(screen.queryByText('backend text')).not.toBeInTheDocument();
  });
  it('still shows other read errors', async () => {
    vi.mocked(api.settings).mockRejectedValue({ code: 'READ_FAILURE', message: 'backend text' });
    renderPage();
    expect(await screen.findByText('backend text')).toBeInTheDocument();
    expect(screen.getByText('The settings could not be read.')).toBeInTheDocument();
  });
});

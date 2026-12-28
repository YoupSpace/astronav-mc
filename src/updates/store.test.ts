import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { reportFrontend } from '../diagnostics';
import { getAutoCheck, setAutoCheck } from './preferences';
import { useUpdateStore } from './store';

vi.mock('../api', () => ({
  api: { checkForUpdate: vi.fn(), installUpdate: vi.fn() },
  message: (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)),
  errorCode: (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String(e.code) : undefined),
}));
vi.mock('../diagnostics', () => ({ reportFrontend: vi.fn() }));

const initial = useUpdateStore.getState();

describe('update preferences', () => {
  beforeEach(() => localStorage.clear());
  it('defaults to automatic checks', () => expect(getAutoCheck()).toBe(true));
  it('persists the choice', () => {
    setAutoCheck(false);
    expect(getAutoCheck()).toBe(false);
  });
  it('defaults to true when storage throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(getAutoCheck()).toBe(true);
    spy.mockRestore();
  });
  it('does not throw when saving fails', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => setAutoCheck(false)).not.toThrow();
    spy.mockRestore();
  });
});

describe('update store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUpdateStore.setState(initial, true);
  });

  it('marks an available update', async () => {
    vi.mocked(api.checkForUpdate).mockResolvedValue({ version: '0.2.0', notes: 'Fixes' });
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState()).toMatchObject({ status: 'available', update: { version: '0.2.0' } });
  });

  it('stays idle after an automatic check finds nothing', async () => {
    vi.mocked(api.checkForUpdate).mockResolvedValue(null);
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState().status).toBe('idle');
  });

  it('reports up to date after a manual check finds nothing', async () => {
    vi.mocked(api.checkForUpdate).mockResolvedValue(null);
    await useUpdateStore.getState().check(true);
    expect(useUpdateStore.getState().status).toBe('upToDate');
  });

  it('is silent when an automatic check fails offline', async () => {
    vi.mocked(api.checkForUpdate).mockRejectedValue({ code: 'UPDATE_FAILURE', message: 'offline' });
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState().status).toBe('idle');
    expect(useUpdateStore.getState().error).toBeUndefined();
    expect(reportFrontend).toHaveBeenCalledWith('warn', 'automatic update check failed', 'offline');
  });

  it('shows an error when a manual check fails', async () => {
    vi.mocked(api.checkForUpdate).mockRejectedValue({ code: 'UPDATE_FAILURE', message: 'offline' });
    await useUpdateStore.getState().check(true);
    expect(useUpdateStore.getState()).toMatchObject({ status: 'error', error: 'offline' });
  });

  it('keeps a known update when a later manual check fails', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    vi.mocked(api.checkForUpdate).mockRejectedValue({
      code: 'UPDATE_CHECK_FAILURE',
      message: 'Could not check for updates.',
    });
    await useUpdateStore.getState().check(true);
    expect(useUpdateStore.getState()).toMatchObject({ status: 'available', update: { version: '0.2.0' } });
  });

  it('tracks download progress during install', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    vi.mocked(api.installUpdate).mockImplementation(async onProgress => {
      onProgress({ downloaded: 5, total: 10 });
    });
    await useUpdateStore.getState().install();
    expect(useUpdateStore.getState().progress).toEqual({ downloaded: 5, total: 10 });
  });

  it('becomes blocked when a device write or export is running', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    vi.mocked(api.installUpdate).mockRejectedValue({
      code: 'UPDATE_BLOCKED',
      message: 'Finish the running video export or settings save before installing the update',
    });
    await useUpdateStore.getState().install();
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'blocked',
      error: expect.stringMatching(/Finish the running/),
    });
  });

  it('shows an error when download or verification fails', async () => {
    useUpdateStore.setState({ status: 'available', update: { version: '0.2.0' } });
    vi.mocked(api.installUpdate).mockRejectedValue({
      code: 'UPDATE_FAILURE',
      message: 'The update could not be downloaded or verified: bad signature',
    });
    await useUpdateStore.getState().install();
    expect(useUpdateStore.getState().status).toBe('error');
    expect(reportFrontend).toHaveBeenCalledWith(
      'error',
      'update install failed',
      expect.stringMatching(/bad signature/),
    );
  });

  it('dismisses the banner for this session', () => {
    useUpdateStore.getState().dismiss();
    expect(useUpdateStore.getState().dismissed).toBe(true);
  });
});

import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  DeviceFlight,
  DeviceInfo,
  ExportProgress,
  FlightData,
  LibraryFlight,
  OverlaySegment,
  OverlayVideoInfo,
  Settings,
  SettingsDocument,
  UpdateInfo,
  UpdateProgress,
} from '../types';

// Lets the backend drop a presence request that arrives after a later clear. Starts from the
// clock because the backend outlives a webview reload.
let presenceSeq = Date.now() * 1000;

export const api = {
  scan: () => invoke<DeviceInfo[]>('scan_devices'),
  select: (connectionId: string) => invoke<DeviceInfo>('select_device', { connectionId }),
  device: () => invoke<DeviceInfo>('get_device'),
  checkDeviceFirmware: () => invoke<string | null>('check_device_firmware'),
  updateDeviceFirmware: (connectionId: string, version: string) =>
    invoke<void>('update_device_firmware', { connectionId, version }),
  recoverDeviceFirmware: (connectionId: string, version: string) =>
    invoke<void>('recover_device_firmware', { connectionId, version }),
  ejectDevice: (connectionId: string) => invoke<void>('eject_device', { connectionId }),
  settings: () => invoke<SettingsDocument>('read_settings'),
  saveSettings: (revision: string, update: Settings) =>
    invoke<SettingsDocument>('write_settings', { revision, update }),
  deviceFlights: () => invoke<DeviceFlight[]>('list_device_flights'),
  importFlight: (flightId: string) => invoke<LibraryFlight>('import_device_flight', { flightId }),
  openDevice: (flightId: string, full = false) =>
    invoke<FlightData>('open_device_flight', { flightId, limit: full ? 0 : 10000 }),
  exportDevice: (flightId: string, destination: string) =>
    invoke<void>('export_device_flight', { flightId, destination }),
  deleteDevice: (flightId: string) => invoke<void>('delete_device_flight', { flightId }),
  library: () => invoke<LibraryFlight[]>('list_library_flights'),
  openLocal: (flightId: string, full = false) =>
    invoke<FlightData>('open_library_flight', { flightId, limit: full ? 0 : 10000 }),
  deleteLocal: (flightId: string) => invoke<void>('delete_library_flight', { flightId }),
  setExampleFlights: (shown: boolean) => invoke<void>('set_example_flights', { shown }),
  exportLocal: (flightId: string, destination: string) =>
    invoke<void>('export_library_flight', { flightId, destination }),
  beginOverlayExport: (input: string, output: string) =>
    invoke<OverlayVideoInfo>('begin_overlay_export', { input, output }),
  writeOverlayFrame: (index: number, png: Uint8Array) =>
    invoke<void>('write_overlay_frame', png, { headers: { 'x-frame-index': String(index) } }),
  abortOverlayExport: () => invoke<void>('abort_overlay_export'),
  finishOverlayExport: (segments: OverlaySegment[], progress: Channel<ExportProgress>) =>
    invoke<void>('finish_overlay_export', { segments, progress }),
  cancelOverlayExport: () => invoke<void>('cancel_overlay_export'),
  overlayExportActive: () => invoke<boolean>('overlay_export_active'),
  allowVideoFile: (path: string) => invoke<string>('allow_video_file', { path }),
  checkForUpdate: () => invoke<UpdateInfo | null>('check_for_update'),
  installUpdate: (onProgress: (progress: UpdateProgress) => void) => {
    const progress = new Channel<UpdateProgress>();
    progress.onmessage = onProgress;
    return invoke<void>('install_update', { progress });
  },
  discordSetPresence: (presence: { details: string; state?: string; startedAt?: number }) =>
    invoke<void>('discord_set_presence', { seq: ++presenceSeq, presence }),
  discordClearPresence: () => invoke<void>('discord_clear_presence', { seq: ++presenceSeq }),
};

export function message(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return 'The operation could not be completed.';
}

export function errorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : undefined;
}

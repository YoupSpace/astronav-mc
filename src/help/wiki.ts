import type { MouseEvent } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';

const WIKI = 'https://wiki.youpspace.com';

/** Wiki pages that explain each part of the application. */
export const wiki = {
  overview: `${WIKI}/software/astronav-mc/`,
  notDetected: `${WIKI}/software/installation/#if-the-nano-is-not-detected`,
  deviceSettings: `${WIKI}/software/device-settings/`,
  settingsConflicts: `${WIKI}/software/device-settings/#settings-conflicts`,
  flightEstimator: `${WIKI}/software/device-settings/#flight-estimator`,
  settingsNotApplied: `${WIKI}/troubleshooting/#settings-do-not-change`,
  nanoSettings: `${WIKI}/configuration/#available-settings`,
  flightLogs: `${WIKI}/software/flight-logs-readout/`,
  replay: `${WIKI}/software/mission-replay/`,
  firmwareUpdate: `${WIKI}/firmware-update/#method-1-update-with-astronav-mc`,
} as const;

// The webview cannot open new windows itself, so hand links to the system browser.
export function openExternal(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  const href = event.currentTarget.href;
  openUrl(href).catch(() => window.open(href, '_blank', 'noopener'));
}

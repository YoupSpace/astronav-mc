import { create } from 'zustand';
import { matchPath } from 'react-router-dom';
import { toDisplay, unitLabel, useUnitStore } from '../units/units';

const KEY = 'astronav.discord.enabled';

function readEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

interface PresencePreference {
  enabled: boolean;
  setEnabled: (value: boolean) => void;
}

/** Opt-in: presence stays off until the user enables it under Settings → Application. */
export const usePresencePreference = create<PresencePreference>(set => ({
  enabled: readEnabled(),
  setEnabled: enabled => {
    try {
      localStorage.setItem(KEY, String(enabled));
    } catch {
      // Preference is a convenience; ignore unavailable storage.
    }
    set({ enabled });
  },
}));

export interface Presence {
  details: string;
  state?: string;
}
export interface ReplayFlight {
  name?: string;
  maximumAltitudeM?: number;
}

export const replayRoute = '/replay/:source/:id';

const stripExtension = (name: string) => name.replace(/\.csv$/i, '');

/** Maps the current route to what Discord shows. Never includes device serials or file paths. */
export function describePresence(pathname: string, replay?: ReplayFlight): Presence {
  if (matchPath(replayRoute, pathname)) {
    const apogee = replay?.maximumAltitudeM;
    return {
      details: replay?.name ? `Replaying ${stripExtension(replay.name)}` : 'Replaying a flight',
      state:
        apogee == null
          ? undefined
          : `Apogee ${Math.round(toDisplay('length', apogee, useUnitStore.getState().system)).toLocaleString('en-US')} ${unitLabel('length', useUnitStore.getState().system)}`,
    };
  }
  if (matchPath('/flights', pathname)) return { details: 'Browsing flights' };
  if (matchPath('/overlay', pathname)) return { details: 'Building a video overlay' };
  if (matchPath('/settings', pathname)) return { details: 'Configuring settings' };
  return { details: 'At mission control' };
}

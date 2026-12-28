import { useEffect, useMemo, useRef } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useFlight, useFlightName } from '../api/queries';
import { describePresence, replayRoute, usePresencePreference } from './presence';

const sessionStartedAt = Date.now();
/** Discord rate-limits activity updates; settle route changes before sending. */
const DEBOUNCE_MS = 1_000;
/** Re-send periodically so presence appears when Discord starts after the app. */
const REFRESH_MS = 60_000;

export function useDiscordPresence() {
  const enabled = usePresencePreference(s => s.enabled);
  const { pathname } = useLocation();
  const replay = matchPath(replayRoute, pathname)?.params;
  const source = replay?.source;
  const id = replay?.id;
  // Same query key as the replay page, so this reuses its cached telemetry.
  const flight = useFlight(enabled ? source : undefined, enabled ? id : undefined);
  const flightName = useFlightName(source, id);
  const name = enabled ? flightName : undefined;
  const maximumAltitudeM = flight.data?.analysis.maximumAltitudeM;
  const presence = useMemo(
    () => describePresence(pathname, { name, maximumAltitudeM }),
    [pathname, name, maximumAltitudeM],
  );

  // Clear once when presence is turned off (or starts off), not on every navigation.
  const wasEnabled = useRef(true);
  useEffect(() => {
    if (!enabled && wasEnabled.current) void api.discordClearPresence().catch(() => undefined);
    wasEnabled.current = enabled;
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const send = () => void api.discordSetPresence({ ...presence, startedAt: sessionStartedAt }).catch(() => undefined);
    const debounce = setTimeout(send, DEBOUNCE_MS);
    const refresh = setInterval(send, REFRESH_MS);
    return () => {
      clearTimeout(debounce);
      clearInterval(refresh);
    };
  }, [enabled, presence]);
}

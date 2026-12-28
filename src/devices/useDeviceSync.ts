import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { listen } from '@tauri-apps/api/event';

// Queries whose data belongs to one specific connected flight computer.
const DEVICE_SCOPED = [['settings'], ['device-flights']] as const;

/** Clears device data when the flight computer changes or disconnects, so no page keeps
 * showing values of a device that is gone. */
export function useDeviceSync(connectionId: string | undefined) {
  const queryClient = useQueryClient();
  const previous = useRef(connectionId);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen('devices-changed', () => {
      void queryClient.invalidateQueries({ queryKey: ['scan'] });
      void queryClient.invalidateQueries({ queryKey: ['device'] });
    }).then(
      stop => {
        if (disposed) stop();
        else unlisten = stop;
      },
      () => undefined,
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [queryClient]);

  useEffect(() => {
    if (previous.current === connectionId) return;
    previous.current = connectionId;
    for (const queryKey of DEVICE_SCOPED) void queryClient.resetQueries({ queryKey });
  }, [connectionId, queryClient]);
}

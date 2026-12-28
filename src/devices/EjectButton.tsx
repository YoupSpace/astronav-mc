import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HardDriveUpload, TriangleAlert, X } from 'lucide-react';
import { api, message } from '../api';
import { queryKeys } from '../api/queries';
import type { DeviceInfo } from '../types';
import { Button } from '../components/ui';
import { useModalDialog } from '../components/ui/useModalDialog';
import HelpLink from '../help/HelpLink';
import { wiki } from '../help/wiki';
import { useUnappliedSettings } from './unappliedSettings';
import { useUnsavedSettings } from './unsavedSettings';

export type EjectStatus = 'idle' | 'ejecting' | 'ejected';

/** The Nano only applies edited settings after an eject. Stays mounted while the device
 * disappears, so the result still reaches the user. */
export default function EjectButton({
  device,
  onStatus,
}: {
  device?: DeviceInfo;
  onStatus: (status: EjectStatus) => void;
}) {
  const queryClient = useQueryClient();
  const unsaved = useUnsavedSettings(state => state.dirty);
  const unapplied = useUnappliedSettings(state => Boolean(device) && state.connectionId === device?.connectionId);
  const setUnapplied = useUnappliedSettings(state => state.setConnection);
  const [confirming, setConfirming] = useState(false);
  const eject = useMutation({
    mutationFn: (connectionId: string) => api.ejectDevice(connectionId),
    onMutate: () => {
      onStatus('ejecting');
      return useUnappliedSettings.getState().connectionId;
    },
    onSuccess: () => {
      setUnapplied(undefined);
      onStatus('ejected');
      void queryClient.invalidateQueries({ queryKey: queryKeys.scan });
      void queryClient.invalidateQueries({ queryKey: queryKeys.device });
    },
    onError: (_error, _connectionId, pending) => {
      onStatus('idle');
      // The device can be missing from a scan during the eject, which forgets the reminder.
      setUnapplied(pending);
      // Reads are refused during an eject; the Nano may still be connected, so read again.
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deviceFlights });
    },
  });
  const start = () => {
    if (!device) return;
    setConfirming(false);
    eject.mutate(device.connectionId);
  };
  return (
    <>
      {device && (
        <Button
          type="button"
          variant={unapplied ? 'primary' : 'secondary'}
          disabled={eject.isPending}
          onClick={() => (unsaved ? setConfirming(true) : start())}
          title={`Safely eject ${device.model} so it applies saved settings`}
        >
          <HardDriveUpload size={15} aria-hidden="true" />
          {eject.isPending ? 'Ejecting…' : unapplied ? 'Eject to apply' : 'Eject'}
        </Button>
      )}
      {confirming && device && <UnsavedSettingsDialog onCancel={() => setConfirming(false)} onConfirm={start} />}
      {eject.error && (
        <div className="topbar__alert" role="alert">
          <span>
            {message(eject.error)}{' '}
            <HelpLink href={wiki.settingsNotApplied} label="Settings not applied?">
              Settings not applied?
            </HelpLink>
          </span>
          <button type="button" aria-label="Dismiss" onClick={() => eject.reset()}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}

function UnsavedSettingsDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const ref = useModalDialog();
  return (
    <dialog
      ref={ref}
      className="firmware-dialog"
      aria-labelledby="eject-unsaved-title"
      onCancel={event => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="firmware-dialog__body">
        <div className="about-dialog__mark" aria-hidden="true">
          <TriangleAlert size={28} />
        </div>
        <h2 id="eject-unsaved-title">Eject with unsaved settings?</h2>
        <p>
          You changed device settings that are not saved yet. If you eject now, the Nano keeps its current settings and
          your changes are lost.
        </p>
        <p className="firmware-dialog__warning">
          Select <strong>Keep editing</strong> and then <strong>Save changes</strong> to apply them.
        </p>
        <div className="actions">
          <Button variant="secondary" autoFocus onClick={onCancel}>
            Keep editing
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            Eject anyway
          </Button>
        </div>
      </div>
    </dialog>
  );
}

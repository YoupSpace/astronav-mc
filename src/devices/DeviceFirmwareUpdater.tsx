import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { AppError, DeviceInfo } from '../types';
import { api, errorCode, message } from '../api';
import { Button } from '../components/ui';
import HelpLink from '../help/HelpLink';
import { wiki } from '../help/wiki';

const RELEASE_PAGE = 'https://github.com/YoupSpace/AstroNav-Nano/releases/latest';

function version(value: string | null | undefined) {
  const match = value?.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : null;
}

/** Only offers an update when both versions parse, so an unknown or development build is never downgraded. */
export function newer(latest: string, current: string | null | undefined) {
  const a = version(latest);
  const b = version(current);
  if (!a || !b) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index]! === b[index]!) continue;
    return a[index]! > b[index]!;
  }
  return false;
}

/** `mounted` holds every connected flight computer, also when none is selected. `rescan` reads it anew, or gives nothing when that fails. */
export default function DeviceFirmwareUpdater({
  device,
  mounted = device ? [device] : [],
  rescan,
}: {
  device?: DeviceInfo;
  mounted?: DeviceInfo[];
  rescan: () => Promise<DeviceInfo[] | undefined>;
}) {
  const checked = useRef<string | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const [release, setRelease] = useState<{ version: string; connectionId: string } | null>(null);
  const [status, setStatus] = useState<'idle' | 'installing' | 'error'>('idle');
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [inBootloader, setInBootloader] = useState(false);
  const connectionId = device?.connectionId;
  const current = device ? (device.profile.currentFirmwareVersion ?? device.profile.version) : undefined;

  // Another Nano waits for its offer, so it never replaces an update or recovery in progress.
  const paused = open && (status === 'installing' || inBootloader);

  // Keyed on primitives so the 5s device poll, which returns a new object each time,
  // does not cancel the check in flight.
  useEffect(() => {
    if (!connectionId || paused) return;
    const key = `${connectionId}:${current ?? ''}`;
    if (checked.current === key) return;
    checked.current = key;
    let cancelled = false;
    let settled = false;
    api
      .checkDeviceFirmware()
      .then(latest => {
        settled = true;
        if (cancelled || !latest || !newer(latest, current)) return;
        setRelease({ version: latest, connectionId });
        setError(null);
        setStatus('idle');
        setInBootloader(false);
        setOpen(true);
      })
      .catch(() => {
        if (!cancelled) checked.current = undefined;
      });
    return () => {
      cancelled = true;
      if (!settled) checked.current = undefined;
    };
  }, [connectionId, current, paused]);

  const targetMounted = mounted.some(item => item.connectionId === release?.connectionId);
  useEffect(() => {
    if (targetMounted) setInBootloader(false);
  }, [targetMounted]);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element || element.open) return;
    if (typeof element.showModal === 'function') element.showModal();
    else element.open = true;
  }, [open, release]);

  // A bootloader drive can belong to another board, so it is only offered after
  // the backend reported that this Nano was left in its bootloader.
  const recovering = status === 'error' && inBootloader && !targetMounted;

  const install = async () => {
    if (!release) return;
    setStatus('installing');
    setError(null);
    try {
      if (recovering) await api.recoverDeviceFirmware(release.connectionId, release.version);
      else await api.updateDeviceFirmware(release.connectionId, release.version);
      setStatus('idle');
      setOpen(false);
    } catch (reason) {
      const retryable =
        typeof reason === 'object' && reason !== null && 'retryable' in reason
          ? Boolean((reason as AppError).retryable)
          : false;
      if (errorCode(reason) === 'DEVICE_IN_BOOTLOADER') {
        // The Nano can be back before this error arrives; `mounted` is up to 5 s old and does not show that yet.
        const now = await rescan();
        setInBootloader(now !== undefined && now.every(item => item.connectionId !== release.connectionId));
      }
      setError({ message: message(reason), retryable });
      setStatus('error');
    }
  };

  if (!open || !release) return null;
  const busy = status === 'installing';
  return (
    <dialog
      ref={dialog}
      className="firmware-dialog"
      aria-labelledby="firmware-dialog-title"
      onCancel={event => {
        event.preventDefault();
        if (!busy) setOpen(false);
      }}
    >
      <div className="firmware-dialog__body">
        <Button
          className="about-dialog__close"
          variant="ghost"
          size="icon"
          aria-label="Close"
          onClick={() => setOpen(false)}
          disabled={busy}
        >
          <X size={16} />
        </Button>
        <div className="about-dialog__mark" aria-hidden="true">
          <Download size={28} />
        </div>
        <h2 id="firmware-dialog-title">Device firmware update</h2>
        {busy ? (
          <p>Downloading version {release.version}, putting the Nano into BOOTSEL mode and installing it…</p>
        ) : (
          <p>AstroNav Nano firmware {release.version} is available.</p>
        )}
        {error && <p className="firmware-dialog__error">{error.message}</p>}
        {recovering && (
          <p>
            If the Nano is still in BOOTSEL mode, unplug any other Raspberry Pi boards and install the firmware to its
            bootloader drive.
          </p>
        )}
        <p className="firmware-dialog__warning">
          Disconnect any pyro hardware before updating. Do not unplug the Nano until the update finishes.
        </p>
        <HelpLink href={wiki.firmwareUpdate} label="Firmware update guide">
          Firmware update guide
        </HelpLink>
        <div className="actions">
          {!busy && (!error || error.retryable || recovering) && (
            <Button onClick={() => void install()}>
              {recovering ? 'Install to bootloader drive' : error ? 'Try again' : 'Update device'}
            </Button>
          )}
          {!busy && (
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {error ? 'Close' : 'Later'}
            </Button>
          )}
        </div>
        <a className="firmware-dialog__link" href={RELEASE_PAGE} target="_blank" rel="noreferrer">
          View release notes
        </a>
      </div>
    </dialog>
  );
}

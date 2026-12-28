import { useEffect, useState, type ReactNode } from 'react';
import type { DeviceInfo, HealthStatus } from '../../types';
import { Bone } from '../ui/Skeleton';
import EjectButton, { type EjectStatus } from '../../devices/EjectButton';
import { useUnappliedSettings } from '../../devices/unappliedSettings';
import WelcomeMessage from './WelcomeMessage';

export default function TopBar({
  device,
  scanning,
  multiple,
}: {
  device?: DeviceInfo;
  scanning: boolean;
  multiple: boolean;
}) {
  const [eject, setEject] = useState<EjectStatus>('idle');
  const connectionId = device?.connectionId;
  // Any device showing up again (one selected, or several to choose from) replaces the "safe to unplug" notice.
  useEffect(() => {
    if (connectionId || multiple) setEject(status => (status === 'ejected' ? 'idle' : status));
  }, [connectionId, multiple]);
  const unapplied = useUnappliedSettings(state => Boolean(connectionId) && state.connectionId === connectionId);
  return (
    <header className="topbar">
      <WelcomeMessage />
      <div className="device-control">
        <div className="device-control__status" aria-live="polite">
          {device ? (
            <DeviceState
              tone={device.health === 'healthy' && unapplied ? 'warning' : device.health}
              pulse={device.health === 'healthy' && !unapplied}
              name={device.model}
              detail={unapplied ? 'Settings not applied yet' : (device.profile.serialNumber ?? 'Unknown serial')}
            >
              {device.health === 'healthy' ? (
                <span className="visually-hidden">Connected</span>
              ) : (
                <span className={`device-control__health device-control__health--${device.health}`}>
                  {healthLabel[device.health]}
                </span>
              )}
            </DeviceState>
          ) : eject === 'ejecting' ? (
            <DeviceState tone="unknown" name="Ejecting…" />
          ) : multiple ? (
            <DeviceState tone="warning" name="Select device" detail="More than one is connected" />
          ) : eject === 'ejected' ? (
            <DeviceState tone="healthy" name="Ejected" detail="Safe to unplug" />
          ) : scanning ? (
            <>
              <span className="visually-hidden">Looking for a flight computer</span>
              <Bone width={8} height={8} />
              <Bone width={92} height={12} />
              <Bone width={82} height={12} />
            </>
          ) : (
            <DeviceState tone="unknown" name="No device" detail="Connect the Nano with USB" />
          )}
        </div>
        <EjectButton device={device} onStatus={setEject} />
      </div>
    </header>
  );
}

const healthLabel = { warning: 'Warning', critical: 'Critical', unknown: 'Health unknown' };

function DeviceState({
  tone,
  pulse = false,
  name,
  detail,
  children,
}: {
  tone: HealthStatus;
  pulse?: boolean;
  name: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <span className={`status-dot status-dot--${tone}${pulse ? ' status-dot--pulse' : ''}`} aria-hidden="true" />
      <strong>{name}</strong>
      {children}
      {detail && <span className="device-control__detail">{detail}</span>}
    </>
  );
}

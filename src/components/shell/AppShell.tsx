import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useDevice, useRescan, useScan } from '../../api/queries';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import UpdateBanner from '../../updates/UpdateBanner';
import { useDeviceSync } from '../../devices/useDeviceSync';
import { useUnappliedSettings } from '../../devices/unappliedSettings';
import DeviceFirmwareUpdater from '../../devices/DeviceFirmwareUpdater';
import { useDiscordPresence } from '../../discord/useDiscordPresence';

export default function AppShell({ children }: { children: ReactNode }) {
  const scan = useScan();
  const rescan = useRescan();
  const device = useDevice();
  useDeviceSync(device.error ? undefined : device.data?.connectionId);
  useDiscordPresence();
  const connected = scan.data;
  useEffect(() => {
    const { connectionId, setConnection } = useUnappliedSettings.getState();
    if (connectionId && connected && !connected.some(item => item.connectionId === connectionId))
      setConnection(undefined);
  }, [connected]);
  const page = useLocation().pathname.split('/')[1];
  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-shell__workspace">
        <TopBar
          device={device.error || !scan.data?.length ? undefined : device.data}
          scanning={scan.isLoading || device.isLoading}
          multiple={(scan.data?.length ?? 0) > 1 && (!device.data || Boolean(device.error))}
        />
        <DeviceFirmwareUpdater device={device.error ? undefined : device.data} mounted={scan.data} rescan={rescan} />
        <main className="page-content">
          <UpdateBanner />
          <div className="page-content__page" key={page}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

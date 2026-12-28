import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Cpu, FolderArchive, RadioTower } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, errorCode, message } from '../api';
import { useDevice, useScan } from '../api/queries';
import VehicleVisual from '../components/VehicleVisual';
import { wiki } from '../help/wiki';
import { Button, EmptyState, ErrorBox, Panel, SectionHeader, StatusIndicator, Unknown } from '../components/ui';
import { OverviewSkeleton } from '../components/skeletons';
import { useReveal } from '../components/ui/Skeleton';
import HelpLink from '../help/HelpLink';
import LastFlight from '../nextFlight/LastFlight';
import OverviewSlides from '../overview/OverviewSlides';
import type { DebugInfo } from '../types';
import { formatNumber, humanize } from '../utils/format';

// The firmware reports several checks per part, such as IMU_CONFIG_OK and IMU_STREAM_OK.
const parts = [
  ['Barometer', 'BARO'],
  ['Motion sensor', 'IMU'],
  ['Flash memory', 'FLASH'],
] as const;
function partCheck(checks: DebugInfo['checks'], prefix: string) {
  const values = checks.filter(({ name, value }) => name.startsWith(prefix) && value != null);
  if (values.some(({ value }) => !value)) return <span className="health--critical">Failed</span>;
  return values.length ? 'OK' : 'Not reported';
}

export default function DashboardPage() {
  const queryClient = useQueryClient();
  const scan = useScan();
  const device = useDevice();
  const select = useMutation({
    mutationFn: api.select,
    onSuccess: selected => {
      queryClient.setQueryData(['device'], selected);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['device-flights'] });
    },
  });

  const reveal = useReveal(scan.isLoading || (device.isLoading && !device.data));

  if (scan.isLoading) return <OverviewSkeleton label="Scanning mounted volumes for compatible flight computers…" />;
  if (scan.error) return <ErrorBox>{message(scan.error)}</ErrorBox>;
  if (!scan.data?.length)
    return (
      <>
        <SectionHeader title="Overview" help={wiki.overview} />
        <EmptyState
          icon={<RadioTower size={23} />}
          title="No flight computer connected"
          action={
            <>
              <Link className="button button--primary button--medium" to="/flights">
                <FolderArchive size={16} />
                Open local library
              </Link>
              <HelpLink href={wiki.notDetected} label="Flight computer not detected?">
                Flight computer not detected?
              </HelpLink>
            </>
          }
        >
          <p>
            Connect a compatible flight computer in USB storage mode. Imported flights remain available while no device
            is attached.
          </p>
        </EmptyState>
      </>
    );

  // After the second device connects, the query still holds the first one next to its error.
  if (scan.data.length > 1 && (!device.data || errorCode(device.error) === 'MULTIPLE_DEVICES_FOUND'))
    return (
      <>
        <SectionHeader
          title="Select a flight computer"
          help={wiki.overview}
          description="Multiple compatible flight computers are connected. Choose the device this workspace should control."
        />
        {device.error && errorCode(device.error) !== 'MULTIPLE_DEVICES_FOUND' && (
          <ErrorBox>{message(device.error)}</ErrorBox>
        )}
        {select.error && <ErrorBox>{message(select.error)}</ErrorBox>}
        <div className="device-select-grid">
          {scan.data.map(item => (
            <Button
              variant="secondary"
              className="device-select"
              key={item.connectionId}
              disabled={select.isPending}
              onClick={() => select.mutate(item.connectionId)}
            >
              <Cpu size={21} />
              <span>
                <strong>{item.model}</strong>
                <small>
                  {item.profile.serialNumber ?? 'Unknown serial'} · {item.mountLabel}
                </small>
              </span>
              <StatusIndicator status={item.health} label={item.health} />
            </Button>
          ))}
        </div>
      </>
    );
  if (device.error) return <ErrorBox>{message(device.error)}</ErrorBox>;
  if (!device.data) return <OverviewSkeleton label="Loading flight computer details…" />;

  const current = device.data;
  // Development builds put the model in the version, and the panel title already names it.
  const firmware = (current.profile.currentFirmwareVersion ?? current.profile.version)?.replace(/^AstroNav-Nano-/i, '');
  return (
    <>
      <SectionHeader title="Overview" help={wiki.overview} />
      <div className={`overview ${reveal}`}>
        <Panel className="computer-panel">
          <h2>{current.model}</h2>
          <p>
            <Unknown value={current.profile.serialNumber} /> · <span className="visually-hidden">Firmware</span>{' '}
            <Unknown value={firmware} />
          </p>
          <VehicleVisual key={current.connectionId} model={current.model} connectionId={current.connectionId} />
          <dl className="data-list">
            <div>
              <dt>Health</dt>
              <dd className={`health health--${current.health}`}>{humanize(current.health)}</dd>
            </div>
            {parts.map(([label, prefix]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{partCheck(current.debug.checks, prefix)}</dd>
              </div>
            ))}
            <div>
              <dt>Input voltage</dt>
              <dd>
                {formatNumber(current.debug.vinVoltage, 2) ?? 'Not reported'}
                {current.debug.vinVoltage != null && ' V'}
              </dd>
            </div>
          </dl>
        </Panel>
        <OverviewSlides serial={current.profile.serialNumber} />
        <LastFlight profile={current.profile} />
      </div>
    </>
  );
}

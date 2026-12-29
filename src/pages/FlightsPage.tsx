import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { confirm, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { Archive, Download, RadioTower, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, message } from '../api';
import { useDevice, useDeviceFlights, useLibrary } from '../api/queries';
import { Badge } from '../components/Badge';
import { FlightTableHead, FlightTableSkeleton } from '../components/skeletons';
import { Button, EmptyState, ErrorBox, SectionHeader } from '../components/ui';
import { useModalDialog } from '../components/ui/useModalDialog';
import AltitudeCurve from '../flights/AltitudeCurve';
import { mergeFlights, type FlightEntry } from '../flights/entries';
import { wiki } from '../help/wiki';
import type { DeviceFlight, LibraryFlight } from '../types';
import { useUnits } from '../units/units';
import { formatTime, formatValue } from '../utils/format';

const filters = { all: 'All', device: 'On the device', local: 'Local library' };
type Filter = keyof typeof filters;

const whereText = ({ device, local }: FlightEntry) =>
  device && local ? 'Device and library' : device ? 'Only on the device' : 'Library';

function FlightRow({ entry, curveTop, actions }: { entry: FlightEntry; curveTop: number; actions: ReactNode }) {
  const units = useUnits();
  const { device, local } = entry;
  const analysis = device?.analysis;
  const readable = Boolean(local || analysis);
  const warnings = (local?.warnings ?? analysis?.warnings ?? []).length;
  return (
    <div className="flight-row" role="row">
      <div className="flight-row__name" role="cell">
        <strong>{entry.name}</strong>
        {local?.example && <Badge>Example</Badge>}
        {warnings > 0 && (
          <Badge tone="warning">
            {warnings} warning{warnings === 1 ? '' : 's'}
          </Badge>
        )}
        {local?.example && <small>Flown by YoupSpace, not your flight</small>}
        {local && !local.example && (
          <small>
            {local.deviceSerial ?? 'Unknown computer'} · {local.sampleCount.toLocaleString('en-US')} samples · imported{' '}
            {new Date(local.importedAt).toLocaleDateString()}
          </small>
        )}
      </div>
      <div role="cell">{whereText(entry)}</div>
      {readable ? (
        <>
          <div className="flight-row__curve" role="cell">
            <AltitudeCurve points={local?.altitudeCurve ?? analysis?.altitudeCurve} top={curveTop} />
          </div>
          <div className="flight-row__value" role="cell" data-label="Max altitude">
            {formatValue(
              units.show('length', local?.maximumAltitudeM ?? analysis?.maximumAltitudeM),
              units.label('length'),
            )}
          </div>
          <div className="flight-row__value" role="cell" data-label="Max speed">
            {formatValue(
              units.show('speed', local?.maximumVelocityMps ?? analysis?.maximumUpwardVelocityMps),
              units.label('speed'),
            )}
          </div>
          <div className="flight-row__value" role="cell" data-label="Duration">
            {formatTime(local?.durationMs ?? analysis?.durationMs ?? 0)}
          </div>
        </>
      ) : (
        <div className="flight-row__failure" role="cell" aria-colspan={4}>
          Could not be read. {device?.error?.message}
        </div>
      )}
      <div className="flight-row__actions" role="cell">
        {actions}
        {readable && (
          <Link
            className="flight-open"
            aria-label={`Open ${entry.name}`}
            to={local ? `/replay/local/${local.flightId}` : `/replay/device/${device!.id}`}
          >
            Open
          </Link>
        )}
      </div>
    </div>
  );
}

function DeleteDialog({
  name,
  onDevice,
  onLibrary,
  onClose,
}: {
  name: string;
  onDevice: () => void;
  onLibrary: () => void;
  onClose: () => void;
}) {
  const ref = useModalDialog();
  return (
    <dialog
      ref={ref}
      className="firmware-dialog"
      aria-labelledby="delete-flight-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="firmware-dialog__body">
        <div className="about-dialog__mark" aria-hidden="true">
          <Trash2 size={28} />
        </div>
        <h2 id="delete-flight-title">Which copy do you want to delete?</h2>
        <p>
          <strong>{name}</strong> is on the device and in the local library. The other copy stays. You cannot undo this.
        </p>
        <div className="actions">
          <Button variant="secondary" autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onDevice}>
            Delete from the device
          </Button>
          <Button variant="danger" onClick={onLibrary}>
            Delete from the library
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export default function FlightsPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const [choosing, setChoosing] = useState<FlightEntry>();
  const queryClient = useQueryClient();
  const connectedDevice = useDevice();
  const hasDevice = Boolean(connectedDevice.data) && !connectedDevice.error;
  const deviceFlights = useDeviceFlights();
  const local = useLibrary();
  // Only the most recent operation's error is shown; starting any operation clears it.
  const [operationError, setOperationError] = useState<unknown>(null);
  const track = { onMutate: () => setOperationError(null), onError: (error: unknown) => setOperationError(error) };
  const importFlight = useMutation({
    ...track,
    mutationFn: api.importFlight,
    onSuccess: (copy, id) => {
      // Linked here, because reading the device again takes longer and would show the flight twice meanwhile.
      queryClient.setQueryData<DeviceFlight[]>(['device-flights'], flights =>
        flights?.map(flight => (flight.id === id ? { ...flight, libraryFlightId: copy.flightId } : flight)),
      );
      return queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
  const deleteFlight = useMutation({
    ...track,
    mutationFn: async ({ id, confirmed, example }: { id: string; confirmed?: boolean; example?: boolean }) => {
      const question = example
        ? 'Delete this example flight? You can put it back under Settings → Application.'
        : 'Delete this flight from the local library? This cannot be undone.';
      if (!confirmed && !(await confirm(question, { title: 'Delete local flight', kind: 'warning' }))) return false;
      await api.deleteLocal(id);
      return true;
    },
    onSuccess: removed => {
      if (removed) return queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
  const deleteDeviceFlight = useMutation({
    ...track,
    mutationFn: async ({ id, confirmed }: { id: string; confirmed?: boolean }) => {
      if (
        !confirmed &&
        !(await confirm('Delete this flight log from the device? This cannot be undone.', {
          title: 'Delete device log',
          kind: 'warning',
        }))
      )
        return false;
      await api.deleteDevice(id);
      return true;
    },
    onSuccess: removed => {
      if (removed) {
        void queryClient.invalidateQueries({ queryKey: ['device'] });
        return queryClient.invalidateQueries({ queryKey: ['device-flights'] });
      }
    },
  });
  const exportFlight = useMutation({
    ...track,
    mutationFn: async (flight: LibraryFlight) => {
      const destination = await saveDialog({
        defaultPath: flight.sourceFilename,
        filters: [{ name: 'CSV flight log', extensions: ['csv'] }],
      });
      if (destination) await api.exportLocal(flight.flightId, destination);
    },
  });

  const entries = mergeFlights(hasDevice ? deviceFlights.data : undefined, local.data);
  const shown = entries.filter(entry => filter === 'all' || entry[filter]);
  const deviceWaiting = connectedDevice.isLoading || deviceFlights.isLoading;
  const loading = (filter !== 'local' && deviceWaiting) || (filter !== 'device' && local.isLoading);
  // One scale for all rows, so the heights of the curves can be compared.
  const curveTop = Math.max(
    1,
    ...shown.map(({ device, local }) => local?.maximumAltitudeM ?? device?.analysis?.maximumAltitudeM ?? 0),
  );
  const deviceError = hasDevice && filter !== 'local' && deviceFlights.error;
  const libraryError = filter !== 'device' && local.error;

  const actions = (entry: FlightEntry) => {
    const device = filter === 'local' ? undefined : entry.device;
    const copy = filter === 'device' ? undefined : entry.local;
    const deleting =
      (deleteFlight.isPending && deleteFlight.variables.id === entry.local?.flightId) ||
      (deleteDeviceFlight.isPending && deleteDeviceFlight.variables.id === entry.device?.id);
    const importing = importFlight.isPending && importFlight.variables === entry.device?.id;
    const exporting = exportFlight.isPending && exportFlight.variables.flightId === entry.local?.flightId;
    const deleteLabel = device && copy ? 'Delete' : device ? 'Delete from the device' : 'Delete from the local library';
    return (
      <>
        {device?.analysis && !entry.local && (
          <Button variant="secondary" size="small" disabled={importing} onClick={() => importFlight.mutate(device.id)}>
            {importing ? 'Importing…' : 'Import'}
          </Button>
        )}
        {entry.local && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={exporting ? 'Exporting…' : 'Export CSV'}
            title="Export CSV"
            disabled={exporting}
            onClick={() => exportFlight.mutate(entry.local!)}
          >
            <Download size={16} />
          </Button>
        )}
        <Button
          className="flight-row__delete"
          variant="ghost"
          size="icon"
          aria-label={deleteLabel}
          title={deleteLabel}
          disabled={deleting}
          onClick={() => {
            if (device && copy) setChoosing(entry);
            else if (device) deleteDeviceFlight.mutate({ id: device.id });
            else if (copy) deleteFlight.mutate({ id: copy.flightId, example: copy.example });
          }}
        >
          <Trash2 size={16} />
        </Button>
      </>
    );
  };

  const empty =
    filter === 'device' && !hasDevice ? (
      <EmptyState icon={<RadioTower size={22} />} title="No flight computer connected">
        <p>Connect a flight computer in USB storage mode to see its flight logs.</p>
      </EmptyState>
    ) : filter === 'device' ? (
      <EmptyState icon={<RadioTower size={22} />} title="No flights on the device">
        <p>The flight computer makes a flight log when it detects a launch.</p>
      </EmptyState>
    ) : filter === 'local' ? (
      <EmptyState icon={<Archive size={22} />} title="Local library is empty">
        <p>Import a flight from the flight computer to keep it on this computer.</p>
      </EmptyState>
    ) : (
      <EmptyState icon={<Archive size={22} />} title="No flights yet">
        <p>
          {hasDevice
            ? 'The flight computer makes a flight log when it detects a launch.'
            : 'Connect a flight computer in USB storage mode to see its flight logs.'}
        </p>
      </EmptyState>
    );

  return (
    <>
      <SectionHeader
        title="Flights"
        help={wiki.flightLogs}
        action={
          <div className="page-tabs" role="tablist" aria-label="Show flights">
            {(Object.keys(filters) as Filter[]).map(key => (
              <button key={key} role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}>
                {filters[key]}
              </button>
            ))}
          </div>
        }
      />
      {operationError != null && <ErrorBox>{message(operationError)}</ErrorBox>}
      {deviceError && <ErrorBox>The flight logs on the device could not be read. {message(deviceError)}</ErrorBox>}
      {libraryError && <ErrorBox>The local library could not be read. {message(libraryError)}</ErrorBox>}
      <div role="tabpanel" aria-label={filters[filter]}>
        {loading ? (
          <FlightTableSkeleton label="Reading the flights…" />
        ) : shown.length ? (
          <div className="flight-table" role="table" aria-label="Flights">
            <FlightTableHead />
            {shown.map(entry => (
              <FlightRow key={entry.key} entry={entry} curveTop={curveTop} actions={actions(entry)} />
            ))}
          </div>
        ) : (
          !deviceError && !libraryError && empty
        )}
      </div>
      {choosing?.device && choosing.local && (
        <DeleteDialog
          name={choosing.name}
          onClose={() => setChoosing(undefined)}
          onDevice={() => {
            deleteDeviceFlight.mutate({ id: choosing.device!.id, confirmed: true });
            setChoosing(undefined);
          }}
          onLibrary={() => {
            deleteFlight.mutate({ id: choosing.local!.flightId, confirmed: true });
            setChoosing(undefined);
          }}
        />
      )}
    </>
  );
}

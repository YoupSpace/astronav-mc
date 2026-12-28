import { Link } from 'react-router-dom';
import { useDeviceFlights, useFlight } from '../api/queries';
import { Panel } from '../components/ui';
import { Bone } from '../components/ui/Skeleton';
import { baroBlind, flightNumbers } from '../replay/flightNumbers';
import type { Profile } from '../types';
import { useUnits } from '../units/units';
import { formatNumber } from '../utils/format';

/** The numbers of the newest log on the device. */
export default function LastFlight({ profile }: { profile: Profile }) {
  const units = useUnits();
  const flights = useDeviceFlights();
  const newest = flights.data?.[0];
  const flight = useFlight('device', newest?.id, false, Boolean(newest?.analysis));
  const waiting = flights.isLoading || flight.isLoading;
  const blind = flight.data ? baroBlind(flight.data.analysis) : false;
  const numbers = flight.data && !blind ? flightNumbers(flight.data.samples, flight.data.analysis) : undefined;
  // Without a readable log the device's own record of its last flight remains.
  const fromLog = numbers?.apogeeM != null;
  const altitude = fromLog ? numbers.apogeeM : profile.lastFlightAltitudeM;
  const speed = fromLog ? numbers.maxSpeedMps : profile.lastFlightSpeedMps;
  const results = (
    [
      ['Altitude', formatNumber(units.show('length', altitude)), units.label('length')],
      ['Max speed', formatNumber(units.show('speed', speed)), units.label('speed')],
      ['Burn time', formatNumber(numbers?.burnTimeS, 2), 's'],
      ['Flight time', formatNumber(numbers?.flightTimeS), 's'],
    ] as const
  ).filter(([, value]) => waiting || value != null);
  const problem = waiting
    ? undefined
    : blind
      ? 'The barometer did not see the climb, so the height is unknown.'
      : results.length
        ? undefined
        : newest
          ? 'The log of the last flight has no altitude or speed.'
          : 'No flight logs on the flight computer yet.';
  return (
    <Panel className="last-flight">
      <h2>Last flight</h2>
      {problem ? (
        <p>{problem}</p>
      ) : (
        <dl>
          {results.map(([label, value, unit]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{waiting ? <Bone width={64} height={18} /> : `${value} ${unit}`}</dd>
            </div>
          ))}
        </dl>
      )}
      <Link className="button button--secondary button--medium" to="/flights">
        Browse flights
      </Link>
    </Panel>
  );
}

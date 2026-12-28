import { useParams } from 'react-router-dom';
import { useFlightName } from '../api/queries';
import { wiki } from '../help/wiki';
import { fields, groups } from '../settings/fields';
import { Button, SectionHeader } from './ui';
import { Bone, Skeleton } from './ui/Skeleton';
import { useReplayView } from '../replay/view';

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

export function OverviewSkeleton({ label }: { label: string }) {
  return (
    <>
      <SectionHeader title="Overview" help={wiki.overview} />
      <Skeleton label={label}>
        <div className="overview">
          <div className="panel computer-panel">
            <Bone width={130} height={24} />
            <Bone width={170} height={20} />
            <div className="vehicle-visual" />
            <div className="data-list">
              {times(5).map(row => (
                <div key={row}>
                  <Bone width="40%" height={17} />
                  <Bone width="25%" height={17} />
                </div>
              ))}
            </div>
          </div>
          <div className="panel next-flight-panel">
            <div className="panel-head">
              <div>
                <h2>Next flight</h2>
                <Bone width={320} height={20} />
              </div>
            </div>
            <Bone height="100%" />
          </div>
          <div className="panel last-flight">
            <h2>Last flight</h2>
            <dl>
              {['Altitude', 'Max speed', 'Burn time', 'Flight time'].map(label => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <Bone width={64} height={18} />
                  </dd>
                </div>
              ))}
            </dl>
            <Bone width={120} height={38} />
          </div>
        </div>
      </Skeleton>
    </>
  );
}

export function SettingsSkeleton({ label }: { label: string }) {
  return (
    <Skeleton label={label}>
      <div className="device-settings">
        <div className="panel device-settings__fields">
          {groups.map(group => (
            <div key={group}>
              <h2>{group}</h2>
              {fields
                .filter(field => field.group === group)
                .map(field => (
                  <div className="device-setting" key={field.key}>
                    <span>{field.label}</span>
                    <Bone height={34} />
                  </div>
                ))}
            </div>
          ))}
        </div>
        <div className="device-settings__side">
          <div className="panel next-flight-panel">
            <div className="panel-head">
              <h2>Next flight</h2>
              <Bone width={140} height={32} />
            </div>
            <div className="next-flight">
              <Bone height="100%" />
            </div>
          </div>
          <div className="panel setting-help">
            <Bone width="70%" />
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

export function FlightTableHead() {
  return (
    <div className="flight-table__head" role="row">
      {['Flight', 'Where', 'Altitude over time', 'Max altitude', 'Max speed', 'Duration'].map(label => (
        <span role="columnheader" key={label}>
          {label}
        </span>
      ))}
      <span role="columnheader">
        <span className="visually-hidden">Actions</span>
      </span>
    </div>
  );
}

export function FlightTableSkeleton({ label }: { label: string }) {
  return (
    <Skeleton label={label}>
      <div className="flight-table">
        <FlightTableHead />
        {times(3).map(row => (
          <div className="flight-row" key={row}>
            <Bone width={110} height={15} />
            <Bone width={100} />
            <Bone height={32} />
            <Bone width={48} />
            <Bone width={48} />
            <Bone width={48} />
            <span />
          </div>
        ))}
      </div>
    </Skeleton>
  );
}

export function AttitudeSkeleton() {
  return (
    <Skeleton label="Working out the attitude…">
      <Bone height="100%" />
    </Skeleton>
  );
}

export function ReplaySkeleton() {
  const { source, id } = useParams();
  const flightName = useFlightName(source, id);
  const view = useReplayView(state => state.view);
  const strips = ['Altitude', 'Velocity', 'Acceleration', 'Rotation rate', 'Temperature', 'Pressure'];
  return (
    <>
      <SectionHeader
        title={flightName ?? 'Flight replay'}
        help={wiki.replay}
        action={
          <Button variant="secondary" disabled>
            Analysis
          </Button>
        }
      />
      <Skeleton label="Reading the flight log…">
        <div className="replay">
          {view === 'charts' ? (
            <div className="separate-charts">
              {strips.map(title => (
                <div className="panel chart-panel" key={title}>
                  <div className="chart-panel__head">
                    <h2>{title}</h2>
                  </div>
                  <Bone height="calc(var(--chart-height) + 26px)" />
                </div>
              ))}
              <p>Health bits</p>
            </div>
          ) : (
            <div className="panel strips skeleton__strips">
              <span />
              {strips.map(title => (
                <div className="strip" key={title}>
                  <div className="strip__title">
                    <h2>{title}</h2>
                  </div>
                  <span />
                  <Bone height="100%" />
                  <Bone width={48} />
                </div>
              ))}
              <span />
            </div>
          )}{' '}
          <div className="panel replay-side">
            <div className="skeleton__attitude">
              <Bone height="100%" />
            </div>
            <div className="replay-numbers">
              <h2>Whole flight</h2>
              <dl>
                {['Apogee', 'Max speed', 'Burn time', 'Under chute'].map(label => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <Bone width={64} height={18} />
                    </dd>
                  </div>
                ))}
              </dl>
              <Bone height={96} />
            </div>
          </div>
        </div>
        <div className="playback-bar">
          <Bone height={38} />
        </div>
      </Skeleton>
    </>
  );
}

export function OverlaySkeleton() {
  return (
    <Skeleton label="Preparing the overlay studio…">
      <div className="overlay-studio">
        <div className="overlay-preview" />
        <div className="panel overlay-appearance">
          <h2>Appearance</h2>
          <div className="skeleton__fields">
            {times(8).map(field => (
              <Bone height={26} key={field} />
            ))}
          </div>
        </div>
        <div className="panel overlay-timeline">
          <div className="overlay-timeline__bar">
            <Bone height={38} />
          </div>
          <div className="overlay-timeline__sources">
            <Bone height={44} />
            <Bone height={58} />
          </div>
          <div className="tracks">
            <div className="tracks__ruler" />
            <Bone height={44} />
            <Bone height={58} />
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

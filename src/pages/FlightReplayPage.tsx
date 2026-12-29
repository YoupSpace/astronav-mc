import { sampleAt } from '../utils/samples';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { message } from '../api';
import { useDevice, useFlight, useFlightName, useIsExample } from '../api/queries';
import Attitude3D, { AXIS_COLORS } from '../components/Attitude3D';
import RocketReplay from '../components/RocketReplay';
import { useUnits } from '../units/units';
import TelemetryChart from '../components/TelemetryChart';
import ChecksBar from '../components/telemetry/ChecksBar';
import FlightAnalysis from '../components/telemetry/FlightAnalysis';
import FlightStrips from '../components/telemetry/FlightStrips';
import SeparateCharts from '../components/telemetry/SeparateCharts';
import PlaybackTimeline from '../components/telemetry/PlaybackTimeline';
import { EstimateSummary } from '../estimator/FlightEstimatesPanel';
import { wiki } from '../help/wiki';
import { Button, ErrorBox, SectionHeader } from '../components/ui';
import WideDialog from '../components/ui/WideDialog';
import { AttitudeSkeleton, ReplaySkeleton } from '../components/skeletons';
import { Bone, useReveal } from '../components/ui/Skeleton';
import { formatNumber, formatTime } from '../utils/format';
import { flightFindings } from '../replay/findings';
import { flightNumbers } from '../replay/flightNumbers';
import type { ChartInfo, ChartSeries, TelemetryKey } from '../replay/series';
import { useReplayView, type ReplayView } from '../replay/view';
import type { Sample } from '../types';
import { boardTailUp, noseForward } from '../replay/mounting';
import { attitudeAt, climbSpin, hasAttitude, noseSign, reconstructAttitude } from '../replay/attitude';

const axes = (x: TelemetryKey, y: TelemetryKey, z: TelemetryKey): ChartSeries[] => [
  { key: x, label: 'X', color: AXIS_COLORS.x },
  { key: y, label: 'Y', color: AXIS_COLORS.y },
  { key: z, label: 'Z', color: AXIS_COLORS.z },
];
const accelerationSeries = axes('accelX', 'accelY', 'accelZ');
const gyroSeries = axes('gyroX', 'gyroY', 'gyroZ');
const attitudeSeries: ChartSeries[] = [
  { key: 'rollDeg', label: 'Roll', color: '#4d8dff' },
  { key: 'pitchDeg', label: 'Pitch', color: '#f0ad4e' },
];
const one = (key: TelemetryKey, label: string, color = '#4d8dff'): ChartSeries[] => [{ key, label, color }];
const altitudeSeries = one('altitudeM', 'Altitude');
const velocitySeries = one('verticalVelocityMps', 'Velocity');
const temperatureSeries = one('temperatureC', 'Temperature', '#76a9ff');
const pressureSeries = one('pressureHpa', 'Pressure', '#8997a9');
const accelerationTotal = (sample: Sample) => (sample.accelerationG ? Math.hypot(...sample.accelerationG) : undefined);
const views: Record<ReplayView, string> = { timeline: 'One timeline', charts: 'Separate charts' };
const speeds = [0.25, 0.5, 1, 2, 4];

export default function FlightReplayPage() {
  const units = useUnits();
  const { source, id } = useParams();
  const device = useDevice();
  const query = useFlight(source, id);
  const flightName = useFlightName(source, id);
  const example = useIsExample(source, id);
  const reveal = useReveal(query.isLoading);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [cursor, setCursor] = useState(0);
  const [enlarged, setEnlarged] = useState<string>();
  const { view, setView } = useReplayView();
  const previousFrame = useRef(0);
  const analysisRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (query.data) {
      setCursor(query.data.analysis.startTimestampMs);
      setPlaying(false);
    }
  }, [query.data]);
  useEffect(() => {
    if (!playing || !query.data) return;
    let frame = 0;
    previousFrame.current = performance.now();
    const tick = (timestamp: number) => {
      const elapsed = timestamp - previousFrame.current;
      previousFrame.current = timestamp;
      setCursor(current => {
        const next = current + elapsed * speed;
        if (next >= query.data!.analysis.endTimestampMs) {
          setPlaying(false);
          return query.data!.analysis.endTimestampMs;
        }
        return next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, query.data, speed]);

  // Long logs come thinned for the charts; spin, the rebuilt attitude and the flight numbers add up
  // row after row, so they get every row, loaded as well when the log was thinned.
  const thinned = Boolean(query.data && query.data.samples.length < query.data.analysis.sampleCount);
  const fullQuery = useFlight(source, id, true, thinned);
  const everySample = thinned ? fullQuery.data?.samples : query.data?.samples;
  // Older logs have no attitude columns; rebuild an approximate one from their 20 Hz gyro.
  const allSamples = useMemo(
    () => (everySample ? (reconstructAttitude(everySample) ?? everySample) : undefined),
    [everySample],
  );
  const samples = useMemo(() => {
    if (!query.data) return [];
    if (!thinned || !allSamples) return allSamples ?? query.data.samples;
    const byTime = new Map(allSamples.map(sample => [sample.timestampMs, sample]));
    return query.data.samples.map(sample => byTime.get(sample.timestampMs) ?? sample);
  }, [query.data, thinned, allSamples]);
  const currentSample = useMemo(() => sampleAt(samples, cursor), [samples, cursor]);
  const spin = useMemo(() => allSamples && climbSpin(allSamples), [allSamples]);
  const attitude = useMemo(
    () =>
      hasAttitude(samples)
        ? { nose: noseSign(samples), approximate: samples.some(sample => sample.attitudeReconstructed) }
        : undefined,
    [samples],
  );
  const attitudeFrame = useMemo(
    () => (attitude ? attitudeAt(samples, cursor) : undefined),
    [attitude, samples, cursor],
  );
  const numbers = useMemo(
    () => (query.data && allSamples ? flightNumbers(allSamples, query.data.analysis) : undefined),
    [allSamples, query.data],
  );
  const findings = useMemo(
    () => flightFindings(query.data?.analysis.logSummary, spin, units.system),
    [query.data, spin, units.system],
  );
  // A board mounted with X towards the tail logs thrust as negative; the charts and the 3D arrows turn it 180° about Z so X points at the nose.
  // With an attitude, the nose sign the 3D model uses decides, so model, arrows and charts always agree.
  const tailUp = useMemo(
    () =>
      attitude
        ? attitude.nose === -1
        : query.data
          ? boardTailUp(samples, query.data.analysis.firstBoostTimestampMs)
          : false,
    [attitude, samples, query.data],
  );
  const axisSamples = useMemo(() => (tailUp ? noseForward(samples) : samples), [tailUp, samples]);
  // The numbers and a rebuilt attitude need every row, which a long log loads after its charts.
  const waiting = thinned && fullQuery.isLoading;
  const hasGyro = useMemo(() => samples.some(sample => sample.gyroDps != null), [samples]);
  const attitudeWaiting = waiting && !attitude && hasGyro;
  const charts = useMemo(() => {
    const note = tailUp ? 'X, Y flipped: board tail-up' : undefined;
    const list: ChartInfo[] = [
      { title: 'Altitude', unit: 'm', quantity: 'length', series: altitudeSeries, samples, weight: 142 },
      { title: 'Velocity', unit: 'm/s', quantity: 'speed', series: velocitySeries, samples, weight: 106 },
      {
        title: 'Acceleration',
        unit: 'g',
        series: accelerationSeries,
        samples: axisSamples,
        note,
        total: accelerationTotal,
        weight: 106,
      },
    ];
    if (!attitude && !attitudeWaiting)
      list.push({ title: 'Roll and pitch', unit: '°', series: attitudeSeries, samples, weight: 106 });
    if (hasGyro)
      list.push({ title: 'Rotation rate', unit: '°/s', series: gyroSeries, samples: axisSamples, note, weight: 106 });
    list.push(
      { title: 'Temperature', unit: '°C', quantity: 'temperature', series: temperatureSeries, samples, weight: 74 },
      { title: 'Pressure', unit: 'hPa', series: pressureSeries, samples, weight: 74 },
    );
    return list;
  }, [samples, axisSamples, tailUp, attitude, attitudeWaiting, hasGyro]);
  if (query.isLoading) return <ReplaySkeleton />;
  if (query.error || !query.data) return <ErrorBox>{message(query.error)}</ErrorBox>;
  const { analysis } = query.data;
  const seek = (timestamp: number) => {
    setPlaying(false);
    setCursor(timestamp);
  };
  const seekTransition = (direction: number) => {
    const timestamps = analysis.stateTransitions.map(transition => transition.timestampMs);
    const next =
      direction > 0
        ? timestamps.find(timestamp => timestamp > cursor)
        : [...timestamps].reverse().find(timestamp => timestamp < cursor);
    if (next !== undefined) seek(next);
  };
  const sourceLabel = source === 'device' ? `Connected ${device.data?.model ?? 'flight computer'}` : 'Local library';

  const flown = { heightM: numbers?.apogeeM, speedMps: numbers?.maxSpeedMps };
  const showAnalysis = () => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    analysisRef.current?.focus({ preventScroll: true });
    analysisRef.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  };
  const large = charts.find(chart => chart.title === enlarged);
  const warningCount = analysis.warnings.length;

  return (
    <>
      <SectionHeader
        title={flightName ?? 'Flight replay'}
        help={wiki.replay}
        meta={
          example
            ? 'Flown by YoupSpace, not your flight'
            : `${sourceLabel} · ${analysis.sampleCount.toLocaleString('en-US')} samples`
        }
        action={
          <>
            <div className="page-tabs" role="tablist" aria-label="Chart layout">
              {(Object.keys(views) as ReplayView[]).map(key => (
                <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}>
                  {views[key]}
                </button>
              ))}
            </div>
            {warningCount > 0 && (
              <button type="button" className="badge badge--warning" onClick={showAnalysis}>
                {warningCount} data warning{warningCount === 1 ? '' : 's'}
              </button>
            )}
            <Button variant="secondary" onClick={showAnalysis}>
              Analysis
            </Button>
          </>
        }
      />
      <div className={`replay-page ${reveal}`}>
        <ChecksBar findings={findings} />
        <div className="replay">
          {view === 'charts' ? (
            <SeparateCharts
              charts={charts}
              cursor={cursor}
              transitions={analysis.stateTransitions}
              healthBits={currentSample?.healthBits}
              onEnlarge={setEnlarged}
            />
          ) : (
            <FlightStrips
              charts={charts}
              start={analysis.startTimestampMs}
              end={analysis.endTimestampMs}
              cursor={cursor}
              transitions={analysis.stateTransitions}
              currentState={currentSample?.state}
              healthBits={currentSample?.healthBits}
              onSeek={seek}
              onEnlarge={setEnlarged}
            />
          )}
          <aside className="panel replay-side">
            {attitudeWaiting ? (
              <AttitudeSkeleton />
            ) : attitude ? (
              <Attitude3D
                quaternion={attitudeFrame?.quaternion}
                valid={attitudeFrame?.valid ?? true}
                noseSign={attitude.nose}
                approximate={attitude.approximate}
                axesFlipped={tailUp}
                state={currentSample?.state}
                tiltDeg={currentSample?.tiltDeg}
                spinDeg={currentSample?.spinDeg}
                altitudeM={currentSample?.altitudeM}
              />
            ) : (
              <RocketReplay
                roll={currentSample?.rollDeg}
                pitch={currentSample?.pitchDeg}
                altitude={currentSample?.altitudeM}
                minimumAltitude={analysis.minimumAltitudeM}
                maximumAltitude={analysis.maximumAltitudeM}
                state={currentSample?.state}
              />
            )}
            <section className="replay-numbers">
              <h2>Whole flight</h2>
              <dl>
                {(
                  [
                    ['Apogee', formatNumber(units.show('length', numbers?.apogeeM)), units.label('length')],
                    ['Max speed', formatNumber(units.show('speed', numbers?.maxSpeedMps)), units.label('speed')],
                    ['Burn time', formatNumber(numbers?.burnTimeS, 2), 's'],
                    ['Under chute', formatNumber(units.show('speed', numbers?.chuteDescentMps)), units.label('speed')],
                  ] as const
                ).map(([label, value, unit]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {waiting ? <Bone width={64} height={18} /> : (value ?? '—')}
                      {!waiting && value != null && <small> {unit}</small>}
                    </dd>
                  </div>
                ))}
              </dl>
              {waiting ? <Bone height={96} /> : <EstimateSummary analysis={analysis} flown={flown} />}
            </section>
          </aside>
        </div>
        <section className="playback-bar" aria-label="Replay controls">
          <div className="playback-bar__controls">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous state transition"
              title="Previous state transition"
              onClick={() => seekTransition(-1)}
            >
              <ChevronLeft size={19} />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Restart replay"
              title="Restart replay"
              onClick={() => seek(analysis.startTimestampMs)}
            >
              <RotateCcw size={17} />
            </Button>
            <Button
              size="icon"
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              title={playing ? 'Pause replay' : 'Play replay'}
              onClick={() => setPlaying(value => !value)}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next state transition"
              title="Next state transition"
              onClick={() => seekTransition(1)}
            >
              <ChevronRight size={19} />
            </Button>
          </div>
          <span className="playback-bar__time">{formatTime(cursor - analysis.startTimestampMs)}</span>
          <PlaybackTimeline
            transitions={analysis.stateTransitions}
            start={analysis.startTimestampMs}
            end={analysis.endTimestampMs}
            cursor={cursor}
            currentState={currentSample?.state}
            onSeek={seek}
          />
          <span className="playback-bar__time">{formatTime(analysis.durationMs)}</span>
          <select
            className="playback-bar__speed"
            aria-label="Playback speed"
            title="Playback speed"
            value={speed}
            onChange={event => setSpeed(Number(event.target.value))}
          >
            {speeds.map(value => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </section>
        <FlightAnalysis
          ref={analysisRef}
          samples={allSamples ?? samples}
          analysis={analysis}
          numbers={numbers}
          waiting={waiting}
          findings={findings}
          example={example}
        />
      </div>
      {large && (
        <WideDialog title={large.title} className="chart-dialog" onClose={() => setEnlarged(undefined)}>
          <TelemetryChart chart={large} cursor={cursor} transitions={analysis.stateTransitions} />
        </WideDialog>
      )}
    </>
  );
}

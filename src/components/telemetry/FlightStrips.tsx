import { memo, useMemo, useState, type PointerEvent } from 'react';
import { Maximize2 } from 'lucide-react';
import type { Transition } from '../../types';
import {
  displayValue,
  labelsThatFit,
  linePath,
  roundRange,
  roundStep,
  type ChartInfo,
  type TelemetryKey,
} from '../../replay/series';
import { unitLabel, useUnitStore } from '../../units/units';
import { formatNumber } from '../../utils/format';
import { sampleAt } from '../../utils/samples';
import { useSize } from '../../utils/useSize';
import { transitionPosition } from './transitionPosition';

const Lines = memo(function Lines({ paths }: { paths: { key: string; color: string; path: string }[] }) {
  return paths.map(({ key, color, path }) => <path key={key} d={path} stroke={color} />);
});

function Strip({
  chart,
  start,
  end,
  cursor,
  transitions,
  onEnlarge,
}: {
  chart: ChartInfo;
  start: number;
  end: number;
  cursor: number;
  transitions: Transition[];
  onEnlarge: () => void;
}) {
  const { title, series, samples, quantity } = chart;
  const system = useUnitStore(state => state.system);
  const [ref, { width, height }] = useSize({ width: 600, height: 100 });
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const shown = useMemo(() => series.filter(item => !hidden.has(item.key)), [series, hidden]);
  const drawing = useMemo(() => {
    const values = function* () {
      for (const { key } of shown)
        for (const sample of samples) {
          const value = displayValue({ quantity }, sample, key, system);
          if (value != null) yield value;
        }
    };
    const range = roundRange(values());
    if (!range) return undefined;
    const [low, high] = range;
    const y = (value: number) => 4 + (1 - (value - low) / (high - low)) * (height - 8);
    const x = (time: number) => ((time - start) / (end - start || 1)) * width;
    const paths = shown.map(({ key, color }) => {
      const points = function* () {
        for (const sample of samples)
          yield [sample.timestampMs, displayValue({ quantity }, sample, key, system)] as const;
      };
      return { key, color, path: linePath(points(), x, y) };
    });
    return { low, high, y, paths };
  }, [samples, shown, quantity, system, width, height, start, end]);
  const current = sampleAt(samples, cursor);
  const several = series.length > 1;
  const cursorX = (transitionPosition(cursor, start, end) / 100) * width;
  const toggle = (key: string) =>
    setHidden(before => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const valueNow = (key: TelemetryKey) => (current ? displayValue({ quantity }, current, key, system) : undefined);
  const reading = (value: number | undefined) => formatNumber(value) ?? '—';
  return (
    <section className="strip" aria-label={title}>
      <div className="strip__title">
        <h2>{title}</h2>
        <span>{quantity ? unitLabel(quantity, system) : chart.unit}</span>
        <button type="button" aria-label={`Enlarge ${title}`} title="Enlarge" onClick={onEnlarge}>
          <Maximize2 size={14} />
        </button>
        {chart.note && <small>{chart.note}</small>}
      </div>
      <div className="strip__scale" aria-hidden="true">
        {drawing && (
          <>
            <span>{formatNumber(drawing.high)}</span>
            <span>{formatNumber(drawing.low)}</span>
          </>
        )}
      </div>
      <div className="strip__plot">
        <svg ref={ref} role="img" aria-label={`${title} during the flight`}>
          {transitions.map((transition, index) => (
            <line
              key={index}
              className="strip__phase"
              x1={(transitionPosition(transition.timestampMs, start, end) / 100) * width}
              x2={(transitionPosition(transition.timestampMs, start, end) / 100) * width}
              y1={0}
              y2={height}
            />
          ))}
          {drawing && drawing.low < 0 && drawing.high > 0 && (
            <line className="strip__zero" x1={0} x2={width} y1={drawing.y(0)} y2={drawing.y(0)} />
          )}
          {drawing && <Lines paths={drawing.paths} />}
          {drawing &&
            shown.map(({ key }) => {
              const value = valueNow(key);
              return value != null && <circle key={key} cx={cursorX} cy={drawing.y(value)} r={3} />;
            })}
        </svg>
        {!drawing && <span className="strip__none">Not in this log</span>}
      </div>
      <div className="strip__now">
        {several ? (
          series.map(({ key, label, color }) => {
            const on = !hidden.has(key);
            return (
              <label key={key} className={on ? '' : 'is-off'}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={on && shown.length === 1}
                  onChange={() => toggle(key)}
                  aria-label={`Show ${title} ${label}`}
                  style={{ accentColor: color }}
                />
                <span>{label}</span>
                <strong>{reading(valueNow(key))}</strong>
              </label>
            );
          })
        ) : (
          <strong>{reading(valueNow(series[0]!.key))}</strong>
        )}
        {chart.total && (
          <div>
            <span>Total</span>
            <strong>{reading(current && chart.total(current))}</strong>
          </div>
        )}
      </div>
    </section>
  );
}

/** Every chart of a flight on one time axis, with one cursor. Click or drag in the charts to seek. */
export default function FlightStrips({
  charts,
  start,
  end,
  cursor,
  transitions,
  currentState,
  healthBits,
  onSeek,
  onEnlarge,
}: {
  charts: ChartInfo[];
  start: number;
  end: number;
  cursor: number;
  transitions: Transition[];
  currentState?: string;
  healthBits?: number;
  onSeek: (timestamp: number) => void;
  onEnlarge: (title: string) => void;
}) {
  const [ref, { width }] = useSize({ width: 600, height: 100 });
  const range = end - start || 1;
  // The wait on the pad needs no name, and it would push out the name of the boost.
  const phases = transitions.filter(({ state }) => state.toLowerCase() !== 'idle');
  const fits = labelsThatFit(phases, range, width);
  const step = roundStep(range / 1000, Math.max(2, Math.floor(width / 90)));
  const ticks = Array.from({ length: Math.floor(range / 1000 / step) + 1 }, (_, index) => index * step);
  const seek = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    onSeek(start + share * (end - start));
  };
  return (
    <div
      className="panel strips"
      style={{
        gridTemplateRows: `24px ${charts.map(({ weight }) => `minmax(${Math.round(weight * 0.64)}px, ${weight}fr)`).join(' ')} 24px`,
      }}
    >
      <div className="strips__phases" aria-hidden="true">
        {phases.map(({ state, timestampMs }, index) => {
          const position = transitionPosition(timestampMs, start, end);
          return (
            fits[index] && (
              <span
                key={index}
                className={`${state === currentState ? 'is-current' : ''}${position > 92 ? ' is-last' : ''}`}
                style={{ left: `${position}%` }}
              >
                {state}
              </span>
            )
          );
        })}
      </div>
      {charts.map(chart => (
        <Strip
          key={chart.title}
          chart={chart}
          start={start}
          end={end}
          cursor={cursor}
          transitions={transitions}
          onEnlarge={() => onEnlarge(chart.title)}
        />
      ))}
      <div className="strips__time">
        <div>
          {ticks.map(tick => (
            <span key={tick} style={{ left: `${((tick * 1000) / range) * 100}%` }}>
              {formatNumber(tick)} s
            </span>
          ))}
        </div>
        <p title="The raw value from the log">
          Health bits <strong>{healthBits ?? '—'}</strong>
        </p>
      </div>
      <div
        className="strips__cursor"
        ref={ref}
        onPointerDown={event => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          seek(event);
        }}
        onPointerMove={event => event.buttons === 1 && seek(event)}
      >
        <span style={{ left: `${transitionPosition(cursor, start, end)}%` }} />
      </div>
    </div>
  );
}

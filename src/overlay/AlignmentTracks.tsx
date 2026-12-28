import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { linePath, roundRange, roundStep } from '../replay/series';
import type { FlightData } from '../types';
import { formatNumber } from '../utils/format';
import { useSize } from '../utils/useSize';
import { launchOffsetMs } from './render';

const CURVE_HEIGHT = 58;

function AltitudeTrack({ flight, width }: { flight: FlightData; width: number }) {
  const path = useMemo(() => {
    const { samples, analysis } = flight;
    const range = roundRange(samples.flatMap(sample => sample.altitudeM ?? []));
    if (!range) return '';
    const [low, high] = range;
    return linePath(
      samples.map(sample => [sample.timestampMs, sample.altitudeM] as const),
      time => ((time - analysis.startTimestampMs) / (analysis.durationMs || 1)) * width,
      value => 5 + (1 - (value - low) / (high - low)) * (CURVE_HEIGHT - 10),
    );
  }, [flight, width]);
  return (
    <svg width={width} height={CURVE_HEIGHT} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** The video and the flight on one time scale. Dragging the flight moves its launch in the video. */
export default function AlignmentTracks({
  flight,
  videoDuration,
  videoTime,
  launchPoint,
  onSeek,
  onLaunchPoint,
}: {
  flight?: FlightData;
  /** 0 without a video. */
  videoDuration: number;
  videoTime: number;
  launchPoint: number;
  onSeek: (time: number) => void;
  onLaunchPoint: (time: number) => void;
}) {
  const [ref, { width }] = useSize({ width: 900, height: 100 });
  const drag = useRef<{ x: number; launchPoint: number }>(undefined);
  const offset = flight ? launchOffsetMs(flight) / 1000 : 0;
  const flightLength = flight ? flight.analysis.durationMs / 1000 : 0;
  // Without a video the flight itself sets the scale.
  const total = videoDuration || Math.max(launchPoint - offset + flightLength, 10);
  const at = (time: number) => `${(time / total) * 100}%`;
  const step = roundStep(total, Math.max(2, Math.floor(width / 90)));
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, index) => index * step);
  const move = (time: number) => onLaunchPoint(Math.round(Math.min(total, Math.max(0, time)) * 100) / 100);

  const onPointerMove = (event: PointerEvent) => {
    if (drag.current) move(drag.current.launchPoint + ((event.clientX - drag.current.x) / width) * total);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 };
    const pages: Record<string, number> = { PageDown: -1, PageUp: 1 };
    const change = steps[event.key] ? steps[event.key]! * (event.shiftKey ? 10 : 1) : pages[event.key];
    if (change) move(launchPoint + change);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(total);
    else return;
    event.preventDefault();
  };

  return (
    <div className="tracks" ref={ref}>
      <div className="tracks__ruler" aria-hidden="true">
        {ticks.map(tick => (
          <span key={tick} style={{ left: at(tick) }}>
            {formatNumber(tick)} s
          </span>
        ))}
      </div>
      <div className={`tracks__video${videoDuration ? '' : ' is-empty'}`} />
      <div className="tracks__flight">
        {flight && (
          <div
            className={`tracks__log${videoDuration ? '' : ' is-fixed'}`}
            style={{ left: at(launchPoint - offset), width: at(flightLength) }}
            onPointerDown={event => {
              if (!videoDuration || event.button !== 0) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              drag.current = { x: event.clientX, launchPoint };
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = undefined)}
            onPointerCancel={() => (drag.current = undefined)}
            {...(videoDuration
              ? {
                  role: 'slider',
                  tabIndex: 0,
                  'aria-label': 'Launch in the video',
                  'aria-valuemin': 0,
                  'aria-valuemax': total,
                  'aria-valuenow': launchPoint,
                  'aria-valuetext': `${formatNumber(launchPoint, 2)} seconds`,
                  onKeyDown,
                }
              : {})}
          >
            <AltitudeTrack flight={flight} width={(flightLength / total) * width} />
          </div>
        )}
      </div>
      {flight && (
        <span className="tracks__launch" style={{ left: at(launchPoint) }} aria-hidden="true">
          <span className={launchPoint / total > 0.9 ? 'is-last' : ''}>Launch</span>
        </span>
      )}
      <input
        className="tracks__seek"
        aria-label="Video timeline"
        type="range"
        min="0"
        max={videoDuration}
        step="0.01"
        value={Math.min(videoTime, videoDuration)}
        disabled={!videoDuration}
        onChange={event => onSeek(Number(event.target.value))}
      />
      {videoDuration > 0 && (
        <span
          className="tracks__playhead"
          style={{ left: at(Math.min(videoTime, videoDuration)) }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

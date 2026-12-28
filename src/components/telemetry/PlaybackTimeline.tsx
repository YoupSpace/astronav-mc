import type { Transition } from '../../types';
import { labelsThatFit } from '../../replay/series';
import { formatTime } from '../../utils/format';
import { useSize } from '../../utils/useSize';
import { transitionPosition } from './transitionPosition';

/** The slider of the replay, with the flight phases above it. A phase name jumps to its start. */
export default function PlaybackTimeline({
  transitions,
  start,
  end,
  cursor,
  currentState,
  onSeek,
}: {
  transitions: Transition[];
  start: number;
  end: number;
  cursor: number;
  currentState?: string;
  onSeek: (timestamp: number) => void;
}) {
  const [ref, { width }] = useSize({ width: 600, height: 40 });
  const fits = labelsThatFit(transitions, end - start || 1, width);
  return (
    <div className="playback-timeline">
      <div className="playback-timeline__phases" ref={ref}>
        {transitions.map(({ state, timestampMs }, index) => {
          const position = transitionPosition(timestampMs, start, end);
          return (
            <span key={index} style={{ left: `${position}%` }}>
              {fits[index] && (
                <button
                  type="button"
                  className={`${state === currentState ? 'is-current' : ''}${position > 92 ? ' is-last' : ''}`}
                  aria-label={`Seek to ${state} at ${formatTime(timestampMs - start)}`}
                  onClick={() => onSeek(timestampMs)}
                >
                  {state}
                </button>
              )}
            </span>
          );
        })}
      </div>
      <input
        aria-label="Replay timeline"
        aria-valuetext={`${formatTime(cursor - start)}${currentState ? `, ${currentState}` : ''}`}
        type="range"
        min={start}
        max={end}
        value={cursor}
        onChange={event => onSeek(Number(event.target.value))}
      />
    </div>
  );
}

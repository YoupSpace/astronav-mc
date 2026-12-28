import { Maximize2 } from 'lucide-react';
import type { ChartInfo } from '../../replay/series';
import type { Transition } from '../../types';
import TelemetryChart from '../TelemetryChart';

/** Every chart in its own panel with its own time axis. */
export default function SeparateCharts({
  charts,
  cursor,
  transitions,
  healthBits,
  onEnlarge,
}: {
  charts: ChartInfo[];
  cursor: number;
  transitions: Transition[];
  healthBits?: number;
  onEnlarge: (title: string) => void;
}) {
  return (
    <div className="separate-charts">
      {charts.map(chart => (
        <section key={chart.title} className="panel chart-panel" aria-label={chart.title}>
          <div className="chart-panel__head">
            <h2>{chart.title}</h2>
            <button
              type="button"
              aria-label={`Enlarge ${chart.title}`}
              title="Enlarge"
              onClick={() => onEnlarge(chart.title)}
            >
              <Maximize2 size={14} />
            </button>
          </div>
          <TelemetryChart chart={chart} cursor={cursor} transitions={transitions} />
        </section>
      ))}
      <p title="The raw value from the log">
        Health bits <strong>{healthBits ?? '—'}</strong>
      </p>
    </div>
  );
}

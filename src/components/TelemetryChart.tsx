import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { displayValue, labelsThatFit, type ChartInfo, type TelemetryKey } from '../replay/series';
import type { Transition } from '../types';
import { formatValue } from '../utils/format';
import { timeAxisFor } from '../utils/timeAxis';
import { unitLabel, useUnitStore } from '../units/units';
import { sampleAt } from '../utils/samples';
import { useSize } from '../utils/useSize';

echarts.use([LineChart, GridComponent, TooltipComponent, MarkLineComponent, CanvasRenderer]);
/** Same as --text-secondary: the canvas cannot read CSS variables. */
const axisColor = '#8997a9';

/** One chart with its own time axis and the exact values under the pointer. */
export default function TelemetryChart({
  chart: info,
  cursor,
  transitions,
}: {
  chart: ChartInfo;
  cursor: number;
  transitions: Transition[];
}) {
  const { samples, series, title, quantity, note, total } = info;
  const system = useUnitStore(state => state.system);
  const unit = quantity ? unitLabel(quantity, system) : info.unit;
  const [hidden, setHidden] = useState<ReadonlySet<TelemetryKey>>(() => new Set());
  const shown = useMemo(() => series.filter(item => !hidden.has(item.key)), [series, hidden]);
  const toggle = (key: TelemetryKey) =>
    setHidden(current => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const [sizeRef, { width }] = useSize({ width: 800, height: 400 });
  // In steps, so the chart is not built again for every pixel of a resize.
  const labelWidth = Math.floor((width - 73) / 50) * 50;
  const elementRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const seriesData = useMemo(
    () =>
      shown.map(item => ({
        ...item,
        data: samples.map(sample => [sample.timestampMs, displayValue({ quantity }, sample, item.key, system) ?? null]),
      })),
    [samples, shown, quantity, system],
  );
  const timeAxis = useMemo(() => timeAxisFor(samples), [samples]);
  const labelled = useMemo(
    () => labelsThatFit(transitions, (timeAxis.max ?? 0) - (timeAxis.min ?? 0), labelWidth),
    [transitions, timeAxis, labelWidth],
  );
  const transitionLines = useMemo(
    () =>
      transitions.map((transition, index) => ({
        name: transition.state,
        xAxis: transition.timestampMs,
        lineStyle: { color: 'rgba(137,151,169,.22)', type: 'dashed', width: 1 },
        label: { show: labelled[index], formatter: transition.state, color: axisColor, fontSize: 12 },
      })),
    [transitions, labelled],
  );

  useEffect(() => {
    if (!elementRef.current) return;
    const chart = echarts.init(elementRef.current, undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    chart.setOption({
      animation: false,
      grid: { left: 55, right: 18, top: 22, bottom: 30, containLabel: false },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#101b2b',
        borderColor: 'rgba(150,180,220,.22)',
        borderWidth: 1,
        textStyle: { color: '#f2f6fa', fontFamily: 'Segoe UI', fontSize: 12 },
        axisPointer: { lineStyle: { color: '#76a9ff', width: 1 } },
        valueFormatter: (value: unknown) => `${value} ${unit}`,
      },
      xAxis: {
        type: 'value',
        min: timeAxis.min,
        max: timeAxis.max,
        axisPointer: { label: { formatter: ({ value }: { value: unknown }) => timeAxis.format(Number(value)) } },
        axisLine: { lineStyle: { color: 'rgba(150,180,220,.15)' } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: axisColor, fontSize: 12, formatter: (value: number) => timeAxis.format(value) },
      },
      yAxis: {
        type: 'value',
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 12 },
        splitLine: { lineStyle: { color: 'rgba(150,180,220,.07)' } },
      },
      series: seriesData.map((item, index) => ({
        name: item.label,
        type: 'line',
        showSymbol: false,
        connectNulls: false,
        sampling: 'lttb',
        data: item.data,
        lineStyle: { color: item.color, width: index ? 1.5 : 2 },
        itemStyle: { color: item.color },
        emphasis: { disabled: true },
        markLine: index ? undefined : { silent: true, symbol: 'none', data: transitionLines },
      })),
    });
    const resize = () => chart.resize();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
    observer?.observe(elementRef.current);
    window.addEventListener('resize', resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      chartRef.current = null;
      chart.dispose();
    };
  }, [seriesData, timeAxis, transitionLines, unit]);

  useEffect(() => {
    chartRef.current?.setOption({
      series: [
        {
          markLine: {
            silent: true,
            symbol: 'none',
            data: [
              ...transitionLines,
              { name: '', xAxis: cursor, lineStyle: { color: '#ff5c68', width: 1.5 }, label: { show: false } },
            ],
          },
        },
      ],
    });
  }, [cursor, transitionLines, seriesData]);
  const current = sampleAt(samples, cursor);
  return (
    <div className="telemetry-chart" ref={sizeRef}>
      <div className="telemetry-chart__readings">
        {series.map(item => {
          const reading = (
            <>
              <i style={{ background: item.color }} />
              {item.label}
              <strong>{formatValue(current && displayValue({ quantity }, current, item.key, system), unit)}</strong>
            </>
          );
          if (series.length === 1) return <span key={item.key}>{reading}</span>;
          const on = !hidden.has(item.key);
          return (
            <label key={item.key} className={on ? '' : 'is-off'}>
              <input
                type="checkbox"
                checked={on}
                disabled={on && shown.length === 1}
                onChange={() => toggle(item.key)}
                aria-label={`Show ${item.label}`}
              />
              {reading}
            </label>
          );
        })}
        {total && (
          <span>
            Total
            <strong>{formatValue(current && total(current), unit)}</strong>
          </span>
        )}
        {note && <small>{note}</small>}
      </div>
      <div className="telemetry-chart__canvas" ref={elementRef} role="img" aria-label={`${title} during the flight`} />
    </div>
  );
}

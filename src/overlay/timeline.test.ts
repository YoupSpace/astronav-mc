import { describe, expect, it } from 'vitest';
import type { FlightData, OverlaySettings } from '../types';
import { flightHasYaw, formatClock, overlayContent } from './render';
import { buildOverlayTimeline } from './timeline';

const settings: OverlaySettings = {
  layout: 'card',
  rocketName: 'ASTRONAV',
  showAltitude: true,
  showVelocity: false,
  showState: true,
  showAcceleration: false,
  showApogee: false,
  showTemperature: false,
  showPressure: false,
  showAttitude: false,
  showRoll: false,
  showPitch: false,
  showYaw: false,
  accent: '#7ee787',
  backgroundTransparency: 12,
  position: 'top-left',
};
const flight = (samples: FlightData['samples'], durationMs: number, startTimestampMs = 0): FlightData =>
  ({
    samples,
    analysis: {
      startTimestampMs,
      endTimestampMs: startTimestampMs + durationMs,
      durationMs,
      sampleCount: samples.length,
      stateTransitions: [],
      healthObservations: [],
      warnings: [],
    },
  }) as FlightData;
const total = (segments: { duration: number }[]) => segments.reduce((sum, segment) => sum + segment.duration, 0);
const rounded = (value: number) => Number(value.toFixed(6));

describe('overlayContent', () => {
  const data = flight(
    [
      { timestampMs: 1000, state: 'boost', altitudeM: 1 },
      { timestampMs: 1050, state: 'boost', altitudeM: 2 },
      { timestampMs: 1100, state: 'coast', altitudeM: 20.04 },
    ],
    1000,
    1000,
  );

  it('shows the state in capitals with fixed-format values', () => {
    expect(overlayContent(data, 2.12, 2, settings)).toEqual({
      title: 'ASTRONAV',
      state: 'COAST',
      rows: [{ label: 'ALTITUDE', value: '20.0', unit: 'm' }],
      clock: 'T+ 0:00.1',
      rockets: undefined,
    });
  });

  it('updates the values ten times per second, not at the 20 Hz log rate', () => {
    expect(overlayContent(data, 2.0, 2, settings)!.rows[0]!.value).toBe('1.0');
    expect(overlayContent(data, 2.07, 2, settings)!.rows[0]!.value).toBe('1.0');
    expect(overlayContent(data, 2.1, 2, settings)!.rows[0]!.value).toBe('20.0');
  });

  it('shows placeholders before launch and nothing after the log', () => {
    expect(overlayContent(data, 1.55, 2, settings)).toMatchObject({
      state: 'PRE-LAUNCH',
      rows: [{ value: '--' }],
      clock: 'T- 0:00.5',
    });
    expect(overlayContent(data, 3.01, 2, settings)).toBeUndefined();
    expect(overlayContent(data, 2.5, 2, { ...settings, showState: false })!.state).toBeUndefined();
  });

  it('puts the first boost of the log on the launch point', () => {
    const waiting = flight(
      [
        { timestampMs: 5000, state: 'idle', altitudeM: 0 },
        { timestampMs: 5950, state: 'idle', altitudeM: 0.2 },
        { timestampMs: 6050, state: 'boost', altitudeM: 1 },
        { timestampMs: 7050, state: 'coast', altitudeM: 90 },
      ],
      3000,
      5000,
    );
    waiting.analysis.firstBoostTimestampMs = 6050;
    const at = (time: number) => overlayContent(waiting, time, 10, settings);
    expect(at(8.9)).toMatchObject({ state: 'PRE-LAUNCH', clock: 'T- 0:01.1' });
    expect(at(9.5)).toMatchObject({ state: 'IDLE', clock: 'T- 0:00.5' });
    expect(at(10)).toMatchObject({ state: 'BOOST', clock: 'T+ 0:00.0', rows: [{ value: '1.0' }] });
    expect(at(11)).toMatchObject({ state: 'COAST', clock: 'T+ 0:01.0' });
    expect(at(11.9)).toBeDefined();
    expect(at(12)).toBeUndefined();
  });

  it('shows only the orientation rockets that are switched on', () => {
    const tilted = flight(
      [
        { timestampMs: 0, state: 'idle', rollDeg: -123.5, pitchDeg: 69.2, yawDeg: 12.5 },
        { timestampMs: 50, state: 'idle' },
      ],
      1000,
    );
    const all = { ...settings, showRoll: true, showPitch: true, showYaw: true };
    expect(overlayContent(tilted, 0.02, 0, all)!.rockets).toEqual({ roll: -123.5, pitch: 69.2, yaw: 12.5 });
    // Without an orientation reading the rockets stand upright.
    expect(overlayContent(tilted, 0.12, 0, all)!.rockets).toEqual({ roll: 0, pitch: 90, yaw: 0 });
    expect(overlayContent(tilted, 0.02, 0, { ...settings, showPitch: true })!.rockets).toEqual({ pitch: 69.2 });
    expect(overlayContent(tilted, 0.02, 0, settings)!.rockets).toBeUndefined();
  });

  it('leaves the yaw rocket out for logs without yaw', () => {
    const old = flight([{ timestampMs: 0, state: 'idle', rollDeg: -123.5, pitchDeg: 69.2 }], 1000);
    expect(flightHasYaw(old)).toBe(false);
    expect(overlayContent(old, 0.02, 0, { ...settings, showRoll: true, showYaw: true })!.rockets).toEqual({
      roll: -123.5,
    });
    expect(overlayContent(old, 0.02, 0, { ...settings, showYaw: true })!.rockets).toBeUndefined();
  });
});

describe('buildOverlayTimeline', () => {
  it('changes the overlay every update step and clears it after the log', () => {
    const samples = Array.from({ length: 20 }, (_, index) => ({
      timestampMs: 1000 + index * 50,
      state: 'COAST',
      altitudeM: index,
    }));
    const { frames, segments } = buildOverlayTimeline(flight(samples, 1000, 1000), 2, settings, 5);
    expect(frames[0]).toEqual({ index: 0 });
    expect(rounded(total(segments))).toBe(5);
    // 20 pre-launch ticks, 10 update steps during the 1 s log, then nothing until the video ends.
    expect(segments).toHaveLength(31);
    expect(segments.slice(20, 30).every(segment => rounded(segment.duration) === 0.1)).toBe(true);
    expect(segments.at(-1)).toEqual({ frame: 0, duration: 2 });
    expect(frames[segments[21]!.frame]!.content).toMatchObject({ rows: [{ value: '2.0' }], clock: 'T+ 0:00.1' });
  });

  it('counts down in tenths before launch', () => {
    const { frames, segments } = buildOverlayTimeline(
      flight([{ timestampMs: 0, state: 'BOOST' }], 100),
      0.3,
      settings,
      1,
    );
    const clocks = segments.map(segment => frames[segment.frame]!.content?.clock);
    expect(clocks.slice(0, 4)).toEqual(['T- 0:00.3', 'T- 0:00.2', 'T- 0:00.1', 'T+ 0:00.0']);
    expect(clocks.at(-1)).toBeUndefined();
  });

  it('exports the wait on the pad before the launch point, and starts inside it for an early launch', () => {
    const samples = Array.from({ length: 41 }, (_, index) => ({
      timestampMs: index * 50,
      state: index < 20 ? 'IDLE' : 'BOOST',
      altitudeM: index,
    }));
    const data = flight(samples, 2000);
    data.analysis.firstBoostTimestampMs = 1000;
    const contentAt = (launch: number, time: number) => {
      const { frames, segments } = buildOverlayTimeline(data, launch, settings, 6);
      expect(rounded(total(segments))).toBe(6);
      let start = 0;
      const segment = segments.find(({ duration }) => (start += duration) > time)!;
      return frames[segment.frame]!.content;
    };
    expect(contentAt(3, 1.95)).toMatchObject({ state: 'PRE-LAUNCH' });
    expect(contentAt(3, 2.95)).toMatchObject({ state: 'IDLE', clock: 'T- 0:00.1' });
    expect(contentAt(3, 3.05)).toMatchObject({ state: 'BOOST', clock: 'T+ 0:00.0' });
    expect(contentAt(3, 4.05)).toBeUndefined();
    // The video started after the log did.
    expect(contentAt(0.5, 0.05)).toMatchObject({ state: 'IDLE', clock: 'T- 0:00.5' });
    expect(contentAt(0.5, 0.55)).toMatchObject({ state: 'BOOST', clock: 'T+ 0:00.0' });
  });

  it('reuses one frame for content that comes back', () => {
    const { frames, segments } = buildOverlayTimeline(
      flight([{ timestampMs: 0, state: 'BOOST' }], 100),
      0,
      settings,
      0,
    );
    // The empty frame closes the timeline and is the same frame as before the log.
    expect(frames).toHaveLength(2);
    expect(segments.map(segment => segment.frame)).toEqual([1, 0]);
  });

  it('waits for the first sample when the log starts later than its first timestamp', () => {
    const { frames, segments } = buildOverlayTimeline(
      flight([{ timestampMs: 250, state: 'BOOST' }], 500),
      0,
      settings,
      1,
    );
    expect(segments[0]).toEqual({ frame: 0, duration: 0.25 });
    expect(frames[segments[1]!.frame]!.content!.clock).toBe('T+ 0:00.3');
  });

  it('cuts the timeline at the end of the video', () => {
    const samples = Array.from({ length: 200 }, (_, index) => ({
      timestampMs: index * 50,
      state: 'COAST',
      altitudeM: index,
    }));
    const { frames, segments } = buildOverlayTimeline(flight(samples, 10_000), 0, settings, 2);
    expect(rounded(total(segments))).toBe(2.1);
    expect(frames).toHaveLength(21);
  });
});

describe('formatClock', () => {
  it('carries rounded seconds into the minutes', () => {
    expect(formatClock(59.96, 0)).toBe('T+ 1:00.0');
    expect(formatClock(0, 119.97)).toBe('T- 2:00.0');
    expect(formatClock(65.34, 0)).toBe('T+ 1:05.3');
    expect(formatClock(0, 0)).toBe('T+ 0:00.0');
  });
});

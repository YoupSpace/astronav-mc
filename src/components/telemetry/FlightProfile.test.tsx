import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import FlightProfile from './FlightProfile';

const moment = (label: string, timestampMs: number, heightM: number) => ({
  label,
  timestampMs,
  timeS: timestampMs / 1000,
  heightM,
});
const line = (container: HTMLElement) =>
  [
    ...container
      .querySelector('path')!
      .getAttribute('d')!
      .matchAll(/(-?[\d.]+) (-?[\d.]+)/g),
  ].map(([, x, y]) => [Number(x), Number(y)] as const);

it('draws the line up to the apogee, however many rows the log has', () => {
  const samples = Array.from({ length: 60001 }, (_, index) => ({
    timestampMs: index,
    altitudeM: index === 30001 ? 200 : 100,
  }));
  const moments = [moment('Launch', 1000, 100), moment('Apogee', 30001, 200), moment('Landing', 59000, 100)];
  const { container } = render(<FlightProfile samples={samples} moments={moments} padAltitudeM={0} />);
  const highest = Math.min(...line(container).map(([, y]) => y));
  const dot = container.querySelectorAll<HTMLElement>('i')[1]!;
  expect(highest).toBeCloseTo(parseFloat(dot.style.top), 1);
});

it('shows the whole climb, inside the drawing, when the log stops in the coast', () => {
  const samples = Array.from({ length: 101 }, (_, index) => ({ timestampMs: index * 50, altitudeM: index * 2 }));
  const moments = [moment('Launch', 0, 0), moment('Burnout', 1000, 40)];
  const { container } = render(<FlightProfile samples={samples} moments={moments} padAltitudeM={0} />);
  const points = line(container);
  expect(points.at(-1)![0]).toBe(1000);
  expect(Math.min(...points.map(([, y]) => y))).toBeGreaterThan(0);
});

it('stops at the landing, also when the landing has no height', () => {
  const samples = [0, 50, 100, 0, 900].map((altitudeM, index) => ({ timestampMs: index * 5000, altitudeM }));
  const landing = { label: 'Landing', timestampMs: 15000, timeS: 15 };
  const moments = [moment('Launch', 0, 0), moment('Apogee', 10000, 100), landing];
  const { container } = render(<FlightProfile samples={samples} moments={moments} padAltitudeM={0} />);
  expect(new Set(line(container).map(([x]) => x)).size).toBe(4);
});

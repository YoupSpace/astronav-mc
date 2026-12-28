import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FlightData } from '../types';
import AlignmentTracks from './AlignmentTracks';

const flight = {
  samples: [
    { timestampMs: 5000, altitudeM: 0 },
    { timestampMs: 15000, altitudeM: 100 },
  ],
  analysis: { startTimestampMs: 5000, endTimestampMs: 15000, durationMs: 10000, firstBoostTimestampMs: 7000 },
} as FlightData;
const show = (props: Partial<Parameters<typeof AlignmentTracks>[0]> = {}) => {
  const onLaunchPoint = vi.fn();
  render(
    <AlignmentTracks
      flight={flight}
      videoDuration={40}
      videoTime={0}
      launchPoint={8}
      onSeek={vi.fn()}
      onLaunchPoint={onLaunchPoint}
      {...props}
    />,
  );
  return onLaunchPoint;
};

describe('AlignmentTracks', () => {
  it('starts the log before the launch point, by the wait on the pad', () => {
    show();
    const log = screen.getByRole('slider', { name: 'Launch in the video' });
    expect(log).toHaveStyle({ left: '15%', width: '25%' });
    expect(log).toHaveAttribute('aria-valuetext', '8 seconds');
  });

  it('moves the launch with the keyboard and keeps it in the video', () => {
    const onLaunchPoint = show({ launchPoint: 0.05 });
    const log = screen.getByRole('slider', { name: 'Launch in the video' });
    const press = (key: string, shiftKey = false) => fireEvent.keyDown(log, { key, shiftKey });
    press('ArrowRight');
    press('ArrowRight', true);
    press('ArrowLeft');
    press('End');
    press('a');
    expect(onLaunchPoint.mock.calls.map(([time]) => time)).toEqual([0.15, 1.05, 0, 40]);
  });

  it('cannot move the flight without a video', () => {
    show({ videoDuration: 0 });
    expect(screen.queryByRole('slider', { name: 'Launch in the video' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Video timeline' })).toBeDisabled();
  });
});

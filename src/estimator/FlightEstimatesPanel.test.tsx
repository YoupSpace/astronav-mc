import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FlightEstimatesPanel, { EstimateSummary, iniLines } from './FlightEstimatesPanel';
import type { Analysis } from '../types';

const base: Analysis = {
  startTimestampMs: 0,
  endTimestampMs: 1000,
  durationMs: 1000,
  sampleCount: 2,
  stateTransitions: [],
  healthObservations: [],
  warnings: [],
};
const flightSettings = { estimatedHeightM: 320, heightMarginM: 96, estimatedSpeedMps: 85, speedMarginMps: 26 };
const row = (label: string) => screen.getByText(label, { selector: '.estimate-row > p' }).parentElement!;

describe('FlightEstimatesPanel', () => {
  it('shows the settings, the flight and the suggestion side by side', () => {
    render(<FlightEstimatesPanel analysis={{ ...base, flightSettings }} flown={{ heightM: 285, speedMps: 80 }} />);
    expect(row('Height')).toHaveTextContent('Height inside margin285 mExpected 320 ± 96 m');
    expect(row('Speed')).toHaveTextContent('Speed inside margin80 m/sExpected 85 ± 26 m/s');
    expect(screen.getAllByRole('definition').map(item => item.textContent)).toEqual(['285 ± 86 m', '80 ± 24 m/s']);
    expect(screen.getByText('Based on this flight, for the same rocket and motor.')).toBeInTheDocument();
  });

  it('does not offer the estimates of an example flight for the settings of the user', () => {
    render(
      <FlightEstimatesPanel analysis={{ ...base, flightSettings }} flown={{ heightM: 285, speedMps: 80 }} example />,
    );
    expect(screen.getByText(/Do not use them for your own rocket/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy for Settings.ini' })).not.toBeInTheDocument();
  });

  it('says in a few words whether the flight stayed inside its estimates', () => {
    const flown = { heightM: 285, speedMps: 120 };
    const { rerender } = render(<EstimateSummary analysis={{ ...base, flightSettings }} flown={flown} />);
    expect(screen.getByText('inside margin').parentElement).toHaveTextContent('Height inside margin');
    expect(screen.getByText('Expected 320 ± 96 m')).toBeInTheDocument();
    expect(screen.getByText('above margin')).toHaveClass('is-too-fast');
    expect(screen.getByText('above margin').parentElement).toHaveTextContent('Speed above margin');
    rerender(
      <EstimateSummary analysis={{ ...base, flightSettings, logSummary: { BARO_CLIMB_M: '0.02' } }} flown={flown} />,
    );
    expect(screen.getByText(/barometer did not see the climb/)).toBeInTheDocument();
    rerender(<EstimateSummary analysis={base} flown={flown} />);
    expect(screen.getByText(/Not in this log/)).toBeInTheDocument();
  });

  it('warns when the rocket flew faster than estimated', () => {
    render(<FlightEstimatesPanel analysis={{ ...base, flightSettings }} flown={{ heightM: 450, speedMps: 120 }} />);
    expect(within(row('Height')).getByText('above margin')).toBeInTheDocument();
    expect(screen.getByText(/flew faster than expected\. Raise the speed estimate/)).toBeInTheDocument();
  });

  it('gives Settings.ini lines the Nano can read back, exact and without thousands separators', () => {
    expect(
      iniLines({ estimatedHeightM: 1200, heightMarginM: 360, estimatedSpeedMps: 85.5, speedMarginMps: 25.75 }),
    ).toEqual(['ESTIMATED_HEIGHT_M=1200', 'HEIGHT_MARGIN_M=360', 'ESTIMATED_SPEED_MPS=85.5', 'SPEED_MARGIN_MPS=25.75']);
  });

  it('shows enough of the flown value to match the verdict', () => {
    render(<FlightEstimatesPanel analysis={{ ...base, flightSettings }} flown={{ heightM: 300, speedMps: 111.4 }} />);
    expect(row('Speed')).toHaveTextContent('111.4 m/s');
  });

  it('shows the recorded estimates, without comparing or suggesting, when the barometer did not see the climb', () => {
    render(
      <FlightEstimatesPanel
        analysis={{ ...base, flightSettings, logSummary: { BARO_CLIMB_M: '0.02' } }}
        flown={{ heightM: 38, speedMps: 22.6 }}
      />,
    );
    expect(screen.queryByText(/margin/)).not.toBeInTheDocument();
    expect(screen.queryByText('Suggested estimates')).not.toBeInTheDocument();
    expect(screen.getByText(/The barometer did not see the climb, so this flight cannot/)).toBeInTheDocument();
    expect(screen.getByText('Estimates of this flight')).toBeInTheDocument();
    expect(screen.getAllByRole('definition').map(item => item.textContent)).toEqual(['320 ± 96 m', '85 ± 26 m/s']);
    expect(screen.getByRole('button', { name: 'Copy for Settings.ini' })).toHaveAttribute(
      'title',
      iniLines(flightSettings).join('\n'),
    );
  });

  it('copies the suggestion and leaves no timer behind when it goes away', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { unmount } = render(
      <FlightEstimatesPanel analysis={{ ...base, flightSettings }} flown={{ heightM: 285, speedMps: 80 }} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy for Settings.ini' }));
    });
    expect(writeText).toHaveBeenCalledWith(
      'ESTIMATED_HEIGHT_M=285\nHEIGHT_MARGIN_M=86\nESTIMATED_SPEED_MPS=80\nSPEED_MARGIN_MPS=24',
    );
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('explains logs without settings', () => {
    render(
      <FlightEstimatesPanel
        analysis={{ ...base, flightSettings: null, launchAltitudeM: null, maximumAltitudeM: 120 }}
      />,
    );
    expect(
      screen.getByText(
        'This log does not record its flight-estimate settings. Logs from newer Nano firmware include them, so update the Nano to compare future flights.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Suggested estimates')).not.toBeInTheDocument();
  });
});

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '../components/ui';
import { baroBlind } from '../replay/flightNumbers';
import { formatNumber } from '../utils/format';
import { useUnits, type Quantity } from '../units/units';
import type { Analysis } from '../types';
import { compareFlight, type Comparison } from './flightComparison';
import type { EstimatedSettings } from './flightModel';
import RangeBar, { verdictText } from './RangeBar';

const noSettingsText =
  'This log does not record its flight-estimate settings. Logs from newer Nano firmware include them, so update the Nano to compare future flights.';
const blindText = 'The barometer did not see the climb, so this flight cannot be compared with the estimates.';
const unknownText = 'The height and speed of this flight are unknown, so it cannot be compared with the estimates.';
const fasterText =
  'The rocket flew faster than expected. Raise the speed estimate, or real readings can be rejected as sensor glitches.';

// Exact and without thousands separators: the Nano cannot read "1,200" from Settings.ini.
const iniValue = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false });

/** The four settings as Settings.ini lines, so they can be copied back. */
export function iniLines(settings: EstimatedSettings): string[] {
  const rows: [string, number][] = [
    ['ESTIMATED_HEIGHT_M', settings.estimatedHeightM],
    ['HEIGHT_MARGIN_M', settings.heightMarginM],
    ['ESTIMATED_SPEED_MPS', settings.estimatedSpeedMps],
    ['SPEED_MARGIN_MPS', settings.speedMarginMps],
  ];
  return rows.map(([key, value]) => `${key}=${iniValue.format(value)}`);
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  // The timer lives in an effect, so it is cleared when the panel goes away before it fires.
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <Button variant="secondary" onClick={copy} title={text}>
      {copied ? <Check className="copied-mark" size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? 'Copied' : 'Copy for Settings.ini'}
    </Button>
  );
}

interface ListProps {
  title: string;
  text?: string;
  settings: EstimatedSettings;
  copy: boolean;
}

function EstimateList({ title, text, settings, copy }: ListProps) {
  const units = useUnits();
  const range = (quantity: Quantity, value: number, margin: number) =>
    `${formatNumber(units.show(quantity, value))} ± ${formatNumber(units.show(quantity, margin))} ${units.label(quantity)}`;
  return (
    <div className="flight-estimates__list">
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      <dl>
        <dt>Height</dt>
        <dd>{range('length', settings.estimatedHeightM, settings.heightMarginM)}</dd>
        <dt>Speed</dt>
        <dd>{range('speed', settings.estimatedSpeedMps, settings.speedMarginMps)}</dd>
      </dl>
      {copy && <CopyButton text={iniLines(settings).join('\n')} />}
    </div>
  );
}

interface Flown {
  heightM?: number;
  speedMps?: number;
}

const tooFast = (quantity: Quantity, { verdict }: Comparison) => quantity === 'speed' && verdict === 'above';

interface RowProps {
  label: string;
  quantity: Quantity;
  margin: number;
  comparison: Comparison;
  /** Show the flown value as well, where it is not next to the row already. */
  flown?: boolean;
}

function EstimateRow({ label, quantity, margin, comparison, flown }: RowProps) {
  const units = useUnits();
  const shown = (value: number) => formatNumber(units.show(quantity, value));
  return (
    <div className="estimate-row">
      <p>
        {label}{' '}
        <strong className={tooFast(quantity, comparison) ? 'is-too-fast' : `is-${comparison.verdict}`}>
          {verdictText[comparison.verdict].toLowerCase()}
        </strong>
      </p>
      {flown && (
        <b>
          {shown(comparison.flown)} <small>{units.label(quantity)}</small>
        </b>
      )}
      <RangeBar comparison={comparison} />
      <small>
        Expected {shown(comparison.estimate)} ± {shown(margin)} {units.label(quantity)}
      </small>
    </div>
  );
}

/** The flight against its estimates, short enough for the panel next to the charts. */
export function EstimateSummary({ analysis, flown }: { analysis: Analysis; flown: Flown }) {
  const settings = analysis.flightSettings;
  const { height, speed } = settings && !baroBlind(analysis) ? compareFlight(settings, flown) : {};
  return (
    <div className="estimate-summary">
      <h3>Flight estimates</h3>
      {settings && height && (
        <EstimateRow label="Height" quantity="length" margin={settings.heightMarginM} comparison={height} />
      )}
      {settings && speed && (
        <EstimateRow label="Speed" quantity="speed" margin={settings.speedMarginMps} comparison={speed} />
      )}
      {!height && !speed && (
        <small>
          {!settings
            ? 'Not in this log. Newer Nano firmware records them.'
            : baroBlind(analysis)
              ? 'Not compared: the barometer did not see the climb.'
              : 'Not compared: the height and speed are unknown.'}
        </small>
      )}
    </div>
  );
}

interface PanelProps {
  analysis: Analysis;
  /** Apogee above the pad and top speed of the climb, from the replay's flight numbers. */
  flown?: Flown;
  /** An example flight is from another rocket, so its values must not end up in the user's settings. */
  example?: boolean;
}

export default function FlightEstimatesPanel({ analysis, flown = {}, example = false }: PanelProps) {
  const settings = analysis.flightSettings;
  const blind = baroBlind(analysis);
  const { height, speed, suggested } = settings ? compareFlight(settings, blind ? {} : flown) : {};
  return (
    <section className="panel flight-estimates" aria-labelledby="flight-estimates-title">
      <h2 id="flight-estimates-title">Next flight</h2>
      {!settings && <p>{noSettingsText}</p>}
      {settings && blind && <p>{blindText}</p>}
      {settings && !blind && !height && !speed && <p>{unknownText}</p>}
      {settings && height && (
        <EstimateRow label="Height" quantity="length" margin={settings.heightMarginM} comparison={height} flown />
      )}
      {settings && speed && (
        <EstimateRow label="Speed" quantity="speed" margin={settings.speedMarginMps} comparison={speed} flown />
      )}
      {speed?.verdict === 'above' && <p className="is-warning">{fasterText}</p>}
      {suggested ? (
        <EstimateList
          title="Suggested estimates"
          text={
            example
              ? 'For the rocket of this example. Do not use them for your own rocket.'
              : 'Based on this flight, for the same rocket and motor.'
          }
          settings={suggested}
          copy={!example}
        />
      ) : (
        settings && <EstimateList title="Estimates of this flight" settings={settings} copy={!example} />
      )}
    </section>
  );
}

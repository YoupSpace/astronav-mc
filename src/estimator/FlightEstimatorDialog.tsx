import { useEffect, useMemo, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { Button } from '../components/ui';
import { useModalDialog } from '../components/ui/useModalDialog';
import HelpLink from '../help/HelpLink';
import { wiki } from '../help/wiki';
import { estimateSettings, type DragProfile, type EstimatedSettings, type EstimatorInputs } from './flightModel';
import { useUnits } from '../units/units';

const STORAGE_KEY = 'astronav.flightEstimator.inputs';

type NumberKey = 'liftoffMassG' | 'totalImpulseNs' | 'averageThrustN' | 'diameterMm' | 'propellantMassG';
type Draft = Record<NumberKey, string> & { drag: DragProfile };
const emptyDraft: Draft = {
  liftoffMassG: '',
  totalImpulseNs: '',
  averageThrustN: '',
  diameterMm: '',
  propellantMassG: '',
  drag: 'normal',
};

type InputField = { key: NumberKey; label: string; unit: string; max: number; placeholder?: string };
const requiredFields: InputField[] = [
  { key: 'liftoffMassG', label: 'Liftoff weight', unit: 'g', max: 100000 },
  { key: 'totalImpulseNs', label: 'Total impulse', unit: 'N·s', max: 100000 },
];
const optionalFields: InputField[] = [
  { key: 'averageThrustN', label: 'Average thrust', unit: 'N', max: 100000 },
  { key: 'diameterMm', label: 'Body diameter', unit: 'mm', max: 500, placeholder: '25' },
  { key: 'propellantMassG', label: 'Propellant weight', unit: 'g', max: 100000 },
];
const impulseClasses = [
  ['A', '1.26–2.5'],
  ['B', '2.5–5'],
  ['C', '5–10'],
  ['D', '10–20'],
  ['E', '20–40'],
  ['F', '40–80'],
  ['G', '80–160'],
];

const parseValue = (raw: string): number | null => {
  const normalized = raw.trim().replace(',', '.');
  return normalized === '' ? null : Number(normalized);
};

function loadDraft(): Draft {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Draft> | null;
    if (!stored || typeof stored !== 'object') return emptyDraft;
    const draft = { ...emptyDraft };
    for (const key of Object.keys(emptyDraft) as (keyof Draft)[]) {
      if (typeof stored[key] === 'string') (draft as Record<string, string>)[key] = stored[key];
    }
    if (!['sleek', 'normal', 'draggy'].includes(draft.drag)) draft.drag = 'normal';
    return draft;
  } catch {
    return emptyDraft;
  }
}

function saveDraft(draft: Draft) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* remembering inputs is only a convenience */
  }
}

/** Works out the flight-estimation settings from the rocket's weight and motor data. */
/** Whole numbers: the estimate is not more precise than that. */
const round = (value: number) => Math.round(value);

export default function FlightEstimatorDialog({
  onApply,
  onClose,
}: {
  onApply: (settings: EstimatedSettings) => void;
  onClose: () => void;
}) {
  const ref = useModalDialog();
  const units = useUnits();
  const [draft, setDraft] = useState<Draft>(loadDraft);
  useEffect(() => {
    saveDraft(draft);
  }, [draft]);

  const { errors, estimate } = useMemo(() => {
    const values = {} as Partial<Record<NumberKey, number>>;
    const errors = {} as Partial<Record<NumberKey, string>>;
    for (const { key, max } of [...requiredFields, ...optionalFields]) {
      const value = parseValue(draft[key]);
      if (value === null) continue;
      if (!Number.isFinite(value) || value <= 0) errors[key] = 'Enter a number greater than 0';
      else if (value > max) errors[key] = `Enter a number up to ${max}`;
      else values[key] = value;
    }
    if (
      values.propellantMassG !== undefined &&
      values.liftoffMassG !== undefined &&
      values.propellantMassG >= values.liftoffMassG
    ) {
      errors.propellantMassG = 'Must be less than the liftoff weight';
    }
    const ready =
      values.liftoffMassG !== undefined && values.totalImpulseNs !== undefined && Object.keys(errors).length === 0;
    const estimate = ready ? estimateSettings({ ...values, drag: draft.drag } as EstimatorInputs) : null;
    return { errors, estimate };
  }, [draft]);

  const renderField = ({ key, label, unit, placeholder }: InputField) => (
    <div className={`estimator-field${errors[key] ? ' estimator-field--error' : ''}`} key={key}>
      <label htmlFor={`estimator-${key}`}>{label}</label>
      <div className="estimator-field__control">
        <input
          id={`estimator-${key}`}
          inputMode="decimal"
          value={draft[key]}
          placeholder={placeholder}
          aria-invalid={Boolean(errors[key])}
          aria-describedby={errors[key] ? `estimator-${key}-error` : undefined}
          onChange={event => setDraft(previous => ({ ...previous, [key]: event.target.value }))}
        />
        <span>{unit}</span>
      </div>
      {errors[key] && (
        <small id={`estimator-${key}-error`} role="alert">
          {errors[key]}
        </small>
      )}
    </div>
  );

  return (
    <dialog
      ref={ref}
      className="about-dialog estimator-dialog"
      aria-labelledby="estimator-title"
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="estimator-dialog__body">
        <Button className="about-dialog__close" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
        <h2 id="estimator-title">
          <Calculator size={18} aria-hidden="true" />
          Estimate flight values
        </h2>
        <p>Enter your rocket and motor data. The estimate fills in the flight-estimation settings for you.</p>
        <div className="estimator-grid">{requiredFields.map(renderField)}</div>
        <details className="disclosure estimator-dialog__more">
          <summary>More accuracy (optional)</summary>
          <div className="disclosure__content estimator-grid">
            {optionalFields.map(renderField)}
            <div className="estimator-field">
              <label htmlFor="estimator-drag">Drag</label>
              <select
                id="estimator-drag"
                className="setting-select"
                value={draft.drag}
                onChange={event => setDraft(previous => ({ ...previous, drag: event.target.value as DragProfile }))}
              >
                <option value="sleek">Sleek</option>
                <option value="normal">Normal</option>
                <option value="draggy">Draggy</option>
              </select>
            </div>
          </div>
        </details>
        <details className="disclosure estimator-dialog__help">
          <summary>Where do I find this?</summary>
          <div className="disclosure__content">
            <ul>
              <li>
                <strong>Liftoff weight:</strong> weigh the rocket ready to fly, with the motor installed.
              </li>
              <li>
                <strong>Total impulse:</strong> listed on the shop page or the motor's data sheet.
              </li>
              <li>
                <strong>Motor code</strong>, for example <code>C6-5</code>: the letter is the impulse class, the first
                number is the average thrust in N and the last number is the delay in s.
              </li>
            </ul>
            <table className="estimator-classes">
              <thead>
                <tr>
                  <th scope="col">Class</th>
                  <th scope="col">Total impulse (N·s)</th>
                </tr>
              </thead>
              <tbody>
                {impulseClasses.map(([name, range]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>{range}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <HelpLink href={wiki.flightEstimator} label="Flight estimator help">
              More on the wiki
            </HelpLink>
          </div>
        </details>
        {estimate && (
          <section className="estimator-overview" aria-label="Expected flight">
            {estimate.liftsOff && estimate.applicable && (
              <dl>
                <div>
                  <dt>Expected apogee</dt>
                  <dd>
                    about {round(units.show('length', estimate.settings.estimatedHeightM))} {units.label('length')}{' '}
                    (range {round(units.show('length', estimate.apogeeLowM))}–
                    {round(units.show('length', estimate.apogeeHighM))} {units.label('length')})
                  </dd>
                </div>
                <div>
                  <dt>Expected top speed</dt>
                  <dd>
                    about {round(units.show('speed', estimate.settings.estimatedSpeedMps))} {units.label('speed')}
                  </dd>
                </div>
                {estimate.burnTimeS !== undefined && (
                  <div>
                    <dt>Burn time</dt>
                    <dd>{estimate.burnTimeS.toFixed(1)} s</dd>
                  </div>
                )}
                {estimate.thrustToWeight !== undefined && (
                  <div>
                    <dt>Thrust-to-weight</dt>
                    <dd>{estimate.thrustToWeight.toFixed(1)} : 1</dd>
                  </div>
                )}
              </dl>
            )}
            {estimate.warnings.length > 0 && (
              <ul className="estimator-warnings" role="status">
                {estimate.warnings.map(warning => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </section>
        )}
        <div className="estimator-dialog__actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {estimate?.liftsOff && estimate.applicable && (
            <Button type="button" onClick={() => onApply(estimate.settings)}>
              Use these values
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}

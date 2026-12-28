import type { OverlaySettings } from '../types';

/** Shown when the flight log has no ROCKET_NAME and none was typed. */
export const DEFAULT_ROCKET_NAME = 'ASTRONAV NANO';
const readouts = [
  { key: 'showAltitude', label: 'Altitude' },
  { key: 'showVelocity', label: 'Velocity' },
  { key: 'showAcceleration', label: 'Acceleration' },
  { key: 'showApogee', label: 'Estimated apogee drop' },
  { key: 'showTemperature', label: 'Temperature' },
  { key: 'showPressure', label: 'Pressure' },
  { key: 'showAttitude', label: 'Roll / pitch' },
  { key: 'showState', label: 'Flight state' },
  { key: 'showRoll', label: 'Roll rocket' },
  { key: 'showPitch', label: 'Pitch rocket' },
  { key: 'showYaw', label: 'Yaw rocket' },
] as const;

const layouts: Record<OverlaySettings['layout'], string> = {
  card: 'Telemetry card',
  center: 'Center mission',
  space: 'Mission strip',
  side: 'Side rail',
};
const positions: Record<OverlaySettings['position'], string> = {
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
};

export default function AppearancePanel({
  settings,
  onChange,
  rocketName,
  autoName,
  nameEdited,
  onNameEdited,
  yawMissing,
  hasYaw,
}: {
  settings: OverlaySettings;
  onChange: (change: Partial<OverlaySettings>) => void;
  rocketName: string;
  /** The name of the rocket in the log, or the default name. */
  autoName: string;
  nameEdited: boolean;
  onNameEdited: (edited: boolean) => void;
  /** The selected log has no yaw, which is different from no log. */
  yawMissing: boolean;
  hasYaw: boolean;
}) {
  return (
    <section className="panel overlay-appearance">
      <h2>Appearance</h2>
      <label className="overlay-field">
        <span>Rocket name</span>
        <input
          type="text"
          aria-describedby="overlay-name-hint"
          value={rocketName}
          maxLength={28}
          placeholder={DEFAULT_ROCKET_NAME}
          onChange={event => {
            onNameEdited(true);
            onChange({ rocketName: event.target.value.toUpperCase() });
          }}
        />
      </label>
      <p className="overlay-field__hint" id="overlay-name-hint">
        {nameEdited ? (
          <button type="button" className="link-button" onClick={() => onNameEdited(false)}>
            Use the name from the flight log
          </button>
        ) : autoName === DEFAULT_ROCKET_NAME ? (
          'Default name, until the flight log has one.'
        ) : (
          'From the flight log.'
        )}
      </p>
      <label className="overlay-field">
        <span>Overlay style</span>
        <select
          value={settings.layout}
          onChange={event => onChange({ layout: event.target.value as OverlaySettings['layout'] })}
        >
          {Object.entries(layouts).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="overlay-field">
        <span>Position</span>
        <select
          value={settings.position}
          onChange={event => onChange({ position: event.target.value as OverlaySettings['position'] })}
        >
          {Object.entries(positions).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="overlay-field">
        <span>Accent color</span>
        <input
          className="overlay-color"
          type="color"
          value={settings.accent}
          onChange={event => onChange({ accent: event.target.value })}
        />
      </label>
      <label className="overlay-field">
        <span>
          Transparency <strong>{settings.backgroundTransparency}%</strong>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={settings.backgroundTransparency}
          onChange={event => onChange({ backgroundTransparency: Number(event.target.value) })}
        />
      </label>
      <div className="overlay-checks">
        {readouts.map(({ key, label }) => {
          const unavailable = key === 'showYaw' && !hasYaw;
          return (
            <label
              key={key}
              title={
                unavailable && yawMissing
                  ? 'This log has no yaw. Logs from firmware newer than v1.2.4 record it.'
                  : undefined
              }
            >
              <input
                type="checkbox"
                checked={settings[key] && !unavailable}
                disabled={unavailable}
                onChange={event => onChange({ [key]: event.target.checked })}
              />
              {label}
            </label>
          );
        })}
      </div>
    </section>
  );
}

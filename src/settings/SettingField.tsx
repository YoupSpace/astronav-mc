import type { Field } from './fields';

export default function SettingField({
  field,
  value,
  error,
  warning,
  inactive,
  active,
  onSelect,
  onChange,
  onBlur,
}: {
  field: Field;
  value: string;
  error?: string;
  warning?: string;
  inactive: boolean;
  /** Its explanation is on screen. */ active: boolean;
  onSelect: () => void;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  // Only reference ids that are currently rendered.
  const describedBy =
    [active && 'setting-help', error && `${field.key}-error`, inactive && `${field.key}-inactive`]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div
      className={`device-setting${error ? ' device-setting--error' : ''}${inactive ? ' device-setting--inactive' : ''}${active ? ' is-active' : ''}`}
      onFocus={onSelect}
      onClick={onSelect}
    >
      <label htmlFor={field.key}>{field.label}</label>
      <div className="device-setting__control">
        {field.boolean ? (
          <select
            id={field.key}
            className="setting-select"
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            value={value}
            onChange={event => onChange(event.target.value)}
          >
            {!value && (
              <option value="" disabled>
                Not configured
              </option>
            )}
            <option value="true">Enabled</option>
            <option value="false">Disabled</option>
          </select>
        ) : field.options ? (
          <select
            id={field.key}
            className="setting-select"
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            value={value}
            onChange={event => onChange(event.target.value)}
          >
            {!value && (
              <option value="" disabled>
                Not configured
              </option>
            )}
            {field.options.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : field.text ? (
          <input
            id={field.key}
            className="setting-text"
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            value={value}
            maxLength={field.text.maxLength}
            onChange={event => onChange(event.target.value)}
            placeholder="No name"
            autoComplete="off"
            spellCheck={false}
          />
        ) : (
          <>
            <input
              id={field.key}
              disabled={inactive}
              aria-invalid={Boolean(error)}
              aria-describedby={describedBy}
              value={value}
              onChange={event => onChange(event.target.value)}
              onBlur={onBlur}
              inputMode="decimal"
              placeholder="Not configured"
            />
            <span>{field.unit}</span>
          </>
        )}
      </div>
      {error ? (
        <small id={`${field.key}-error`} className="device-setting__error" role="alert">
          {error}
        </small>
      ) : inactive ? (
        <small id={`${field.key}-inactive`}>Not used while Fire apogee pyro is disabled.</small>
      ) : (
        warning && <small className="device-setting__warning">{warning}</small>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calculator, RadioTower, RotateCcw, Save } from 'lucide-react';
import { api, errorCode, message } from '../api';
import { useDevice, useSettingsDocument } from '../api/queries';
import { Badge } from '../components/Badge';
import { Button, EmptyState, ErrorBox, Panel } from '../components/ui';
import { SettingsSkeleton } from '../components/skeletons';
import { useReveal } from '../components/ui/Skeleton';
import { useUnsavedSettings } from '../devices/unsavedSettings';
import { useUnappliedSettings } from '../devices/unappliedSettings';
import FlightEstimatorDialog from '../estimator/FlightEstimatorDialog';
import HelpLink from '../help/HelpLink';
import { wiki } from '../help/wiki';
import NextFlight from '../nextFlight/NextFlight';
import type { Settings, SettingsDocument } from '../types';
import { fromDisplay, useUnits } from '../units/units';
import { DeviceInfoPanels, mergeDebugInfo } from './DeviceInfoPanels';
import PyroMinimumDialog from './PyroMinimumDialog';
import SettingField from './SettingField';
import {
  displayText,
  fields,
  groups,
  inUnits,
  parseValue,
  rocketNameProblem,
  singleLedOptions,
  toForm,
  type Field,
  type FieldKey,
} from './fields';

export default function DeviceSettings() {
  const device = useDevice();
  const query = useSettingsDocument();
  const queryClient = useQueryClient();
  // A draft keeps the revision it was made on, so saving it never overwrites a newer change made elsewhere.
  const [{ form, revision }, setDraft] = useState<{
    form: Partial<Record<FieldKey, string>>;
    revision?: string;
    serial?: string | null;
  }>({
    form: {},
  });
  const edit = (values: Partial<Record<FieldKey, string>>) =>
    setDraft(draft => ({ ...draft, form: { ...draft.form, ...values } }));
  const [estimating, setEstimating] = useState(false);
  const [selected, setSelected] = useState<FieldKey>();
  const [pyroCorrected, setPyroCorrected] = useState<number | null>(null);
  const loaded = useRef<Record<FieldKey, string> | null>(null);
  const { system } = useUnits();
  const reveal = useReveal(query.isLoading);
  const show = (document: SettingsDocument) =>
    setDraft({
      form: toForm(document.settings, system),
      revision: document.revision,
      serial: document.profile.serialNumber,
    });
  const connectionId = device.error ? undefined : device.data?.connectionId;
  // A quick reconnect can go straight to new values, so losing the device drops the edits too.
  useEffect(() => {
    if (!connectionId) return;
    return () => {
      loaded.current = null;
    };
  }, [connectionId]);
  // A failed read keeps the old data, so a missing device also shows as an error here.
  const gone = !query.data || ['DEVICE_NOT_FOUND', 'DEVICE_DISCONNECTED'].includes(errorCode(query.error) ?? '');
  useEffect(() => {
    if (!query.data || gone) {
      // The device is gone, so its edits must not come back later or reach another one.
      loaded.current = null;
      setDraft({ form: {} });
      return;
    }
    const { settings, revision, profile } = query.data;
    const next = toForm(settings, system);
    const previous = loaded.current;
    loaded.current = next;
    // Only replace the form while it still shows the previously loaded values.
    setDraft(draft =>
      !previous || draft.serial !== profile.serialNumber || fields.every(({ key }) => draft.form[key] === previous[key])
        ? { form: next, revision, serial: profile.serialNumber }
        : draft,
    );
  }, [query.data, gone, system]);

  // Older firmware does not write every setting; hide and skip those.
  const singleLed = query.data?.statusLedCount === 1;
  const activeFields = fields
    .filter(({ key }) => !query.data?.missingSettings?.includes(key))
    .map(field =>
      field.key === 'ledMode' && singleLed
        ? {
            ...field,
            label: 'Status LED',
            options: singleLedOptions(query.data?.settings.ledMode ?? undefined),
          }
        : inUnits(field, system),
    );
  // Unchanged text keeps the stored value, so rounding is never an edit. Typed text is clamped
  // in metric, because 5 m shows as 16.4 ft, which is 4.9987 m.
  const toMetric = (field: Field, raw: string): number | null => {
    const value = parseValue(raw);
    if (!field.quantity || system === 'metric' || value == null || !Number.isFinite(value)) return value;
    if (
      query.data &&
      loaded.current &&
      raw === loaded.current[field.key] &&
      typeof query.data.settings[field.key] === 'number'
    )
      return query.data.settings[field.key] as number;
    const metric = fromDisplay(field.quantity, value, system);
    return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, metric));
  };
  const parsed = Object.fromEntries(
    fields.map(field => {
      const { key, boolean, options, text } = field;
      return [
        key,
        boolean
          ? form[key] === ''
            ? null
            : form[key] === 'true'
          : options
            ? form[key]
              ? form[key]
              : null
            : text
              ? (form[key] ?? '').trim()
              : toMetric(field, form[key] ?? ''),
      ];
    }),
  ) as unknown as Settings;
  const errors = Object.fromEntries(
    activeFields.map(({ key, min, max, boolean, options, text, quantity }) => {
      const value = quantity ? parseValue(form[key] ?? '') : parsed[key];
      if (text) return [key, rocketNameProblem(typeof value === 'string' ? value : '')];
      if (value == null)
        return [
          key,
          boolean
            ? 'Not configured on the device. Choose Enabled or Disabled before saving.'
            : options
              ? 'Not configured on the device. Choose an option before saving.'
              : 'A value is required before saving',
        ];
      if (boolean) return [key, ''];
      if (options) return [key, options.some(option => option.value === value) ? '' : 'Choose one of the options'];
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (min !== undefined && value < min) ||
        (max !== undefined && value > max)
      )
        return [key, `Enter a finite value from ${min}${max === undefined ? ' upward' : ` to ${max}`}`];
      return [key, ''];
    }),
  ) as Record<FieldKey, string>;
  // The form is empty until the loaded values are copied in; that is not an edit.
  const changed =
    query.data && Object.keys(form).length > 0
      ? activeFields.filter(
          ({ key, text }) => parsed[key] !== (text ? (query.data.settings[key] ?? '') : query.data.settings[key]),
        )
      : [];
  const dirty = changed.length > 0;
  const warnings = Object.fromEntries(
    activeFields.map(({ key, warning }) => {
      const value = parsed[key];
      return [key, warning && value != null ? warning(value) : undefined];
    }),
  ) as Partial<Record<FieldKey, string>>;
  // Lets the eject button warn before the device reload throws these edits away.
  const setUnsaved = useUnsavedSettings(state => state.setDirty);
  useEffect(() => {
    setUnsaved(dirty);
  }, [dirty, setUnsaved]);
  useEffect(() => () => setUnsaved(false), [setUnsaved]);
  const setUnapplied = useUnappliedSettings(state => state.setConnection);
  const saveSettings = useMutation({
    mutationFn: () => api.saveSettings(revision!, parsed),
    onSuccess: document => {
      queryClient.setQueryData(['settings'], document);
      show(document);
      setUnapplied(device.data?.connectionId);
      void queryClient.invalidateQueries({ queryKey: ['device'] });
    },
  });

  const [reloading, setReloading] = useState(false);
  const reload = async () => {
    setReloading(true);
    const { data, isSuccess } = await query.refetch();
    setReloading(false);
    if (!isSuccess) return;
    show(data);
    saveSettings.reset();
  };

  // A value below the minimum is never kept: set it back to 5 m and say so loudly.
  const correctPyroHeight = (): boolean => {
    const field = activeFields.find(({ key }) => key === 'minPyroFireHeightM');
    const value = parseValue(form.minPyroFireHeightM ?? '');
    if (!field || field.min == null || value == null || !Number.isFinite(value) || value >= field.min) return false;
    edit({ minPyroFireHeightM: String(field.min) });
    setPyroCorrected(value);
    return true;
  };

  const model = device.data?.model ?? 'flight computer';
  if (query.isLoading) return <SettingsSkeleton label={`Reading Settings.ini from the connected ${model}…`} />;
  // Ejecting or unplugging the Nano is not a fault. The settings can be read once more while the
  // eject is still finishing, which the backend refuses.
  if (['EJECT_IN_PROGRESS', 'DEVICE_NOT_FOUND'].includes(errorCode(query.error) ?? ''))
    return (
      <EmptyState
        icon={<RadioTower size={23} />}
        title="No flight computer connected"
        action={
          <HelpLink href={wiki.notDetected} label="Flight computer not detected?">
            Flight computer not detected?
          </HelpLink>
        }
      >
        <p>Connect a compatible flight computer in USB storage mode to view and change its settings.</p>
      </EmptyState>
    );
  if (query.error || !query.data)
    return (
      <ErrorBox>
        <strong>The settings could not be read.</strong> {message(query.error)}
      </ErrorBox>
    );
  const invalid = Object.values(errors).some(Boolean);
  // While a value is being typed and not valid yet, the drawing keeps the stored one.
  const planned = Object.fromEntries(
    activeFields.map(({ key }) => [key, errors[key] ? query.data.settings[key] : parsed[key]]),
  ) as Partial<Settings>;
  const explained = activeFields.find(({ key }) => key === selected);
  // With the apogee pyro disabled its height and delay do nothing: grey them out. A field with an
  // error stays editable, so it can always be fixed before saving.
  const inactive = (field: Field) => Boolean(field.pyro && form.firePyroApogee === 'false' && !errors[field.key]);
  return (
    <>
      {saveSettings.error && (
        <ErrorBox>
          {message(saveSettings.error)}
          {errorCode(saveSettings.error) === 'SETTINGS_CONFLICT' && (
            <>
              <Button size="small" variant="secondary" disabled={reloading} onClick={() => void reload()}>
                Reload device values
              </Button>
              <HelpLink href={wiki.settingsConflicts} label="About settings conflicts">
                About settings conflicts
              </HelpLink>
            </>
          )}
        </ErrorBox>
      )}
      <form
        className={`device-settings ${reveal}`}
        inert={reloading}
        onSubmit={event => {
          event.preventDefault();
          if (!correctPyroHeight()) saveSettings.mutate();
        }}
      >
        <Panel className="device-settings__fields">
          {groups
            .filter(group => activeFields.some(field => field.group === group))
            .map(group => (
              <section key={group}>
                <h2>{group}</h2>
                {activeFields
                  .filter(field => field.group === group)
                  .map(field => (
                    <SettingField
                      key={field.key}
                      field={field}
                      value={form[field.key] ?? ''}
                      error={errors[field.key]}
                      warning={warnings[field.key]}
                      inactive={inactive(field)}
                      active={selected === field.key}
                      onSelect={() => setSelected(field.key)}
                      onChange={value => edit({ [field.key]: value })}
                      onBlur={field.key === 'minPyroFireHeightM' ? correctPyroHeight : undefined}
                    />
                  ))}
              </section>
            ))}
        </Panel>
        <div className="device-settings__side">
          <Panel className="next-flight-panel">
            <div className="panel-head">
              <h2>Next flight</h2>
              <Button type="button" size="small" variant="secondary" onClick={() => setEstimating(true)}>
                <Calculator size={15} />
                Help me estimate
              </Button>
            </div>
            <NextFlight settings={planned} active={selected} />
          </Panel>
          <Panel className="setting-help">
            {explained ? (
              <>
                <h2>{explained.label}</h2>
                <p id="setting-help">
                  {explained.description}
                  {explained.range &&
                    ` Allowed: ${explained.range.replace('–', ' to ')}${explained.unit && ` ${explained.unit}`}.`}
                </p>
              </>
            ) : (
              <p>Select a setting to see what it does.</p>
            )}
            <HelpLink href={wiki.nanoSettings} label="All settings explained">
              All settings explained
            </HelpLink>
          </Panel>
          {dirty && (
            <div className="settings-actions">
              <Badge tone="warning">
                {changed.length} unsaved {changed.length === 1 ? 'change' : 'changes'}
              </Badge>
              <div className="actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saveSettings.isPending}
                  onClick={() => show(query.data)}
                >
                  <RotateCcw size={15} />
                  Reset changes
                </Button>
                <Button type="submit" disabled={invalid || saveSettings.isPending}>
                  <Save size={15} />
                  {saveSettings.isPending ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </form>
      {estimating && (
        <FlightEstimatorDialog
          onClose={() => setEstimating(false)}
          onApply={values => {
            edit(
              Object.fromEntries(
                Object.entries(values).map(([key, value]) => {
                  const field = fields.find(item => item.key === key);
                  return [key, field ? displayText(field, value, system) : String(value)];
                }),
              ),
            );
            setEstimating(false);
          }}
        />
      )}
      {pyroCorrected != null && (
        <PyroMinimumDialog entered={pyroCorrected} system={system} onClose={() => setPyroCorrected(null)} />
      )}
      <DeviceInfoPanels profile={query.data.profile} debug={mergeDebugInfo(query.data.debug, device.data?.debug)} />
    </>
  );
}

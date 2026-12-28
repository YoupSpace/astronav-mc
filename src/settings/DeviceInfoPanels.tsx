import { AlertTriangle, Check, X } from 'lucide-react';
import { Unknown } from '../components/ui';
import type { DebugInfo, Profile } from '../types';
import { useUnits } from '../units/units';
import { formatValue, humanize } from '../utils/format';

export function DeviceInfoPanels({ profile, debug }: { profile: Profile; debug: DebugInfo }) {
  const units = useUnits();
  const profileRows: Array<[string, unknown, string?]> = [
    ['Serial number', profile.serialNumber],
    ['Original firmware flash', profile.version],
    ['Current firmware version', profile.currentFirmwareVersion ?? profile.version],
    ['Checksum', profile.checksum],
    ['Flash stamp', profile.flashStamp],
    ['Last flash stamp', profile.lastFlashStamp ?? profile.flashStamp],
    ['Flight count', profile.flightCount],
    ['Log count', profile.logCount],
    ['Maximum flight altitude', units.show('length', profile.maxFlightAltitudeM), units.label('length')],
    ['Maximum flight speed', units.show('speed', profile.maxFlightSpeedMps), units.label('speed')],
    ['Last flight altitude', units.show('length', profile.lastFlightAltitudeM), units.label('length')],
    ['Last flight speed', units.show('speed', profile.lastFlightSpeedMps), units.label('speed')],
  ];
  const debugRows: Array<[string, unknown, string?]> = [
    ['Fault reason', debug.faultReason],
    ['Runtime mode', debug.runtimeMode],
    ['State', debug.state],
    ['Power mode', debug.powerMode],
    ['Input voltage', debug.vinVoltage, 'V'],
    ['Health bits', debug.healthBits],
    ['Healthy flag', debug.healthy],
    ['Warning flag', debug.warning],
    ['Critical flag', debug.critical],
  ];
  const renderValue = (value: unknown, unit?: string) =>
    typeof value === 'number' ? (
      formatValue(value, unit, 2)
    ) : typeof value === 'boolean' ? (
      value ? (
        'True'
      ) : (
        'False'
      )
    ) : (
      <Unknown value={value as string | null | undefined} suffix={unit ? ` ${unit}` : ''} />
    );
  return (
    <div className="settings-info-columns">
      <details className="disclosure">
        <summary>Advanced device info</summary>
        <div className="disclosure__content info-grid">
          {profileRows.map(([label, value, unit]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{renderValue(value, unit)}</strong>
            </div>
          ))}
        </div>
      </details>
      <details className="disclosure">
        <summary>Diagnostics</summary>
        <div className="disclosure__content">
          <div className="info-grid info-grid--debug">
            {debugRows.map(([label, value, unit]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{renderValue(value, unit)}</strong>
              </div>
            ))}
          </div>
          <div className="check-grid">
            {debug.checks.length ? (
              debug.checks.map(check => (
                <div
                  key={check.name}
                  className={
                    check.value == null
                      ? 'check check--unknown'
                      : check.value
                        ? 'check check--pass'
                        : 'check check--fail'
                  }
                >
                  {check.value == null ? (
                    <AlertTriangle size={15} />
                  ) : check.value ? (
                    <Check size={15} />
                  ) : (
                    <X size={15} />
                  )}
                  <span>{humanize(check.name)}</span>
                  <strong>{check.value == null ? 'Unknown' : check.value ? 'Pass' : 'Fail'}</strong>
                </div>
              ))
            ) : (
              <p className="unknown">No component checks were reported.</p>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}

export function mergeDebugInfo(primary: DebugInfo, fallback?: DebugInfo): DebugInfo {
  const checks =
    primary.checks.some(check => check.value != null) || !fallback?.checks.length ? primary.checks : fallback.checks;
  return {
    ...primary,
    faultReason: primary.faultReason ?? fallback?.faultReason,
    runtimeMode: primary.runtimeMode ?? fallback?.runtimeMode,
    state: primary.state ?? fallback?.state,
    powerMode: primary.powerMode ?? fallback?.powerMode,
    vinVoltage: primary.vinVoltage ?? fallback?.vinVoltage,
    healthBits: primary.healthBits ?? fallback?.healthBits,
    healthy: primary.healthy ?? fallback?.healthy,
    warning: primary.warning ?? fallback?.warning,
    critical: primary.critical ?? fallback?.critical,
    checks,
  };
}

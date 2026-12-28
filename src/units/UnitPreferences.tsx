import { useUnitStore, type UnitSystem } from './units';

export default function UnitPreferences() {
  const { system, setSystem } = useUnitStore();
  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>Units</h2>
        <p>
          How Mission Control shows heights, speeds and temperatures. The Nano itself always works in metric; Mission
          Control converts.
        </p>
      </div>
      <div className="settings-fields">
        <div className="setting-field">
          <div className="setting-field__copy">
            <div className="setting-field__label">
              <label htmlFor="unit-system">Units</label>
            </div>
            <small>Metric: m, m/s, °C. Imperial: ft, ft/s, °F.</small>
          </div>
          <div className="setting-field__control">
            <select
              id="unit-system"
              className="setting-select"
              value={system}
              onChange={event => setSystem(event.target.value as UnitSystem)}
            >
              <option value="metric">Metric</option>
              <option value="imperial">Imperial</option>
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}

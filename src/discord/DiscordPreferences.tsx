import { usePresencePreference } from './presence';

export default function DiscordPreferences() {
  const { enabled, setEnabled } = usePresencePreference();
  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>Discord</h2>
      </div>
      <div className="settings-fields">
        <div className="setting-field">
          <div className="setting-field__copy">
            <div className="setting-field__label">
              <label htmlFor="discord-presence">Show activity on Discord</label>
            </div>
            <small>Shares the current page and replayed flight name with the Discord app on this computer.</small>
          </div>
          <div className="setting-field__control">
            <label className="setting-toggle">
              <input
                id="discord-presence"
                type="checkbox"
                checked={enabled}
                onChange={event => setEnabled(event.target.checked)}
              />
              <span aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}

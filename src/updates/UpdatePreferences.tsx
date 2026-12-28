import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import packageJson from '../../package.json';
import { Button } from '../components/ui';
import { getAutoCheck, setAutoCheck } from './preferences';
import { useUpdateStore } from './store';

export default function UpdatePreferences() {
  const [auto, setAuto] = useState(getAutoCheck);
  const { status, update, error, check } = useUpdateStore();
  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>Updates</h2>
      </div>
      <div className="settings-fields">
        <div className="setting-field">
          <div className="setting-field__copy">
            <div className="setting-field__label">
              <label htmlFor="auto-update-check">Automatically check for updates</label>
            </div>
            <small>On startup.</small>
          </div>
          <div className="setting-field__control">
            <label className="setting-toggle">
              <input
                id="auto-update-check"
                type="checkbox"
                checked={auto}
                onChange={event => {
                  setAutoCheck(event.target.checked);
                  setAuto(event.target.checked);
                }}
              />
              <span aria-hidden="true">{auto ? 'On' : 'Off'}</span>
            </label>
          </div>
        </div>
        <div className="setting-field">
          <div className="setting-field__copy">
            <div className="setting-field__label">
              <span>Check now</span>
            </div>
            <small aria-live="polite">
              {status === 'checking'
                ? 'Checking…'
                : status === 'upToDate'
                  ? 'You have the latest version.'
                  : status === 'available' && update
                    ? `Version ${update.version} is available.`
                    : status === 'error'
                      ? error
                      : `Current version ${packageJson.version}.`}
            </small>
          </div>
          <div className="setting-field__control">
            <Button
              size="small"
              variant="secondary"
              disabled={status === 'checking' || status === 'downloading'}
              onClick={() => void check(true)}
            >
              <RefreshCw size={14} />
              Check for updates
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

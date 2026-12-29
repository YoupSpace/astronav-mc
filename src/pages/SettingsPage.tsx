import { useState } from 'react';
import { Cpu, MonitorCog } from 'lucide-react';
import { useDevice } from '../api/queries';
import { SectionHeader } from '../components/ui';
import DiscordPreferences from '../discord/DiscordPreferences';
import ExampleFlightsPreference from '../flights/ExampleFlightsPreference';
import DeviceSettings from '../settings/DeviceSettings';
import { wiki } from '../help/wiki';
import UnitPreferences from '../units/UnitPreferences';
import UpdatePreferences from '../updates/UpdatePreferences';

type SettingsTab = 'device' | 'application';

export default function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('device');
  const device = useDevice();
  return (
    <>
      <SectionHeader
        title="Settings"
        help={tab === 'device' ? wiki.deviceSettings : undefined}
        action={
          <div className="page-tabs" role="tablist" aria-label="Settings section">
            <button role="tab" aria-selected={tab === 'device'} onClick={() => setTab('device')}>
              <Cpu size={16} />
              {(!device.error && device.data?.model) || 'Flight computer'}
            </button>
            <button role="tab" aria-selected={tab === 'application'} onClick={() => setTab('application')}>
              <MonitorCog size={16} />
              Application
            </button>
          </div>
        }
      />
      <div role="tabpanel">{tab === 'device' ? <DeviceSettings /> : <ApplicationSettings />}</div>
    </>
  );
}

function ApplicationSettings() {
  return (
    <div className="settings-form">
      <UnitPreferences />
      <UpdatePreferences />
      <ExampleFlightsPreference />
      <DiscordPreferences />
    </div>
  );
}

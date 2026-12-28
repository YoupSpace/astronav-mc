import { beforeEach, describe, expect, it } from 'vitest';
import { describePresence, usePresencePreference } from './presence';

describe('describePresence', () => {
  it('names the replayed flight and its apogee', () => {
    expect(describePresence('/replay/local/abc', { name: 'Flight_001.csv', maximumAltitudeM: 1234.4 })).toEqual({
      details: 'Replaying Flight_001',
      state: 'Apogee 1,234 m',
    });
  });
  it('falls back while replay data loads', () => {
    expect(describePresence('/replay/device/abc')).toEqual({ details: 'Replaying a flight', state: undefined });
  });
  it('describes the other pages', () => {
    expect(describePresence('/').details).toBe('At mission control');
    expect(describePresence('/flights').details).toBe('Browsing flights');
    expect(describePresence('/overlay').details).toBe('Building a video overlay');
    expect(describePresence('/settings').details).toBe('Configuring settings');
  });
});

describe('presence preference', () => {
  beforeEach(() => localStorage.clear());
  it('defaults to off', () => expect(usePresencePreference.getState().enabled).toBe(false));
  it('persists the opt-in', () => {
    usePresencePreference.getState().setEnabled(true);
    expect(localStorage.getItem('astronav.discord.enabled')).toBe('true');
    expect(usePresencePreference.getState().enabled).toBe(true);
  });
});

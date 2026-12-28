const KEY = 'astronav.updates.autoCheck';

export function getAutoCheck(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setAutoCheck(value: boolean): void {
  try {
    localStorage.setItem(KEY, String(value));
  } catch {
    // Preference is a convenience; ignore unavailable storage.
  }
}

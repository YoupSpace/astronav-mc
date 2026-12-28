import { X } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '../components/ui';
import { getAutoCheck } from './preferences';
import { useUpdateStore } from './store';

const AUTO_CHECK_DELAY_MS = 5000;

function percent(downloaded: number, total?: number | null) {
  return total ? ` (${Math.min(100, Math.round((downloaded / total) * 100))}%)` : '';
}

export default function UpdateBanner() {
  const { status, update, progress, error, dismissed, check, install, dismiss } = useUpdateStore();

  useEffect(() => {
    if (!getAutoCheck()) return;
    const timer = window.setTimeout(() => void check(false), AUTO_CHECK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [check]);

  if (dismissed || !update || !['available', 'downloading', 'blocked', 'error'].includes(status)) return null;

  return (
    <div className={`update-banner update-banner--${status}`} role="status" aria-live="polite">
      <span className="update-banner__text">
        {status === 'available' && `Version ${update.version} is available.`}
        {status === 'downloading' &&
          `Downloading ${update.version}${percent(progress?.downloaded ?? 0, progress?.total)}`}
        {(status === 'blocked' || status === 'error') && error}
      </span>
      {status === 'available' && (
        <Button size="small" onClick={() => void install()}>
          Install
        </Button>
      )}
      {(status === 'blocked' || status === 'error') && (
        <Button size="small" variant="secondary" onClick={() => void install()}>
          Try again
        </Button>
      )}
      {status !== 'downloading' && (
        <Button size="icon" variant="ghost" aria-label="Dismiss update notice" onClick={dismiss}>
          <X size={16} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

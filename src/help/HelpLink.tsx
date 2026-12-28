import type { ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { openExternal } from './wiki';

/** A small help icon (with optional text) that opens a wiki page in the browser. */
export default function HelpLink({ href, label, children }: { href: string; label: string; children?: ReactNode }) {
  return (
    <a
      className="help-link"
      href={href}
      onClick={openExternal}
      title={`${label} (opens the wiki)`}
      aria-label={children ? undefined : `${label} (opens the wiki)`}
    >
      <CircleHelp size={15} aria-hidden="true" />
      {children}
    </a>
  );
}

import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  CodeXml,
  Download,
  ExternalLink,
  Globe,
  LifeBuoy,
  Rocket,
  Scale,
  X,
} from 'lucide-react';
import { openExternal, wiki } from '../help/wiki';
import packageJson from '../../package.json';
import { Button } from './ui';
import { Bone, Skeleton } from './ui/Skeleton';
import { useModalDialog } from './ui/useModalDialog';

const credits = [
  ['Made by', 'Youp Houtkamp and Noah Bozkurt'],
  ['Built with', 'Tauri, React, ECharts, Lucide, TanStack Query and Zustand'],
  ['Video export', 'FFmpeg, when installed (not included)'],
];

const links = [
  { label: 'Wiki', href: wiki.overview, icon: BookOpen },
  { label: 'Support', href: 'https://youpspace.com/support/', icon: LifeBuoy },
  { label: 'Releases', href: 'https://github.com/YoupSpace/astronav-mc/releases', icon: Download },
  { label: 'Source code', href: 'https://github.com/YoupSpace/astronav-mc', icon: CodeXml },
  { label: 'Website', href: 'https://youpspace.com', icon: Globe },
];

export default function AboutDialog({ onClose }: { onClose: () => void }) {
  const ref = useModalDialog();
  const [showNotices, setShowNotices] = useState(false);
  const [notices, setNotices] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const openNotices = () => {
    setShowNotices(true);
    if (notices !== null) return;
    setFailed(false);
    import('../../THIRD_PARTY_NOTICES.txt?raw').then(
      module => setNotices(module.default),
      () => setFailed(true),
    );
  };
  return (
    <dialog
      ref={ref}
      className="about-dialog"
      aria-labelledby="about-title"
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="about-window">
        <Button className="about-dialog__close" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
        {showNotices ? (
          <>
            <header className="about-window__head">
              <Button variant="ghost" size="icon" aria-label="Back" autoFocus onClick={() => setShowNotices(false)}>
                <ArrowLeft size={16} />
              </Button>
              <h2 id="about-title">Third-party licenses</h2>
            </header>
            {failed ? (
              <p className="unknown">The license list could not be loaded.</p>
            ) : notices === null ? (
              <Skeleton label="Loading licenses…">
                <div className="about-window__notices skeleton__fields">
                  {[80, 95, 60, 90, 70, 85].map(width => (
                    <Bone key={width} width={`${width}%`} />
                  ))}
                </div>
              </Skeleton>
            ) : (
              <pre className="about-window__notices credits-notices" tabIndex={0}>
                {notices}
              </pre>
            )}
          </>
        ) : (
          <>
            <header className="about-window__intro">
              <div className="about-dialog__mark" aria-hidden="true">
                <Rocket size={28} strokeWidth={1.7} />
              </div>
              <h2 id="about-title">AstroNav Mission Control</h2>
              <p>Version {packageJson.version}</p>
              <p>
                Desktop companion for the AstroNav flight computer. Configure your device, review flights and export
                telemetry overlays.
              </p>
            </header>
            <ul className="about-window__links">
              {links.map(({ label, href, icon: Icon }) => (
                <li key={href}>
                  <a href={href} onClick={openExternal}>
                    <Icon size={16} aria-hidden="true" />
                    {label}
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </li>
              ))}
              <li>
                <button type="button" onClick={openNotices}>
                  <Scale size={16} aria-hidden="true" />
                  Third-party licenses
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </li>
            </ul>
            <dl className="about-window__credits">
              {credits.map(([term, value]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p className="about-window__legal">© 2026 YoupSpace · GPL-3.0</p>
          </>
        )}
      </div>
    </dialog>
  );
}

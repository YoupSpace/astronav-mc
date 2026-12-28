import { Archive, Clapperboard, Gauge, Info, Rocket, Settings } from 'lucide-react';
import { useState, type AnimationEvent } from 'react';
import { matchPath, NavLink, useLocation } from 'react-router-dom';
import packageJson from '../../../package.json';
import { replayRoute } from '../../discord/presence';
import AboutDialog from '../AboutDialog';

const items = [
  { to: '/', label: 'Overview', icon: Gauge, end: true },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
  { to: '/flights', label: 'Flights', icon: Archive, end: false },
  { to: '/overlay', label: 'Overlay studio', icon: Clapperboard, end: false },
];

export default function Sidebar() {
  const [launching, setLaunching] = useState(false);
  const [about, setAbout] = useState(false);
  const inReplay = Boolean(matchPath(replayRoute, useLocation().pathname));
  const endLaunch = (event: AnimationEvent<HTMLSpanElement>) => {
    if (event.target === event.currentTarget) setLaunching(false);
  };
  return (
    <aside className="sidebar">
      <NavLink
        className={`brand-mark${launching ? ' brand-mark--launching' : ''}`}
        to="/"
        aria-label="AstroNav overview"
        title="AstroNav"
        onClick={() => setLaunching(true)}
      >
        <span className="brand-mark__rocket" onAnimationEnd={endLaunch}>
          <i className="brand-mark__trail" aria-hidden="true" />
          <Rocket size={22} strokeWidth={1.7} aria-hidden="true" />
        </span>
        {launching && (
          <span className="brand-mark__smoke" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
      </NavLink>
      <nav className="sidebar__nav" aria-label="Primary navigation">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            aria-label={label}
            title={label}
            className={({ isActive }) =>
              `sidebar__link${isActive || (inReplay && to === '/flights') ? ' sidebar__link--active' : ''}`
            }
          >
            <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <button
        type="button"
        className="sidebar__link sidebar__about"
        aria-label="About"
        title="About"
        onClick={() => setAbout(true)}
      >
        <Info size={21} strokeWidth={1.7} aria-hidden="true" />
        <span>About</span>
      </button>
      <div className="sidebar__footer" title={`AstroNav Mission Control ${packageJson.version}`}>
        v{packageJson.version}
      </div>
      {about && <AboutDialog onClose={() => setAbout(false)} />}
    </aside>
  );
}

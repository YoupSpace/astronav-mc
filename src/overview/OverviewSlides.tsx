import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { message } from '../api';
import { useDeviceFlights, useFlight, useLibrary, useSettingsDocument } from '../api/queries';
import { Button, ErrorBox, Metric } from '../components/ui';
import { Bone } from '../components/ui/Skeleton';
import { mergeFlights } from '../flights/entries';
import NextFlight from '../nextFlight/NextFlight';
import { flightNumbers } from '../replay/flightNumbers';
import { useUnits } from '../units/units';
import { formatNumber, formatTime } from '../utils/format';
import { AltitudeBars, AltitudeOverTime, EstimateChart } from './charts';
import { estimatedFlights, flownFlights, highest, type Estimated, type FlownFlight } from './flights';

/** More columns than this do not fit next to each other in the smallest window. */
const SHOWN = 8;
const SLIDE_MS = 8000;

const recent = (shown: number, all: number) =>
  all === 1 ? 'One flight' : shown < all ? `The last ${shown} of ${all} flights` : `All ${all} flights`;

function Slide({
  title,
  text,
  to,
  action,
  children,
}: {
  title: string;
  text: string;
  to: string;
  action: string;
  children: ReactNode;
}) {
  return (
    <>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
        <Link className="button button--secondary button--medium" to={to}>
          {action}
        </Link>
      </div>
      {children}
    </>
  );
}

function NextFlightSlide() {
  const settings = useSettingsDocument();
  return (
    <Slide
      title="Next flight"
      text="What the flight computer expects with its current settings. A sketch, not a simulation."
      to="/settings"
      action="Change settings"
    >
      {settings.data ? (
        <NextFlight settings={settings.data.settings} />
      ) : settings.isLoading ? (
        <Bone height="100%" />
      ) : (
        <ErrorBox>{message(settings.error)}</ErrorBox>
      )}
    </Slide>
  );
}

function HighestFlight({ best }: { best: FlownFlight }) {
  const units = useUnits();
  const flight = useFlight(best.source, best.id);
  const numbers = flight.data && flightNumbers(flight.data.samples, flight.data.analysis);
  const metric = (label: string, value: number | null | undefined, unit: string, digits = 1) => (
    <Metric
      label={label}
      value={flight.isLoading ? <Bone width={60} height={24} /> : (formatNumber(value, digits) ?? 'Unknown')}
      unit={flight.isLoading || value == null ? undefined : unit}
    />
  );
  return (
    <Slide
      title="Highest flight"
      text={`${best.label}, ${best.source === 'local' ? 'from the local library' : 'on the flight computer'}.`}
      to={`/replay/${best.source}/${best.id}`}
      action="Open replay"
    >
      <div className="flight-metrics">
        {metric('Altitude', units.show('length', best.apogeeM), units.label('length'))}
        {metric('Max speed', units.show('speed', numbers?.maxSpeedMps), units.label('speed'))}
        {metric('Max acceleration', flight.data?.analysis.maximumAccelerationG, 'g')}
        {metric('Flight time', numbers?.flightTimeS, 's')}
      </div>
      {flight.data ? (
        <AltitudeOverTime samples={flight.data.samples} analysis={flight.data.analysis} />
      ) : flight.isLoading ? (
        <Bone height="100%" />
      ) : (
        <ErrorBox>{message(flight.error)}</ErrorBox>
      )}
    </Slide>
  );
}

function AltitudePerFlight({ flights, best }: { flights: FlownFlight[]; best?: FlownFlight }) {
  const units = useUnits();
  const shown = flights.slice(-SHOWN);
  const average = flights.reduce((sum, flight) => sum + flight.apogeeM, 0) / flights.length;
  const timed = flights.filter(flight => flight.flightTimeMs != null);
  const total = timed.reduce((sum, flight) => sum + flight.flightTimeMs!, 0);
  const length = (value: number) => formatNumber(units.show('length', value));
  return (
    <Slide
      title="Altitude per flight"
      text={`${recent(shown.length, flights.length)} with a known altitude.`}
      to="/flights"
      action="Browse flights"
    >
      <div className="flight-metrics">
        <Metric label="Highest" value={best && length(best.apogeeM)} unit={units.label('length')} />
        <Metric label="Average" value={length(average)} unit={units.label('length')} />
        {timed.length > 0 && <Metric label="Total flight time" value={formatTime(total)} unit="min" />}
      </div>
      <AltitudeBars flights={shown} best={best} />
    </Slide>
  );
}

function Estimates({ flights }: { flights: Estimated[] }) {
  const shown = flights.slice(-SHOWN);
  const average = flights.reduce((sum, { difference }) => sum + difference, 0) / flights.length;
  const text = formatNumber(average, 0) ?? '0';
  return (
    <Slide
      title="Estimates against flights"
      text={`${recent(shown.length, flights.length)} with an estimate. The band is the altitude margin you set.`}
      to="/settings"
      action="Change settings"
    >
      <div className="flight-metrics">
        <Metric label="Inside margin" value={`${flights.filter(({ inside }) => inside).length} of ${flights.length}`} />
        <Metric label="Average difference" value={average > 0 && text !== '0' ? `+${text}` : text} unit="%" />
      </div>
      <EstimateChart flights={shown} />
    </Slide>
  );
}

/** The next flight first, then what the earlier flights say. The slides move on alone, but not while the user points at them. */
export default function OverviewSlides({ serial }: { serial?: string | null }) {
  const onDevice = useDeviceFlights();
  const library = useLibrary();
  const [current, setCurrent] = useState('Next flight');
  const [direction, setDirection] = useState('');
  const [leaving, setLeaving] = useState<string>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const loading = onDevice.isLoading || library.isLoading;
  const flights = loading ? [] : flownFlights(mergeFlights(onDevice.data, library.data), serial);
  const best = highest(flights);
  const estimated = estimatedFlights(flights);
  const slides: [string, ReactNode][] = [['Next flight', <NextFlightSlide />]];
  if (best) slides.push(['Highest flight', <HighestFlight best={best} />]);
  if (flights.length > 1) slides.push(['Altitude per flight', <AltitudePerFlight flights={flights} best={best} />]);
  if (estimated.length) slides.push(['Estimates against flights', <Estimates flights={estimated} />]);
  const index = Math.max(
    0,
    slides.findIndex(([title]) => title === current),
  );
  const [title] = slides[index]!;
  const go = (next: number) => {
    if (next === index) return;
    setLeaving(title);
    setDirection(next < index ? 'back' : 'forward');
    setCurrent(slides[(next + slides.length) % slides.length]![0]);
  };
  const following = slides[(index + 1) % slides.length]![0];
  useEffect(() => {
    if (paused || following === title || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setTimeout(() => {
      setLeaving(title);
      setDirection('forward');
      setCurrent(following);
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [paused, title, following]);
  return (
    <section
      className="panel overview-slides"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      // A click also gives focus, and that must not stop the slides after the mouse leaves.
      onFocus={event => event.target.matches(':focus-visible') && setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div className="overview-slides__stage">
        {slides
          .filter(([name]) => name === title || name === leaving)
          .map(([name, content]) => {
            const out = name !== title;
            return (
              <div
                key={name}
                className={`overview-slide${direction && ` overview-slide--${out ? 'out' : 'in'}-${direction}`}`}
                aria-hidden={out || undefined}
                inert={out}
                onAnimationEnd={event => out && event.target === event.currentTarget && setLeaving(undefined)}
              >
                {content}
              </div>
            );
          })}
      </div>
      {loading ? (
        <div className="slide-nav" />
      ) : (
        slides.length > 1 && (
          <nav className="slide-nav" aria-label="Overview slides">
            <Button variant="ghost" size="icon" aria-label="Previous slide" onClick={() => go(index - 1)}>
              <ChevronLeft size={18} />
            </Button>
            {slides.map(([name], position) => (
              <button
                key={name}
                type="button"
                className="slide-nav__dot"
                aria-label={name}
                title={name}
                aria-current={position === index}
                onClick={() => go(position)}
              />
            ))}
            <Button variant="ghost" size="icon" aria-label="Next slide" onClick={() => go(index + 1)}>
              <ChevronRight size={18} />
            </Button>
          </nav>
        )
      )}
      {!loading && (onDevice.error || library.error) && (
        <p className="overview-slides__missing">
          The {library.error ? 'local library' : 'logs on the flight computer'} could not be read, so flights can be
          missing here.
        </p>
      )}
    </section>
  );
}

import { sampleAt } from '../utils/samples';
import type { FlightData, OverlaySettings, Sample } from '../types';
import { toDisplay, unitLabel, type Quantity } from '../units/units';

// The preview and the MP4 export both draw with this function, so they always look the same.

export const OVERLAY_FONT_FAMILY = '"Cascadia Mono", monospace';
/** Values change at most this often, so numbers stay readable instead of flickering at the 20 Hz log rate. */
export const OVERLAY_UPDATE_MS = 100;

const TEXT = '#f2f6fa';
const MUTED = '#aab6c2';
const OUTLINE = 'rgba(0, 0, 0, 0.75)';
const PANEL_FILL = '5, 11, 5';

const fixed = (value: number | undefined, decimals: number) =>
  value == null || !Number.isFinite(value) ? '--' : value.toFixed(decimals);

export function formatClock(time: number, launchPoint: number) {
  // Round to tenths first so 59.96 s carries into the minutes.
  const tenths = Math.round(Math.abs(time - launchPoint) * 10);
  const seconds = tenths % 600;
  return `${time >= launchPoint ? 'T+' : 'T-'} ${Math.floor(tenths / 600)}:${String(Math.floor(seconds / 10)).padStart(2, '0')}.${seconds % 10}`;
}

export interface OverlayRow {
  label: string;
  value: string;
  unit: string;
}
/** Degrees per enabled rocket. Pitch is the angle above the horizon (90 = straight up); yaw is
 * the turn since launch and needs a yaw_deg column. */
export interface OverlayRockets {
  roll?: number;
  pitch?: number;
  yaw?: number;
}
/** What the overlay shows at one moment; identical content draws an identical frame. */
export interface OverlayContent {
  title: string;
  state?: string;
  rows: OverlayRow[];
  clock: string;
  rockets?: OverlayRockets;
}

/** The value rows a settings combination shows, in order, with the widest value each can take. */
function rowSpecs(settings: OverlaySettings) {
  const system = settings.units ?? 'metric';
  const unit = (quantity: Quantity) => unitLabel(quantity, system);
  const show = (quantity: Quantity, value: number | undefined) =>
    value == null ? undefined : toDisplay(quantity, value, system);
  const specs: { enabled: boolean; label: string; unit: string; widest: string; value: (sample: Sample) => string }[] =
    [
      {
        enabled: settings.showAltitude,
        label: 'ALTITUDE',
        unit: unit('length'),
        widest: system === 'metric' ? '-9999.9' : '-99999.9',
        value: sample => fixed(show('length', sample.altitudeM), 1),
      },
      {
        enabled: settings.showVelocity,
        label: 'VELOCITY',
        unit: unit('speed'),
        widest: system === 'metric' ? '-999.9' : '-9999.9',
        value: sample => fixed(show('speed', sample.verticalVelocityMps), 1),
      },
      {
        enabled: settings.showAcceleration,
        label: 'ACCEL',
        unit: 'g',
        widest: '99.99',
        value: sample => fixed(sample.accelerationG ? Math.hypot(...sample.accelerationG) : undefined, 2),
      },
      {
        enabled: settings.showApogee,
        label: 'APOGEE DROP',
        unit: unit('length'),
        widest: system === 'metric' ? '-999.9' : '-9999.9',
        value: sample => fixed(show('length', sample.estimatedApogeeDropM), 1),
      },
      {
        enabled: settings.showTemperature,
        label: 'TEMP',
        unit: unit('temperature'),
        widest: '-99.9',
        value: sample => fixed(show('temperature', sample.temperatureC), 1),
      },
      {
        enabled: settings.showPressure,
        label: 'PRESSURE',
        unit: 'hPa',
        widest: '9999.9',
        value: sample => fixed(sample.pressureHpa, 1),
      },
      {
        enabled: settings.showAttitude,
        label: 'ROLL / PITCH',
        unit: '°',
        widest: '-180 / -90',
        value: sample => `${fixed(sample.rollDeg, 0)} / ${fixed(sample.pitchDeg, 0)}`,
      },
    ];
  return specs.filter(spec => spec.enabled);
}

/** Time from the first row of the log to the launch: a log starts with the last moments on the pad. */
export function launchOffsetMs({ analysis }: FlightData) {
  return Math.max(0, (analysis.firstBoostTimestampMs ?? analysis.startTimestampMs) - analysis.startTimestampMs);
}

/** The overlay content at a video time, or undefined when nothing is shown (before the first sample, after the log). */
export function overlayContent(
  flight: FlightData,
  videoTime: number,
  launchPoint: number,
  settings: OverlaySettings,
): OverlayContent | undefined {
  const { samples, analysis } = flight;
  if (!samples.length) return undefined;
  const specs = rowSpecs(settings);
  const title = settings.rocketName.trim() || 'ASTRONAV NANO';
  const sinceLaunchMs = (videoTime - launchPoint) * 1000;
  const offsetMs = launchOffsetMs(flight);
  if (sinceLaunchMs < -offsetMs) {
    const rows = specs.map(spec => ({ label: spec.label, value: '--', unit: spec.unit }));
    return {
      title,
      state: settings.showState ? 'PRE-LAUNCH' : undefined,
      rows,
      clock: formatClock(Math.floor(videoTime * 10) / 10, launchPoint),
    };
  }
  const elapsedMs = sinceLaunchMs + offsetMs;
  if (elapsedMs > analysis.durationMs || analysis.startTimestampMs + elapsedMs < samples[0]!.timestampMs)
    return undefined;
  // Show the log in steps of OVERLAY_UPDATE_MS: the sample at the start of each step holds for the whole step.
  // The steps count from the launch, so the clock is exactly at zero there.
  const shownMs = Math.max(
    Math.floor(sinceLaunchMs / OVERLAY_UPDATE_MS) * OVERLAY_UPDATE_MS + offsetMs,
    samples[0]!.timestampMs - analysis.startTimestampMs,
  );
  const sample = sampleAt(samples, analysis.startTimestampMs + shownMs);
  if (!sample) return undefined;
  return {
    title,
    state: settings.showState ? (sample.state ?? 'UNKNOWN').toUpperCase() : undefined,
    rows: specs.map(spec => ({ label: spec.label, value: spec.value(sample), unit: spec.unit })),
    clock: formatClock((shownMs - offsetMs) / 1000, 0),
    rockets: orientationRockets(flight, sample, settings),
  };
}

const yawFlights = new WeakMap<FlightData, boolean>();
/** Whether the log has a yaw_deg column (firmware newer than v1.2.4); older logs show no yaw rocket. */
export function flightHasYaw(flight: FlightData) {
  let hasYaw = yawFlights.get(flight);
  if (hasYaw == null) {
    hasYaw = flight.samples.some(sample => sample.yawDeg != null);
    yawFlights.set(flight, hasYaw);
  }
  return hasYaw;
}

function orientationRockets(flight: FlightData, sample: Sample, settings: OverlaySettings): OverlayRockets | undefined {
  const rockets: OverlayRockets = {};
  if (settings.showRoll) rockets.roll = sample.rollDeg ?? 0;
  if (settings.showPitch) rockets.pitch = sample.pitchDeg ?? 90;
  if (settings.showYaw && flightHasYaw(flight)) rockets.yaw = sample.yawDeg ?? 0;
  return Object.keys(rockets).length ? rockets : undefined;
}

/** Font size of the value text for a frame size; export waits for the font at this size before rendering. */
export const overlayFontSize = (width: number, height: number) =>
  Math.max(14, Math.round(Math.min(width, height) * 0.036));

type Font = { size: number; weight: number };
const font = (context: CanvasRenderingContext2D, { size, weight }: Font) => {
  context.font = `${weight} ${size}px ${OVERLAY_FONT_FAMILY}`;
};
const measure = (context: CanvasRenderingContext2D, text: string, style: Font) => {
  font(context, style);
  return context.measureText(text).width;
};

/** Text with a dark outline, so it stays readable over a bright sky without a panel behind it. */
function text(
  context: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  style: Font,
  color: string,
  align: CanvasTextAlign = 'left',
) {
  font(context, style);
  context.textAlign = align;
  context.textBaseline = 'alphabetic';
  context.lineJoin = 'round';
  context.lineWidth = Math.max(2, style.size * 0.16);
  context.strokeStyle = OUTLINE;
  context.strokeText(value, x, y);
  context.fillStyle = color;
  context.fillText(value, x, y);
}

function panel(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  unit: number,
  settings: OverlaySettings,
) {
  const opacity = 1 - Math.min(100, Math.max(0, settings.backgroundTransparency)) / 100;
  context.beginPath();
  context.roundRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height), unit * 0.35);
  context.fillStyle = `rgba(${PANEL_FILL}, ${opacity})`;
  context.fill();
  context.lineWidth = Math.max(2, unit * 0.08);
  context.strokeStyle = settings.accent;
  context.stroke();
}

function drawRocket(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rotation: number,
  accent: string,
  label: string,
  labelFont: Font,
) {
  // A side view of a rocket pointing up, in units of `size`, centred on (x, y): nose cone,
  // body tube, two fins and a nozzle, each its own closed shape so the fill never crosses itself.
  const s = size;
  const body = new Path2D();
  body.moveTo(0, -0.5 * s);
  body.quadraticCurveTo(0.1 * s, -0.36 * s, 0.1 * s, -0.22 * s);
  body.lineTo(0.1 * s, 0.3 * s);
  body.lineTo(-0.1 * s, 0.3 * s);
  body.lineTo(-0.1 * s, -0.22 * s);
  body.quadraticCurveTo(-0.1 * s, -0.36 * s, 0, -0.5 * s);
  body.closePath();
  const fins = new Path2D();
  for (const side of [-1, 1]) {
    fins.moveTo(side * 0.1 * s, 0.08 * s);
    fins.lineTo(side * 0.24 * s, 0.3 * s);
    fins.lineTo(side * 0.24 * s, 0.4 * s);
    fins.lineTo(side * 0.1 * s, 0.3 * s);
    fins.closePath();
  }
  const nozzle = new Path2D();
  nozzle.moveTo(-0.06 * s, 0.3 * s);
  nozzle.lineTo(0.06 * s, 0.3 * s);
  nozzle.lineTo(0.075 * s, 0.38 * s);
  nozzle.lineTo(-0.075 * s, 0.38 * s);
  nozzle.closePath();
  context.save();
  context.translate(x, y);
  context.rotate((-rotation * Math.PI) / 180);
  context.lineJoin = 'round';
  context.lineWidth = Math.max(3, s * 0.05);
  context.strokeStyle = OUTLINE;
  for (const part of [fins, nozzle, body]) context.stroke(part);
  context.fillStyle = MUTED;
  context.fill(nozzle);
  context.fillStyle = accent;
  context.fill(fins);
  context.fill(body);
  // Fin edges and a window keep the outline readable at small sizes.
  context.lineWidth = Math.max(1, s * 0.015);
  context.stroke(fins);
  context.beginPath();
  context.arc(0, -0.12 * s, 0.045 * s, 0, Math.PI * 2);
  context.fillStyle = 'rgba(5, 11, 5, 0.85)';
  context.fill();
  context.restore();
  text(context, label, x, y + size * 0.5 + labelFont.size, labelFont, accent, 'center');
}

/** The rocket seen from behind, along its long axis: body tube with four fins that turn with the roll angle. */
function drawRollView(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  roll: number,
  accent: string,
  label: string,
  labelFont: Font,
) {
  const s = size;
  const fins = new Path2D();
  for (let fin = 0; fin < 4; fin += 1) {
    const angle = (fin * Math.PI) / 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const point = (along: number, across: number): [number, number] => [
      (along * cos - across * sin) * s,
      (along * sin + across * cos) * s,
    ];
    fins.moveTo(...point(0.1, -0.035));
    fins.lineTo(...point(0.42, -0.025));
    fins.lineTo(...point(0.42, 0.025));
    fins.lineTo(...point(0.1, 0.035));
    fins.closePath();
  }
  context.save();
  context.translate(x, y);
  context.rotate((-roll * Math.PI) / 180);
  context.lineJoin = 'round';
  context.lineWidth = Math.max(3, s * 0.05);
  context.strokeStyle = OUTLINE;
  context.stroke(fins);
  context.beginPath();
  context.arc(0, 0, 0.14 * s, 0, Math.PI * 2);
  context.stroke();
  context.fillStyle = accent;
  context.fill(fins);
  context.fill();
  // Nozzle in the middle, and a mark on one fin so the spin is visible.
  context.beginPath();
  context.arc(0, 0, 0.065 * s, 0, Math.PI * 2);
  context.fillStyle = MUTED;
  context.fill();
  context.lineWidth = Math.max(1, s * 0.015);
  context.stroke();
  context.beginPath();
  context.arc(0.36 * s, 0, 0.035 * s, 0, Math.PI * 2);
  context.fillStyle = 'rgba(5, 11, 5, 0.85)';
  context.fill();
  context.restore();
  text(context, label, x, y + size * 0.5 + labelFont.size, labelFont, accent, 'center');
}

/** Draws the overlay content onto a canvas of the video's size. The canvas is not cleared first. */
export function drawOverlayContent(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  content: OverlayContent,
  settings: OverlaySettings,
) {
  const unit = overlayFontSize(width, height);
  const valueFont = { size: unit, weight: 700 };
  const labelFont = { size: Math.round(unit * 0.55), weight: 400 };
  const titleFont = { size: Math.round(unit * 0.55), weight: 700 };
  const stateFont = { size: Math.round(unit * 0.8), weight: 700 };
  const clockFont = { size: Math.round(unit * 0.8), weight: 400 };
  const margin = Math.round(Math.min(width, height) * 0.035);
  const pad = Math.round(unit * 0.6);
  const gap = Math.round(unit * 0.4);
  // Widths come from the widest value each row can show, so the layout never jumps between frames.
  const specs = rowSpecs(settings);
  const valueWidth = Math.max(
    measure(context, '00.00', valueFont),
    ...specs.map(spec => measure(context, spec.widest, valueFont)),
  );
  const labelWidth = Math.max(0, ...content.rows.map(row => measure(context, row.label, labelFont)));
  const unitWidth = Math.max(0, ...content.rows.map(row => measure(context, row.unit, labelFont)));
  const clockWidth = measure(context, 'T+ 00:00.0', clockFont);
  const left = settings.position.endsWith('left');
  const top = settings.position.startsWith('top');

  if (settings.layout === 'space') {
    // Mission strip: title, state and clock on the left, then one column per value. Columns
    // that do not fit next to each other continue on a second line of the strip.
    const lead = Math.max(
      clockWidth,
      content.state ? measure(context, content.state, stateFont) : 0,
      measure(context, content.title, titleFont),
    );
    const leadHeight = titleFont.size * 1.2 + (content.state ? stateFont.size * 1.1 : 0) + clockFont.size * 1.2;
    const columns = content.rows.map((row, index) => {
      const ownValueWidth = measure(context, specs[index]?.widest ?? row.value, valueFont);
      return {
        row,
        valueWidth: ownValueWidth,
        width:
          Math.max(
            measure(context, row.label, labelFont),
            ownValueWidth + gap * 0.5 + measure(context, row.unit, labelFont),
          ) +
          gap * 2,
      };
    });
    const room = width - margin * 2 - pad * 2 - lead;
    const lines: (typeof columns)[] = [];
    for (const column of columns) {
      const line = lines.at(-1);
      if (line && line.reduce((sum, item) => sum + item.width, column.width) <= room) line.push(column);
      else lines.push([column]);
    }
    const lineHeight = labelFont.size * 1.3 + valueFont.size * 1.15;
    const stripWidth = Math.min(
      width - margin * 2,
      pad * 2 + lead + Math.max(0, ...lines.map(line => line.reduce((sum, item) => sum + item.width, 0))),
    );
    const stripHeight = pad * 2 + Math.max(leadHeight, lines.length * lineHeight);
    const x = (width - stripWidth) / 2,
      y = height - margin - stripHeight;
    panel(context, x, y, stripWidth, stripHeight, unit, settings);
    text(context, content.title, x + pad, y + pad + titleFont.size, titleFont, settings.accent);
    if (content.state)
      text(context, content.state, x + pad, y + pad + titleFont.size * 1.2 + stateFont.size, stateFont, TEXT);
    text(context, content.clock, x + pad, y + stripHeight - pad, clockFont, MUTED);
    lines.forEach((line, lineIndex) => {
      let cursor = x + pad + lead;
      const top = y + pad + lineIndex * lineHeight;
      for (const column of line) {
        cursor += gap;
        context.fillStyle = settings.accent;
        context.globalAlpha = 0.45;
        context.fillRect(
          Math.round(cursor),
          Math.round(top),
          Math.max(1, Math.round(unit * 0.05)),
          Math.round(lineHeight - gap * 0.5),
        );
        context.globalAlpha = 1;
        const left = cursor + gap;
        text(context, column.row.label, left, top + labelFont.size, labelFont, MUTED);
        text(
          context,
          column.row.value,
          left + column.valueWidth,
          top + labelFont.size * 1.3 + valueFont.size,
          valueFont,
          TEXT,
          'right',
        );
        text(
          context,
          column.row.unit,
          left + column.valueWidth + gap * 0.5,
          top + labelFont.size * 1.3 + valueFont.size,
          labelFont,
          MUTED,
        );
        cursor += column.width - gap;
      }
    });
  } else if (settings.layout === 'center') {
    // Center mission: no panel; state, clock and the values centred in the lower third.
    const centerX = width / 2;
    let y = height * 0.66;
    if (content.state) {
      text(
        context,
        content.state,
        centerX,
        y,
        { size: Math.round(unit * 1.2), weight: 700 },
        settings.accent,
        'center',
      );
      y += unit * 1.3;
    }
    text(context, content.clock, centerX, y, { size: unit, weight: 400 }, TEXT, 'center');
    y += unit * 1.5;
    // Each value is a cell "LABEL value unit", sized for the widest value that row can show so
    // it never shifts, and the cells are centred in as many lines as the frame needs.
    const cellFont = { size: Math.round(unit * 0.7), weight: 700 };
    const cells = content.rows.map((row, index) => {
      const valueWidth = measure(context, specs[index]?.widest ?? row.value, cellFont);
      const labelWidth = measure(context, row.label, labelFont);
      return {
        row,
        labelWidth,
        valueWidth,
        width: labelWidth + gap * 0.6 + valueWidth + gap * 0.4 + measure(context, row.unit, labelFont),
      };
    });
    const spacing = gap * 3;
    const lines: (typeof cells)[] = [];
    for (const cell of cells) {
      const line = lines.at(-1);
      if (line && line.reduce((sum, item) => sum + item.width + spacing, cell.width) <= width - margin * 2)
        line.push(cell);
      else lines.push([cell]);
    }
    for (const line of lines) {
      let cellX = centerX - (line.reduce((sum, item) => sum + item.width, 0) + (line.length - 1) * spacing) / 2;
      for (const cell of line) {
        const valueRight = cellX + cell.labelWidth + gap * 0.6 + cell.valueWidth;
        text(context, cell.row.label, cellX, y, labelFont, MUTED);
        text(context, cell.row.value, valueRight, y, cellFont, TEXT, 'right');
        text(context, cell.row.unit, valueRight + gap * 0.4, y, labelFont, MUTED);
        cellX += cell.width + spacing;
      }
      y += unit * 1.1;
    }
    text(context, content.title, centerX, y + unit * 0.2, titleFont, MUTED, 'center');
  } else {
    // Telemetry card (in a corner) and side rail (vertically centred on the left or right edge).
    const side = settings.layout === 'side';
    const rowHeight = Math.round(side ? unit * 1.9 : unit * 1.35);
    const contentWidth = side
      ? Math.max(labelWidth, valueWidth + gap * 0.5 + unitWidth, clockWidth)
      : Math.max(labelWidth + gap + valueWidth + gap * 0.5 + unitWidth, clockWidth);
    const boxWidth = Math.min(
      width - margin * 2,
      Math.max(
        contentWidth,
        measure(context, content.title, titleFont),
        content.state ? measure(context, content.state, stateFont) : 0,
      ) +
        pad * 2,
    );
    const boxHeight =
      pad * 2 +
      titleFont.size * 1.3 +
      (content.state ? stateFont.size * 1.4 : 0) +
      content.rows.length * rowHeight +
      clockFont.size * 1.3;
    const x = left ? margin : width - margin - boxWidth;
    const y = side ? (height - boxHeight) / 2 : top ? margin : height - margin - boxHeight;
    panel(context, x, y, boxWidth, boxHeight, unit, settings);
    let baseline = y + pad + titleFont.size;
    text(context, content.title, x + pad, baseline, titleFont, settings.accent);
    if (content.state) {
      baseline += stateFont.size * 1.4;
      text(context, content.state, x + pad, baseline, stateFont, TEXT);
    }
    for (const row of content.rows) {
      if (side) {
        text(context, row.label, x + pad, baseline + labelFont.size * 1.5, labelFont, MUTED);
        text(context, row.value, x + pad + valueWidth, baseline + rowHeight, valueFont, TEXT, 'right');
        text(context, row.unit, x + pad + valueWidth + gap * 0.5, baseline + rowHeight, labelFont, MUTED);
      } else {
        const rowBase = baseline + rowHeight;
        text(context, row.label, x + pad, rowBase, labelFont, MUTED);
        text(context, row.value, x + pad + labelWidth + gap + valueWidth, rowBase, valueFont, TEXT, 'right');
        text(context, row.unit, x + pad + labelWidth + gap + valueWidth + gap * 0.5, rowBase, labelFont, MUTED);
      }
      baseline += rowHeight;
    }
    text(context, content.clock, x + pad, y + boxHeight - pad, clockFont, MUTED);
  }

  if (content.rockets) {
    // The enabled rockets stand side by side (roll, pitch, yaw) in the bottom corner away from
    // the card; above the strip for Mission strip.
    const { roll, pitch, yaw } = content.rockets;
    const size = Math.min(width, height) * 0.1;
    const degrees = (value: number) => `${Math.round(value)}°`;
    const indicators: ((x: number, y: number) => void)[] = [];
    if (roll != null)
      indicators.push((x, y) =>
        drawRollView(context, x, y, size, roll, settings.accent, `ROLL ${degrees(roll)}`, labelFont),
      );
    // Pitch is the body's angle above the horizon (90 = straight up), so the side view tilts by 90 - pitch.
    if (pitch != null)
      indicators.push((x, y) =>
        drawRocket(context, x, y, size, pitch - 90, settings.accent, `PITCH ${degrees(pitch)}`, labelFont),
      );
    if (yaw != null)
      indicators.push((x, y) =>
        drawRocket(context, x, y, size, yaw, settings.accent, `YAW ${degrees(yaw)}`, labelFont),
      );
    const spacing = Math.max(size * 1.4, measure(context, 'PITCH -180°', labelFont) + gap);
    const cardOnRight = (settings.layout === 'card' || settings.layout === 'side') && !left;
    const rowWidth = (indicators.length - 1) * spacing;
    const firstX = cardOnRight ? margin + size * 0.5 : width - margin - size * 0.5 - rowWidth;
    const rocketY = settings.layout === 'space' ? height * 0.55 : height - margin - labelFont.size * 1.6 - size * 0.5;
    indicators.forEach((draw, index) => draw(firstX + index * spacing, rocketY));
  }
  context.textAlign = 'start';
}

/** Draws the overlay for a video time; draws nothing when the overlay is not shown then. */
export function drawOverlay(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  flight: FlightData,
  videoTime: number,
  launchPoint: number,
  settings: OverlaySettings,
) {
  const content = overlayContent(flight, videoTime, launchPoint, settings);
  if (content) drawOverlayContent(context, width, height, content, settings);
}

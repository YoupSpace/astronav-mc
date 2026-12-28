import type { FlightData, OverlaySettings } from '../types';
import { launchOffsetMs, OVERLAY_UPDATE_MS, overlayContent, type OverlayContent } from './render';

/** One distinct overlay image the export renders; `content` undefined is the empty (fully transparent) frame. */
export interface OverlayFrame {
  index: number;
  content?: OverlayContent;
}
/** Shows `frame` for `duration` seconds; segments run back to back from video time 0. */
export interface OverlaySegment {
  frame: number;
  duration: number;
}
export interface OverlayTimeline {
  frames: OverlayFrame[];
  segments: OverlaySegment[];
}

const PRE_LAUNCH_STEP_S = 0.1;

/** Splits the video into stretches where the overlay does not change, one frame each.
 * Always ends with the empty frame. */
export function buildOverlayTimeline(
  flight: FlightData,
  launchPoint: number,
  settings: OverlaySettings,
  videoDuration: number,
): OverlayTimeline {
  const { samples, analysis } = flight;
  const logStart = launchPoint - launchOffsetMs(flight) / 1000;
  const logEnd = logStart + analysis.durationMs / 1000;
  const end = videoDuration > 0 ? videoDuration : logEnd;
  // Times where the overlay can change: every clock tick before the log, every update step of
  // the log, the first sample, and the end of the log.
  const round = (time: number) => Math.round(time * 1e6) / 1e6;
  const step = OVERLAY_UPDATE_MS / 1000;
  const boundaries = new Set<number>([0, end, round(logStart), logEnd]);
  for (let tick = 1; tick * PRE_LAUNCH_STEP_S < logStart; tick += 1) boundaries.add(round(tick * PRE_LAUNCH_STEP_S));
  for (
    let tick = Math.ceil((logStart - launchPoint) / step);
    launchPoint + tick * step < Math.min(end, logEnd);
    tick += 1
  )
    boundaries.add(round(launchPoint + tick * step));
  if (samples.length)
    boundaries.add(round(logStart + Math.max(0, samples[0]!.timestampMs - analysis.startTimestampMs) / 1000));
  const times = [...boundaries].filter(time => time >= 0 && time <= end).sort((a, b) => a - b);

  const frames: OverlayFrame[] = [{ index: 0 }];
  const byKey = new Map<string, number>([['', 0]]);
  const segments: OverlaySegment[] = [];
  for (let index = 0; index + 1 < times.length; index += 1) {
    const start = times[index]!,
      stop = times[index + 1]!;
    const duration = stop - start;
    if (duration <= 0) continue;
    const content = overlayContent(flight, (start + stop) / 2, launchPoint, settings);
    const key = content ? JSON.stringify(content) : '';
    let frame = byKey.get(key);
    if (frame == null) {
      frame = frames.length;
      frames.push({ index: frame, content });
      byKey.set(key, frame);
    }
    const previous = segments.at(-1);
    if (previous && previous.frame === frame) previous.duration += duration;
    else segments.push({ frame, duration });
  }
  if (segments.at(-1)?.frame !== 0) segments.push({ frame: 0, duration: PRE_LAUNCH_STEP_S });
  return { frames, segments };
}

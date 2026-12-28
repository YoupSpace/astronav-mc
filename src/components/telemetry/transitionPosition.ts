export function transitionPosition(timestampMs: number, startTimestampMs: number, endTimestampMs: number) {
  if (endTimestampMs <= startTimestampMs) return 0;
  return Math.max(0, Math.min(100, ((timestampMs - startTimestampMs) / (endTimestampMs - startTimestampMs)) * 100));
}

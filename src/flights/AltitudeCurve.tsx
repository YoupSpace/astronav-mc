const WIDTH = 100;
const HEIGHT = 32;

/** Altitude over the time of one flight, without numbers. `top` is the altitude at the upper edge. */
export default function AltitudeCurve({ points, top }: { points?: number[] | null; top: number }) {
  if (!points || points.length < 2) return null;
  const line = points
    .map((altitude, i) => {
      const y = HEIGHT - 1 - (Math.min(Math.max(altitude, 0), top) / top) * (HEIGHT - 2);
      return `${((i / (points.length - 1)) * WIDTH).toFixed(1)} ${y.toFixed(1)}`;
    })
    .join('L');
  return (
    <svg
      className="altitude-curve"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      height={HEIGHT}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="altitude-curve__area" d={`M0 ${HEIGHT}L${line}L${WIDTH} ${HEIGHT}Z`} />
      <path className="altitude-curve__line" d={`M${line}`} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

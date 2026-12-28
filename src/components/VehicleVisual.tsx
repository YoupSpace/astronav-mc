import { useEffect, useRef, useState } from 'react';

/** The board turns into place once per connection, not on every visit to the page. */
let turnedFor: string | undefined;

export default function VehicleVisual({ model, connectionId }: { model: string; connectionId: string }) {
  const holderRef = useRef<HTMLDivElement>(null);
  const [modelShown, setModelShown] = useState(false);
  useEffect(() => {
    let unmount: (() => void) | undefined;
    let cancelled = false;
    void import('./vehicleModel')
      .then(({ mountVehicleModel }) => {
        if (cancelled) return undefined;
        const unmountModel = mountVehicleModel(holderRef.current!, turnedFor !== connectionId);
        turnedFor = connectionId;
        return unmountModel;
      })
      .then(cleanup => {
        if (cancelled) return cleanup?.();
        unmount = cleanup;
        setModelShown(true);
      })
      // Without WebGL the drawn board stays.
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unmount?.();
    };
  }, [connectionId]);
  return (
    <div className="vehicle-visual">
      <svg viewBox="0 0 360 360" role="img" aria-label={`Illustration of the connected ${model}`}>
        <circle className="vehicle-visual__guide" cx="180" cy="180" r="137" />
        <circle className="vehicle-visual__guide vehicle-visual__guide--broken" cx="180" cy="180" r="108" />
        <path className="vehicle-visual__axis" d="M180 20V74M180 286V340M20 180H74M286 180H340" />
        <path className="vehicle-visual__tick" d="M104 65l8 13M248 282l8 13M65 256l13-8M282 112l13-8" />
        {!modelShown && (
          <g className="vehicle-visual__board">
            <path d="M103 120H257V251H240A9 9 0 0 1 222 251H214A9 9 0 0 1 196 251H188A9 9 0 0 1 170 251H162A9 9 0 0 1 144 251H103Z" />
            <path
              className="vehicle-visual__chip"
              d="M171 142H238V209H171ZM123 147H139V166H123ZM226 219H251V248H226Z"
            />
          </g>
        )}
      </svg>
      <div className="vehicle-visual__model" ref={holderRef} aria-hidden="true" />
    </div>
  );
}

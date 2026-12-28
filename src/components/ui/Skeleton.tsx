import { useEffect, useState, type ReactNode } from 'react';

let mounted = 0;

/** Placeholder with the layout of the content that is loading. `label` tells screen readers what loads. */
export function Skeleton({ label, children }: { label: string; children: ReactNode }) {
  // A page's code and then its data can load behind two skeletons in a row; only the first fades in.
  const [follows] = useState(() => mounted > 0);
  useEffect(() => {
    mounted++;
    return () => {
      mounted--;
    };
  }, []);
  return (
    <div className={`skeleton${follows ? '' : ' skeleton--first'}`} role="status">
      <span className="visually-hidden">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function Bone({ width = '100%', height = 12 }: { width?: number | string; height?: number | string }) {
  return <span className="bone" style={{ width, height }} />;
}

/** Class that fades content in, only when a skeleton was on screen before it. */
export function useReveal(loading: boolean) {
  const [waited, setWaited] = useState(loading);
  if (loading && !waited) setWaited(true);
  return waited ? 'reveal' : '';
}

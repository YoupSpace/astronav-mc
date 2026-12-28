import { useCallback, useState } from 'react';

/** Size of an element in pixels, so an SVG can draw its text at the real size. */
export function useSize(initial: { width: number; height: number }) {
  const [size, setSize] = useState(initial);
  const ref = useCallback((element: Element | null) => {
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width && height)
        setSize(current => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

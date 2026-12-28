import type { OverlaySettings } from '../types';
import { drawOverlayContent, OVERLAY_FONT_FAMILY, overlayFontSize } from './render';
import type { OverlayFrame } from './timeline';

function toPng(canvas: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) {
        reject(new Error('Could not render an overlay frame'));
        return;
      }
      blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png');
  });
}

/**
 * Renders every distinct overlay frame as a transparent PNG at the video's size, with the
 * same drawing code as the preview, and hands each to `write` in order.
 */
export async function renderOverlayFrames(
  frames: OverlayFrame[],
  width: number,
  height: number,
  settings: OverlaySettings,
  write: (index: number, png: Uint8Array) => Promise<void>,
  onProgress: (done: number, total: number) => void,
) {
  // The font must be loaded before the first frame, or early frames fall back to another font.
  const size = overlayFontSize(width, height);
  try {
    await Promise.all([
      document.fonts.load(`400 ${size}px ${OVERLAY_FONT_FAMILY}`),
      document.fonts.load(`700 ${size}px ${OVERLAY_FONT_FAMILY}`),
    ]);
  } catch {
    /* render with the fallback font */
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not render the overlay');
  for (const frame of frames) {
    context.clearRect(0, 0, width, height);
    if (frame.content) drawOverlayContent(context, width, height, frame.content, settings);
    await write(frame.index, await toPng(canvas));
    onProgress(frame.index + 1, frames.length);
  }
}

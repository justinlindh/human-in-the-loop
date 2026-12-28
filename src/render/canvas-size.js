// Sizes the renderer's canvas to w by h CSS pixels at `ratio`, with the drawing area on exactly the canvas's
// pixels. three rounds the canvas down and the drawing area to the nearest pixel, so where a scaled screen gives a
// fraction the area would be a pixel larger than the canvas, and the finished picture would be resampled into it: blurred.
export function sizeCanvas(renderer, w, h, ratio) {
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  const { width, height } = renderer.domElement;
  renderer.setViewport?.(0, 0, width / ratio, height / ratio);   // the studio's stand-in renderer has none
}

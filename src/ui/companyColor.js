// Text on a company's color: the game's ink or white, whichever contrasts more.
export const INK = '#2a2630';
export const LIGHT = '#ffffff';

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return 0.2126 * channel(((n >> 16) & 255) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255);
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
export const inkOn = (color) => (contrast(color, INK) >= contrast(color, LIGHT) ? INK : LIGHT);

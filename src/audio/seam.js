// A lossy codec is least accurate at a file's edges, so a loop cut to join cleanly can still step
// where it wraps, which clicks. Bend the last few milliseconds of the decoded loop so that it runs
// into its first sample at the slope the loop starts with.

const RAMP_S = 0.003;

export function smoothSeam(buf, start, end) {
  if (!buf?.getChannelData) return;
  const ramp = Math.min(Math.round(buf.sampleRate * RAMP_S), end - start - 2);
  if (ramp < 1) return;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c);
    const step = 2 * x[start] - x[start + 1] - x[end - 1];
    for (let i = 1; i <= ramp; i++) x[end - ramp - 1 + i] += step * (i / ramp);
  }
}

// An asset entry's loop points in samples of a decoded buffer. The entry counts them at assetRate,
// and a browser decodes at its own output rate.
export function loopSamples(entry, buf, assetRate) {
  const at = (n) => Math.min(Math.round((n * buf.sampleRate) / assetRate), buf.length);
  return [at(entry.loopStart ?? 0), at(entry.loopEnd)];
}

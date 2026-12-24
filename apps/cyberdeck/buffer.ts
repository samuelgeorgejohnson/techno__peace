// Duration of one digital buffer. Device and transport delays are separate.
export function bufferMs(frames: number, sampleRate: number) {
  return 1000 * frames / sampleRate;
}

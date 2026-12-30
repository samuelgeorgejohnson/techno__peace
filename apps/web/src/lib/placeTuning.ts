function clamp(x:number,lo=0,hi=1){return Math.max(lo,Math.min(hi,x));}
function fractional(x:number){return x-Math.floor(x);}

export function derivePlaceBaseFrequency(latitude: number, longitude: number) {
  const lat = clamp((latitude + 90) / 180);
  const lon = clamp((longitude + 180) / 360);
  const seedA = fractional(Math.sin((latitude + 90) * 12.9898 + (longitude + 180) * 78.233) * 43758.5453);
  const seedB = fractional(Math.sin((latitude + 90) * 39.3467 + (longitude + 180) * 11.1351) * 19642.349);

  const modeSteps = [0, 2, 3, 5, 7, 8, 10];
  const degree = modeSteps[Math.floor(seedA * modeSteps.length)];
  const octave = 2 + Math.floor((0.58 * lat + 0.42 * lon) * 3);
  const baseMidi = 36 + octave * 12 + degree;
  const microDetuneCents = (seedB - 0.5) * 14;

  return 440 * Math.pow(2, (baseMidi - 69) / 12) * Math.pow(2, microDetuneCents / 1200);
}

// Relative measured bus activity, not a percentage of an environmental quantity.
// 0..100 is a calibrated visual range, not dBFS or physical sound pressure.
export function rmsPercent(samples: Float32Array, reference = 0.06) {
  if (!(reference > 0) || !samples.length) return 0;
  let energy=0;
  for(const x of samples) {if(!Number.isFinite(x))return 0;energy+=x*x;}
  const rms=Math.sqrt(energy/samples.length);
  if(rms<0.000025)return 0;
  return Math.round(100*Math.min(1,Math.sqrt(rms/reference)));
}
export function modulationPercent(value: number, enabled: boolean) {
  return enabled && Number.isFinite(value) ? Math.round(100*Math.min(1,Math.max(0,value))) : 0;
}
export function createActivityMeter(ctx:AudioContext, source:AudioNode, destination:AudioNode) {
  // Place analyser inline; it passes the audio through unmodified.
  const node=ctx.createAnalyser();node.fftSize=2048;
  source.connect(node);node.connect(destination);
  const samples=new Float32Array(node.fftSize);
  return {node,read:()=>{node.getFloatTimeDomainData(samples);return rmsPercent(samples);}};
}

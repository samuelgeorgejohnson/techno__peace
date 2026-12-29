import type { Layer } from "./place";
import { createActivityMeter } from "./lib/mixerActivity.ts";
export const period = 23;

// Synthetic environmental textures, built lazily. Storm voices share one clock.
export function texture(layer:Layer, out:Float32Array, rate:number) {
  let slow=0, body=0, foam=0;
  const tau=Math.PI*2;
  if(layer==="wildlife" || layer==="waterways") {
    const wildlife=layer==="wildlife";
    for(let event=0;event<(wildlife?28:510);event++){
      const offset=Math.floor(Math.random()*out.length);
      const hz=wildlife?1400+Math.random()*2650:360+Math.random()*940;
      const duration=(wildlife?0.12:0.032)*(0.5+Math.random());
      for(let i=0;i<duration*rate;i++){
        const t=i/rate, x=t/duration;
        const pulse=wildlife?Math.pow(Math.sin(2*tau*x),4):1;
        out[(offset+i)%out.length]+=0.12*Math.sin(Math.PI*x)**2*pulse*
          Math.sin(tau*hz*t*(1+(wildlife?0.025:0.21)*x));
      }
    }
    return;
  }
  for(let i=0;i<out.length;i++){
    const t=i/rate, noise=Math.random()*2-1;
    slow+=0.023*(noise-slow);
    body+=0.04*(slow-body);
    foam+=0.34*(noise-foam);
    const swell=(1-Math.cos(tau*t/5.75))*0.5;
    const fade=Math.min(1,t*10,(out.length-i)/rate*10);
    let sample=0;
    if(layer==="lightning" && t>=3 && t<3.32){
      const u=t-3;
      sample=0.23*(noise-foam)*Math.min(1,u*600)*Math.exp(-u*22);
    } else if(layer==="thunder" && t>=4.65 && t<11){
      const u=t-4.65;
      sample=(1.35*body+0.06*Math.sin(tau*(77*u-3*u*u)))*Math.min(1,u*10)*Math.exp(-u*.9);
    } else if(layer==="waves") sample=(0.18*foam+0.43*slow)*(0.12+0.88*swell**2);
    else if(layer==="tides") sample=(0.55*body+0.023*Math.sin(tau*92*t))*(0.55-0.4*Math.cos(tau*t/period));
    else if(layer==="geology") sample=(1.3*body+0.04*Math.sin(tau*54*t))*(0.35+0.65*swell);
    out[i]=sample*fade;
  }
}
export type Voice = {source: AudioBufferSourceNode; gain: GainNode; target:number; meter: ReturnType<typeof createActivityMeter>};
export function setVoice(ctx:AudioContext, master:GainNode, bank:Map<Layer,Voice>, layer:Layer, level:number) {
  let v=bank.get(layer);
  if(!v && level>0) {
    const source=ctx.createBufferSource(), gain=ctx.createGain();
    const buffer=ctx.createBuffer(1,period*16000,16000);
    texture(layer,buffer.getChannelData(0),buffer.sampleRate);
    source.buffer=buffer;
    source.loop=true;
    gain.gain.value=0;
    source.connect(gain); const meter=createActivityMeter(ctx,gain,master);
    source.start(0,(performance.now()/1000)%period);
    v={source,gain,target:0,meter};bank.set(layer,v);
  }
  if(!v || v.target===level) return;
  v.target=level;
  v.gain.gain.setTargetAtTime(level,ctx.currentTime,level===0?0.025:0.18);
  if(!level) {
    bank.delete(layer);
    const old=v;
    old.source.onended=()=>{old.source.disconnect();old.gain.disconnect();old.meter.node.disconnect();};
    old.source.stop(ctx.currentTime+0.2);
  }
}

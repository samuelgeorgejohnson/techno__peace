import { derivePlaceBaseFrequency } from "../../lib/placeTuning.ts";

// An original, deterministic, coordinate-tuned sound study. No field recordings,
// weather readings, downloaded songs, or claims of measured site acoustics.
export function renderStudy(lat:number,lon:number,durationSeconds=28,rate=24000) {
  if(![lat,lon,durationSeconds,rate].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||
    durationSeconds<=0||durationSeconds>60||rate<8000||rate>48000)throw new Error("Invalid study inputs");
  let seed=734892;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*2-1;
  let root=derivePlaceBaseFrequency(lat,lon);while(root>170)root/=2;while(root<55)root*=2;
  const n=Math.round(durationSeconds*rate),out=new Float32Array(n);
  let slow=0,body=0;
  for(let i=0;i<n;i++){
    const t=i/rate,fade=Math.min(1,t/3,(durationSeconds-t)/4);
    slow+=.035*(random()-slow);body+=.015*(slow-body);
    const swell=.35+.65*(.5+.5*Math.sin(2*Math.PI*t/9))**2;
    const note=(ratio:number)=>Math.sin(2*Math.PI*root*ratio*t);
    out[i]=fade*(.095*note(1)+.03*note(.5)+.042*note(1.5)*swell+.02*note(2)*(.5+.5*Math.sin(t*.51))+
      .23*(slow-body)*swell);
  }
  return {samples:out,rate,root};
}
export function wavBytes(samples:Float32Array,rate:number) {
  const buffer=new ArrayBuffer(44+samples.length*2),v=new DataView(buffer);
  const str=(at:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
  str(0,"RIFF");v.setUint32(4,buffer.byteLength-8,true);str(8,"WAVE");str(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);
  v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,"data");
  v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
  return buffer;
}

import test from "node:test";
import assert from "node:assert/strict";
import {celestialFrame,placeInSky} from "../src/lib/celestial.ts";
import {rmsPercent,modulationPercent} from "../src/lib/mixerActivity.ts";
import {chaosEnvironmentPlan,candidateInterval,CHAOS_ENVIRONMENT_DEFAULT_ENABLED} from "../src/experimental/chaosEnvironment.ts";
import {derivePlaceBaseFrequency} from "../src/lib/placeTuning.ts";
import {offlineControls} from "../src/lib/offlineSnapshot.ts";
import {renderStudy,wavBytes} from "../src/site/atlas/study.ts";
import {atlasPlaces,findPlace,placePath} from "../src/site/atlas/catalog.ts";
import {earthquakes} from "../src/place.ts";

test("celestial positions follow observer and time, independently of weather; actual daytime Moon possible",()=>{
  const noon=Date.parse("2026-06-21T16:00:00Z"),midnight=noon+12*3600000;
  const a=celestialFrame(42.55,-73.76,noon),b=celestialFrame(42.55,-73.76,midnight);
  assert(a.sun.altitudeDeg>60);assert(b.sun.altitudeDeg<0);
  assert(placeInSky(a.sun).visible);assert(!placeInSky(b.sun).visible);
  assert.notEqual(a.moon.altitudeDeg,b.moon.altitudeDeg);
  for(const frame of [a,b,celestialFrame(79,30,noon)]){
    assert(frame.moon.illumination>=0&&frame.moon.illumination<=1);
    for(const body of [frame.sun,frame.moon])assert(placeInSky(body).x>=0&&placeInSky(body).x<1);
  }
  let dayMoon=false;
  for(let i=0;i<30;i++){const f=celestialFrame(42.55,-73.76,noon+i*86400000);if(f.sun.altitudeDeg>0&&f.moon.altitudeDeg>0)dayMoon=true;}
  assert(dayMoon);
});
test("live audio activity is silent when no waveform; modulation separate from physical units",()=>{
  assert.equal(rmsPercent(new Float32Array(2048)),0);
  assert.equal(rmsPercent(new Float32Array(2048).fill(1e-6)),0);
  assert.equal(rmsPercent(new Float32Array(2048).fill(.06)),100);
  assert.equal(modulationPercent(.8,false),0);assert.equal(modulationPercent(.4,true),40);
});
test("geological count and magnitude use physical report fields; silence is not unknown",()=>{
  const now=Date.parse("2026-12-29T12:00Z"),here={lat:42.55,lon:-73.76};
  const metadata={generated:now},event={properties:{type:"earthquake",time:now-1000,mag:2.7,magType:"ml"},geometry:{coordinates:[here.lon,here.lat,3]}};
  const result=earthquakes({metadata,features:[event,event]},here,now);
  assert.match(result.note,/2 reports/);assert.match(result.note,/M2.7 \(ml\)/);
  assert.equal(earthquakes({metadata,features:[]},here,now).level,0);
  assert.equal(earthquakes({},here,now).status,"unavailable");
});
test("dormant composition cannot run in default Chaos or Sky; normalized ratios respond to severity",()=>{
  const calm={wind:.1,precipitation:.1,pressureTrend:0,cloud:.1},storm={wind:.9,precipitation:.9,pressureTrend:-.8,cloud:.9};
  assert.equal(CHAOS_ENVIRONMENT_DEFAULT_ENABLED,false);
  assert.equal(chaosEnvironmentPlan(calm,"chaos"),null);
  assert.equal(chaosEnvironmentPlan(storm,"sky",true),null);
  assert.equal(candidateInterval(.2,.2,[0,3,7]),0);
  assert(chaosEnvironmentPlan(storm,"chaos",true).severity>chaosEnvironmentPlan(calm,"chaos",true).severity);
  assert.equal(chaosEnvironmentPlan({...storm,wind:null},"chaos",true),null);
});
test("real Atlas study is deterministic, original synthesized PCM and has headroom",()=>{
  const p=atlasPlaces[0];assert.equal(findPlace(p.id),p);assert.equal(findPlace("missing"),undefined);
  assert.equal(placePath(p.id),"/atlas/p/henry-hudson-park");
  const a=renderStudy(p.latitude,p.longitude,3,8000),b=renderStudy(p.latitude,p.longitude,3,8000);
  assert.deepEqual(a.samples,b.samples);assert.equal(a.samples.length,24000);
  assert(a.samples.some(x=>x!==0));assert(a.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<10**(-1/20)));
  const wav=wavBytes(a.samples,a.rate);assert.equal(new DataView(wav).getUint32(40,true),48000);
});
test("portable tuning is unchanged and offline weather cannot masquerade as live",()=>{
  const lat=42.54778,lon=-73.75917,now=Date.now();
  const a=offlineControls({schema:1,atMs:now-1000,location:{latitude:lat,longitude:lon}},now);
  assert.equal(a.placeHz,derivePlaceBaseFrequency(lat,lon));assert.equal(a.source,"unavailable");
  assert.equal(offlineControls({schema:1,atMs:now-1000,location:{latitude:lat,longitude:lon},weather:{provider:"fixture",observedAtMs:now-100,windMps:4,cloudCover:.3}},now).source,"cached");
});

import { chaosMixerGains, DEFAULT_CHAOS_MIX, wireChaosRhythmBuses } from "../src/lib/chaosMixer.ts";

test("Chaos faders are independent, unity retains the original mix, and Sky tone is unchanged",()=>{
  assert.deepEqual(chaosMixerGains(undefined,"chaos",false),DEFAULT_CHAOS_MIX);
  assert.deepEqual(chaosMixerGains({kick:0,bass:.35,hat:1,texture:0,rhythm:.5,tone:.2},"chaos",false),
    {kick:0,bass:.175,hat:.5,texture:0,rhythm:.5,tone:.2});
  assert.deepEqual(chaosMixerGains({tone:0},"sky",false),{kick:0,bass:0,hat:0,texture:0,rhythm:0,tone:1});
  assert.deepEqual(chaosMixerGains({tone:0,kick:0},"sky",true),{kick:0,bass:1,hat:1,texture:1,rhythm:1,tone:1});
  assert.deepEqual(chaosMixerGains({rhythm:0},"chaos",false),{kick:0,bass:0,hat:0,texture:0,rhythm:0,tone:1});
  assert.equal(chaosMixerGains({kick:99},"chaos",false).kick,1);
  assert.equal(chaosMixerGains({bass:NaN},"chaos",false).bass,1);
});
test("Chaos rhythm graph gives kick, bass, hat and hiss their own fader/meter path",()=>{
  const node = () => ({outputs:[],fftSize:0,connect(target){this.outputs.push(target)},getFloatTimeDomainData(samples){samples.fill(0)}});
  const nodes = Object.fromEntries(["kick","bass","hat","texture","kickFilter","bassFilter","rhythm","duck","master"].map(id=>[id,node()]));
  const meters = wireChaosRhythmBuses({createAnalyser:node},nodes);
  assert.deepEqual(nodes.kick.outputs,[nodes.kickFilter]); assert.deepEqual(nodes.bass.outputs,[nodes.bassFilter]);
  assert.deepEqual(nodes.kickFilter.outputs,[meters.get("chaosKick").node]);
  assert.deepEqual(nodes.bassFilter.outputs,[meters.get("chaosBass").node]);
  assert.deepEqual(nodes.hat.outputs,[meters.get("chaosHat").node]);
  assert.deepEqual(nodes.texture.outputs,[meters.get("chaosTexture").node]);
  for(const key of ["chaosKick","chaosBass","chaosHat","chaosTexture"]) {
    assert.deepEqual(meters.get(key).node.outputs,[nodes.rhythm]);
    assert.equal(meters.get(key).read(),0);
  }
  assert.deepEqual(nodes.rhythm.outputs,[nodes.duck]);assert.deepEqual(nodes.duck.outputs,[meters.get("chaosRhythm").node]);
  assert.deepEqual(meters.get("chaosRhythm").node.outputs,[nodes.master]);
});

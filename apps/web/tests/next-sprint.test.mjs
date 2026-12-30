import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {pcm16Header} from "../src/lib/wav.ts";
import {defaultGroupMixer,groupMixerGains} from "../src/lib/groupMixer.ts";
import {parseSetupPreset} from "../src/lib/setupPreset.ts";
import {validateCurrentWeather,placeHour} from "../src/lib/weatherReading.ts";
import {railFromFeed} from "../src/lib/railSignal.ts";

test("WAV recorder writes stereo PCM16, silence in its monitoring output, exact frame limit",()=>{
  let Recorder;const messages=[];
  const sandbox={sampleRate:8000,AudioWorkletProcessor:class{constructor(){this.port={postMessage:m=>messages.push(m)}}},
    registerProcessor:(name,cls)=>{assert.equal(name,"technopeace-recorder");Recorder=cls;}};
  vm.runInNewContext(readFileSync(new URL("../public/recorder-worklet.js",import.meta.url),"utf8"),sandbox);
  const recorder=new Recorder({processorOptions:{maxFrames:4}});
  const output=[new Float32Array(8).fill(1),new Float32Array(8).fill(1)];
  assert.equal(recorder.process([[Float32Array.from([.5,-.5,1,-1,1])]], [output]),false);
  assert(output.every(x=>x.every(v=>v===0)));
  const packet=messages[0];assert.equal(packet.kind,"pcm");assert.equal(packet.pcm.byteLength,16);
  const v=new DataView(packet.pcm);assert.equal(v.getInt16(0,true),16384);assert.equal(v.getInt16(2,true),16384);
  assert.equal(v.getInt16(12,true),-32768);assert.equal(messages[1].frames,4);
  const header=new DataView(pcm16Header(4,8000,2));
  assert.equal(header.getUint16(22,true),2);assert.equal(header.getUint32(40,true),16);assert.equal(header.getUint32(24,true),8000);
  assert.throws(()=>pcm16Header(-1,8000,2));
});
test("group faders keep individual trims intact; solo and mute multiply only their group",()=>{
  const s=defaultGroupMixer();s.levels.natural=.5;s.levels.music=.2;s.muted.artificial=true;
  assert.deepEqual(groupMixerGains(s),{natural:.5,artificial:0,music:.2});
  s.solo="natural";assert.deepEqual(groupMixerGains(s),{natural:.5,artificial:0,music:0});
  s.solo=null;assert.equal(groupMixerGains(s).music,.2);
});
test("setup preset validates and strips unknown fields, never imports location data",()=>{
  const mixLevels=Object.fromEntries(["geology","wildlife","lightning","thunder","waterways","waves","tides","wind","rain","humidity","sun","moon","placeDrone","birds","chimes","train","traffic","air","harbor"].map(k=>[k,100]));
  const p={schema:1,mixLevels,chaosMixer:{kick:1,bass:.8,hat:1,texture:0,rhythm:1,tone:1},groupMixer:defaultGroupMixer(),tempo:100,octave:0,pattern:Object.fromEntries(["kick","bass","hat"].map(k=>[k,Array.from({length:16},()=>({on:false}))])),bassSequence:[0,2],kickPitch:0,hatPitch:0,pulseLock:true,location:{lat:41,lon:-73}};
  assert.equal(parseSetupPreset(JSON.stringify(p)).tempo,100);
  assert.equal("location" in parseSetupPreset(JSON.stringify(p)),false);
  p.mixLevels.rain=Infinity;assert.equal(parseSetupPreset(JSON.stringify(p)),null);
});
test("weather validation separates zero from missing and places traffic in the chosen timezone",()=>{
  const now=Date.parse("2026-12-29T18:00:00Z"),current={time:"2026-12-29T13:00",temperature_2m:0,cloud_cover:0,wind_speed_10m:0,relative_humidity_2m:0,precipitation:0,rain:0,showers:0,snowfall:0,weather_code:0};
  const payload={current,utc_offset_seconds:-18000,timezone:"America/New_York"};
  assert.equal(validateCurrentWeather(payload,now).observedAtMs,now);
  assert.equal(placeHour(now,-74,payload.timezone),13);assert.equal(placeHour(now,139,"Asia/Tokyo"),3);
  assert.throws(()=>validateCurrentWeather(payload,now+7200000));
  delete current.rain;assert.throws(()=>validateCurrentWeather(payload,now));
});
test("rail activity counts only fresh nearby positions, not schedules or stale records",()=>{
  const now=Date.parse("2026-12-29T18:00Z"),stamp=now/1000, v=(id,lat,lon,time=stamp)=>({id,vehicle:{timestamp:time,position:{latitude:lat,longitude:lon}}});
  const feed={header:{timestamp:stamp},entity:[v("a",41,-73.8),v("a",41,-73.8),v("b",42,-73.8),v("c",41,-73.8,stamp-600),{id:"schedule",tripUpdate:{}}]};
  const signal=railFromFeed(feed,41,-73.8,now);assert.equal(signal.count,1);assert.equal(signal.level,1);
  assert.equal(railFromFeed(feed,40.8,-73.8,now).count,0);
  assert.equal(railFromFeed(feed,41,-73.8,now+600000).status,"unavailable");
  assert.equal(railFromFeed(feed,50,0,now).status,"outside");
});
test("offline shell intercepts only public navigation and enumerated static files",()=>{
  const handlers={};
  const code=readFileSync(new URL("../service-worker.js",import.meta.url),"utf8").replace("__CACHE_ID__",'"technopeace-shell-test"').replace("__PRECACHE_LIST__",'["/index.html","/recorder-worklet.js"]');
  const cache={match:async()=>({cached:true})};
  vm.runInNewContext(code,{self:{location:{origin:"https://technopeace.org"},addEventListener:(name,cb)=>handlers[name]=cb},URL,caches:{open:async()=>cache},fetch:async()=>{throw Error("offline")},Response});
  const nav=(path,mode="navigate",method="GET")=>{
    let response;handlers.fetch({request:{url:"https://technopeace.org"+path,mode,method},respondWith:v=>response=v});return response;
  };
  assert(nav("/sky"));assert(nav("/atlas/p/henry-hudson-park"));assert(nav("/recorder-worklet.js","cors"));
  assert.equal(nav("/signals?lat=1&lon=1","cors"),undefined);assert.equal(nav("/desk"),undefined);assert.equal(nav("/sky","navigate","POST"),undefined);
});
import {chaosEnvironmentEvents} from "../src/experimental/chaosEnvironment.ts";
test("environmental composition event proposal is reproducible and disabled by default",()=>{
  const x={wind:.8,precipitation:.9,pressureTrend:-.5,cloud:.7};
  assert.equal(chaosEnvironmentEvents(x,"chaos",42),null);
  assert.equal(chaosEnvironmentEvents(x,"sky",42,true),null);
  const a=chaosEnvironmentEvents(x,"chaos",42,true);
  assert.deepEqual(a,chaosEnvironmentEvents(x,"chaos",42,true));
  assert(a.events.length>0&&a.events.every(e=>e.step>=0&&e.step<16&&e.velocity>=0&&e.velocity<=1));
});

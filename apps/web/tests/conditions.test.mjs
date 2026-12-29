import test from "node:test";
import assert from "node:assert/strict";
import {observe,earlierHour,precipitation,weatherGain,renderWeather} from "../src/precipitation.ts";
import {nearby,groundAt,earthquakes,animals,tidePhase,layers} from "../src/place.ts";
import {texture,period} from "../src/textures.ts";
const now=Date.parse("2026-12-29T12:00Z");
const here={lat:41.2,lon:-73.96};
const wet={status:"live",temperatureC:0,windMps:3,humidityPct:70,precipitationMm:1,rainMm:1,showersMm:0};
test("identical amounts, opposite movement; no false trend from repeat or GPS change",()=>{
  const reading={at:now,place:"A",pressure:1012,temp:0,mm:1};
  const build=observe(reading,observe({...reading,at:now-900000,pressure:1013,temp:1,mm:0}));
  const clear=observe(reading,observe({...reading,at:now-900000,pressure:1011,temp:-1,mm:2}));
  assert(precipitation({...wet,trend:build.trend}).change>0);
  assert(precipitation({...wet,trend:clear.trend}).change<0);
  assert.deepEqual(observe(reading,build).trend,build.trend);
  assert.equal(observe({...reading,place:"B"},build).trend.pressure,0);
  const prior=earlierHour({time:["2026-12-29T11:00","2026-12-29T13:00"],pressure_msl:[1015,990]},reading,0);
  assert.equal(observe(reading,undefined,prior).trend.pressure,-3);
});
test("ground, snow accumulation, tidal river, inland, intermittent and covered channels",()=>{
  const geometry=[{lat:41.199,lon:-73.96},{lat:41.201,lon:-73.96}];
  const river={geometry,tags:{waterway:"river",name:"Hudson River"}};
  assert.equal(nearby([river],here).tidal,1);
  assert.deepEqual(nearby([river],{...here,lon:-74}),{tidal:0,shore:0,flow:0});
  for(const key of ["tunnel","intermittent","covered"]) assert.equal(nearby([{geometry,tags:{waterway:"stream",[key]:"yes"}}],here).flow,0);
  assert.equal(groundAt([],here),"Unknown");
  assert.equal(groundAt([{geometry,tags:{surface:"asphalt"}}],here),"Pavement");
  assert.equal(precipitation({...wet,depthM:0.1},"Grass").surface,"Snow");
  assert.equal(tidePhase([{t:"2026-12-29 09:00",v:"0"},{t:"2026-12-29 15:00",v:"2"}],now).level,1);
});
test("recent USGS and wildlife reports decay or expire; stale service is distinct",()=>{
  const quake={properties:{type:"earthquake",time:now-60000,mag:2},geometry:{coordinates:[here.lon,here.lat,3]}};
  const metadata={generated:now};
  assert(earthquakes({metadata,features:[quake]},here,now).level>0);
  assert.equal(earthquakes({metadata,features:[quake]},here,now+900000).status,"unavailable");
  assert.equal(earthquakes({metadata,features:[]},here,now).status,"live");
  assert.equal(earthquakes({metadata,features:[quake]},{lat:0,lon:0},now).level,0);
  const animal={time_observed_at:new Date(now-3600000).toISOString(),taxon:{iconic_taxon_name:"Insecta"},geojson:quake.geometry};
  assert(animals({results:[animal]},here,now).level>0);
  assert.equal(animals({results:[animal]},here,now+86400000).level,0);
  assert.equal(animals({results:[{...animal,obscured:true}]},here,now).level,0);
});
test("storm signals, linear fader and separate lightning and thunder onsets",()=>{
  const hail=precipitation({...wet,weatherCode:99});
  assert(hail.storm && hail.hail);
  assert.equal(weatherGain(hail,0.5),weatherGain(hail,1)/2);
  assert.equal(weatherGain(precipitation({...wet,status:"error"}),1),0);
  for(const id of layers){
    const data=new Float32Array(period*16000);
    texture(id,data,16000);
    assert(data.every(Number.isFinite));
    const t=data.findIndex(x=>x!==0)/16000;
    assert(t>=0);
    if(id==="lightning")assert(Math.abs(t-3)<0.01);
    if(id==="thunder")assert(Math.abs(t-4.65)<0.01);
  }
});

import {renderWind,windLevel} from "../src/wind.ts";
test("wind ebbs, has no broadband passthrough, and stops at zero",()=>{
  const samples=new Float32Array(31*16000);
  renderWind(samples,16000);
  let energy=0,delta=0,quiet=0;
  for(let i=1;i<samples.length;i++) {
    energy+=samples[i]**2;delta+=(samples[i]-samples[i-1])**2;
    if(samples[i]===0) quiet++;
  }
  assert(energy>0 && delta/energy<0.15 && quiet>500);
  assert.equal(windLevel(0,1,2),0);
  assert(windLevel(0.8,0.9,1)>windLevel(0.8,0,1));
});

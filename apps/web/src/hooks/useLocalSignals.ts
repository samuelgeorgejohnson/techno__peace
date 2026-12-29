import { useEffect, useState } from "react";
import { animals, earthquakes, groundAt, km, nearby, silent, tidePhase, type Point, type Signal } from "../place";

const cache = new Map<string, {expires:number; result:Promise<any>}>();
function get(url:string, seconds:number) {
  const hit=cache.get(url);
  if(hit && hit.expires>Date.now()) return hit.result;
  if(cache.size>32) cache.delete(cache.keys().next().value!);
  const controller=new AbortController();
  const timeout=window.setTimeout(()=>controller.abort(),18000);
  const result=fetch(url,{signal:controller.signal,referrerPolicy:"no-referrer"})
    .then(r=>{if(!r.ok) throw new Error(String(r.status)); return r.json();})
    .catch(error=>{cache.delete(url);throw error;})
    .finally(()=>window.clearTimeout(timeout));
  cache.set(url,{expires:Date.now()+seconds*1000,result});
  return result;
}

async function tide(here:Point, proximity:number):Promise<Signal> {
  const root="https://api.tidesandcurrents.noaa.gov/";
  const data=await get(root+"mdapi/prod/webapi/stations.json?type=tidepredictions",86400);
  let distance=15, station="";
  for(const s of data.stations) {
    const d=km(here,{lat:Number(s.lat),lon:Number(s.lng)});
    if(d<distance) {distance=d;station=s.id;}
  }
  if(!station) return silent("No NOAA prediction station within 15 km");
  const day=(delta:number)=>new Date(Date.now()+86400000*delta).toISOString().slice(0,10).replace(/-/g,"");
  const query=new URLSearchParams({product:"predictions",application:"TechnoPeace",datum:"MLLW",station,
    interval:"hilo",units:"metric",time_zone:"gmt",format:"json",begin_date:day(-1),end_date:day(1)});
  const dataPoints=await get(root+"api/prod/datagetter?"+query,3600);
  const signal=tidePhase(dataPoints.predictions??[],Date.now());
  return {...signal,level:signal.level*proximity,note:signal.note+" • station "+station};
}

function empty(key:string, note:string) {
  return {key,ground:"Unknown" as ReturnType<typeof groundAt>,shore:0,
    geology:silent(note),wildlife:silent(note),tides:silent(note),waterways:silent(note),waves:silent(note)};
}
export function useLocalSignals(lat:number, lon:number, enabled:boolean) {
  const key=enabled?lat+","+lon:"";
  const [state,set]=useState(()=>empty("","Waiting for location"));
  useEffect(()=>{
    if(!key) { set(empty("","Waiting for location"));return; }
    let active=true;
    const here={lat,lon};
    set(empty(key,"Checking local data"));
    function patch(next:Partial<typeof state>) {
      if(active) set(old=>old.key===key?{...old,...next}:old);
    }
    async function geology() {
      try {
        const data=await get("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson",55);
        patch({geology:earthquakes(data,here,Date.now())});
      } catch {patch({geology:silent("USGS unavailable")});}
    }
    async function wildlife() {
      const d1=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
      const params=new URLSearchParams({lat:lat.toFixed(2),lng:lon.toFixed(2),radius:"6",taxon_id:"1",
        d1,order_by:"observed_on",order:"desc",per_page:"100",captive:"false",verifiable:"true"});
      try {patch({wildlife:animals(await get("https://api.inaturalist.org/v1/observations?"+params,580),here,Date.now())});}
      catch {patch({wildlife:silent("iNaturalist unavailable")});}
    }
    async function map() {
      // Send only a rounded map tile centre. Exact distances are computed locally.
      const x=Number(lat.toFixed(3)),y=Number(lon.toFixed(3));
      const around="(around:340,"+x+","+y+")";
      const close="(around:110,"+x+","+y+")";
      const query='[out:json][timeout:12];('+
        'way["natural"~"^(water|coastline)$"]'+around+';way["waterway"]'+around+
        ';way["tidal"="yes"]'+around+';rel["water"~"^(river|lake|reservoir)$"]'+around+
        ';way["surface"]'+close+';way["landuse"~"^(grass|meadow)$"]'+close+
        ';);out geom('+[x-.006,y-.012,x+.006,y+.012].join(",")+');';
      try {
        const result=await get("https://overpass-api.de/api/interpreter?data="+encodeURIComponent(query),1800);
        if(result.remark || !Array.isArray(result.elements)) throw new Error("Map unavailable");
        const {flow,tidal,shore}=nearby(result.elements,here);
        const ground=groundAt(result.elements.filter((f:{geometry?:unknown[]})=>f.geometry?.every(Boolean)),here);
        if (!active) return;
        patch({ground,shore,waterways:{level:flow,status:"fallback",note:flow?"Mapped channel • proximity model":"No nearby mapped channel"},
          waves:{level:shore,status:"fallback",note:shore?"Shore proximity × local wind":"No nearby mapped shore"},
          ...(!tidal ? {tides:silent("Outside mapped tidal reach")} : {})});
        if(tidal && active) {
          try {patch({tides:await tide(here,tidal)});} catch {patch({tides:silent("NOAA unavailable")});}
        }
      } catch {patch({ground:"Unknown",shore:0,tides:silent("Map unavailable"),waterways:silent("Map unavailable"),waves:silent("Map unavailable")});}
    }
    const start=window.setTimeout(()=>{void map();void wildlife();void geology();},450);
    const q=window.setInterval(geology,60000);
    const m=window.setInterval(map,300000);
    const w=window.setInterval(wildlife,600000);
    const resume=()=>{if(!document.hidden){void geology();void map();void wildlife();}};
    document.addEventListener("visibilitychange",resume);
    return ()=>{active=false;clearTimeout(start);clearInterval(q);clearInterval(m);clearInterval(w);
      document.removeEventListener("visibilitychange",resume);};
  },[key,lat,lon]);
  return state.key===key?state:empty(key,"Waiting for location");
}

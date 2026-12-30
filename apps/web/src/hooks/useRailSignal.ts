import { useEffect,useState } from "react";
import { METRO_NORTH_FEED,emptyRail,inMetroNorthRegion,railFromFeed,type RailSignal } from "../lib/railSignal";
// Cache only the regional public feed in memory. No user coordinates or history
// are sent to the provider. Aggregate locally; raw identifiers remain private.
let cache:{at:number;feed:Awaited<ReturnType<typeof fetchFeed>>}|null=null;
async function fetchFeed(signal:AbortSignal){
  const r=await fetch(METRO_NORTH_FEED,{signal,referrerPolicy:"no-referrer"});
  if(!r.ok)throw new Error("MTA feed unavailable");
  const bytes=await r.arrayBuffer();
  if(bytes.byteLength>8_000_000)throw new Error("Unexpected MTA feed size");
  const {default:binding}=await import("gtfs-realtime-bindings");
  return binding.transit_realtime.FeedMessage.decode(new Uint8Array(bytes));
}
export function useRailSignal(lat:number,lon:number,enabled:boolean):RailSignal {
  const key=enabled?lat+","+lon:"";
  const [state,setState]=useState<{key:string;signal:RailSignal}>({key:"",signal:emptyRail("unavailable","Waiting for location")});
  useEffect(()=>{
    if(!enabled||!inMetroNorthRegion(lat,lon)){setState({key,signal:emptyRail(enabled?"outside":"unavailable",enabled?"Outside Metro-North adapter region":"Waiting for selected place")});return;}
    let active=true,request:AbortController|null=null;
    async function poll(){
      if(request||document.hidden)return;
      const c=new AbortController();request=c;
      const timeout=window.setTimeout(()=>c.abort(),10000);
      try{
        const now=Date.now(),reused=cache&&now-cache.at<30000?cache.feed:null;
        const feed=reused??await fetchFeed(c.signal);
        if(!active||c.signal.aborted)return;
        if(!reused)cache={at:Date.now(),feed};setState({key,signal:railFromFeed(feed,lat,lon,Date.now())});
      }catch{if(active)setState({key,signal:emptyRail("unavailable","MTA vehicle feed unavailable (network or browser access)")});}
      finally{clearTimeout(timeout);request=null;}
    }
    const timer=window.setInterval(()=>void poll(),45000);const resume=()=>void poll();
    document.addEventListener("visibilitychange",resume);void poll();
    return()=>{active=false;request?.abort();clearInterval(timer);document.removeEventListener("visibilitychange",resume);};
  },[enabled,key,lat,lon]);
  const v=state.key===key?state.signal:emptyRail("unavailable","Checking Metro-North position feed");
  return v.timestampMs!==null&&Date.now()-v.timestampMs>180000?emptyRail("unavailable","MTA feed expired"):v;
}

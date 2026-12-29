import { useEffect, useMemo, useState } from "react";
import type { ServerSignalsPayload } from "@technopeace/codex-data/types/SignalPayload";
import type { AirSignal, RoadSignal } from "@technopeace/codex-data/types/ManMadeSignals";

export type AirSignalState = {
  status: "idle" | "loading" | "live" | "unavailable" | "error";
  air: AirSignal | null;
  roadStatus: "idle" | "loading" | "live" | "unavailable" | "error";
  road: RoadSignal | null;
  error?: string;
  roadError?: string;
};

const DEFAULT_STATE: AirSignalState = {
  status: "idle",
  air: null,
  roadStatus: "idle",
  road: null,
};

function clampCoord(value: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : 0;
}

function parseSignalsPayload(payload: unknown): AirSignalState {
  if (!payload || typeof payload !== "object") {
    return {
      status: "error",
      air: null,
      error: "invalid-payload",
      roadStatus: "error",
      road: null,
      roadError: "invalid-payload",
    };
  }

  const typed = payload as Partial<ServerSignalsPayload>;
  const candidateAir = typed.manMade?.air;
  const validLayer=(v:unknown):boolean=>typeof v==="object"&&v!==null&&["density","proximity","motion","tension","brightness","pulseRate"].every(k=>typeof (v as Record<string,unknown>)[k]==="number"&&Number.isFinite((v as Record<string,number>)[k]));
  const air=candidateAir&&Number.isFinite(candidateAir.count)&&candidateAir.count>=0&&validLayer(candidateAir.normalized)?candidateAir:null;
  const road=typed.manMade?.road&&validLayer(typed.manMade.road.normalized)?typed.manMade.road:null;
  const status = typed.meta?.airStatus;
  const roadStatus = typed.meta?.roadStatus;

  const normalizedRoadStatus =
    roadStatus === "live" && road ? "live" : roadStatus === "unavailable" ? "unavailable" : "error";
  const roadError = typed.meta?.roadError;

  if (status === "live" && air) {
    return {
      status: "live",
      air,
      roadStatus: normalizedRoadStatus,
      road: normalizedRoadStatus === "live" ? road : null,
      roadError,
    };
  }

  if (status === "unavailable") {
    return {
      status: "unavailable",
      air: null,
      error: typed.meta?.airError,
      roadStatus: normalizedRoadStatus,
      road: normalizedRoadStatus === "live" ? road : null,
      roadError,
    };
  }

  return {
    status: "error",
    air: null,
    error: "missing-air-status",
    roadStatus: normalizedRoadStatus,
    road: normalizedRoadStatus === "live" ? road : null,
    roadError,
  };
}

export function useManMadeAirSignal(latitude: number, longitude: number, enabled=true) {
  const [state, setState] = useState<AirSignalState>(DEFAULT_STATE);

  const lat = useMemo(() => clampCoord(latitude, -90, 90), [latitude]);
  const lon = useMemo(() => clampCoord(longitude, -180, 180), [longitude]);

  const key=enabled?lat.toFixed(3)+","+lon.toFixed(3):"";
  const [stateKey,setStateKey]=useState("");
  useEffect(() => {
    if(!key){setStateKey("");setState(DEFAULT_STATE);return;}
    const controller=new AbortController();
    let busy=false;
    setStateKey(key);setState({...DEFAULT_STATE,status:"loading",roadStatus:"loading"});
    async function loadSignal(){
      if(busy||controller.signal.aborted)return;
      busy=true;
      const request=new AbortController();
      const cancel=()=>request.abort();controller.signal.addEventListener("abort",cancel);
      const timeout=window.setTimeout(cancel,25000);
      const query = new URLSearchParams({lat:lat.toFixed(3),lon:lon.toFixed(3)});
      // Public backend origin only, never a provider API key.
      const origin=(import.meta.env.VITE_SIGNALS_API_ORIGIN??"").replace(/\/$/,"");
      try{
        const response=await fetch(`${origin}/signals?${query}`,{signal:request.signal});
        if(!response.ok)throw new Error(`signals-http-${response.status}`);
        if(!response.headers.get("content-type")?.includes("application/json"))throw new Error("signals-api-not-json");
        const next=parseSignalsPayload(await response.json());
        if(!controller.signal.aborted)setState(next);
      }catch(error){
        if(!controller.signal.aborted)setState({status:"error",air:null,roadStatus:"error",road:null,error:error instanceof Error?error.message:"signals-fetch-failed"});
      }finally{busy=false;window.clearTimeout(timeout);controller.signal.removeEventListener("abort",cancel);}
    }
    void loadSignal();
    const poll=window.setInterval(()=>{if(!document.hidden)void loadSignal();},90000);
    const resume=()=>{if(!document.hidden)void loadSignal();};
    document.addEventListener("visibilitychange",resume);
    return ()=>{controller.abort();window.clearInterval(poll);document.removeEventListener("visibilitychange",resume);};
  },[key]);
  return stateKey===key?state:DEFAULT_STATE;
}

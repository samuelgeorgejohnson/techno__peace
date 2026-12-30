import { useEffect, useMemo, useState } from "react";
import { celestialFrame } from "../lib/celestial";

export function useCelestialFrame(latitude: number, longitude: number) {
  const [time, setTime] = useState(Date.now);
  useEffect(()=>{
    const tick=()=>{if(!document.hidden)setTime(Date.now());};
    const timer=window.setInterval(tick,30000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",tick);};
  },[]);
  return useMemo(()=>celestialFrame(latitude,longitude,time),[latitude,longitude,time]);
}

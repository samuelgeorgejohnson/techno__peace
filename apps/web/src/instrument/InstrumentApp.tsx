import { useMemo, useState } from "react";
import {findPlace} from "../site/atlas/catalog";
import { useLocation } from "@technopeace/codex-map/src/useLocation";
import SkyInstrument from "../components/SkyInstrument";

export default function InstrumentApp() {
  const { location, error: locationError, isRequestingLocation, requestCurrentLocation, source, setManualLocation } = useLocation();

  const selected=useMemo(()=>findPlace(new URLSearchParams(window.location.search).get("place")??""),[]);
  const [selecting,setSelecting]=useState(Boolean(selected));
  const locationText = useMemo(() => {
    if (location.placeName) return location.placeName;

    if (location.lat !== 0 || location.lon !== 0) {
      const sourceLabel = source === "manual" ? "manual" : source === "gps" ? "gps" : "default";
      return `${location.lat.toFixed(5)}, ${location.lon.toFixed(5)} (${sourceLabel})`;
    }

    if (locationError) return `Location unavailable: ${locationError}`;
    if (isRequestingLocation) return "Requesting location…";
    return "Location not requested yet.";
  }, [isRequestingLocation, location, locationError, source]);

  return (
    <div style={{ position: "relative", width: "100vw", height: "100dvh", minHeight: "100svh" }}>
      {selected&&selecting?<div className="tp-atlas-prompt" role="dialog" aria-label="Select tuning location"><h2>Tune {selected.title}?</h2><p>Use the Atlas reference location or follow your current GPS location.</p><button className="tp-site-primary" onClick={()=>{setManualLocation({lat:selected.latitude,lon:selected.longitude,placeName:selected.title,date:new Date().toISOString().slice(0,10)});setSelecting(false);}}>Tune Atlas location</button><button className="tp-site-secondary" onClick={()=>{requestCurrentLocation(true);setSelecting(false);}}>Follow my location</button><p><a href="/atlas">Return to Atlas</a></p></div>:<SkyInstrument
        locationText={locationText}
        isRequestingLocation={isRequestingLocation}
        onRequestLocation={() => requestCurrentLocation(true)}
      />}
    </div>
  );
}

import {derivePlaceBaseFrequency} from "./placeTuning.ts";
export type Snapshot = {
  schema:1; atMs:number; location:{latitude:number;longitude:number};
  weather?:{provider:string; observedAtMs:number; windMps:number; cloudCover:number};
};
// Portable, framework-free contract; no background location storage or network.
export function offlineControls(snapshot:Snapshot,nowMs:number) {
  if(snapshot.schema!==1||!Number.isFinite(snapshot.atMs)||!Number.isFinite(nowMs)||
    ![snapshot.location.latitude,snapshot.location.longitude].every(Number.isFinite)||
    Math.abs(snapshot.location.latitude)>90||Math.abs(snapshot.location.longitude)>180)throw new Error("Invalid snapshot");
  const w=snapshot.weather;
  const valid=w!==undefined&&Number.isFinite(w.observedAtMs)&&w.observedAtMs<=nowMs&&
    [w.windMps,w.cloudCover].every(Number.isFinite)&&w.windMps>=0&&w.cloudCover>=0&&w.cloudCover<=1;
  return {placeHz:derivePlaceBaseFrequency(snapshot.location.latitude,snapshot.location.longitude),
    source:valid?"cached" as const:"unavailable" as const,
    ageMs:valid?nowMs-w.observedAtMs:null,windMps:valid?w.windMps:null,cloudCover:valid?w.cloudCover:null};
}

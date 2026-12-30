const fields:Record<string,[number,number]>={temperature_2m:[-100,65],cloud_cover:[0,100],wind_speed_10m:[0,600],relative_humidity_2m:[0,100],precipitation:[0,500],rain:[0,500],showers:[0,500],snowfall:[0,500],weather_code:[0,99]};
export function validateCurrentWeather(payload:unknown,nowMs:number) {
  if(!payload||typeof payload!=="object")throw new Error("Invalid weather response");
  const data=payload as Record<string,any>;
  const current=data.current;
  if(!current||typeof current.time!=="string"||!Number.isFinite(data.utc_offset_seconds)||Math.abs(data.utc_offset_seconds)>50400)
    throw new Error("Missing weather timestamp or time zone");
  const observedAtMs=Date.parse(current.time+"Z")-data.utc_offset_seconds*1000;
  if(!Number.isFinite(observedAtMs)||observedAtMs>nowMs+900000||nowMs-observedAtMs>3600000)throw new Error("Expired weather interval");
  for(const [key,[lo,hi]] of Object.entries(fields)) {
    const value=current[key];if(typeof value!=="number"||!Number.isFinite(value)||value<lo||value>hi)throw new Error("Invalid weather field: "+key);
  }
  return {observedAtMs,timezone:typeof data.timezone==="string"?data.timezone:undefined};
}
/** Prefer the selected place's civil timezone; otherwise longitude-based
 * solar time approximation, never the browser's unrelated time zone. */
export function placeHour(nowMs:number,longitude:number,timezone?:string) {
  if(timezone)try{return Number(new Intl.DateTimeFormat("en-US",{timeZone:timezone,hour:"numeric",hourCycle:"h23"}).format(new Date(nowMs)));}catch{}
  return ((nowMs/3600000+longitude/15)%24+24)%24;
}

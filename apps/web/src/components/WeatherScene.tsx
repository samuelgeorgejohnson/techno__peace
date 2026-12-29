import { precipitation } from "../precipitation";
import { memo, useMemo } from "react";
import { useCelestialFrame } from "../hooks/useCelestialFrame";
import { placeInSky, type CelestialFrame } from "../lib/celestial";
import type { CurrentWeatherSignalPayload } from "@technopeace/codex-data/types/SignalPayload";
import { getClockSkyFallback, getSkyState } from "./getSkyState";
import "./weatherScene.css";

export function visualSky(w: CurrentWeatherSignalPayload, frame?: CelestialFrame) {
  const sun = frame ? {isDay:frame.sun.altitudeDeg>=0,sunAltitudeDeg:frame.sun.altitudeDeg} : w.status === "live" ? w : getClockSkyFallback();
  return getSkyState({
    isDay: sun.isDay, sunAltitudeDeg: sun.sunAltitudeDeg,
    cloudCover: w.cloudCover, windMps: w.windMps,
    moonIllumination: frame?.moon.illumination ?? 1 - Math.abs(2 * w.moonPhase - 1),
  });
}

// A fixed seed keeps the sky still across React renders.
const scatter = (i: number) => Math.abs(Math.sin(i * 73.174) * 43758.54) % 1;

function Meadow() {
  return <svg className="tp-meadow" viewBox="0 0 1200 280" preserveAspectRatio="xMidYMax slice">
    <path fill="#668e94" d="M0 40Q150 8 322 75T730 65T1200 30V280H0Z"/>
    <path fill="#416e6b" d="M0 90Q250 5 510 96T1000 76T1200 65V280H0Z"/>
    <path fill="#90b65c" d="M0 70Q410 139 730 90T1200 96V280H0Z"/>
    <path fill="#65994d" d="M0 130Q410 60 790 134T1200 111V280H0Z"/>
    <path fill="#398062" d="M0 155Q320 213 810 151T1200 169V280H0Z"/>
    <ellipse cx="608" cy="190" rx="234" ry="15" fill="#203f40" opacity=".45"/>
    <g fill="none" stroke="#f9ffd5" opacity=".54">
      {[1,2,3].map(i => <ellipse key={i} cx="600" cy="180" rx={206+i*i*22} ry={24+i*i*5}/>)}
    </g>
    <g transform="translate(400 188)">
      <path fill="#1e3247" d="M143-37Q180-56 214-46L345-18L354-26L374-15L368-2L176 3L140-6Z"/>
      <path fill="#354660" d="M187-43L257-73Q274-78 289-61L366-10L344-6L270-42L218-10Z"/>
      <path fill="#ffdd9f" d="M347-12L364-24Q371-31 375-18L387-8Q390-2 382-2L347-2Z"/>
      <path fill="#242239" d="M61-36Q43-70 18-45Q-1-45 1-22Q-16 3 17 4H74Z"/>
      <path fill="#ab5c42" d="M28-35L43-49L48-56L53-49Q70-49 68-35L91-32L83-8L50-17Q29-14 28-35Z"/>
      <path fill="none" stroke="#402532" strokeWidth="2" d="M38-42q4 5 7 0"/>
      <path fill="#ffab6c" d="M69-34Q87-55 121-47L167-39L173-3L67-3Q53-10 69-34Z"/>
      <path fill="#d47a50" d="M88-23L130-11L202-9L218-4L202 1L123 2L85-6Z"/>
      <path fill="#ffce87" d="M69-34Q87-49 112-30L103-5L69-10Z"/>
    </g>
  </svg>;
}

export const WeatherScene = memo(function WeatherScene({weather:w, home=false, lightning=1}:{
  weather: CurrentWeatherSignalPayload; home?: boolean; lightning?: number;
}) {
  const frame = useCelestialFrame(w.latitude,w.longitude);
  const sky = visualSky(w,frame);
  const light = sky.dayness;
  const cloud = w.cloudCover;
  const conditions = precipitation(w);
  const rain = conditions.mm;
  const offset = useMemo(()=>-(performance.now()/1000%23),[conditions.storm]);
  const wind = Math.min(20,w.windMps);
  return <div aria-hidden="true" className="tp-weather" data-phase={sky.phase}
    style={{background:`linear-gradient(${sky.topColor}, ${sky.midColor} 52%, ${sky.horizonColor} 85%)`}}>
    <div className="tp-glow" style={{opacity:sky.horizonWarmth*(1-cloud*.8)}}/>
    {(["sun","moon"] as const).map(name=>{
      const body=frame[name], point=placeInSky(body);
      if(!point.visible)return null;
      return <div key={name} className={`tp-celestial-orb tp-${name}`}
        style={{left:`${point.x*100}%`,top:`${8+point.y*(home?65:85)}%`,
          opacity:(1-cloud*.86)*(name==="sun"?.95:.25+body.illumination*.72)}}>
        {name==="moon" && <span style={{opacity:1-body.illumination}}/>}
      </div>;
    })}
    {home && light<.8 && <svg width="100%" height="100%" style={{opacity:(1-light)*(1-cloud)}}>
      {Array.from({length:90},(_,i)=><circle key={i} cx={scatter(i)*100+"%"} cy={scatter(i+90)*70+"%"} r={.5+scatter(i+180)} fill="white"/>)}
    </svg>}
    {[0,1].map(i=><div key={i} className="tp-cloudbank" style={{
      opacity:cloud*(.18+.55*light), top:i ? "19%":"-5%",
      animationDuration:(95+i*53)/(1+wind*.28)+"s", animationDelay:i ? "-36s":"-8s",
      animationPlayState:wind===0 ? "paused":"running"
    }}/>)}
    <div className="tp-mist" style={{opacity:Math.min(.88,conditions.fog*.6+conditions.dew*.13+Math.max(0,(w.humidityPct-65)/100)*(.4+light))}}/>
    {home && <div className="tp-land" style={{filter:`brightness(${.38+.62*light-cloud*.12})`}}><Meadow/></div>}
    {conditions.storm && lightning>0 && <div style={{opacity:Math.min(1,lightning)}}>
      <div className="tp-storm-glow" style={{animationDelay:offset+"s"}}/>
    </div>}
    {rain>0 && <div className="tp-showers" style={{transform:`skewX(${conditions.east*wind}deg)`}}>
      {Array.from({length:Math.min(150,Math.ceil(28+rain*32))},(_,i)=>{
        const ice = conditions.hail || conditions.kind === "Sleet (estimated)" && scatter(i+610) < .65;
        const flake = !ice && scatter(i+710) < conditions.snowShare;
        const duration = (flake ? 5 : ice ? 1.05 : .65) * (1+scatter(i+300)*.85);
        const size = ice ? 3 : 2+scatter(i+450)*4;
        return <i key={i} style={{left:scatter(i)*100+"%",animationDelay:-scatter(i+150)*duration+"s",
          animationDuration:duration+"s",height:flake||ice ? size : 8+scatter(i+450)*18,
          ...(flake||ice ? {width:size,borderRadius:"50%",background:ice ? "#cbe9ff" : "#ffffffce"} : {})}}/>;
      })}
    </div>}
  </div>;
});

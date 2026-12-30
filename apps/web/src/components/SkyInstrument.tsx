import { layers, zero, type Layer, type Levels, type Signal } from "../place";
import { useLocalSignals } from "../hooks/useLocalSignals";
import { useLocation } from "@technopeace/codex-map/src/useLocation";
import { precipitation, weatherGain, type Conditions } from "../precipitation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CelestialMixerState, CelestialSignals } from "@technopeace/codex-data/types/CelestialSignals";
import type { AirSignal, ManMadeMixerState } from "@technopeace/codex-data/types/ManMadeSignals";
import type { AudioEngineSignalPayload, ChaosLaneId, ChaosPattern, ChaosMixerChannel, ChaosMixerState } from "@technopeace/codex-data/types/SignalPayload";
import { derivePlaceBaseFrequency, useAudioEngine } from "../hooks/useAudioEngine";
import type { AudioMonitorState } from "../hooks/useAudioEngine";
import { useCurrentWeatherSignal } from "../hooks/useCurrentWeatherSignal";
import { useManMadeAirSignal } from "../hooks/useManMadeAirSignal";
import { visualSky, WeatherScene } from "./WeatherScene";
import SplashIntro from "./SplashIntro";
import { useCelestialFrame } from "../hooks/useCelestialFrame";
import { modulationPercent } from "../lib/mixerActivity";
import { DEFAULT_CHAOS_MIX } from "../lib/chaosMixer";
import { defaultGroupMixer, type GroupMixerState, type MixGroup } from "../lib/groupMixer";
import {useRailSignal} from "../hooks/useRailSignal";
import { usePerformanceRecorder } from "../hooks/usePerformanceRecorder";
import {PRESET_KEY,parseSetupPreset,type SetupPreset} from "../lib/setupPreset";

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
function clampRange(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x));
}

function fractional(value: number) {
  return value - Math.floor(value);
}

function hashNoise(lat: number, lon: number, seed: number) {
  return fractional(Math.sin((lat + 90) * 11.731 + (lon + 180) * 73.192 + seed * 19.33) * 43758.5453);
}

function toQualitative(value: number, labels: [string, string, string]) {
  if (value < 0.33) return labels[0];
  if (value < 0.66) return labels[1];
  return labels[2];
}

function buildProceduralAirSignal(lat: number, lon: number, isDay: boolean): AirSignal {
  const now = Date.now();
  const phaseSlow = now / (1000 * 60 * 17);
  const phaseMid = now / (1000 * 60 * 9);
  const seedA = hashNoise(lat, lon, 0.7);
  const seedB = hashNoise(lat, lon, 2.3);
  const urbanBias = clamp01(0.24 + 0.26 * (1 - Math.abs(lat) / 90) + 0.16 * Math.abs(Math.sin((lon * Math.PI) / 180)));
  const dayLift = isDay ? 1 : 0;
  const densityBase = isDay ? 0.2 : 0.05;
  const densitySpan = isDay ? 0.42 : 0.16;
  const drift = (Math.sin(phaseSlow + seedA * Math.PI * 2) + 1) / 2;
  const motionDrift = (Math.sin(phaseMid + seedB * Math.PI * 2) + 1) / 2;
  const density = clamp01(densityBase + densitySpan * (0.45 * urbanBias + 0.35 * drift + 0.2 * dayLift));
  const proximity = clamp01(0.08 + 0.6 * urbanBias + 0.22 * motionDrift);
  const motion = clamp01(0.15 + 0.5 * dayLift + 0.25 * drift + 0.1 * motionDrift);
  const nearbyCount = Math.max(0, Math.round(density * (2 + 8 * urbanBias + 5 * dayLift)));

  return {
    count: nearbyCount,
    nearestDistanceKm: Math.max(2, (1 - proximity) * 42),
    avgAltitudeM: 2200 + 6200 * density,
    avgVelocityMps: 145 + 85 * motion,
    headingSpread: 24 + 130 * motion,
    normalized: {
      density,
      proximity,
      motion,
      tension: clamp01(0.25 + 0.4 * motion + 0.2 * density),
      brightness: clamp01(0.24 + 0.56 * density + 0.2 * dayLift),
      pulseRate: 0.45 + density * 1.6,
    },
  };
}

type Pt = { x: number; y: number; pressure: number };
type HeldSkyVoice = Pt & { frequencyHz: number; voiceId: number; startedAt: number };
type ActiveTouch = Pt & { pointerId: number; startedAt: number; voiceId: number };

const MAX_SKY_VOICES = 3;

const CHAOS_STEPS = 16;
const SCALE_LABELS = ["1", "2", "♭3", "4", "5", "♭6", "♭7"];
const CHAOS_LANES: Array<{ id: ChaosLaneId; label: string }> = [
  { id: "kick", label: "Kick" },
  { id: "bass", label: "Bass" },
  { id: "hat", label: "Hat" },
];

function makeDefaultChaosPattern(): ChaosPattern {
  return {
    kick: Array.from({ length: CHAOS_STEPS }, (_, i) => ({ on: i % 4 === 0, accent: i % 8 === 0 })),
    bass: Array.from({ length: CHAOS_STEPS }, (_, i) => ({ on: i % 8 === 0 || i % 8 === 5, accent: i % 8 === 0 })),
    hat: Array.from({ length: CHAOS_STEPS }, (_, i) => ({ on: i % 2 === 0, accent: i % 4 === 2 })),
  };
}
type Channel = { id: string; name: string; detail: string; chaosKey?: ChaosMixerChannel; groupKey?: MixGroup };
type MixerPage = { id: string; title: string; blurb: string; channels: Channel[] };
type DiagnosticSourceStatus = "live" | "fallback" | "unavailable" | "user-controlled";
type DiagnosticRow = {
  category: string;
  label: string;
  raw: string;
  userControl: string;
  effective: string;
  source: DiagnosticSourceStatus;
  note: string;
};

const names: Record<Layer,string> = {geology:"Geology",wildlife:"Wildlife",lightning:"Lightning",thunder:"Thunder",tides:"Tides",waves:"Waves",waterways:"Waterways"};
const initialMixerPages: MixerPage[] = [
  {
    id:"master",title:"Master mix",blurb:"Balance natural sounds, human activity and music without changing individual channel faders.",
    channels:[
      {id:"groupNatural",name:"Natural",detail:"Weather, water, geology and wildlife",groupKey:"natural"},
      {id:"groupArtificial",name:"Artificial",detail:"Transport and built environment",groupKey:"artificial"},
      {id:"groupMusic",name:"Music",detail:"Place tones, chimes and Chaos rhythm",groupKey:"music"},
    ],
  },
  {
    id: "weather",
    title: "Weather channels",
    blurb: "Blend the sky's natural voices into the instrument.",
    channels: [
      { id: "rain", name: "Precipitation", detail: "Rain, showers, snow and ice" },
      { id:"lightning", name:"Lightning", detail:"Storm crack and soft light • simulated" },
      { id:"thunder", name:"Thunder", detail:"Delayed storm rumble • simulated" },
      { id:"geology", name:"Geology", detail:"USGS earthquakes • past hour within 150 km" },
      { id:"wildlife", name:"Wildlife", detail:"Recent animal reports • synthesized activity" },
      { id: "wind", name: "Wind", detail: "Low swells, directional gusts and short rustles" },
      { id: "humidity", name: "Humidity", detail: "Diffusion and wet air softness" },
      { id: "placeDrone", name: "Place Drone", detail: "Base drone level and place resonance" },
      { id: "birds", name: "Birds", detail: "Daytime chirps and garden life" },
    ],
  },
  {
    id:"water", title:"Water", blurb:"Local water textures • © OpenStreetMap contributors",
    channels:[
      {id:"tides", name:"Tides", detail:"NOAA predictions at mapped tidal shores"},
      {id:"waterways", name:"Waterways", detail:"Nearby rivers, streams and canals"},
      {id:"waves", name:"Waves", detail:"Wind-driven wave model near a mapped shore"},
    ],
  },
  {
    id: "celestial",
    title: "Celestial channels",
    blurb: "Balance sunlight and moonlight motion against the weather bed.",
    channels: [
      { id: "sun", name: "Sun", detail: "Daylight tone movement and warmth" },
      { id: "moon", name: "Moon", detail: "Lunar modulation and night drift" },
      { id: "chimes", name: "Chimes", detail: "Sparse bell tones and air shimmer" },
    ],
  },
  {
    id: "man-made",
    title: "Man-made channels",
    blurb: "Shape the urban and mechanical layers around the weather bed.",
    channels: [
      { id: "train", name: "Train", detail: "Fresh Metro-North vehicle positions • simulated rail rumble" },
      { id: "traffic", name: "Traffic", detail: "Passing tires and city motion" },
      { id: "air", name: "Air", detail: "Aircraft movement and sky lanes" },
      { id: "harbor", name: "Boats", detail: "Vessel layer • inactive" },
    ],
  },
];

const chaosMixerPage: MixerPage = {
  id: "chaos", title: "Chaos mixer", blurb: "Mix your instrument and sequencer. The rhythm fader controls all four rhythm layers; the environmental mixer pages remain independent.",
  channels: [
    {id:"chaosKick", name:"Kick", detail:"Sequenced kick drum", chaosKey:"kick"},
    {id:"chaosBass", name:"Bass", detail:"Sequenced bass and sub", chaosKey:"bass"},
    {id:"chaosHat", name:"Hi-hat", detail:"Sequenced hi-hat transients", chaosKey:"hat"},
    {id:"chaosTexture", name:"Noise texture", detail:"Continuous Chaos hiss", chaosKey:"texture"},
    {id:"chaosTone", name:"Place tones", detail:"Playable voice, drone and held harmony in Chaos", chaosKey:"tone"},
    {id:"chaosRhythm", name:"Rhythm master", detail:"Kick, bass, hi-hat and noise together", chaosKey:"rhythm"},
  ],
};

const INITIAL_MIX_LEVELS: Record<string, number> = {
  geology:100, wildlife:100, lightning:100, thunder:100, waterways:100, waves:100, tides:100,
  wind: 100,
  rain: 100,
  humidity: 100,
  sun: 100,
  moon: 100,
  placeDrone: 100,
  birds: 100,
  chimes: 100,
  train: 100,
  traffic: 100,
  air: 100,
  harbor: 0,
};

const AUDIO_MONITOR_LAYERS: Array<{ id: keyof AudioMonitorState; label: string }> = [
  { id: "baseDrone", label: "Base drone" },
  { id: "wind", label: "Wind" },
  { id: "rain", label: "Precip." },
  { id: "birds", label: "Birds" },
  { id: "chimes", label: "Chimes" },
  { id: "air", label: "Air" },
  { id: "traffic", label: "Traffic" },
  ...layers.map(id=>({id,label:names[id]})),
];
const AUDIO_MONITOR_LABELS: Record<keyof AudioMonitorState, string> = AUDIO_MONITOR_LAYERS.reduce(
  (acc, layer) => ({ ...acc, [layer.id]: layer.label.toLowerCase() }),
  {} as Record<keyof AudioMonitorState, string>,
);

const DEFAULT_AUDIO_MONITOR_STATE: AudioMonitorState = {
  baseDrone: true,
  wind: true,
  rain: true,
  birds: true,
  chimes: true,
  air: true,
  traffic: true, geology:true,wildlife:true,lightning:true,thunder:true,waves:true,waterways:true,tides:true,
};

function FadersIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 4V20M12 4V20M18 4V20"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect x="4" y="7" width="4" height="4" rx="1.2" fill="currentColor" />
      <rect x="10" y="13" width="4" height="4" rx="1.2" fill="currentColor" />
      <rect x="16" y="9" width="4" height="4" rx="1.2" fill="currentColor" />
    </svg>
  );
}

type SkyInstrumentProps = {
  locationText: string;
  isRequestingLocation: boolean;
  onRequestLocation: () => void;
};

export default function SkyInstrument({
  locationText,
  isRequestingLocation,
  onRequestLocation,
}: SkyInstrumentProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const fadeFrameRef = useRef<number | null>(null);
  const chaosLongPressTimersRef = useRef<Map<number, number>>(new Map());
  const chaosLongPressConsumedRef = useRef<Set<string>>(new Set());
  const { start, update, isRunning, setAudioMonitorState, readActivity, getRecordingSource } = useAudioEngine();
  const recorder=usePerformanceRecorder(getRecordingSource);
  const weather = useCurrentWeatherSignal();
  const astronomy=useCelestialFrame(weather.latitude,weather.longitude);
  const tracking = useLocation();
  const rail=useRailSignal(tracking.location.lat,tracking.location.lon,tracking.source!=="default"&&!tracking.error);
  const local = useLocalSignals(tracking.location.lat,tracking.location.lon,
    tracking.source==="manual" || (tracking.source==="gps" && !tracking.error));

  const [pt, setPt] = useState<Pt>({ x: 0.5, y: 0.5, pressure: 0 });
  const [hasUnlockedAudio, setHasUnlockedAudio] = useState(false);
  const [isUnlocking,setIsUnlocking]=useState(false);
  const unlockingRef=useRef(false);
  const [unlockError,setUnlockError]=useState("");
  const [activity,setActivity]=useState<Record<string,number>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [activePageId, setActivePageId] = useState(initialMixerPages[0].id);
  const [mixLevels, setMixLevels] = useState<Record<string, number>>(INITIAL_MIX_LEVELS);
  const [chaosMixer, setChaosMixer] = useState<ChaosMixerState>({...DEFAULT_CHAOS_MIX});
  const [groupMixer,setGroupMixer]=useState<GroupMixerState>(defaultGroupMixer);
  const [setupStatus,setSetupStatus]=useState("");
  const [offlineShellReady,setOfflineShellReady]=useState(false);
  const [networkOnline,setNetworkOnline]=useState(()=>navigator.onLine);
  useEffect(()=>{
    const online=()=>setNetworkOnline(navigator.onLine);
    const changed=()=>setOfflineShellReady(Boolean(navigator.serviceWorker?.controller));
    changed();window.addEventListener("online",online);window.addEventListener("offline",online);
    navigator.serviceWorker?.addEventListener("controllerchange",changed);
    return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",online);navigator.serviceWorker?.removeEventListener("controllerchange",changed);};
  },[]);
  const [hasCompletedSplash, setHasCompletedSplash] = useState(false);
  const completeSplash=useCallback(()=>setHasCompletedSplash(true),[]);
  const [isCompactHud, setIsCompactHud] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [performanceMode, setPerformanceMode] = useState<"sky" | "chaos">("sky");
  const [chaosTempoBpm, setChaosTempoBpm] = useState(100);
  const [audioMonitor, setAudioMonitor] = useState<AudioMonitorState>(DEFAULT_AUDIO_MONITOR_STATE);
  const [chaosVizStep, setChaosVizStep] = useState(0);
  const [chaosPattern, setChaosPattern] = useState<ChaosPattern>(() => makeDefaultChaosPattern());
  const [pulseLock, setPulseLock] = useState(true);
  const [holdChaos, setHoldChaos] = useState(false);
  const [skyHold, setSkyHold] = useState(false);
  const [activeTouches, setActiveTouches] = useState<Record<number, ActiveTouch>>({});
  const [heldSkyVoices, setHeldSkyVoices] = useState<HeldSkyVoice[]>([]);
  const [heldSkyReferenceHz, setHeldSkyReferenceHz] = useState<number | null>(null);
  const [chaosReferenceHz, setChaosReferenceHz] = useState<number | null>(null);
  const [chaosVoiceActive, setChaosVoiceActive] = useState(false);
  const [octaveShift, setOctaveShift] = useState<-2 | -1 | 0 | 1 | 2>(0);
  const [chaosScaleDegree, setChaosScaleDegree] = useState(0);
  const [chaosBassSequence, setChaosBassSequence] = useState<number[]>([]);
  const [kickPitchSemitones, setKickPitchSemitones] = useState(0);
  const [hatPitchSemitones, setHatPitchSemitones] = useState(0);
  const [chaosEditorExpanded, setChaosEditorExpanded] = useState(true);
  const [hudBottom, setHudBottom] = useState(0);
  const nextVoiceIdRef = useRef(1);
  const latestPointRef = useRef(pt);
  const lastSkyPointRef = useRef(pt);
  const manMadeAir = useManMadeAirSignal(weather.latitude, weather.longitude, tracking.source!=="default" && !tracking.error);

  const overlayVisible = useMemo(() => !hasUnlockedAudio, [hasUnlockedAudio]);

  useEffect(() => {
    const root = elRef.current;
    const hud = hudRef.current;
    if (!root || !hud) return;
    const measureHud = () => setHudBottom(Math.ceil(hud.getBoundingClientRect().bottom - root.getBoundingClientRect().top));
    measureHud();
    const observer = new ResizeObserver(measureHud);
    observer.observe(hud);
    window.addEventListener("resize", measureHud);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureHud);
    };
  }, []);
  const dronePressure = 0.58;
  const mixerPages = useMemo(
    () => performanceMode === "chaos" || holdChaos ? [chaosMixerPage, ...initialMixerPages] : initialMixerPages,
    [performanceMode, holdChaos],
  );
  const activePage = mixerPages.find((page) => page.id === activePageId) ?? mixerPages[0];
  const rawWind = weather.status==="live" ? clamp01(weather.windMps / 20) : 0;
  const conditions = useMemo(() => precipitation(weather,local.ground), [weather,local.ground]);
  const currentRainMm = conditions.mm;
  const rawRain = conditions.intensity;
  const rawHumidity = weather.status==="live" ? clamp01(weather.humidityPct / 100) : 0;
  const windMix = (mixLevels.wind ?? 100) / 100;
  const rainMix = (mixLevels.rain ?? 100) / 100;
  const humidityMix = (mixLevels.humidity ?? 100) / 100;
  const sunMix = (mixLevels.sun ?? 100) / 100;
  const moonMix = (mixLevels.moon ?? 100) / 100;
  const placeDroneMix = (mixLevels.placeDrone ?? 100) / 100;
  const birdsMix = (mixLevels.birds ?? 100) / 100;
  const chimesMix = (mixLevels.chimes ?? 100) / 100;
  const moonIllumination = astronomy.moon.illumination;
  const sunIsDay=astronomy.sun.altitudeDeg>=0;
  const moonLightFactor = clamp01(moonIllumination);
  const clearSkyFactor = clamp01(1 - weather.cloudCover);
  const nightFactor = clamp01((-astronomy.sun.altitudeDeg + 6) / 24);
  const sunRawLive = astronomy.sun.altitudeDeg>=0 ? clamp01((astronomy.sun.altitudeDeg+8)/58) : 0;
  const moonRawLive = astronomy.moon.altitudeDeg>=0 ? clamp01(moonIllumination*(.25+.75*nightFactor)) : 0;
  const effectiveSun = clampRange(sunRawLive * sunMix, 0, 2);
  const effectiveMoon = clampRange(moonRawLive * moonMix, 0, 2);
  const celestialMix: CelestialMixerState = useMemo(
    () => ({ sun: effectiveSun, moon: effectiveMoon }),
    [effectiveMoon, effectiveSun],
  );
  const manMadeMix: ManMadeMixerState = useMemo(
    () => ({
      road: (mixLevels.traffic ?? 100) / 100,
      subway: (mixLevels.train ?? 100) / 100,
      air: (mixLevels.air ?? 100) / 100,
      bus: (mixLevels.harbor ?? 100) / 100,
    }),
    [mixLevels.air, mixLevels.harbor, mixLevels.traffic, mixLevels.train],
  );
  const effectiveWind = clamp01(rawWind * windMix);
  const rainTarget = audioMonitor.rain ? weatherGain(conditions, rainMix) : 0;
  const effectiveHumidity = clamp01(rawHumidity * humidityMix);
  const celestialSignals: CelestialSignals = useMemo(
    () => ({
      sun: {
        altitudeDeg: astronomy.sun.altitudeDeg,
        azimuthDeg: astronomy.sun.azimuthDeg,
        dayProgress: clamp01((astronomy.sun.altitudeDeg + 90) / 180),
        isDay: sunIsDay,
        normalized: {
          presence: clamp01((astronomy.sun.altitudeDeg + 15) / 105),
          motion: effectiveSun,
          brightness: sunIsDay ? 1 : 0.18,
          spatialBias: 0,
          modulationDepth: effectiveSun,
          tension: clamp01(1 - weather.cloudCover),
        },
      },
      moon: {
        altitudeDeg: astronomy.moon.altitudeDeg,
        azimuthDeg: astronomy.moon.azimuthDeg,
        phase: astronomy.phase,
        visible: astronomy.moon.altitudeDeg>=0,
        illumination: astronomy.moon.illumination,
        normalized: {
          presence: moonRawLive,
          motion: effectiveMoon,
          brightness: clamp01(1 - astronomy.sun.altitudeDeg / 120),
          spatialBias: 0,
          modulationDepth: effectiveMoon,
          tension: clamp01(moonIllumination),
        },
      },
    }),
    [astronomy, effectiveMoon, effectiveSun, moonIllumination, moonRawLive, weather.cloudCover, weather.isDay, weather.moonPhase, weather.sunAltitudeDeg],
  );
  const placeBaseHz = useMemo(
    () => derivePlaceBaseFrequency(weather.latitude, weather.longitude),
    [weather.latitude, weather.longitude],
  );
  const skyBaseHz = placeBaseHz * Math.pow(2, octaveShift);
  const skyPitchHzFromX = useCallback(
    (x: number) => skyBaseHz * Math.pow(2, clamp01(x) * 2 - 1),
    [skyBaseHz],
  );
  const skyPitchLabel = useCallback(
    (frequencyHz: number) => {
      const semitones = 12 * Math.log2(frequencyHz / skyBaseHz);
      const rounded = Math.round(semitones * 10) / 10;
      return `${rounded >= 0 ? "+" : ""}${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}`;
    },
    [skyBaseHz],
  );
  const currentTonicHz = placeBaseHz * Math.pow(2, ((pt.x - 0.5) * 24) / 12);
  const sky = useMemo(() => visualSky(weather,astronomy), [weather,astronomy]);
  const nightness = 1 - sky.dayness;
  const moonSkyLift = clamp01(moonLightFactor * clearSkyFactor);
  const starVisibility = clamp01((0.15 + nightness * 1.1) * clearSkyFactor * (0.35 + moonSkyLift * 0.9));
  const weatherSourceStatus: DiagnosticSourceStatus =
    weather.status === "live"
      ? (tracking.source==="default" ? "fallback" : "live")
      : weather.status === "fallback"
        ? "fallback"
        : "unavailable";
  const resolvedAirSignal = useMemo(
    () => manMadeAir.air ?? buildProceduralAirSignal(weather.latitude, weather.longitude, weather.isDay),
    [manMadeAir.air, weather.isDay, weather.latitude, weather.longitude],
  );
  const manMadeSourceStatus: DiagnosticSourceStatus = manMadeAir.status === "live" ? "live" : "unavailable";
  const roadSourceStatus: DiagnosticSourceStatus =
    manMadeAir.roadStatus === "live"
      ? "live"
      : manMadeAir.roadStatus === "unavailable"
        ? "unavailable"
        : "fallback";
  const trafficReliable = manMadeAir.roadStatus === "live" && Boolean(manMadeAir.road);

  const sources = useMemo<Record<Layer,Signal>>(()=>{
    const storm:Signal={level:conditions.storm?1:0,status:weatherSourceStatus,
      note:conditions.storm?"Storm code • synthetic event; activity only while sounding":"No storm signal"};
    const wind = weather.status==="live" && weather.latitude===tracking.location.lat && weather.longitude===tracking.location.lon
      ? clamp01(weather.windMps/8) : 0;
    return { lightning:storm,thunder:storm,geology:local.geology,wildlife:local.wildlife,
      waterways:local.waterways,tides:local.tides,waves:{...local.waves,level:local.shore*wind} };
  },[conditions,local,weather,weatherSourceStatus,tracking.location]);
  const localLevels = useMemo(()=>{
    const value={...zero};
    for(const id of layers) value[id]=sources[id].level*(mixLevels[id]??100)/100;
    return value;
  },[sources,mixLevels]);
  const diagnosticsRows: DiagnosticRow[] = useMemo(() => {
    const fmtPercent = (value: number) => `${Math.round(value * 100)}%`;
    const fmtNumber = (value: number, digits = 2) => value.toFixed(digits);
    const rows: DiagnosticRow[] = [
      {category:"Weather values",label:"Weather model provenance",raw:weather.sourceTimestampMs?new Date(weather.sourceTimestampMs).toISOString():"Unavailable",userControl:"Automatic",effective:weather.status==="live"?"Fresh model interval":"Unavailable / neutral controls",source:weatherSourceStatus,note:"Open-Meteo model estimate, not local sensor measurement"},

      ...layers.map((id):DiagnosticRow=>({
        category:id==="tides"||id==="waterways"||id==="waves"?"Water":id==="geology"?"Geology (USGS reports)":"Weather values",
        label:names[id],raw:sources[id].note,userControl:fmtPercent((mixLevels[id]??100)/100),
        effective:`${activity[id]??0}% audio activity`,source:sources[id].status,
        note:sources[id].stamp?"Source update "+new Date(sources[id].stamp!).toISOString():"No substitute audio when unavailable",
      })),
      {category:"Weather values",label:"Surface and trend",raw:conditions.surface+" • "+conditions.kind,
        userControl:"Automatic",effective:conditions.trend.pressure.toFixed(2)+" hPa/h • "+conditions.trend.temp.toFixed(2)+" °C/h",
        source:weatherSourceStatus,note:"Ground from snow depth or mapped surface • change index "+conditions.change.toFixed(2)},

      {
        category: "Weather values",
        label: "Wind",
        raw: `${fmtNumber(weather.windMps, 2)} m/s`,
        userControl: fmtPercent(windMix),
        effective: `${fmtNumber(effectiveWind * 20, 2)} m/s`,
        source: weatherSourceStatus,
        note: "raw weather wind × mixer wind sent to audio payload",
      },
      {
        category: "Weather values",
        label: "Precipitation",
        raw: conditions.trace ? "Trace" : `${fmtNumber(currentRainMm, 2)} mm`,
        userControl: fmtPercent(rainMix),
        effective: `${fmtNumber(rainTarget, 4)} gain`,
        source: weatherSourceStatus,
        note: "Linear bus gain, independent of droplet count",
      },
      {
        category: "Weather values",
        label: "Humidity",
        raw: `${fmtNumber(weather.humidityPct, 1)}%`,
        userControl: fmtPercent(humidityMix),
        effective: `${fmtNumber(effectiveHumidity * 100, 1)}%`,
        source: weatherSourceStatus,
        note: "relative humidity scaled by humidity mixer",
      },
      {
        category: "Celestial values",
        label: "Sun modulation",
        raw: fmtPercent(sunRawLive),
        userControl: fmtPercent(sunMix),
        effective: fmtPercent(effectiveSun / 2),
        source: weatherSourceStatus,
        note: "Computed Sun altitude controls modulation; raw angular position in mixer",
      },
      {
        category: "Celestial values",
        label: "Moon modulation",
        raw: fmtPercent(moonRawLive),
        userControl: fmtPercent(moonMix),
        effective: fmtPercent(effectiveMoon / 2),
        source: weatherSourceStatus,
        note: "Computed Moon illumination and horizon gate; not a measured light level",
      },
      {
        category: "Man-made air values",
        label: "Aircraft density",
        raw: manMadeAir.status==="live"?fmtPercent(resolvedAirSignal.normalized.density):"Unavailable",
        userControl: fmtPercent(manMadeMix.air ?? 1),
        effective: `${activity.air??0}% audio activity`,
        source: manMadeSourceStatus,
        note: "live aircraft density from signal path with air slider mix",
      },
      {
        category: "Man-made air values",
        label: "Aircraft proximity",
        raw: manMadeAir.status==="live"?fmtPercent(resolvedAirSignal.normalized.proximity):"Unavailable",
        userControl: fmtPercent(manMadeMix.air ?? 1),
        effective: `${activity.air??0}% audio activity`,
        source: manMadeSourceStatus,
        note: "nearby aircraft presence used for air tone/noise drive",
      },
      {
        category: "Mixer levels",
        label: "Birds slider",
        raw: fmtPercent(weather.isDay ? 1 : 0.2),
        userControl: fmtPercent(birdsMix),
        effective: fmtPercent(clampRange((weather.isDay ? 1 : 0.2) * birdsMix, 0, 2) / 2),
        source: "user-controlled",
        note: "day/night bird gate multiplied by birds slider",
      },
      {
        category: "Mixer levels",
        label: "Chimes slider",
        raw: fmtPercent(0.35 + 0.65 * nightFactor),
        userControl: fmtPercent(chimesMix),
        effective: fmtPercent(clampRange((0.35 + 0.65 * nightFactor) * chimesMix, 0, 2) / 2),
        source: "user-controlled",
        note: "night lift multiplied by chimes slider",
      },
      {
        category: "Mixer levels",
        label: "Traffic / Train / Boats",
        raw:
          manMadeAir.roadStatus === "live"
            ? `${Math.round((manMadeAir.road?.relativeFlow ?? 0) * 100)}% road flow`
            : "unavailable",
        userControl: `${Math.round((manMadeMix.road ?? 1) * 100)} / ${Math.round((manMadeMix.subway ?? 1) * 100)} / ${Math.round((manMadeMix.bus ?? 1) * 100)}%`,
        effective: "manual",
        source: roadSourceStatus,
        note:
          manMadeAir.roadStatus === "live"
            ? "traffic uses TomTom flow-speed data as a sonification proxy (not a vehicle count)"
            : "traffic unavailable when TomTom signal cannot be fetched",
      },
      {
        category: "Final audio modulation values",
        label: "Wind / precipitation gain / humidity",
        raw: `${fmtNumber(weather.windMps, 2)} / ${fmtNumber(currentRainMm, 2)} / ${fmtNumber(weather.humidityPct, 1)}`,
        userControl: `${Math.round(windMix * 100)} / ${Math.round(rainMix * 100)} / ${Math.round(humidityMix * 100)}%`,
        effective: `${fmtNumber(effectiveWind * 20, 2)} / ${fmtNumber(rainTarget, 4)} / ${fmtNumber(effectiveHumidity * 100, 1)}`,
        source: weatherSourceStatus,
        note: "exact values sent via audio payload on update()",
      },
      {
        category: "Final audio modulation values",
        label: "Payload sunLevel / moonLevel / tonicHz",
        raw: `${fmtPercent(sunRawLive)} / ${fmtPercent(moonRawLive)} / ${fmtNumber(placeBaseHz, 1)} Hz`,
        userControl: `${Math.round(sunMix * 100)} / ${Math.round(moonMix * 100)} / x,y,pointer`,
        effective: `${fmtNumber(effectiveSun, 3)} / ${fmtNumber(effectiveMoon, 3)} / ${fmtNumber(currentTonicHz, 1)} Hz`,
        source: weatherSourceStatus,
        note: "celestial mix and touch position drive final pitch + modulation",
      },
    ];
    return rows;
  }, [activity,conditions,localLevels,sources,mixLevels,weather.sourceTimestampMs,weather.status,audioMonitor,birdsMix, chimesMix, currentRainMm, currentTonicHz, effectiveHumidity, effectiveMoon, rainTarget, effectiveSun, effectiveWind, manMadeAir.road?.relativeFlow, manMadeAir.roadStatus, manMadeMix.air, manMadeMix.bus, manMadeMix.road, manMadeMix.subway, manMadeSourceStatus, moonRawLive, nightFactor, placeBaseHz, rainMix, resolvedAirSignal.normalized.density, resolvedAirSignal.normalized.proximity, roadSourceStatus, sunRawLive, sunMix, weather.humidityPct, weather.isDay, weather.windMps, weatherSourceStatus, windMix, moonMix]);

  const shouldShowSplash = !hasCompletedSplash;
  const isMobileViewport = typeof window !== "undefined" ? window.innerWidth <= 900 : false;
  const safeInsetTop = "env(safe-area-inset-top, 0px)";
  const safeInsetRight = "env(safe-area-inset-right, 0px)";
  const safeInsetBottom = "env(safe-area-inset-bottom, 0px)";
  const safeInsetLeft = "env(safe-area-inset-left, 0px)";

  useEffect(() => {
    if (performanceMode !== "chaos" || !hasUnlockedAudio) return;
    const stepMs = (60 / chaosTempoBpm / 4) * 1000;
    const timer = window.setInterval(() => {
      setChaosVizStep((prev) => (prev + 1) % CHAOS_STEPS);
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [chaosTempoBpm, performanceMode, hasUnlockedAudio]);
  const chaosRunning = performanceMode === "chaos" || holdChaos;

  const chaosTempoFeel = useMemo(() => {
    if (chaosTempoBpm <= 75) return "slow";
    if (chaosTempoBpm <= 95) return "walking";
    if (chaosTempoBpm <= 120) return "pulse";
    if (chaosTempoBpm <= 140) return "driving";
    return "rushing";
  }, [chaosTempoBpm]);

  const audioParams = useCallback((nextPt: Pt): AudioEngineSignalPayload & { conditions: Conditions; rainMix: number; localLevels: Levels; groupMixer: GroupMixerState } => {
    return {
      ...nextPt,
      latitude: weather.latitude,
      longitude: weather.longitude,
      altitudeM: weather.altitudeM,
      timezone: weather.timezone,
      cloudCover: weather.cloudCover,
      windMps: effectiveWind * 20,
      humidityPct: effectiveHumidity * 100,
      sunAltitudeDeg: astronomy.sun.altitudeDeg,
      isDay: sunIsDay,
      moonPhase: astronomy.phase,
      moonIllumination: astronomy.moon.altitudeDeg>=0 ? moonIllumination : 0,
      temperatureC: weather.temperatureC,
      conditions, rainMix, localLevels, groupMixer,
      rainMm: weather.rainMm,
      precipitationMm: weather.precipitationMm,
      dailyRainMm: weather.dailyRainMm,
      showersMm: weather.showersMm,
      sunLevel: effectiveSun,
      moonLevel: effectiveMoon,
      birdsLevel: birdsMix,
      chimesLevel: chimesMix,
      placeDroneLevel: placeDroneMix,
      airMix: manMadeAir.status==="live" && resolvedAirSignal.count>0 ? manMadeMix.air ?? 1 : 0,
      trafficMix: manMadeMix.road ?? 1,
      railLevel:rail.status==="live"?rail.level:0,railTrim:manMadeMix.subway??1,
      air: resolvedAirSignal,
      road: manMadeAir.road,
      performanceMode,
      chaosTempoBpm,
      trafficReliable,
      chaosPattern,
      chaosMixer,
      pulseLock,
      holdChaos,
      skyHold,
      octaveShift,
      chaosScaleDegree,
      chaosBassSequence,
      kickPitchSemitones,
      hatPitchSemitones,
      skyVoices:
        performanceMode === "sky"
          ? Object.values(activeTouches).sort((a, b) => a.startedAt - b.startedAt).slice(0, MAX_SKY_VOICES)
          : undefined,
      heldSkyVoices: heldSkyVoices.filter(
        (held) => !Object.values(activeTouches).some((live) => live.voiceId === held.voiceId),
      ),
      heldSkyReferenceHz: heldSkyReferenceHz ?? undefined,
      chaosReferenceHz: chaosReferenceHz ?? undefined,
      liveSkyPitchHz: skyPitchHzFromX(lastSkyPointRef.current.x),
      chaosVoiceActive,
    };
  }, [conditions, rainMix, localLevels, groupMixer, astronomy, sunIsDay, moonIllumination, weather.timezone, weather.rainMm, weather.showersMm, activeTouches, birdsMix, chaosBassSequence, chaosMixer, chaosPattern, chaosReferenceHz, chaosScaleDegree, chaosTempoBpm, chaosVoiceActive, chimesMix, effectiveHumidity, effectiveMoon, rainTarget, effectiveSun, effectiveWind, hatPitchSemitones, heldSkyReferenceHz, heldSkyVoices, holdChaos, kickPitchSemitones, manMadeAir.road, manMadeAir.status, manMadeMix.air, manMadeMix.road, manMadeMix.subway, rail, octaveShift, performanceMode, placeDroneMix, pulseLock, resolvedAirSignal, skyHold, skyPitchHzFromX, trafficReliable, weather.altitudeM, weather.cloudCover, weather.dailyRainMm, weather.isDay, weather.latitude, weather.longitude, weather.moonPhase, weather.precipitationMm, weather.sunAltitudeDeg, weather.temperatureC]);

  useEffect(() => {
    if (!isRunning) return;
    update(audioParams(pt));
  }, [audioParams, isRunning, pt, update]);

  useEffect(() => {
    setAudioMonitorState(audioMonitor);
  }, [audioMonitor, setAudioMonitorState]);

  useEffect(() => {
    latestPointRef.current = pt;
  }, [pt]);

  useEffect(() => {
    if (!isRunning) return;
    let raf = 0;
    const tick = () => {
      update(audioParams(latestPointRef.current));
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [audioParams, isRunning, update]);

  useEffect(
    () => () => {
      if (fadeFrameRef.current !== null) {
        cancelAnimationFrame(fadeFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 768px)");
    const applyMode = (matches: boolean) => {
      setIsCompactHud(matches);
    };

    applyMode(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      applyMode(event.matches);
    };

    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  function getXY(e: React.PointerEvent) {
    const el = elRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const r = el.getBoundingClientRect();
    const x = clamp01((e.clientX - r.left) / r.width);
    const y = clamp01((e.clientY - r.top) / r.height);
    return { x, y };
  }

  function chaosDegreeFromX(x: number) {
    return Math.min(13, Math.floor(clamp01(x) * 14));
  }

  function transposeOctave(direction: -1 | 1) {
    const nextShift = Math.max(-2, Math.min(2, octaveShift + direction)) as typeof octaveShift;
    if (nextShift === octaveShift) return;
    const ratio = Math.pow(2, nextShift - octaveShift);
    setOctaveShift(nextShift);
    setHeldSkyVoices((voices) => voices.map((voice) => ({
      ...voice,
      frequencyHz: (voice.frequencyHz ?? skyPitchHzFromX(voice.x)) * ratio,
    })));
    setHeldSkyReferenceHz((frequencyHz) => frequencyHz === null ? null : frequencyHz * ratio);
    setChaosReferenceHz((frequencyHz) => frequencyHz === null ? null : frequencyHz * ratio);
  }

  async function unlockAndFadeIn() {
    if (fadeFrameRef.current !== null) {
      cancelAnimationFrame(fadeFrameRef.current);
      fadeFrameRef.current = null;
    }

    await start();

    const center = { x: 0.5, y: 0.5, pressure: 0 };
    setPt(center);
    update(audioParams(center));

    const fadeDurationMs = 900;
    const fadeStarted = performance.now();

    const tick = (now: number) => {
      const progress = clamp01((now - fadeStarted) / fadeDurationMs);
      const pressure = dronePressure * progress;
      const nextPt = { x: 0.5, y: 0.5, pressure };

      setPt(nextPt);
      update(audioParams(nextPt));

      if (progress < 1) {
        fadeFrameRef.current = requestAnimationFrame(tick);
      } else {
        fadeFrameRef.current = null;
      }
    };

    fadeFrameRef.current = requestAnimationFrame(tick);
  }

  function isPerformancePointerTarget(target: EventTarget | null) {
    return target instanceof HTMLElement && target.closest("[data-sky-control='true'], button, a, input, select, textarea, [role='button']") === null;
  }

  async function onPointerDown(e: React.PointerEvent) {
    if (mixerOpen || !hasUnlockedAudio || !isPerformancePointerTarget(e.target)) return;
    if (
      performanceMode === "sky" &&
      !activeTouches[e.pointerId] &&
      Object.keys(activeTouches).length >= MAX_SKY_VOICES
    ) return;
    e.preventDefault();

    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    const { x, y } = getXY(e);
    const pressure = clamp01(Math.max(dronePressure, e.pressure || dronePressure));

    const nextPt = { x, y, pressure };
    setIsDragging(true);
    setPt(nextPt);
    if (performanceMode === "sky") {
      lastSkyPointRef.current = nextPt;
      const voiceId = nextVoiceIdRef.current++;
      const touch = { ...nextPt, pointerId: e.pointerId, startedAt: performance.now(), voiceId };
      setActiveTouches((previous) => ({ ...previous, [e.pointerId]: touch }));
      if (!skyHold) {
        setHeldSkyVoices([]);
        setHeldSkyReferenceHz(null);
      }
    } else {
      setChaosVoiceActive(true);
      setChaosScaleDegree(chaosDegreeFromX(x));
    }
    update(audioParams({ x, y, pressure }));
  }

  function onPointerMove(e: React.PointerEvent) {
    if (mixerOpen || !hasUnlockedAudio || !isPerformancePointerTarget(e.target)) return;
    if (performanceMode === "sky" && !activeTouches[e.pointerId] && !isDragging) return;
    if (performanceMode !== "sky" && !isDragging) return;
    e.preventDefault();
    const { x, y } = getXY(e);
    const pressure = clamp01(Math.max(dronePressure, e.pressure || dronePressure));

    const nextPt = { x, y, pressure };
    setPt(nextPt);
    if (performanceMode === "sky") {
      lastSkyPointRef.current = nextPt;
      setActiveTouches((previous) =>
        previous[e.pointerId]
          ? { ...previous, [e.pointerId]: { ...previous[e.pointerId], ...nextPt } }
          : previous,
      );
    } else {
      setChaosVoiceActive(true);
      setChaosScaleDegree(chaosDegreeFromX(x));
    }
    update(audioParams({ x, y, pressure }));
  }

  function onPointerUp(e: React.PointerEvent) {
    if (mixerOpen || !hasUnlockedAudio) return;
    e.preventDefault();
    const { x, y } = getXY(e);
    const releasedTouch = activeTouches[e.pointerId];
    const remainingTouchCount = Math.max(0, Object.keys(activeTouches).length - (releasedTouch ? 1 : 0));
    setIsDragging(remainingTouchCount > 0);
    setPt((p) => ({ ...p, x, y, pressure: dronePressure }));
    if (performanceMode === "sky") {
      setActiveTouches((previous) => {
        const next = { ...previous };
        delete next[e.pointerId];
        return next;
      });
      if (skyHold) {
        setHeldSkyVoices((prev) => {
          if (!releasedTouch) return prev;
          const heldVoice = { ...releasedTouch, frequencyHz: skyPitchHzFromX(releasedTouch.x) };
          const next = [...prev.filter((voice) => voice.voiceId !== heldVoice.voiceId), heldVoice]
            .sort((a, b) => a.startedAt - b.startedAt)
            .slice(0, MAX_SKY_VOICES);
          setHeldSkyReferenceHz(next[0]?.frequencyHz ?? null);
          return next;
        });
      }
    }
    update(audioParams({ x, y, pressure: dronePressure }));
  }

  function onPointerLeave() {
    if (!hasUnlockedAudio) return;
    setPt((p) => ({ ...p, pressure: dronePressure }));
    update(audioParams({ ...pt, pressure: dronePressure }));
  }


  function clearChaosLongPress(pointerId: number) {
    const timer = chaosLongPressTimersRef.current.get(pointerId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      chaosLongPressTimersRef.current.delete(pointerId);
    }
  }

  function startChaosLongPress(pointerId: number, lane: ChaosLaneId, step: number) {
    clearChaosLongPress(pointerId);
    const gestureKey = `${lane}-${step}`;
    const timer = window.setTimeout(() => {
      chaosLongPressConsumedRef.current.add(gestureKey);
      toggleChaosAccent(lane, step);
      chaosLongPressTimersRef.current.delete(pointerId);
    }, 420);
    chaosLongPressTimersRef.current.set(pointerId, timer);
  }

  function stopControlEvent(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function toggleChaosStep(lane: ChaosLaneId, step: number) {
    setChaosPattern((prev) => ({
      ...prev,
      [lane]: prev[lane].map((cell, i) => (i === step ? { ...cell, on: !cell.on } : cell)),
    }));
  }

  function toggleChaosAccent(lane: ChaosLaneId, step: number) {
    setChaosPattern((prev) => ({
      ...prev,
      [lane]: prev[lane].map((cell, i) => (i === step ? { ...cell, accent: !cell.accent } : cell)),
    }));
  }

  function stopMixerEvent(e: React.SyntheticEvent) {
    stopControlEvent(e);
  }

  function stopMixerPropagation(e: React.SyntheticEvent) {
    e.stopPropagation();
  }

  function saveSetup(){
    try{
      const preset:SetupPreset={schema:1,mixLevels,chaosMixer,groupMixer,tempo:chaosTempoBpm,octave:octaveShift,pattern:chaosPattern,bassSequence:chaosBassSequence,kickPitch:kickPitchSemitones,hatPitch:hatPitchSemitones,pulseLock};
      window.localStorage.setItem(PRESET_KEY,JSON.stringify(preset));
      setSetupStatus("Setup saved on this device.");
    }catch{setSetupStatus("Local storage unavailable.");}
  }
  function loadSetup(){
    try{
      const preset=parseSetupPreset(window.localStorage.getItem(PRESET_KEY)??"");
      if(!preset){setSetupStatus("No valid saved setup.");return;}
      // Transpose existing held references by the intended octave delta.
      const ratio=2**(preset.octave-octaveShift);
      setHeldSkyVoices(prev=>prev.map(v=>({...v,frequencyHz:v.frequencyHz*ratio})));
      setHeldSkyReferenceHz(prev=>prev===null?null:prev*ratio);
      setChaosReferenceHz(prev=>prev===null?null:prev*ratio);
      setOctaveShift(preset.octave);setMixLevels(preset.mixLevels);setChaosMixer(preset.chaosMixer);setGroupMixer(preset.groupMixer);
      setChaosTempoBpm(preset.tempo);setChaosPattern(preset.pattern);setChaosBassSequence(preset.bassSequence);
      setKickPitchSemitones(preset.kickPitch);setHatPitchSemitones(preset.hatPitch);setPulseLock(preset.pulseLock);
      setSetupStatus("Setup restored.");
    }catch{setSetupStatus("Unable to load saved setup.");}
  }

  function updateChannelLevel(channelId: string, level: number) {
    setMixLevels((prev) => ({ ...prev, [channelId]: level }));
  }

  function setMonitorLayer(layer: keyof AudioMonitorState, nextValue: boolean) {
    setAudioMonitor((prev) => {
      if (prev[layer] === nextValue) return prev;
      return { ...prev, [layer]: nextValue };
    });
  }

  function setMonitorPreset(nextState: AudioMonitorState) {
    setAudioMonitor((prev) => {
      let changed = false;
      (Object.keys(nextState) as Array<keyof AudioMonitorState>).forEach((layer) => {
        if (prev[layer] !== nextState[layer]) {
          changed = true;
        }
      });
      return changed ? nextState : prev;
    });
  }

  useEffect(()=>{
    if(!isRunning||(!mixerOpen&&!diagnosticsOpen)){setActivity({});return;}
    const sample=()=>setActivity(readActivity());
    sample(); const timer=window.setInterval(sample,activePage.id === "chaos" ? 40 : 85);
    return ()=>window.clearInterval(timer);
  },[isRunning,mixerOpen,diagnosticsOpen,readActivity,activePage.id]);

  function channelDisplayPercent(channelId: string) {
    if(!isRunning||channelId==="harbor")return 0;
    if(channelId==="chaosTone")return performanceMode === "chaos" ? activity.placeDrone ?? 0 : 0;
    if(channelId==="humidity")return modulationPercent(effectiveHumidity,weather.status==="live");
    if(channelId==="sun")return modulationPercent(effectiveSun,astronomy.sun.altitudeDeg>=0);
    if(channelId==="moon")return modulationPercent(effectiveMoon,astronomy.moon.altitudeDeg>=0);
    return activity[channelId]??0;
  }

  function channelStatusText(channelId: string) {
    if (channelId.startsWith("group")) return "Combined post-fader audio";
    if (channelId === "chaosTone") return performanceMode === "chaos" ? "Chaos tone bus" : "Switch to Chaos to adjust";
    if (channelId.startsWith("chaos")) return performanceMode === "chaos" || holdChaos ? "Sequencer audio" : "Inactive";
    if (layers.includes(channelId as Layer)) return sources[channelId as Layer].note;
    if (channelId==="harbor") return "No vessel feed";
    if (channelId === "wind") return weather.status==="live" ? `${weather.windMps.toFixed(1)} m/s • gusts ${weather.gustMps?.toFixed(1) ?? "—"} m/s` : "Weather unavailable";
    if (channelId === "rain") {
      if (weather.status !== "live") return "Weather unavailable";
      return (tracking.source==="default" ? "NYC default • " : "") + conditions.kind + " • " + conditions.surface + " surface" + (conditions.trace ? " • trace" : " • " + conditions.mm.toFixed(2) + " mm");
    }
    if(channelId==="sun")return `Computed altitude ${astronomy.sun.altitudeDeg.toFixed(1)}° • azimuth ${astronomy.sun.azimuthDeg.toFixed(1)}°`;
    if(channelId==="moon")return `Computed altitude ${astronomy.moon.altitudeDeg.toFixed(1)}° • ${Math.round(astronomy.moon.illumination*100)}% illuminated`;
    if (channelId === "air") {
      if(manMadeAir.status!=="live")return "Aircraft data unavailable • silent";
      if (resolvedAirSignal.count <= 0) {
        return `Air: ${manMadeAir.status === "live" ? "live" : "procedural"} • low activity`;
      }

      const nearestDistance =
        typeof resolvedAirSignal.nearestDistanceKm === "number"
          ? `${resolvedAirSignal.nearestDistanceKm.toFixed(1)}km nearest`
          : "no nearby aircraft";
      const avgVelocity =
        typeof resolvedAirSignal.avgVelocityMps === "number"
          ? `${Math.round(resolvedAirSignal.avgVelocityMps)}m/s avg`
          : "velocity n/a";
      const doppler =
        typeof resolvedAirSignal.dopplerCents === "number"
          ? `${resolvedAirSignal.dopplerCents >= 0 ? "+" : ""}${resolvedAirSignal.dopplerCents.toFixed(1)}c doppler`
          : "doppler n/a";

      return `${manMadeAir.status === "live" ? "Live" : "Procedural"}: ${resolvedAirSignal.count} aircraft • ${nearestDistance} • ${avgVelocity} • ${doppler}`;
    }
    if (channelId === "birds") {
      return weather.isDay ? "Procedural daytime chirps" : "Procedural chirps • reduced at night";
    }
    if (channelId === "chimes") {
      return weather.isDay ? "Procedural wind chimes" : "Procedural night chimes";
    }
    if (channelId === "traffic") {
      if (manMadeAir.roadStatus === "live" && manMadeAir.road) {
        return `TomTom speed/free-flow ratio: ${Math.round((manMadeAir.road.relativeFlow ?? 0) * 100)}% • ${manMadeAir.road.congested ? "congested" : "free-flowing"}`;
      }
      if (manMadeAir.roadStatus === "unavailable") {
        return "Traffic unavailable: TomTom signal unavailable";
      }
      if (manMadeAir.roadStatus === "loading" || manMadeAir.roadStatus === "idle") {
        return "Traffic: loading real road flow";
      }
      return "Traffic unavailable: failed to fetch TomTom signal";
    }
    if (channelId === "train") {
      return rail.note+" • MTA GTFS-RT, synthesized sound";
    }
    return "Manual texture";
  }

  return (
    <div
      data-sky-surface="true"
      ref={elRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
      style={{
        position: "relative",
        width: "100vw",
        height: "100dvh",
        minHeight: "100svh",
        overflow: "hidden",
        touchAction: mixerOpen || diagnosticsOpen ? "pan-y" : "none",
        overscrollBehavior: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
        background: `linear-gradient(180deg, ${sky.topColor} 0%, ${sky.midColor} 54%, ${sky.horizonColor} 100%)`,
        filter: `brightness(${0.44 + sky.brightness * 0.66}) saturate(${0.72 + sky.dayness * 0.4}) contrast(${0.95 + nightness * 0.14})`,
        transition: "background 900ms ease, filter 900ms ease",
      }}
    >
      <WeatherScene weather={weather} lightning={audioMonitor.lightning ? localLevels.lightning : 0} />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-6%",
          pointerEvents: "none",
          background:
            "radial-gradient(1.5px 1.5px at 16% 28%, rgba(236,242,255,0.88), rgba(236,242,255,0) 70%), radial-gradient(1.4px 1.4px at 34% 14%, rgba(223,234,255,0.86), rgba(223,234,255,0) 70%), radial-gradient(1.3px 1.3px at 58% 22%, rgba(226,236,255,0.82), rgba(226,236,255,0) 70%), radial-gradient(1.6px 1.6px at 76% 18%, rgba(246,248,255,0.9), rgba(246,248,255,0) 70%), radial-gradient(1.3px 1.3px at 88% 32%, rgba(224,236,255,0.84), rgba(224,236,255,0) 70%), radial-gradient(1.4px 1.4px at 14% 62%, rgba(230,238,255,0.8), rgba(230,238,255,0) 72%), radial-gradient(1.5px 1.5px at 42% 54%, rgba(240,244,255,0.88), rgba(240,244,255,0) 72%), radial-gradient(1.2px 1.2px at 68% 64%, rgba(220,232,255,0.78), rgba(220,232,255,0) 72%), radial-gradient(1.6px 1.6px at 82% 56%, rgba(245,247,255,0.86), rgba(245,247,255,0) 72%), radial-gradient(1.2px 1.2px at 24% 78%, rgba(212,227,255,0.74), rgba(212,227,255,0) 72%), radial-gradient(1.3px 1.3px at 62% 82%, rgba(232,240,255,0.78), rgba(232,240,255,0) 72%), radial-gradient(1.5px 1.5px at 90% 76%, rgba(238,244,255,0.84), rgba(238,244,255,0) 72%)",
          opacity: starVisibility * (sky.phase === "civil-twilight" ? 0.55 : 0.9),
          zIndex: 0,
          mixBlendMode: "screen",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-8%",
          pointerEvents: "none",
          background: "radial-gradient(1200px 740px at 50% 52%, rgba(0, 0, 0, 0), rgba(0, 4, 16, 0.55) 72%, rgba(0, 0, 0, 0.86) 100%)",
          opacity: nightness * 0.62,
          zIndex: 0,
          mixBlendMode: "multiply",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-6% -8% 24%",
          pointerEvents: "none",
          background: `radial-gradient(1200px 420px at 50% 98%, rgba(255, 156, 108, ${0.02 + sky.horizonWarmth * 0.36}), rgba(255, 176, 120, 0) 72%)`,
          opacity: 0.08 + sky.dayness * 0.82,
          zIndex: 0,
          mixBlendMode: "screen",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-8% -8% -4%",
          pointerEvents: "none",
          background: `radial-gradient(1000px 520px at 50% 88%, rgba(255, 184, 128, ${0.01 + sky.goldenWarmth * 0.34}), rgba(255, 184, 128, 0) 72%)`,
          opacity: 0.04 + sky.dayness * 0.9,
          zIndex: 0,
          mixBlendMode: "screen",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-10% -10% -6%",
          pointerEvents: "none",
          background: `radial-gradient(940px 620px at 50% 64%, rgba(222, 234, 255, ${0.04 + moonLightFactor * 0.24}), rgba(255, 255, 255, 0) 74%)`,
          opacity: nightness * (0.34 + moonSkyLift * 0.92),
          zIndex: 0,
          mixBlendMode: "soft-light",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-6%",
          pointerEvents: "none",
          zIndex: 0,
          opacity: 0.08 + effectiveWind * 0.12 + rawRain * 0.1 + effectiveHumidity * 0.08,
          mixBlendMode: "screen",
          transition: "opacity 500ms linear",
          background: `radial-gradient(820px 420px at ${30 + pt.x * 40}% ${30 + pt.y * 24}%, rgba(174, 216, 255, ${0.12 + effectiveHumidity * 0.22}), rgba(174, 216, 255, 0) 72%), radial-gradient(700px 360px at ${70 - pt.x * 20}% ${72 - pt.y * 18}%, rgba(170, 202, 255, ${0.08 + rawRain * 0.24}), rgba(170, 202, 255, 0) 74%)`,
        }}
      />

      <a
        data-sky-control="true"
        href="/"
        onPointerDown={stopMixerPropagation}
        onPointerUp={stopMixerPropagation}
        onClick={stopMixerPropagation}
        style={{
          position: "absolute",
          top: `max(10px, calc(${safeInsetTop} + 8px))`,
          right: `max(10px, calc(${safeInsetRight} + 8px))`,
          zIndex: 6,
          padding: "8px 12px",
          borderRadius: 999,
          border: "1px solid rgba(255,255,255,0.16)",
          background: "rgba(4, 10, 22, 0.34)",
          color: "rgba(240,247,255,0.92)",
          textDecoration: "none",
          fontSize: 11,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          backdropFilter: "blur(8px)",
        }}
      >
        ← Site
      </a>

      <div
        ref={hudRef}
        data-sky-control="true"
        onPointerDown={stopMixerEvent}
        onPointerMove={stopMixerEvent}
        onPointerUp={stopMixerEvent}
        onPointerCancel={stopMixerEvent}
        onClick={stopMixerEvent}
        style={{
          position: "absolute",
          top: `max(10px, calc(${safeInsetTop} + 8px))`,
          left: `max(10px, calc(${safeInsetLeft} + 8px))`,
          zIndex: mixerOpen ? 4 : 6,
          padding: isCompactHud ? 8 : 12,
          borderRadius: 14,
          background: "rgba(0,0,0,0.35)",
          border: "1px solid rgba(255,255,255,0.08)",
          color: "rgba(255,255,255,0.9)",
          fontSize: 12,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
          backdropFilter: "blur(10px)",
          display: "grid",
          gap: 8,
          minWidth: isCompactHud ? 0 : 220,
          maxWidth: isCompactHud ? 148 : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ letterSpacing: "0.06em", fontWeight: 700, fontSize: isCompactHud ? 10 : 12 }}>
            GEOLOCATION + MIXER
          </div>
          <button
            type="button"
            onPointerDown={stopMixerEvent}
            onPointerUp={stopMixerEvent}
            onClick={(e) => {
              e.stopPropagation();
              setIsCompactHud((prev) => !prev);
            }}
            aria-label={isCompactHud ? "Expand HUD" : "Collapse HUD"}
            style={{
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(255,255,255,0.08)",
              color: "white",
              padding: "4px 8px",
              cursor: "pointer",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            {isCompactHud ? "Expand" : "Minimize"}
          </button>
        </div>
        <button
          type="button"
          onPointerDown={stopMixerEvent}
          onPointerUp={stopMixerEvent}
          onClick={(e) => {
            e.stopPropagation();
            if (performanceMode === "sky") {
              // Capture the oscillator's exact source pitch before changing the
              // interaction domain. A stale Chaos degree remains display-only.
              setChaosReferenceHz(
                heldSkyVoices[0]?.frequencyHz ?? skyPitchHzFromX(lastSkyPointRef.current.x),
              );
              setChaosVoiceActive(false);
              setPerformanceMode("chaos");
            } else {
              setChaosVoiceActive(false);
              setPt(lastSkyPointRef.current);
              setPerformanceMode("sky");
            }
          }}
          style={{
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.16)",
            background: performanceMode === "chaos" ? "rgba(255, 127, 80, 0.3)" : "rgba(255,255,255,0.08)",
            color: "white",
            padding: "8px 10px",
            cursor: "pointer",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.04em",
          }}
        >
          {performanceMode === "sky" ? "Mode: Sky" : "Mode: Chaos"}
        </button>
        <div data-sky-control="true" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 6, alignItems: "center" }}>
          <button type="button" disabled={octaveShift === -2} onClick={() => transposeOctave(-1)} style={{ borderRadius: 9, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.08)", color: "white", padding: "7px", cursor: "pointer" }} aria-label="Octave down">Octave −</button>
          <strong aria-live="polite" style={{ minWidth: 48, textAlign: "center", fontSize: 11 }}>OCT {octaveShift > 0 ? `+${octaveShift}` : octaveShift}</strong>
          <button type="button" disabled={octaveShift === 2} onClick={() => transposeOctave(1)} style={{ borderRadius: 9, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.08)", color: "white", padding: "7px", cursor: "pointer" }} aria-label="Octave up">Octave +</button>
        </div>
        {performanceMode === "sky" && (
          <button type="button" onClick={() => setSkyHold((enabled) => {
            const nextEnabled = !enabled;
            if (nextEnabled) {
              const chord = Object.values(activeTouches)
                .sort((a, b) => a.startedAt - b.startedAt)
                .slice(0, MAX_SKY_VOICES)
                .map((voice) => ({ ...voice, frequencyHz: skyPitchHzFromX(voice.x) }));
              if (chord.length) {
                setHeldSkyVoices(chord);
                setHeldSkyReferenceHz(chord[0].frequencyHz);
              }
            }
            return nextEnabled;
          })} style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: skyHold ? "rgba(140, 210, 255, 0.32)" : "rgba(255,255,255,0.08)", color: "white", padding: "8px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>
            Latch Drone: {skyHold ? "On" : "Off"}
          </button>
        )}
        {performanceMode === "sky" && skyHold && (
          <button type="button" onClick={() => { setHeldSkyVoices([]); setHeldSkyReferenceHz(null); }} style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.08)", color: "white", padding: "8px 10px", cursor: "pointer", fontSize: 11 }}>
            Clear Latch
          </button>
        )}
        <button
          type="button"
          onPointerDown={stopMixerEvent}
          onPointerUp={stopMixerEvent}
          onClick={(e) => {
            e.stopPropagation();
            if (!mixerOpen && performanceMode === "chaos") setActivePageId("chaos");
            setMixerOpen((open) => !open);
          }}
          aria-label={mixerOpen ? "Close mixer" : "Open mixer"}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: "10px 12px",
            borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.14)",
            background: mixerOpen ? "rgba(102, 156, 255, 0.24)" : "rgba(255,255,255,0.06)",
            color: "rgba(255,255,255,0.94)",
            cursor: "pointer",
          }}
        >
          <FadersIcon />
          <span
            style={{
              fontSize: isCompactHud ? 11 : 12,
              fontWeight: 700,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            Mixer
          </span>
        </button>
        <button
          type="button"
          onPointerDown={stopMixerEvent}
          onPointerUp={stopMixerEvent}
          onClick={(e) => {
            e.stopPropagation();
            setDiagnosticsOpen((open) => !open);
          }}
          aria-label={diagnosticsOpen ? "Close diagnostics" : "Open diagnostics"}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: "10px 12px",
            borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.14)",
            background: diagnosticsOpen ? "rgba(95, 220, 205, 0.22)" : "rgba(255,255,255,0.06)",
            color: "rgba(255,255,255,0.94)",
            cursor: "pointer",
            fontSize: isCompactHud ? 11 : 12,
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Diagnostics
        </button>
        {hasUnlockedAudio && <div data-sky-control="true" style={{display:"grid",gap:5}}>
          <button type="button" disabled={recorder.status==="starting"||recorder.status==="stopping"||!isRunning}
            onClick={()=>recorder.status==="recording"?recorder.stop():void recorder.start()}
            style={{borderRadius:10,border:"1px solid rgba(255,255,255,.2)",background:recorder.status==="recording"?"rgba(230,80,80,.42)":"rgba(255,255,255,.08)",color:"white",padding:"8px",cursor:"pointer"}}>
            {recorder.status==="recording" ? "■ Stop recording" : recorder.status==="starting" ? "Preparing recorder…" : recorder.status==="stopping" ? "Finishing…" : "● Record performance"}
          </button>
          {(recorder.status==="recording"||recorder.status==="stopping")&&<span role="status">{Math.floor(recorder.seconds/60)}:{String(Math.floor(recorder.seconds%60)).padStart(2,"0")} / 3:00</span>}
          {recorder.status==="ready"&&recorder.url&&<a href={recorder.url} download="technopeace-performance.wav" onPointerDown={stopMixerPropagation} onPointerUp={stopMixerPropagation} onClick={stopMixerPropagation} style={{color:"#b6dfff"}}>Download WAV · {Math.round(recorder.seconds)}s</a>}
          {recorder.error&&<span role="alert" style={{color:"#ffd2c2"}}>{recorder.error}</span>}
          {!isCompactHud&&recorder.status==="idle"&&<span style={{opacity:.7,fontSize:10}}>Local stereo WAV · up to 3 min · no mic</span>}
        </div>}
        {!isCompactHud && (
          <>
            <div style={{ opacity: 0.9 }}>{locationText}</div>
            <span style={{fontSize:10,opacity:.8}}>{networkOnline?"Network connected":"Offline · live feeds unavailable"} · {offlineShellReady?"App cached on this device":"Offline install not verified"}</span>
            {tracking.source==="gps"&&!tracking.error&&<button type="button" onClick={()=>tracking.setManualLocation(tracking.location)} style={{borderRadius:10,border:"1px solid rgba(255,255,255,.16)",background:"rgba(255,255,255,.08)",color:"white",padding:8}}>Pin this place locally</button>}
            {tracking.source==="manual"&&<span style={{fontSize:10,opacity:.8}}>Pinned place · stored on this device</span>}
            <button
              type="button"
              onPointerDown={stopMixerEvent}
              onPointerUp={stopMixerEvent}
              onClick={(e) => {
                e.stopPropagation();
                onRequestLocation();
              }}
              disabled={isRequestingLocation || (tracking.source==="gps" && !tracking.error)}
              style={{
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "rgba(255,255,255,0.08)",
                color: "white",
                padding: "8px 10px",
                cursor: isRequestingLocation ? "wait" : "pointer",
              }}
            >
              {isRequestingLocation ? "Locating…" : tracking.source==="gps" && !tracking.error ? "Following GPS" : "Follow GPS"}
            </button>
            <div>audio: {isRunning ? "on" : "off"}</div>
            <div>
              lat: {weather.latitude.toFixed(4)} lon: {weather.longitude.toFixed(4)}
            </div>
            <div>weather: {weather.status} • {tracking.source==="default"?"NYC default":tracking.source}</div>
            <div>
              moon illum/factor: {Math.round(moonIllumination * 100)}% / {Math.round(moonLightFactor * 100)}%
            </div>
            <div>sky clear factor: {Math.round(clearSkyFactor * 100)}% • star vis: {Math.round(starVisibility * 100)}%</div>
            <div>F₀ base: {placeBaseHz.toFixed(1)} Hz</div>
            <div>tonic now: {currentTonicHz.toFixed(1)} Hz</div>
            <div>wind raw/effective: {Math.round(rawWind * 100)}% / {Math.round(effectiveWind * 100)}%</div>
            <div>{conditions.kind} • intensity {Math.round(rawRain * 100)}% • gain {rainTarget.toFixed(3)}</div>
            <div>
              humidity raw/effective: {Math.round(rawHumidity * 100)}% / {Math.round(effectiveHumidity * 100)}%
            </div>
            <div>celestial: sun {Math.round((celestialSignals.sun?.normalized.motion ?? 1) * 100)}% moon {Math.round((celestialSignals.moon?.normalized.motion ?? 1) * 100)}%</div>
            <div>man-made: road {Math.round((manMadeMix.road ?? 1) * 100)}% subway {Math.round((manMadeMix.subway ?? 1) * 100)}%</div>
            <div>
              air: {resolvedAirSignal.count} nearby • density {toQualitative(resolvedAirSignal.normalized.density, ["low", "medium", "high"])} • motion {toQualitative(resolvedAirSignal.normalized.motion, ["steady", "active", "busy"])}
            </div>
          </>
        )}
      </div>
      {diagnosticsOpen && (
        <div
          onPointerDown={stopMixerEvent}
          onPointerMove={stopMixerEvent}
          onPointerUp={stopMixerEvent}
          onPointerCancel={stopMixerEvent}
          onClick={stopMixerEvent}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 7,
            display: "grid",
            placeItems: "center",
            padding: `calc(${safeInsetTop} + 10px) max(10px, calc(${safeInsetRight} + 8px)) calc(${safeInsetBottom} + 10px) max(10px, calc(${safeInsetLeft} + 8px))`,
            background: "rgba(2, 6, 16, 0.44)",
            backdropFilter: "blur(3px)",
          }}
        >
          <div style={{ width: "min(980px, 100%)", maxHeight: "100%", overflow: "auto", borderRadius: 16, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(4, 8, 20, 0.9)", backdropFilter: "blur(12px)", padding: 12 }}>
          <div
            data-sky-control="true"
            onPointerDown={stopMixerEvent}
            onPointerMove={stopMixerEvent}
            onPointerUp={stopMixerEvent}
            onPointerCancel={stopMixerEvent}
            onClick={stopMixerEvent}
            onContextMenu={stopMixerEvent}
            style={{
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 12,
              padding: 10,
              marginBottom: 10,
              background: "rgba(255,255,255,0.03)",
              display: "grid",
              gap: 8,
            }}
          >
            <div
              style={{
                fontSize: 11,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "rgba(188, 215, 255, 0.88)",
                fontWeight: 700,
              }}
            >
              Audio Monitor
            </div>
            <button type="button" onClick={() => setDiagnosticsOpen(false)} style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer", marginBottom: 8 }}>Dismiss</button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {AUDIO_MONITOR_LAYERS.map((layer) => {
                const active = audioMonitor[layer.id];
                return (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => setMonitorLayer(layer.id, !active)}
                    style={{
                      borderRadius: 999,
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: active ? "rgba(95, 220, 205, 0.22)" : "rgba(255,255,255,0.06)",
                      color: "rgba(255,255,255,0.95)",
                      padding: "6px 10px",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    {layer.label}: {active ? "On" : "Off"}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <button type="button" onClick={() => setMonitorPreset(DEFAULT_AUDIO_MONITOR_STATE)} style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer" }}>
                All On
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonitorPreset({
                    baseDrone: false,
                    wind: false,
                    rain: false,
                    birds: false,
                    chimes: false,
                    air: false,
                    traffic: false,
                    geology:false, wildlife:false, lightning:false, thunder:false, tides:false,waves:false,waterways:false,
                  })
                }
                style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer" }}
              >
                All Off
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonitorPreset({
                    baseDrone: false,
                    wind: true,
                    rain: true,
                    birds: false,
                    chimes: false,
                    air: false,
                    traffic: false,
                    geology:true, wildlife:false, lightning:true, thunder:true, tides:false,waves:false,waterways:false,
                  })
                }
                style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer" }}
              >
                Weather Only
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonitorPreset({
                    baseDrone: false,
                    wind: true,
                    rain: true,
                    birds: true,
                    chimes: true,
                    air: false,
                    traffic: false,
                    geology:true, wildlife:true, lightning:true, thunder:true, tides:false,waves:false,waterways:false,
                  })
                }
                style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer" }}
              >
                Nature Only
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonitorPreset({
                    baseDrone: false,
                    wind: false,
                    rain: false,
                    birds: false,
                    chimes: false,
                    air: true,
                    traffic: true,
                    geology:false, wildlife:false, lightning:false, thunder:false, tides:false,waves:false,waterways:false,
                  })
                }
                style={{ borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "white", padding: "6px 10px", fontSize: 12, cursor: "pointer" }}
              >
                Human/Machine Only
              </button>
            </div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, color: "rgba(255,255,255,0.92)" }}>
            <thead>
              <tr>
                {["Category", "Label", "Raw", "User", "Effective", "Source", "Note"].map((heading) => (
                  <th
                    key={heading}
                    style={{
                      textAlign: "left",
                      padding: "8px 6px",
                      fontSize: 11,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      borderBottom: "1px solid rgba(255,255,255,0.14)",
                      color: "rgba(188, 215, 255, 0.88)",
                      position: "sticky",
                      top: 0,
                      background: "rgba(4, 8, 20, 0.96)",
                    }}
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {diagnosticsRows.map((row, index) => (
                <tr key={`${row.category}-${row.label}-${index}`}>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)", color: "rgba(176, 214, 255, 0.9)" }}>{row.category}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{row.label}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{row.raw}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{row.userControl}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{row.effective}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)", textTransform: "lowercase" }}>{row.source}</td>
                  <td style={{ padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.72)" }}>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
      {performanceMode === "sky" && !shouldShowSplash && [
        ...heldSkyVoices
          .filter((held) => !Object.values(activeTouches).some((live) => live.voiceId === held.voiceId))
          .map((voice) => ({ ...voice, held: true, key: `held-${voice.voiceId}` })),
        ...Object.values(activeTouches)
          .sort((a, b) => a.startedAt - b.startedAt)
          .slice(0, MAX_SKY_VOICES)
          .map((voice) => ({ ...voice, frequencyHz: skyPitchHzFromX(voice.x), held: false, key: `live-${voice.voiceId}` })),
      ].map((voice, index) => (
        <div
          key={voice.key}
          aria-label={`${voice.held ? "Held" : "Live"} Sky voice ${skyPitchLabel(voice.frequencyHz)} semitones`}
          style={{
            position: "absolute",
            left: `calc(${voice.x * 100}% - 19px)`,
            top: `calc(${voice.y * 100}% - 19px)`,
            width: 38,
            height: 38,
            borderRadius: 999,
            border: voice.held ? "2px solid rgba(210, 235, 255, 0.72)" : "1px solid rgba(235, 247, 255, 0.72)",
            background: voice.held ? "rgba(150, 205, 255, 0.12)" : "rgba(180, 220, 255, 0.78)",
            boxShadow: voice.held ? "0 0 24px rgba(120,185,255,0.24), inset 0 0 12px rgba(190,225,255,0.12)" : "0 0 34px rgba(140,200,255,0.38)",
            transform: `scale(${voice.held ? 1 : 1 + voice.pressure * (index === 0 ? 0.55 : 0.4)})`,
            transition: "left 35ms linear, top 35ms linear, transform 45ms linear, opacity 120ms ease",
            pointerEvents: "none",
            opacity: mixerOpen ? 0.3 : voice.held ? 0.7 : index === 0 ? 0.95 : 0.82,
            zIndex: 2,
          }}
        >
          <span style={{
            position: "absolute",
            left: "50%",
            top: "calc(100% + 7px)",
            transform: "translateX(-50%)",
            minWidth: 30,
            padding: "2px 5px",
            borderRadius: 999,
            background: "rgba(5, 12, 28, 0.58)",
            color: "rgba(242, 248, 255, 0.94)",
            font: "600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace",
            textAlign: "center",
            whiteSpace: "nowrap",
            textShadow: "0 1px 3px rgba(0,0,0,.7)",
          }}>{skyPitchLabel(voice.frequencyHz)}{voice.held ? " ·" : ""}</span>
        </div>
      ))}

      {mixerOpen && activePage && (
        <div
          onPointerDown={stopMixerEvent}
          onPointerMove={stopMixerEvent}
          onPointerUp={stopMixerEvent}
          onPointerCancel={stopMixerEvent}
          onClick={stopMixerEvent}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 5,
            padding: `max(12px, calc(${safeInsetTop} + 6px)) max(12px, calc(${safeInsetRight} + 10px)) max(14px, calc(${safeInsetBottom} + 12px)) max(12px, calc(${safeInsetLeft} + 10px))`,
            background: "rgba(4, 6, 14, 0.48)",
            backdropFilter: "blur(14px)",
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain",
            maxHeight: "100dvh",
          }}
        >
          <div
            onPointerDown={stopMixerEvent}
            style={{
              width: "min(960px, 100%)",
              margin: "0 auto",
              borderRadius: 28,
              border: "1px solid rgba(255,255,255,0.12)",
              background:
                "linear-gradient(180deg, rgba(14, 20, 38, 0.92), rgba(9, 14, 28, 0.92))",
              boxShadow: "0 32px 60px rgba(0,0,0,0.35)",
              padding: activePage.id === "chaos" ? "clamp(12px, 3vw, 28px)" : 28,
              display: "grid",
              gap: activePage.id === "chaos" ? 16 : 24,
              maxHeight: `calc(100dvh - ${safeInsetTop} - ${safeInsetBottom} - 20px)`,
              overflowY: "auto",
              WebkitOverflowScrolling: "touch",
              overscrollBehavior: "contain",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 16,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 12,
                    letterSpacing: "0.18em",
                    textTransform: "uppercase",
                    color: "rgba(182, 208, 255, 0.74)",
                  }}
                >
                  Mixer pages
                </div>
                <h2
                  style={{
                    margin: "10px 0 6px",
                    fontSize: "clamp(28px, 4vw, 42px)",
                    color: "white",
                  }}
                >
                  {activePage.title}
                </h2>
                <p
                  style={{
                    margin: 0,
                    maxWidth: 540,
                    lineHeight: 1.5,
                    color: "rgba(255,255,255,0.72)",
                  }}
                >
                  {activePage.blurb}
                  {activePage.id==="water" && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" onClick={stopMixerPropagation} onPointerDown={stopMixerPropagation} style={{color:"inherit"}}> (map credits)</a>}
                </p>
              </div>

              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onPointerDown={stopMixerEvent}
                  onPointerUp={stopMixerEvent}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMixerOpen(false);
                  }}
                  aria-label={`Back to ${performanceMode === "chaos" ? "Chaos" : "Sky"} mode`}
                  style={{
                    padding: "12px 18px",
                    borderRadius: 14,
                    border: "1px solid rgba(172, 210, 255, 0.5)",
                    background: "rgba(122, 170, 255, 0.24)",
                    color: "white",
                    cursor: "pointer",
                    fontWeight: 700,
                    minHeight: 44,
                  }}
                >
                  ← Back to {performanceMode === "chaos" ? "Chaos" : "Sky"}
                </button>
                {activePage.id==="master"&&<><button type="button" onClick={saveSetup} className="tp-site-secondary">Save setup locally</button><button type="button" onClick={loadSetup} className="tp-site-secondary">Load setup</button>{setupStatus&&<span role="status" style={{fontSize:12,color:"white"}}>{setupStatus}</span>}</>}
                {activePage.id==="master"&&<button type="button" onClick={()=>setGroupMixer(defaultGroupMixer())} style={{borderRadius:12,padding:"12px",background:"rgba(255,255,255,.08)",color:"white",border:"1px solid rgba(255,255,255,.16)",cursor:"pointer"}}>Reset master mix</button>}
                {mixerPages.map((page) => {
                  const isActive = page.id === activePage.id;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onPointerDown={stopMixerEvent}
                      onPointerUp={stopMixerEvent}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePageId(page.id);
                      }}
                      style={{
                        padding: "12px 16px",
                        borderRadius: 14,
                        border: isActive
                          ? "1px solid rgba(140,200,255,0.45)"
                          : "1px solid rgba(255,255,255,0.10)",
                        background: isActive ? "rgba(120, 168, 255, 0.2)" : "rgba(255,255,255,0.04)",
                        color: "white",
                        cursor: "pointer",
                      }}
                    >
                      {page.title}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: activePage.id === "chaos" ? "repeat(auto-fit, minmax(min(100%, 112px), 1fr))" : "repeat(auto-fit, minmax(180px, 1fr))",
                gap: activePage.id === "chaos" ? 8 : 18,
                alignItems: activePage.id === "chaos" ? "stretch" : "end",
              }}
            >
              {activePage.channels.map((channel) => (
                <div
                  key={channel.id}
                  style={{
                    padding: channel.chaosKey ? 10 : 18,
                    borderRadius: 22,
                    border: "1px solid rgba(255,255,255,0.08)",
                    background: "rgba(255,255,255,0.04)",
                    minHeight: channel.chaosKey ? 245 : 320,
                    display: "grid",
                    gap: 12,
                  }}
                >
                  <div>
                    {!channel.chaosKey && <div
                      style={{
                        fontSize: 12,
                        letterSpacing: "0.15em",
                        textTransform: "uppercase",
                        color: "rgba(177, 206, 255, 0.76)",
                      }}
                    >
                      Channel
                    </div>}
                    <div style={{ marginTop: channel.chaosKey ? 0 : 10, fontSize: channel.chaosKey ? 16 : 22, color: "white", fontWeight: 600 }}>
                      {channel.name}
                    </div>
                    <div style={{ marginTop: 8, fontSize: channel.chaosKey ? 12 : undefined, color: "rgba(255,255,255,0.68)", lineHeight: 1.45 }}>
                      {channel.detail}
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      color: "rgba(255,255,255,0.82)",
                      fontSize: channel.chaosKey ? 12 : undefined,
                      flexWrap: channel.chaosKey ? "wrap" : undefined,
                    }}
                  >
                    <span>{["humidity","sun","moon"].includes(channel.id)?"Modulation":"Live audio activity"}</span>
                    <strong>{channelDisplayPercent(channel.id)}%</strong>
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,0.72)", lineHeight: 1.35 }}>
                    {channelStatusText(channel.id)}
                  </div>

                  {(channel.chaosKey||channel.groupKey) && <div style={{fontSize:12,color:"rgba(255,255,255,.8)"}}>Fader: {Math.round((channel.chaosKey?chaosMixer[channel.chaosKey]:groupMixer.levels[channel.groupKey!])*100)}%</div>}
                  {channel.groupKey&&<div style={{display:"flex",gap:6}}>
                    <button type="button" aria-pressed={groupMixer.muted[channel.groupKey]} onClick={()=>{const key=channel.groupKey!;setGroupMixer(prev=>({...prev,muted:{...prev.muted,[key]:!prev.muted[key]}}));}} style={{background:groupMixer.muted[channel.groupKey]?"#963d3d":"#27374b",color:"white",border:0,borderRadius:6,padding:8}}>Mute</button>
                    <button type="button" aria-pressed={groupMixer.solo===channel.groupKey} onClick={()=>{const key=channel.groupKey!;setGroupMixer(prev=>({...prev,solo:prev.solo===key?null:key}));}} style={{background:groupMixer.solo===channel.groupKey?"#74782e":"#27374b",color:"white",border:0,borderRadius:6,padding:8}}>Solo</button>
                  </div>}
                  <input
                    type="range"
                    min={0}
                    max={channel.chaosKey||channel.groupKey ? 100 : 200}
                    disabled={channel.id==="harbor"||(channel.chaosKey === "tone" && performanceMode !== "chaos")}
                    value={channel.groupKey ? Math.round(groupMixer.levels[channel.groupKey]*100) : channel.chaosKey ? Math.round(chaosMixer[channel.chaosKey] * 100) : channel.id==="harbor"?0:mixLevels[channel.id] ?? 100}
                    onPointerDown={stopMixerPropagation}
                    onPointerMove={stopMixerPropagation}
                    onPointerUp={stopMixerPropagation}
                    onPointerCancel={stopMixerPropagation}
                    onClick={stopMixerPropagation}
                    onChange={(e) => {
                      const value = Number(e.currentTarget.value);
                      const key = channel.chaosKey;
                      if(channel.groupKey){const group=channel.groupKey;setGroupMixer(prev=>({...prev,levels:{...prev.levels,[group]:value/100}}));}
                      else if (key) setChaosMixer(prev => ({...prev, [key]: value / 100}));
                      else updateChannelLevel(channel.id, value);
                    }}
                    aria-label={`${channel.name} trim`}
                    aria-valuetext={`${channel.groupKey ? Math.round(groupMixer.levels[channel.groupKey]*100) : channel.chaosKey ? Math.round(chaosMixer[channel.chaosKey]*100) : mixLevels[channel.id]??100}% trim`}
                    style={{ writingMode: "vertical-lr", direction:channel.chaosKey||channel.groupKey ? "rtl" : undefined, touchAction:"none", width: "100%", height: channel.chaosKey ? 135 : 160 }}
                  />

                  <div
                    style={{
                      marginTop: "auto",
                      height: 10,
                      borderRadius: 999,
                      background: "rgba(255,255,255,0.08)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, channelDisplayPercent(channel.id))}%`,
                        height: "100%",
                        background:
                          "linear-gradient(90deg, rgba(120, 176, 255, 0.85), rgba(182, 214, 255, 0.95))",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {performanceMode === "chaos" && !mixerOpen && !shouldShowSplash && (
        <div
          style={{
            position: "absolute",
            left: `max(10px, calc(${safeInsetLeft} + 8px))`,
            right: `max(10px, calc(${safeInsetRight} + 8px))`,
            top: isMobileViewport
              ? (hudBottom ? `${hudBottom + 10}px` : `max(172px, calc(${safeInsetTop} + 162px))`)
              : undefined,
            bottom: `max(68px, calc(${safeInsetBottom} + 54px))`,
            zIndex: 5,
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <div
            data-sky-control="true"
            onPointerDown={stopMixerEvent}
            onPointerMove={stopMixerEvent}
            onPointerUp={stopMixerEvent}
            onPointerCancel={stopMixerEvent}
            onClick={stopMixerEvent}
            onContextMenu={stopMixerEvent}
            style={{
              width: "min(620px, 100%)",
              borderRadius: 16,
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(6, 10, 24, 0.52)",
              backdropFilter: "blur(10px)",
              padding: "10px 10px 12px",
              display: "grid",
              gap: 10,
              opacity: 0.97,
              pointerEvents: "auto",
              maxHeight: "100%",
              overflowY: "auto",
              overscrollBehavior: "contain",
              WebkitOverflowScrolling: "touch",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                color: "rgba(255,255,255,0.9)",
                fontSize: 12,
              }}
            >
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: hasUnlockedAudio ? "rgba(255, 152, 106, 0.95)" : "rgba(180, 206, 255, 0.45)",
                    boxShadow: hasUnlockedAudio ? "0 0 12px rgba(255, 161, 118, 0.72)" : "none",
                    transform: chaosVizStep % 4 === 0 ? "scale(1.18)" : "scale(1)",
                    transition: "transform 100ms linear, background 100ms linear, box-shadow 120ms linear",
                  }}
                />
                <span>Chaos · {hasUnlockedAudio ? "Playing" : "Paused"}</span>
              </div>
              <strong style={{ fontSize: 14 }}>{chaosTempoBpm} BPM · {SCALE_LABELS[chaosScaleDegree % 7]}{chaosScaleDegree >= 7 ? " ↑" : ""}</strong>
              <button
                type="button"
                aria-expanded={chaosEditorExpanded}
                onClick={() => setChaosEditorExpanded((expanded) => !expanded)}
                style={{ borderRadius: 9, border: "1px solid rgba(255,255,255,.18)", background: "rgba(255,255,255,.08)", color: "white", padding: "6px 9px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}
              >
                Drums {chaosEditorExpanded ? "↓" : "↑"}
              </button>
            </div>
            {chaosEditorExpanded && <>
            <div style={{ display: "grid", gap: 7 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "rgba(220,234,255,.86)" }}><span>PLAYABLE SCALE · TWO OCTAVES</span><span>{SCALE_LABELS[chaosScaleDegree % 7]}{chaosScaleDegree >= 7 ? " ↑" : ""}</span></div>
              <div role="group" aria-label="Two octave Chaos scale surface" style={{ display: "grid", gridTemplateColumns: "repeat(14, 1fr)", gap: 2, height: 42, padding: 3, borderRadius: 12, overflow: "hidden", background: "linear-gradient(90deg, rgba(89,128,194,.25), rgba(226,117,122,.3))" }}>
                {Array.from({ length: 14 }, (_, degree) => <button key={degree} type="button" aria-label={`Scale degree ${SCALE_LABELS[degree % 7]}, ${degree < 7 ? "lower" : "upper"} octave`} onPointerEnter={(e) => { if (e.buttons) { setChaosVoiceActive(true); setChaosScaleDegree(degree); } }} onClick={() => { setChaosVoiceActive(true); setChaosScaleDegree(degree); }} style={{ border: 0, borderRadius: 7, padding: 0, cursor: "crosshair", background: chaosScaleDegree === degree ? "rgba(255,255,255,.76)" : degree % 2 ? "rgba(255,255,255,.07)" : "rgba(150,205,255,.13)", boxShadow: chaosScaleDegree === degree ? "0 0 14px rgba(255,255,255,.55)" : "none" }} />)}
              </div>
              <div style={{ fontSize: 11, color: "rgba(220,234,255,.86)" }}>BASS NOTES · touch order</div>
              <div role="group" aria-label="Held bass notes" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
                {SCALE_LABELS.map((label, degree) => { const order = chaosBassSequence.indexOf(degree); return <button key={label} type="button" aria-pressed={order >= 0} onClick={() => setChaosBassSequence((notes) => notes.includes(degree) ? notes.filter((note) => note !== degree) : [...notes, degree])} style={{ border: "1px solid rgba(255,255,255,.14)", borderRadius: 8, padding: "7px 2px", color: "white", background: order >= 0 ? "rgba(255,157,112,.42)" : "rgba(255,255,255,.07)", cursor: "pointer", fontSize: 11 }}>{label}{order >= 0 ? ` ·${order + 1}` : ""}</button>; })}
              </div>
            </div>
            <div style={{ display: "grid", gap: 8, padding: 8, borderRadius: 10, background: "rgba(255,255,255,0.05)" }}>
              {CHAOS_LANES.map((lane) => (
                <div key={lane.id} style={{ display: "grid", gridTemplateColumns: "52px repeat(16, minmax(0, 1fr))", gap: 4, alignItems: "center" }}>
                  <span style={{ fontSize: 11, color: "rgba(214,231,255,0.92)", letterSpacing: "0.05em", textTransform: "uppercase" }}>{lane.label}</span>
                  {Array.from({ length: CHAOS_STEPS }, (_, i) => {
                    const cell = chaosPattern[lane.id][i];
                    const isPlayhead = i === chaosVizStep;
                    return (
                      <button
                        key={`${lane.id}-${i}`}
                        type="button"
                        onPointerDown={(e) => {
                          stopMixerEvent(e);
                          startChaosLongPress(e.pointerId, lane.id, i);
                        }}
                        onPointerUp={(e) => {
                          stopMixerEvent(e);
                          clearChaosLongPress(e.pointerId);
                        }}
                        onPointerMove={stopMixerEvent}
                        onPointerCancel={(e) => {
                          stopMixerEvent(e);
                          clearChaosLongPress(e.pointerId);
                        }}
                        onClick={(e) => {
                          stopMixerEvent(e);
                          const gestureKey = `${lane.id}-${i}`;
                          if (chaosLongPressConsumedRef.current.delete(gestureKey)) return;
                          if ((e as React.MouseEvent).shiftKey) toggleChaosAccent(lane.id, i);
                          else toggleChaosStep(lane.id, i);
                        }}
                        onContextMenu={(e) => {
                          stopMixerEvent(e);
                          toggleChaosAccent(lane.id, i);
                        }}
                        style={{ height: 24, border: "none", padding: 0, cursor: "pointer", borderRadius: 6, background: cell.on ? (cell.accent ? "rgba(255,180,126,0.96)" : "rgba(165,210,255,0.92)") : "rgba(120,145,180,0.22)", outline: isPlayhead ? "1px solid rgba(255,255,255,0.8)" : "1px solid rgba(255,255,255,0.08)", boxShadow: isPlayhead ? "0 0 10px rgba(255,255,255,0.5)" : "none" }}
                        aria-label={`${lane.label} step ${i + 1}${cell.on ? " on" : " off"}${cell.accent ? ", accent" : ""}`}
                      />
                    );
                  })}
                </div>
              ))}
              <div style={{ fontSize: 11, color: "rgba(210,224,246,0.72)" }}>Tap to toggle. Long-press for accent.</div>
            </div>
            <label style={{ color: "rgba(255,255,255,0.9)", fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, gap: 12 }}>
                <span>Chaos tempo</span>
                <span>{chaosTempoFeel}</span>
              </div>
              <input
                type="range"
                min={60}
                max={160}
                step={1}
                value={chaosTempoBpm}
                onChange={(e) => setChaosTempoBpm(Number(e.target.value))}
                style={{ width: "100%", touchAction: "pan-y", height: 28 }}
              />
            </label>
            <div aria-label="Drum pitch" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center", fontSize: 11 }}>
              {([['Kick', kickPitchSemitones, setKickPitchSemitones], ['Hat', hatPitchSemitones, setHatPitchSemitones]] as const).map(([label, value, setter]) => <React.Fragment key={label}><span>{label}</span><div style={{ display: "grid", gridTemplateColumns: "32px 38px 32px", gap: 4 }}><button type="button" aria-label={`${label} pitch down`} onClick={() => setter(Math.max(-12, value - 1))}>−</button><output aria-label={`${label} pitch semitones`} style={{ textAlign: "center" }}>{value > 0 ? `+${value}` : value}</output><button type="button" aria-label={`${label} pitch up`} onClick={() => setter(Math.min(12, value + 1))}>+</button></div></React.Fragment>)}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setPulseLock((v) => !v)} style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: pulseLock ? "rgba(146, 222, 185, 0.3)" : "rgba(255,255,255,0.08)", color: "white", padding: "8px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>Pulse Lock: {pulseLock ? "On" : "Off"}</button>
              <button type="button" onClick={() => setHoldChaos((v) => !v)} style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: holdChaos ? "rgba(255, 184, 120, 0.3)" : "rgba(255,255,255,0.08)", color: "white", padding: "8px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>Keep Rhythm: {holdChaos ? "On" : "Off"}</button>
            </div>
            </>}
          </div>
        </div>
      )}
      {performanceMode === "sky" && chaosRunning && (
        <div style={{ position: "absolute", right: `max(10px, calc(${safeInsetRight} + 8px))`, bottom: `max(12px, calc(${safeInsetBottom} + 10px))`, zIndex: 5, borderRadius: 999, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(9,16,30,0.5)", color: "rgba(236,246,255,0.92)", padding: "6px 10px", fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" }}>
          Chaos Rhythm Kept
        </div>
      )}

      {shouldShowSplash && (
        <div style={{ position: "absolute", inset: 0, zIndex: 8 }}>
          <SplashIntro onComplete={completeSplash} sky={sky} />
        </div>
      )}

      {overlayVisible && !mixerOpen && !shouldShowSplash && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            background: "rgba(0,0,0,0.15)",
            backdropFilter: "blur(2px)",
            pointerEvents: "auto",
            zIndex: 4,
          }}
        >
          <div
            style={{
              textAlign: "center",
              padding: 18,
              borderRadius: 18,
              background: "rgba(0,0,0,0.35)",
              border: "1px solid rgba(255,255,255,0.10)",
              color: "rgba(255,255,255,0.9)",
              width: "min(360px, 86vw)",
            }}
          >
            <div style={{ letterSpacing: "0.18em", fontSize: 12, opacity: 0.8 }}>
              SKY MODE
            </div>
            <div style={{ fontSize: 20, marginTop: 10, fontWeight: 600 }}>
              Place tuning ritual
            </div>
            <div style={{ marginTop: 10, fontSize: 13, opacity: 0.85, lineHeight: 1.4 }}>
              Listen where you are. Tap Resonance to start sound, then drag across the sky to play.
            </div>
            <button
              type="button"
              onPointerDown={stopMixerEvent}
              disabled={isUnlocking}
              onClick={async () => {
                if (hasUnlockedAudio||unlockingRef.current) return;
                unlockingRef.current=true;setIsUnlocking(true);setUnlockError("");
                try{await unlockAndFadeIn();setHasUnlockedAudio(true);}
                catch{setUnlockError("Audio could not start. Check your device volume, then tap again.");}
                finally{unlockingRef.current=false;setIsUnlocking(false);}
              }}
              aria-label="Tune place resonance"
              style={{
                width: 132,
                height: 132,
                marginTop: 18,
                borderRadius: 999,
                border: "1px solid rgba(160, 208, 255, 0.74)",
                background:
                  "radial-gradient(circle at 50% 50%, rgba(194, 229, 255, 0.82), rgba(84, 146, 255, 0.36) 56%, rgba(57, 101, 190, 0.2) 100%)",
                color: "rgba(245, 251, 255, 0.97)",
                boxShadow: "0 0 0 1px rgba(196, 224, 255, 0.5), 0 0 36px rgba(118, 176, 255, 0.42)",
                cursor: "pointer",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                fontSize: 12,
              }}
            >
              {isUnlocking?"Starting…":"Resonance"}
            </button>
            {unlockError&&<p role="alert">{unlockError}</p>}
            <div style={{ marginTop: 12, fontSize: 12, opacity: 0.7 }}>
              Drag after tuning to modulate filter motion while the drone stays continuous.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

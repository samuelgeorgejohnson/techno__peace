import { placeHour } from "../lib/weatherReading";
import { groupMixerGains, type GroupMixerState, type MixGroup } from "../lib/groupMixer";
import { chaosMixerGains, wireChaosRhythmBuses } from "../lib/chaosMixer";
import { createActivityMeter } from "../lib/mixerActivity";
import { renderWind, windLevel } from "../wind";
import { layers, type Levels } from "../place";
import { setVoice, type Voice } from "../textures";
import { renderWeather, weatherGain as precipitationGain, type Conditions } from "../precipitation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioEngineSignalPayload, ChaosLaneId } from "@technopeace/codex-data/types/SignalPayload";

function clamp(x: number, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, x));
}

function fractional(x: number) {
  return x - Math.floor(x);
}

/** Synthesize one short, bright closed hi-hat into the Chaos percussion bus. */
export function triggerChaosHiHat(
  ctx: AudioContext,
  destination: AudioNode,
  startTime: number,
  pitchSemitones = 0,
  accented = false,
) {
  const duration = accented ? 0.085 : 0.065;
  const source = ctx.createBufferSource();
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
  source.buffer = buffer;

  const highpass = ctx.createBiquadFilter();
  const bandpass = ctx.createBiquadFilter();
  const envelope = ctx.createGain();
  const pitchRatio = Math.pow(2, clamp(pitchSemitones, -12, 12) / 12);
  highpass.type = "highpass";
  highpass.frequency.setValueAtTime(clamp(4200 * pitchRatio, 2100, 8400), startTime);
  highpass.Q.setValueAtTime(0.7, startTime);
  bandpass.type = "bandpass";
  bandpass.frequency.setValueAtTime(clamp(7600 * pitchRatio, 3800, 14500), startTime);
  bandpass.Q.setValueAtTime(accented ? 0.85 : 0.7, startTime);
  envelope.gain.setValueAtTime(0.0001, startTime);
  // Compensate for the dedicated hat's downstream Chaos and master bus gain.
  // Keep this local to the transient so the continuous Chaos noise stays quiet.
  envelope.gain.exponentialRampToValueAtTime(accented ? 0.64 : 0.48, startTime + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  source.connect(highpass);
  highpass.connect(bandpass);
  bandpass.connect(envelope);
  envelope.connect(destination);
  source.onended = () => {
    source.disconnect();
    highpass.disconnect();
    bandpass.disconnect();
    envelope.disconnect();
  };
  source.start(startTime);
  source.stop(startTime + duration + 0.005);
}

export { derivePlaceBaseFrequency } from "../lib/placeTuning";
import { derivePlaceBaseFrequency } from "../lib/placeTuning";

export type AudioMonitorState = Record<keyof Levels, boolean> & {
  baseDrone: boolean;
  wind: boolean;
  rain: boolean;
  birds: boolean;
  chimes: boolean;
  air: boolean;
  traffic: boolean;
};

export function useAudioEngine() {
  const ctxRef = useRef<AudioContext | null>(null);

  const subRef = useRef<OscillatorNode | null>(null);
  const infraRootRef = useRef<OscillatorNode | null>(null);
  const infraOctaveRef = useRef<OscillatorNode | null>(null);
  const infraSubOctaveRef = useRef<OscillatorNode | null>(null);
  const rootRef = useRef<OscillatorNode | null>(null);
  const fifthRef = useRef<OscillatorNode | null>(null);
  const octaveRef = useRef<OscillatorNode | null>(null);
  const heldSkyOscillatorsRef = useRef<OscillatorNode[]>([]);
  const heldSkyGainsRef = useRef<GainNode[]>([]);
  const liveSkyGainsRef = useRef<GainNode[]>([]);
  const noiseSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const airNoiseSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const airToneRef = useRef<OscillatorNode | null>(null);

  const masterGainRef = useRef<GainNode | null>(null);
  const mixBuses = useRef<Partial<Record<MixGroup,GainNode>>>({});
  const baseDroneGainRef = useRef<GainNode | null>(null);
  const mainSignalGainRef = useRef<GainNode | null>(null);
  const mainSignalWetGainRef = useRef<GainNode | null>(null);
  const mainSignalDryGainRef = useRef<GainNode | null>(null);

  const windGainRef = useRef<GainNode | null>(null);
  const precipitationRef = useRef<{
    key: string; source: AudioBufferSourceNode; fade: GainNode;
  } | null>(null);
  const bank = useRef(new Map<keyof Levels,Voice>());
  const meters=useRef(new Map<string,ReturnType<typeof createActivityMeter>>());
  const pendingStart=useRef<Promise<void>|null>(null);
  const windPan = useRef<StereoPannerNode | null>(null);
  const rainGainRef = useRef<GainNode | null>(null);
  const celestialGainRef = useRef<GainNode | null>(null);
  const lifeGainRef = useRef<GainNode | null>(null);
  const airGainRef = useRef<GainNode | null>(null);
  const trafficGainRef = useRef<GainNode | null>(null);
  const railGainRef=useRef<GainNode|null>(null);
  const chaosGainRef = useRef<GainNode | null>(null);
  const chaosKickGainRef = useRef<GainNode | null>(null);
  const chaosBassGainRef = useRef<GainNode | null>(null);
  const chaosHatGainRef = useRef<GainNode | null>(null);

  const baseFilterRef = useRef<BiquadFilterNode | null>(null);
  const infraFilterRef = useRef<BiquadFilterNode | null>(null);
  const infraSaturationRef = useRef<WaveShaperNode | null>(null);

  const mainSignalPostFilterRef = useRef<BiquadFilterNode | null>(null);
  const mainSignalSaturationRef = useRef<WaveShaperNode | null>(null);
  const mainSignalShimmerDelayRef = useRef<DelayNode | null>(null);
  const mainSignalShimmerGainRef = useRef<GainNode | null>(null);
  const mainSignalReverbFilterRef = useRef<BiquadFilterNode | null>(null);
  const mainSignalReverbGainRef = useRef<GainNode | null>(null);
  const mainSignalCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const mainSignalGateRef = useRef<GainNode | null>(null);
  const mainSignalStereoRef = useRef<StereoPannerNode | null>(null);

  const airNoiseFilterRef = useRef<BiquadFilterNode | null>(null);
  const airNoiseGainRef = useRef<GainNode | null>(null);
  const airToneFilterRef = useRef<BiquadFilterNode | null>(null);
  const airToneGainRef = useRef<GainNode | null>(null);
  const airPannerRef = useRef<StereoPannerNode | null>(null);
  const daylifeFilterRef = useRef<BiquadFilterNode | null>(null);
  const daylifeGainRef = useRef<GainNode | null>(null);
  const chimeFilterRef = useRef<BiquadFilterNode | null>(null);
  const chimeGainRef = useRef<GainNode | null>(null);
  const trafficFilterRef = useRef<BiquadFilterNode | null>(null);
  const chaosBassFilterRef = useRef<BiquadFilterNode | null>(null);
  const chaosKickFilterRef = useRef<BiquadFilterNode | null>(null);
  const chaosHatFilterRef = useRef<BiquadFilterNode | null>(null);
  const chaosNoiseGainRef = useRef<GainNode | null>(null);
  const chaosDuckGainRef = useRef<GainNode | null>(null);

  const lfoRef = useRef<OscillatorNode | null>(null);
  const lfoGainRef = useRef<GainNode | null>(null);
  const airMotionLfoRef = useRef<OscillatorNode | null>(null);
  const airMotionGainRef = useRef<GainNode | null>(null);

  const daylifeActivityRef = useRef(0);
  const nextDaylifeEventRef = useRef(0);
  const chimeActivityRef = useRef(0);
  const nextChimeEventRef = useRef(0);
  const airPanDriftRef = useRef(0);
  const nextAirPassEventRef = useRef(0);
  const nextTrafficEventRef = useRef(0);
  const nextChaosPulseRef = useRef(0);
  const chaosStepRef = useRef(0);
  const chaosBassSequenceStepRef = useRef(0);
  const chaosStepsRef = useRef(16);

  const startedRef = useRef(false);
  const stopTimeoutRef = useRef<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const monitorStateRef = useRef<AudioMonitorState>({
    baseDrone: true,
    wind: true,
    rain: true,
    birds: true,
    chimes: true,
    air: true,
    traffic: true, geology:true, wildlife:true, lightning:true, thunder:true, tides:true, waves:true, waterways:true,
  });

  function resetGraph() {
    meters.current.clear();
    subRef.current = null;
    infraRootRef.current = null;
    infraOctaveRef.current = null;
    infraSubOctaveRef.current = null;
    rootRef.current = null;
    fifthRef.current = null;
    octaveRef.current = null;
    heldSkyOscillatorsRef.current = [];
    heldSkyGainsRef.current = [];
    liveSkyGainsRef.current = [];
    noiseSrcRef.current = null;
    airNoiseSrcRef.current = null;
    airToneRef.current = null;

    masterGainRef.current = null;
    mixBuses.current = {};
    baseDroneGainRef.current = null;
    mainSignalGainRef.current = null;
    mainSignalWetGainRef.current = null;
    mainSignalDryGainRef.current = null;

    windGainRef.current = null;
    precipitationRef.current = null;
    bank.current.clear();
    windPan.current = null;
    rainGainRef.current = null;
    celestialGainRef.current = null;
    lifeGainRef.current = null;
    airGainRef.current = null;
    trafficGainRef.current = null;
    railGainRef.current=null;
    chaosGainRef.current = null;
    chaosKickGainRef.current = null;
    chaosBassGainRef.current = null;
    chaosHatGainRef.current = null;

    baseFilterRef.current = null;
    infraFilterRef.current = null;
    infraSaturationRef.current = null;

    mainSignalPostFilterRef.current = null;
    mainSignalSaturationRef.current = null;
    mainSignalShimmerDelayRef.current = null;
    mainSignalShimmerGainRef.current = null;
    mainSignalReverbFilterRef.current = null;
    mainSignalReverbGainRef.current = null;
    mainSignalCompressorRef.current = null;
    mainSignalGateRef.current = null;
    mainSignalStereoRef.current = null;

    airNoiseFilterRef.current = null;
    airNoiseGainRef.current = null;
    airToneFilterRef.current = null;
    airToneGainRef.current = null;
    airPannerRef.current = null;
    daylifeFilterRef.current = null;
    daylifeGainRef.current = null;
    chimeFilterRef.current = null;
    chimeGainRef.current = null;
    trafficFilterRef.current = null;
    chaosBassFilterRef.current = null;
    chaosKickFilterRef.current = null;
    chaosHatFilterRef.current = null;
    chaosNoiseGainRef.current = null;
    chaosDuckGainRef.current = null;

    lfoRef.current = null;
    lfoGainRef.current = null;
    airMotionLfoRef.current = null;
    airMotionGainRef.current = null;

    daylifeActivityRef.current = 0;
    nextDaylifeEventRef.current = 0;
    chimeActivityRef.current = 0;
    nextChimeEventRef.current = 0;
    airPanDriftRef.current = 0;
    nextAirPassEventRef.current = 0;
    nextTrafficEventRef.current = 0;
    nextChaosPulseRef.current = 0;
    chaosStepRef.current = 0;
    chaosBassSequenceStepRef.current = 0;
    chaosStepsRef.current = 16;
    startedRef.current = false;
  }

  function ensureContext(): AudioContext {
    if (ctxRef.current && ctxRef.current.state !== "closed") return ctxRef.current;
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    ctxRef.current = ctx;
    resetGraph();
    return ctx;
  }

  function start() {
    if(pendingStart.current)return pendingStart.current;
    const task=startGraph();
    pendingStart.current=task;
    void task.finally(()=>{if(pendingStart.current===task)pendingStart.current=null;}).catch(()=>{});
    return task;
  }
  async function startGraph() {
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }

    if (startedRef.current) {
      const ctx = ensureContext();
      if (ctx.state !== "running") await ctx.resume();
      if(ctx.state!=="running")throw new Error("Audio was not resumed");
      setIsRunning(true);
      return;
    }

    const ctx = ensureContext();
    if (ctx.state !== "running") await ctx.resume();
    if(ctx.state!=="running" || ctxRef.current!==ctx)throw new Error("Audio was not resumed");

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGainRef.current = masterGain;
    const naturalBus=ctx.createGain(),artificialBus=ctx.createGain(),musicBus=ctx.createGain();
    mixBuses.current={natural:naturalBus,artificial:artificialBus,music:musicBus};
    for(const [id,bus] of [["groupNatural",naturalBus],["groupArtificial",artificialBus],["groupMusic",musicBus]] as const) {
      meters.current.set(id,createActivityMeter(ctx,bus,masterGain));
    }

    const baseDroneGain = ctx.createGain();
    baseDroneGain.gain.value = 0;
    baseDroneGainRef.current = baseDroneGain;

    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windGainRef.current = windGain;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainGainRef.current = rainGain;
    const celestialGain = ctx.createGain();
    celestialGain.gain.value = 0;
    celestialGainRef.current = celestialGain;
    const lifeGain = ctx.createGain();
    lifeGain.gain.value = 0;
    lifeGainRef.current = lifeGain;
    const airGain = ctx.createGain();
    airGain.gain.value = 0;
    airGainRef.current = airGain;
    const trafficGain = ctx.createGain();
    trafficGain.gain.value = 0;
    trafficGainRef.current = trafficGain;
    const railGain=ctx.createGain();railGain.gain.value=0;railGainRef.current=railGain;
    const railFilter=ctx.createBiquadFilter();railFilter.type="bandpass";railFilter.frequency.value=115;railFilter.Q.value=.85;
    const chaosGain = ctx.createGain();
    chaosGain.gain.value = 0;
    chaosGainRef.current = chaosGain;
    const chaosKickGain = ctx.createGain();
    chaosKickGain.gain.value = 0;
    chaosKickGainRef.current = chaosKickGain;
    const chaosBassGain = ctx.createGain();
    chaosBassGain.gain.value = 0;
    chaosBassGainRef.current = chaosBassGain;
    const chaosHatGain = ctx.createGain();
    chaosHatGain.gain.value = 0;
    chaosHatGainRef.current = chaosHatGain;
    const mainSignalGain = ctx.createGain();
    mainSignalGain.gain.value = 1;
    mainSignalGainRef.current = mainSignalGain;
    const mainSignalDryGain = ctx.createGain();
    mainSignalDryGain.gain.value = 1;
    mainSignalDryGainRef.current = mainSignalDryGain;
    const mainSignalWetGain = ctx.createGain();
    mainSignalWetGain.gain.value = 0;
    mainSignalWetGainRef.current = mainSignalWetGain;

    const baseFilter = ctx.createBiquadFilter();
    baseFilter.type = "lowpass";
    baseFilter.frequency.value = 1200;
    baseFilter.Q.value = 0.6;
    baseFilterRef.current = baseFilter;

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 55;
    subRef.current = sub;
    const root = ctx.createOscillator();
    root.type = "triangle";
    root.frequency.value = 110;
    rootRef.current = root;
    const fifth = ctx.createOscillator();
    fifth.type = "sine";
    fifth.frequency.value = 165;
    fifthRef.current = fifth;
    const octave = ctx.createOscillator();
    octave.type = "triangle";
    octave.frequency.value = 220;
    octaveRef.current = octave;
    const infraRoot = ctx.createOscillator();
    infraRoot.type = "sine";
    infraRoot.frequency.value = 110;
    infraRootRef.current = infraRoot;
    const infraOctave = ctx.createOscillator();
    infraOctave.type = "triangle";
    infraOctave.frequency.value = 55;
    infraOctaveRef.current = infraOctave;
    const infraSubOctave = ctx.createOscillator();
    infraSubOctave.type = "sine";
    infraSubOctave.frequency.value = 27.5;
    infraSubOctaveRef.current = infraSubOctave;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.25;
    const rootGain = ctx.createGain();
    rootGain.gain.value = 0.45;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.18;
    const octaveGain = ctx.createGain();
    octaveGain.gain.value = 0.08;
    liveSkyGainsRef.current = [rootGain, fifthGain, octaveGain];
    const heldSkyOscillators = Array.from({ length: 4 }, () => ctx.createOscillator());
    const heldSkyGains = heldSkyOscillators.map(() => ctx.createGain());
    heldSkyOscillators.forEach((oscillator, index) => {
      oscillator.type = index % 2 === 0 ? "triangle" : "sine";
      oscillator.frequency.value = 110;
      heldSkyGains[index].gain.value = 0;
      oscillator.connect(heldSkyGains[index]);
      heldSkyGains[index].connect(baseFilter);
    });
    heldSkyOscillatorsRef.current = heldSkyOscillators;
    heldSkyGainsRef.current = heldSkyGains;
    const infraRootGain = ctx.createGain();
    infraRootGain.gain.value = 0.085;
    const infraOctaveGain = ctx.createGain();
    infraOctaveGain.gain.value = 0.07;
    const infraSubOctaveGain = ctx.createGain();
    infraSubOctaveGain.gain.value = 0.03;

    const buffer = ctx.createBuffer(1, ctx.sampleRate * 1.0, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.6;

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;
    noiseSrcRef.current = noiseSrc;

    const airNoiseSrc = ctx.createBufferSource();
    airNoiseSrc.buffer = buffer;
    airNoiseSrc.loop = true;
    airNoiseSrcRef.current = airNoiseSrc;

    const breeze = ctx.createBufferSource();
    const breezeBuffer = ctx.createBuffer(1, 31*16000, 16000);
    renderWind(breezeBuffer.getChannelData(0), breezeBuffer.sampleRate);
    breeze.buffer = breezeBuffer;
    breeze.loop = true;
    breeze.connect(windGain);
    breeze.start();

    const mainSignalPostFilter = ctx.createBiquadFilter();
    mainSignalPostFilter.type = "lowpass";
    mainSignalPostFilter.frequency.value = 1400;
    mainSignalPostFilter.Q.value = 0.8;
    mainSignalPostFilterRef.current = mainSignalPostFilter;
    const infraFilter = ctx.createBiquadFilter();
    infraFilter.type = "lowpass";
    infraFilter.frequency.value = 170;
    infraFilter.Q.value = 0.82;
    infraFilterRef.current = infraFilter;
    const infraSaturation = ctx.createWaveShaper();
    infraSaturation.curve = new Float32Array([-1, -0.94, -0.44, 0, 0.44, 0.94, 1]);
    infraSaturation.oversample = "2x";
    infraSaturationRef.current = infraSaturation;
    const mainSignalSaturation = ctx.createWaveShaper();
    mainSignalSaturation.curve = new Float32Array([-1, -0.85, -0.3, 0, 0.3, 0.85, 1]);
    mainSignalSaturation.oversample = "2x";
    mainSignalSaturationRef.current = mainSignalSaturation;
    const mainSignalShimmerDelay = ctx.createDelay(1.2);
    mainSignalShimmerDelay.delayTime.value = 0.22;
    mainSignalShimmerDelayRef.current = mainSignalShimmerDelay;
    const mainSignalShimmerGain = ctx.createGain();
    mainSignalShimmerGain.gain.value = 0;
    mainSignalShimmerGainRef.current = mainSignalShimmerGain;
    const mainSignalReverbFilter = ctx.createBiquadFilter();
    mainSignalReverbFilter.type = "highpass";
    mainSignalReverbFilter.frequency.value = 1200;
    mainSignalReverbGainRef.current = ctx.createGain();
    mainSignalReverbGainRef.current.gain.value = 0;
    mainSignalReverbFilterRef.current = mainSignalReverbFilter;
    const mainSignalCompressor = ctx.createDynamicsCompressor();
    mainSignalCompressor.threshold.value = -24;
    mainSignalCompressor.knee.value = 14;
    mainSignalCompressor.ratio.value = 2.2;
    mainSignalCompressor.attack.value = 0.03;
    mainSignalCompressor.release.value = 0.28;
    mainSignalCompressorRef.current = mainSignalCompressor;
    const mainSignalGate = ctx.createGain();
    mainSignalGate.gain.value = 1;
    mainSignalGateRef.current = mainSignalGate;
    const mainSignalStereo = ctx.createStereoPanner();
    mainSignalStereo.pan.value = 0;
    mainSignalStereoRef.current = mainSignalStereo;


    const airNoiseFilter = ctx.createBiquadFilter();
    airNoiseFilter.type = "bandpass";
    airNoiseFilter.frequency.value = 900;
    airNoiseFilter.Q.value = 4.2;
    airNoiseFilterRef.current = airNoiseFilter;

    const airNoiseGain = ctx.createGain();
    airNoiseGain.gain.value = 0;
    airNoiseGainRef.current = airNoiseGain;

    const airTone = ctx.createOscillator();
    airTone.type = "sawtooth";
    airTone.frequency.value = 260;
    airToneRef.current = airTone;

    const airToneFilter = ctx.createBiquadFilter();
    airToneFilter.type = "bandpass";
    airToneFilter.frequency.value = 620;
    airToneFilter.Q.value = 8;
    airToneFilterRef.current = airToneFilter;

    const airToneGain = ctx.createGain();
    airToneGain.gain.value = 0;
    airToneGainRef.current = airToneGain;

    const airPanner = ctx.createStereoPanner();
    airPanner.pan.value = 0;
    airPannerRef.current = airPanner;

    const daylifeFilter = ctx.createBiquadFilter();
    daylifeFilter.type = "bandpass";
    daylifeFilter.frequency.value = 3400;
    daylifeFilter.Q.value = 3.2;
    daylifeFilterRef.current = daylifeFilter;

    const daylifeGain = ctx.createGain();
    daylifeGain.gain.value = 0;
    daylifeGainRef.current = daylifeGain;

    const chimeFilter = ctx.createBiquadFilter();
    chimeFilter.type = "bandpass";
    chimeFilter.frequency.value = 1200;
    chimeFilter.Q.value = 5.2;
    chimeFilterRef.current = chimeFilter;

    const chimeGain = ctx.createGain();
    chimeGain.gain.value = 0;
    chimeGainRef.current = chimeGain;

    const trafficFilter = ctx.createBiquadFilter();
    trafficFilter.type = "lowpass";
    trafficFilter.frequency.value = 140;
    trafficFilter.Q.value = 0.7;
    trafficFilterRef.current = trafficFilter;
    const chaosBassFilter = ctx.createBiquadFilter();
    chaosBassFilter.type = "lowpass";
    chaosBassFilter.frequency.value = 220;
    chaosBassFilter.Q.value = 1.1;
    chaosBassFilterRef.current = chaosBassFilter;
    const chaosKickFilter = ctx.createBiquadFilter();
    chaosKickFilter.type = "lowpass";
    chaosKickFilter.frequency.value = 220;
    chaosKickFilter.Q.value = 1.1;
    chaosKickFilterRef.current = chaosKickFilter;
    const chaosHatFilter = ctx.createBiquadFilter();
    chaosHatFilter.type = "highpass";
    chaosHatFilter.frequency.value = 3800;
    chaosHatFilter.Q.value = 0.7;
    chaosHatFilterRef.current = chaosHatFilter;
    const chaosNoiseGain = ctx.createGain();
    chaosNoiseGain.gain.value = 0;
    chaosNoiseGainRef.current = chaosNoiseGain;
    const chaosDuckGain = ctx.createGain();
    chaosDuckGain.gain.value = 1;
    chaosDuckGainRef.current = chaosDuckGain;

    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.2;
    lfoRef.current = lfo;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0;
    lfoGainRef.current = lfoGain;

    const airMotionLfo = ctx.createOscillator();
    airMotionLfo.type = "sine";
    airMotionLfo.frequency.value = 0.08;
    airMotionLfoRef.current = airMotionLfo;

    const airMotionGain = ctx.createGain();
    airMotionGain.gain.value = 0;
    airMotionGainRef.current = airMotionGain;

    sub.connect(subGain);
    root.connect(rootGain);
    fifth.connect(fifthGain);
    octave.connect(octaveGain);
    infraRoot.connect(infraRootGain);
    infraOctave.connect(infraOctaveGain);
    infraSubOctave.connect(infraSubOctaveGain);
    subGain.connect(baseFilter);
    rootGain.connect(baseFilter);
    fifthGain.connect(baseFilter);
    octaveGain.connect(baseFilter);
    infraRootGain.connect(infraFilter);
    infraOctaveGain.connect(infraFilter);
    infraSubOctaveGain.connect(infraFilter);
    infraFilter.connect(infraSaturation);
    infraSaturation.connect(mainSignalGain);
    baseFilter.connect(mainSignalGain);
    mainSignalGain.connect(mainSignalPostFilter);
    mainSignalPostFilter.connect(mainSignalSaturation);
    mainSignalSaturation.connect(mainSignalDryGain);
    mainSignalSaturation.connect(mainSignalShimmerDelay);
    mainSignalShimmerDelay.connect(mainSignalShimmerGain);
    mainSignalShimmerGain.connect(mainSignalWetGain);
    mainSignalSaturation.connect(mainSignalReverbFilter);
    mainSignalReverbFilter.connect(mainSignalReverbGainRef.current);
    mainSignalReverbGainRef.current.connect(mainSignalWetGain);
    mainSignalDryGain.connect(mainSignalCompressor);
    mainSignalWetGain.connect(mainSignalCompressor);
    mainSignalCompressor.connect(mainSignalGate);
    mainSignalGate.connect(mainSignalStereo);
    mainSignalStereo.connect(baseDroneGain);

    windPan.current = ctx.createStereoPanner();
    windGain.connect(windPan.current);
    meters.current.set("wind",createActivityMeter(ctx,windPan.current,naturalBus));
    meters.current.set("rain",createActivityMeter(ctx,rainGain,naturalBus));

    airNoiseSrc.connect(airNoiseFilter);
    airNoiseFilter.connect(airNoiseGain);
    airNoiseGain.connect(airPanner);
    airTone.connect(airToneFilter);
    airToneFilter.connect(airToneGain);
    airToneGain.connect(airPanner);
    airPanner.connect(airGain);

    daylifeFilter.connect(daylifeGain);
    daylifeGain.connect(lifeGain);
    chimeFilter.connect(chimeGain);
    chimeGain.connect(celestialGain);

    // Traffic is sparse passing events, not a constant noise feed.
    trafficFilter.connect(trafficGain);
    noiseSrc.connect(railFilter);railFilter.connect(railGain);
    meters.current.set("train",createActivityMeter(ctx,railGain,artificialBus));
    noiseSrc.connect(chaosHatFilter);
    chaosHatFilter.connect(chaosNoiseGain);

    for(const [id,bus,group] of [["placeDrone",baseDroneGain,musicBus],["chimes",celestialGain,musicBus],["birds",lifeGain,naturalBus],["air",airGain,artificialBus],["traffic",trafficGain,artificialBus]] as const) {
      meters.current.set(id,createActivityMeter(ctx,bus,group));
    }
    // Independent post-fader meters with the original filter behavior at unity.
    for (const [id,meter] of wireChaosRhythmBuses(ctx,{
      kick:chaosKickGain, bass:chaosBassGain, hat:chaosHatGain, texture:chaosNoiseGain,
      kickFilter:chaosKickFilter, bassFilter:chaosBassFilter,
      rhythm:chaosGain, duck:chaosDuckGain, master:musicBus,
    })) meters.current.set(id,meter);
    masterGain.connect(ctx.destination);

    lfo.connect(lfoGain);
    lfoGain.connect(masterGain.gain);
    airMotionLfo.connect(airMotionGain);
    airMotionGain.connect(airToneFilter.frequency);

    sub.start();
    infraRoot.start();
    infraOctave.start();
    infraSubOctave.start();
    root.start();
    fifth.start();
    octave.start();
    heldSkyOscillators.forEach((oscillator) => oscillator.start());
    noiseSrc.start();
    airNoiseSrc.start();
    airTone.start();
    lfo.start();
    airMotionLfo.start();

    startedRef.current = true;
    setIsRunning(ctx.state === "running");
  }

  function setPrecipitation(ctx: AudioContext, conditions: Conditions) {
    const bus = rainGainRef.current;
    if (!bus) return;
    const old = precipitationRef.current;
    const key = JSON.stringify(conditions);
    if (old?.key === key) return;
    const smoothing = old && conditions.intensity ? 1.25 : 0.08;
    if (old) {
      old.fade.gain.setTargetAtTime(0, ctx.currentTime, smoothing);
      old.source.stop(ctx.currentTime + smoothing * 6);
      precipitationRef.current = null;
    }
    if (!conditions.intensity) return;
    const buffer = ctx.createBuffer(2, 19 * 24000, 24000);
    renderWeather(buffer.getChannelData(0), buffer.getChannelData(1), buffer.sampleRate, conditions);
    const source = ctx.createBufferSource();
    const fade = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.connect(fade);
    fade.connect(bus);
    fade.gain.value = 0;
    fade.gain.setTargetAtTime(1, ctx.currentTime, smoothing);
    source.onended = () => { source.disconnect(); fade.disconnect(); };
    source.start();
    precipitationRef.current = {key, source, fade};
  }

  function update(p: AudioEngineSignalPayload & { conditions: Conditions; rainMix: number; localLevels: Levels; groupMixer?: GroupMixerState }) {
    const ctx = ctxRef.current;
    if (!ctx || !startedRef.current) return;

    const groups=groupMixerGains(p.groupMixer);
    const x = clamp(p.x);
    const y = clamp(p.y);
    const pressure = clamp(p.pressure);
    const windNorm = clamp(p.windMps / 20);
    const humidityNorm = clamp(p.humidityPct / 100);
    const rainNorm = p.conditions.intensity;
    const precipNorm = rainNorm;
    const sunNorm = clamp((p.sunAltitudeDeg + 90) / 180);
    const moonNorm = clamp(p.moonIllumination ?? p.moonPhase);
    const birdsLevel = clamp(p.birdsLevel ?? 1, 0, 2);
    const chimesLevel = clamp(p.chimesLevel ?? 1, 0, 2);
    const placeDroneLevel = clamp(p.placeDroneLevel ?? 1, 0, 2);
    const airMix = clamp(p.airMix ?? 1, 0, 2);
    const isChaosPerformance = p.performanceMode === "chaos";
    const isChaosMode = isChaosPerformance || Boolean(p.holdChaos);
    const chaosMixer = chaosMixerGains(p.chaosMixer, p.performanceMode, Boolean(p.holdChaos));
    const trafficReliable = p.trafficReliable === true;
    const trafficTrim=clamp(p.trafficMix??1,0,2);

    const placeBaseHz = derivePlaceBaseFrequency(p.latitude, p.longitude);
    const effectiveBaseHz = placeBaseHz * Math.pow(2, clamp(p.octaveShift ?? 0, -2, 2));
    const octaveOffset = (x - 0.5) * 2;
    const scaleSteps = [0, 2, 3, 5, 7, 8, 10];
    const chaosDegree = clamp(Math.round(p.chaosScaleDegree ?? 0), 0, 13);
    const chaosDegreeSemitones = scaleSteps[chaosDegree % scaleSteps.length] + Math.floor(chaosDegree / scaleSteps.length) * 12;
    // Live Sky, the latched Sky drone, and both Chaos note domains deliberately
    // have separate sources. In particular, Chaos state must never quantize Sky X.
    const liveSkyPitchHz = p.liveSkyPitchHz ?? effectiveBaseHz * Math.pow(2, octaveOffset);
    const chaosReferenceHz = p.chaosReferenceHz ?? p.heldSkyReferenceHz ?? effectiveBaseHz;
    const chaosPlayableNoteHz = chaosReferenceHz * Math.pow(2, chaosDegreeSemitones / 12);
    // Mode selection alone preserves the inherited drone. The quantized voice
    // takes ownership of the primary bank only after an explicit Chaos gesture.
    const pitchHz = isChaosPerformance
      ? (p.chaosVoiceActive ? chaosPlayableNoteHz : chaosReferenceHz)
      : liveSkyPitchHz;

    const subHz = pitchHz / 2;
    const infraRootHz = effectiveBaseHz;
    const infraOctaveHz = effectiveBaseHz / 2;
    const infraSubOctaveHz = effectiveBaseHz / 4;
    let rootHz = pitchHz;
    let fifthHz = pitchHz * 1.5;
    let octaveHz = pitchHz * 2;
    const voiceHz = (vx: number) => effectiveBaseHz * Math.pow(2, (clamp(vx) - 0.5) * 2);
    const voices = p.skyVoices ?? [];
    if ((p.performanceMode ?? "sky") === "sky" && voices.length > 1) {
      rootHz = voiceHz(voices[0]?.x ?? 0.5);
      fifthHz = voiceHz(voices[1]?.x ?? voices[0]?.x ?? 0.5);
      octaveHz = voiceHz(voices[2]?.x ?? voices[voices.length - 1]?.x ?? 0.5);
    }

    const brightnessCutoff = 300 + Math.pow(1 - y, 2) * 5000;
    const humiditySoftening = 1 - 0.35 * humidityNorm;
    const baseCutoff = clamp(brightnessCutoff * humiditySoftening, 180, 6200);
    const baseQ = clamp(0.55 + 0.6 * (1 - humidityNorm), 0.5, 1.3);

    const clearSky = clamp(1 - p.cloudCover);
    const airWeather = p.conditions;
    const lowCloud = airWeather.low ?? clamp((p.cloudCover - 0.2) / 0.8);
    const midCloud = airWeather.mid ?? clamp((p.cloudCover - 0.45) / 0.55);
    const highCloud = airWeather.high ?? clamp((p.cloudCover - 0.7) / 0.3);

    const rainLayerLevel = precipitationGain(airWeather, p.rainMix);

    const manMadeAir = p.air;
    const airDensity = clamp(manMadeAir?.normalized.density ?? 0.2 + windNorm * 0.4);
    const airProximity = clamp(
      manMadeAir?.normalized.proximity ?? (manMadeAir?.nearestDistanceKm ? 1 / (1 + manMadeAir.nearestDistanceKm / 30) : 0.2),
    );
    const airMotion = clamp(manMadeAir?.normalized.motion ?? 0.25 + windNorm * 0.4);
    const airTension = clamp(manMadeAir?.normalized.tension ?? 0.2);

    const airNoiseLevel = clamp((0.001 + airDensity * 0.008) * airMix, 0, 0.018);
    const airToneLevel = clamp((0.006 + airProximity * 0.02 + airTension * 0.008) * airMix, 0, 0.045);
    const airNoiseBand = clamp(700 + 500 * airDensity, 650, 1400);
    const airToneHz = clamp(150 + airProximity * 110, 140, 320);
    const airMotionLfoRate = clamp(0.03 + 0.09 * airMotion, 0.03, 0.12);
    const airMotionLfoDepth = clamp(20 + 180 * airMotion, 20, 260);

    const now = ctx.currentTime;
    const dayness = p.isDay ? 1 : 0;
    const nightness = 1 - dayness;
    const moonExposure = clamp((p.moonLevel ?? moonNorm) * (0.2 + 0.8 * nightness) * clearSky, 0, 2);
    const starExposure = clamp(nightness * clearSky * (1 - lowCloud * 0.55) * (0.2 + 0.8 * moonExposure), 0, 1);
    const atmosphericDiffusion = clamp(0.18 + humidityNorm * 0.55 + rainNorm * 0.25 + lowCloud * 0.18, 0.15, 1);
    const atmosphericTurbulence = clamp(0.12 + windNorm * 0.8 + midCloud * 0.15, 0.08, 1);
    const harmonicExposure = clamp(0.42 + clearSky * 0.45 + dayness * 0.12 - highCloud * 0.24, 0.2, 1.2);
    const fieldDensity = clamp(0.3 + humidityNorm * 0.35 + lowCloud * 0.18 + rainNorm * 0.35 + dayness * 0.1, 0.2, 1.3);
    const earthExposure = clamp(Math.pow(1 - y, 1.25), 0, 1);
    const morningLift = clamp(1 - Math.abs(sunNorm - 0.3) / 0.25, 0, 1);
    const birdWeatherSuppression = clamp((1 - 0.75 * rainNorm) * (1 - 0.55 * windNorm), 0, 1);
    const birdActivity = clamp((0.2 + 0.8 * dayness) * (0.45 + 0.55 * morningLift) * birdWeatherSuppression * birdsLevel, 0, 2);
    daylifeActivityRef.current += (birdActivity - daylifeActivityRef.current) * 0.12;
    const birdDensity = clamp(0.05 + 1.4 * daylifeActivityRef.current, 0, 2.2);

    const chimeWind = clamp((p.windMps - 0.7) / 11.3);
    const chimeWindDrive = Math.pow(chimeWind, 1.25);
    const chimePrecipSuppression = clamp(1 - precipNorm * 0.92, 0.02, 1);
    const chimeRainDamping = clamp(1 - rainNorm * 0.72, 0.18, 1);
    const chimeMoonSpace = clamp(nightness * clearSky * (0.25 + moonNorm * 0.75), 0, 1);
    const chimeOutputAmount = chimesLevel;
    const chimePresence = clamp(chimeOutputAmount / 1.4, 0, 1);
    const chimeActivityTarget = clamp(chimeWindDrive * chimePrecipSuppression, 0, 1.4);
    chimeActivityRef.current += (chimeActivityTarget - chimeActivityRef.current) * 0.1;
    const chimeStrikeProbability = clamp(0.12 + 0.34 * chimeActivityRef.current, 0.08, 0.42);
    const chimeClusterChance = clamp(Math.pow(chimeWind, 1.7) * chimePrecipSuppression * 0.42, 0, 0.42);
    const chimeStrikeAmp = clamp(0.018 + 0.058 * Math.pow(chimeWind, 0.8), 0.018, 0.082) * chimeRainDamping;
    const chimeStrikeDecay = clamp((1.8 + 2.5 * (1 - chimeWind) + 1.7 * chimeMoonSpace) * (0.45 + 0.55 * chimeRainDamping), 0.9, 6.2);

    const trafficFromPayload = p.road;
    const trafficDensityColor = clamp(trafficFromPayload?.normalized?.density ?? 0.35);
    const trafficDensity = trafficReliable ? clamp(trafficFromPayload?.normalized?.density ?? 0) : 0;
    const flow = clamp(trafficFromPayload?.normalized?.motion ?? 0.2 + trafficDensity * 0.7);
    const proximity = clamp(trafficFromPayload?.normalized?.proximity ?? 0.2 + trafficDensity * 0.6);
    const delay = clamp(0.15 + (1 - flow) * 0.18 + trafficDensity * 0.12);
    const internalPulseRate = clamp(1.6 + pressure * 3.1 + (1 - y) * 1.2 + Math.abs(x - 0.5) * 0.8, 1.1, 6.2);
    const pulseRate = isChaosMode ? internalPulseRate : 1 + flow * 5;
    const trafficJitter = delay * 0.25;
    const trafficRumbleGain = clamp(
      (isChaosMode ? 0.03 + trafficDensityColor * 0.045 : trafficDensity * 0.08) * (trafficReliable || !isChaosMode ? 1 : 0.8),
      0,
      0.09,
    );
    const infrastructurePressure = clamp(
      0.34 + earthExposure * 0.5 + trafficDensity * 0.24 + humidityNorm * 0.08 + rainNorm * 0.08 - clearSky * 0.07,
      0.28,
      0.95,
    );
    const windInfluence = windNorm;
    const rainInfluence = rainNorm;
    const sunInfluence = clamp(p.sunLevel ?? sunNorm, 0, 2);
    const moonInfluence = clamp(p.moonLevel ?? moonNorm, 0, 2);
    const trafficInfluence = clamp(trafficDensity * (trafficReliable || !isChaosMode ? 1 : 0.8));
    const airInfluence = clamp(airDensity * airMix, 0, 2);
    const chaosTempoBpm = clamp(p.chaosTempoBpm ?? 100, 60, 160);
    const chaosStepSeconds = 60 / chaosTempoBpm / 4;
    const chaosSwing = clamp((trafficDensityColor - 0.5) * 0.06, -0.03, 0.03);
    const chaosBassRootHz = chaosReferenceHz / 2;
    const chaosBassSubHz = chaosReferenceHz / 4;
    const chaosBassHz = clamp(chaosBassRootHz, 32, 120);
    const chaosBrightness = clamp(520 + Math.pow(1 - y, 2.1) * 5200, 450, 6000);
    const chaosDrive = clamp(0.2 + pressure * 0.8, 0.2, 1);

    if (now >= nextDaylifeEventRef.current && birdActivity > 0.03 && daylifeFilterRef.current) {
      if (Math.random() < birdDensity * 0.28) {
        const chirp = ctx.createOscillator();
        const chirpGain = ctx.createGain();
        const startFreq = 2500 + Math.random() * 1500;
        const endFreq = startFreq + 800 + Math.random() * 1800;
        const dur = 0.08 + Math.random() * 0.1;
        const amp = clamp(0.025 + 0.03 * Math.random(), 0.025, 0.06) * clamp(birdsLevel / 1.4, 0, 1.4);
        chirp.type = Math.random() < 0.5 ? "sine" : "triangle";
        chirp.frequency.setValueAtTime(startFreq, now);
        chirp.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
        chirpGain.gain.setValueAtTime(0.00001, now);
        chirpGain.gain.exponentialRampToValueAtTime(amp, now + 0.005);
        chirpGain.gain.exponentialRampToValueAtTime(0.00001, now + dur);
        chirp.connect(chirpGain);
        chirpGain.connect(daylifeFilterRef.current);
        chirp.start(now);
        chirp.stop(now + dur + 0.02);
      }
      nextDaylifeEventRef.current = now + (0.16 + (1 - clamp(birdActivity / 2)) * 0.7) * (0.8 + Math.random() * 0.6);
    }

    if (now >= nextChimeEventRef.current && chimeActivityRef.current > 0.025 && chimeOutputAmount > 0.001 && chimeFilterRef.current) {
      if (Math.random() < chimeStrikeProbability) {
        const ratios = [1, 1.5, 2.24, 3.17];
        const strike = (offset: number, ampScale: number) => {
          const strikeTime = now + offset;
          const base = clamp(420 + Math.random() * 740 + chimeWind * 120, 420, 1280);
          const decay = chimeStrikeDecay * (0.88 + Math.random() * 0.24);
          const amp = chimeStrikeAmp * ampScale;
          ratios.forEach((ratio, idx) => {
            const part = ctx.createOscillator();
            const partGain = ctx.createGain();
            part.type = "sine";
            part.frequency.setValueAtTime(base * ratio, strikeTime);
            partGain.gain.setValueAtTime(0.000001, strikeTime);
            partGain.gain.exponentialRampToValueAtTime(amp / (1 + idx * 0.8), strikeTime + 0.01);
            partGain.gain.exponentialRampToValueAtTime(0.000001, strikeTime + decay * (0.75 + idx * 0.2));
            part.connect(partGain);
            partGain.connect(chimeFilterRef.current!);
            part.start(strikeTime);
            part.stop(strikeTime + decay * (0.95 + idx * 0.25));
          });
        };

        strike(0, 1);
        if (Math.random() < chimeClusterChance) strike(0.16 + Math.random() * 0.18, 0.68);
        if (Math.random() < chimeClusterChance * 0.32) strike(0.38 + Math.random() * 0.22, 0.46);
      }
      nextChimeEventRef.current = now + clamp(2.1 + (1 - clamp(chimeActivityRef.current)) * 4.6, 2.1, 6.7) * (0.9 + Math.random() * 0.65);
    }

    if (now >= nextAirPassEventRef.current && airMix > 0.01 && airPannerRef.current && airToneFilterRef.current) {
      if (Math.random() < 0.35 + airProximity * 0.45) {
        const passTone = ctx.createOscillator();
        const passGain = ctx.createGain();
        const startFreq = 180 + airProximity * 300;
        const endFreq = 80 + airProximity * 120;
        const dur = 3 + Math.random() * 5;
        const amp = clamp(0.001 + 0.006 * airProximity, 0.001, 0.009) * clamp(airMix / 1.2, 0, 1.6);
        passTone.type = "triangle";
        passTone.frequency.setValueAtTime(startFreq, now);
        passTone.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
        passGain.gain.setValueAtTime(0.000001, now);
        passGain.gain.exponentialRampToValueAtTime(amp, now + 0.35);
        passGain.gain.exponentialRampToValueAtTime(0.000001, now + dur);
        passTone.connect(passGain);
        passGain.connect(airToneFilterRef.current);
        passTone.start(now);
        passTone.stop(now + dur + 0.1);
        const passPan = clamp((Math.random() * 2 - 1) * (0.4 + 0.5 * airProximity), -0.95, 0.95);
        airPannerRef.current.pan.setValueAtTime(-passPan, now);
        airPannerRef.current.pan.linearRampToValueAtTime(passPan, now + dur);
      }
      nextAirPassEventRef.current = now + (4 + (1 - airProximity) * 4) * (0.85 + Math.random() * 0.5);
    }

    if (trafficReliable && trafficTrim>0 && trafficDensity>0 && now >= nextTrafficEventRef.current && trafficFilterRef.current) {
      if (Math.random() < 0.3 + trafficDensity * 0.6) {
        const blip = ctx.createOscillator();
        const blipGain = ctx.createGain();
        const hz = 70 + Math.random() * 180;
        const dur = 0.12 + Math.random() * 0.3;
        const amp = clamp(0.003 + trafficDensity * 0.008 + (isChaosMode ? pressure * 0.002 : 0), 0.0025, 0.013);
        blip.type = "sawtooth";
        blip.frequency.setValueAtTime(hz, now);
        blip.frequency.exponentialRampToValueAtTime(hz * (0.9 + trafficJitter), now + dur);
        blipGain.gain.setValueAtTime(0.00001, now);
        blipGain.gain.exponentialRampToValueAtTime(amp, now + 0.01);
        blipGain.gain.exponentialRampToValueAtTime(0.00001, now + dur);
        blip.connect(blipGain);
        blipGain.connect(trafficFilterRef.current);
        blip.start(now);
        blip.stop(now + dur + 0.03);
        blip.onended=()=>{blip.disconnect();blipGain.disconnect();};
      }
      const localHour=placeHour(Date.now(),p.longitude,p.timezone);
      const midday=Math.max(0,Math.cos((localHour-13)*Math.PI/12))**2;
      const eventsPerMinute=(.15+2*midday)*(.2+.8*trafficDensity);
      nextTrafficEventRef.current=now+Math.max(4,-Math.log(Math.max(1e-9,1-Math.random()))*60/eventsPerMinute);
    }

    if (isChaosMode && chaosKickGainRef.current && chaosBassGainRef.current && chaosHatGainRef.current) {
      const pattern = p.chaosPattern;
      const laneSteps = pattern?.kick?.length ?? 16;
      chaosStepsRef.current = laneSteps;
      if (nextChaosPulseRef.current === 0) nextChaosPulseRef.current = now;
      let safety = 0;
      while (now >= nextChaosPulseRef.current && safety < 4) {
        const step = chaosStepRef.current % laneSteps;
        const stepTime = nextChaosPulseRef.current;
        const laneOn = (lane: ChaosLaneId, fallback: boolean) => pattern?.[lane]?.[step]?.on ?? fallback;
        const laneAccent = (lane: ChaosLaneId) => pattern?.[lane]?.[step]?.accent ?? false;
        const isKickStep = laneOn("kick", step % 4 === 0 || (pressure > 0.72 && step % 8 === 6));
        const isHatStep = laneOn("hat", step % 2 === 0 || (step % 4 === 3 && windNorm > 0.2));
        const isBassStep = laneOn("bass", step % 8 === 0 || step % 8 === 5);

        if (isKickStep) {
          const kick = ctx.createOscillator();
          const kickGain = ctx.createGain();
          const accent = laneAccent("kick") ? 1.3 : 1;
          kick.type = pressure > 0.6 ? "triangle" : "sine";
          const kickRatio = Math.pow(2, clamp(p.kickPitchSemitones ?? 0, -12, 12) / 12);
          kick.frequency.setValueAtTime(chaosBassRootHz * 2.1 * kickRatio, stepTime);
          kick.frequency.exponentialRampToValueAtTime(Math.max(20, chaosBassSubHz * 1.15 * kickRatio), stepTime + 0.11);
          kickGain.gain.setValueAtTime(0.0001, stepTime);
          kickGain.gain.exponentialRampToValueAtTime((0.08 + 0.08 * chaosDrive) * accent, stepTime + 0.01);
          kickGain.gain.exponentialRampToValueAtTime(0.0001, stepTime + 0.16);
          kick.connect(kickGain);
          kickGain.connect(chaosKickGainRef.current);
          kick.start(stepTime);
          kick.stop(stepTime + 0.24);
        }

        if (isBassStep) {
          const bass = ctx.createOscillator();
          const bassSub = ctx.createOscillator();
          const bassGain = ctx.createGain();
          const bassFilter = ctx.createBiquadFilter();
          const accent = laneAccent("bass") ? 1.35 : 1;
          bass.type = "sawtooth";
          bassSub.type = "sine";
          const bassSequence = p.chaosBassSequence?.length ? p.chaosBassSequence : [0];
          const bassDegree = bassSequence[chaosBassSequenceStepRef.current % bassSequence.length] ?? 0;
          const bassSemitones = scaleSteps[((bassDegree % 7) + 7) % 7] + Math.floor(bassDegree / 7) * 12;
          const bassHz = chaosBassRootHz * Math.pow(2, bassSemitones / 12);
          bass.frequency.setValueAtTime(bassHz, stepTime);
          bassSub.frequency.setValueAtTime(bassHz / 2, stepTime);
          chaosBassSequenceStepRef.current += 1;
          bassFilter.type = "lowpass";
          bassFilter.frequency.setValueAtTime(clamp(120 + (1 - y) * 140, 90, 260), stepTime);
          bassFilter.Q.setValueAtTime(0.72, stepTime);
          bassGain.gain.setValueAtTime(0.0001, stepTime);
          bassGain.gain.exponentialRampToValueAtTime((0.065 + 0.055 * chaosDrive) * accent, stepTime + 0.02);
          bassGain.gain.exponentialRampToValueAtTime(0.0001, stepTime + (0.28 + 0.15 * (1 - y)));
          bass.connect(bassFilter);
          bassSub.connect(bassFilter);
          bassFilter.connect(bassGain);
          bassGain.connect(chaosBassGainRef.current);
          bass.start(stepTime);
          bassSub.start(stepTime);
          bass.stop(stepTime + 0.52);
          bassSub.stop(stepTime + 0.52);
        }

        if (isHatStep) {
          triggerChaosHiHat(
            ctx,
            chaosHatGainRef.current,
            stepTime,
            p.hatPitchSemitones ?? 0,
            laneAccent("hat"),
          );
        }

        if (chaosDuckGainRef.current && isKickStep && p.pulseLock) {
          chaosDuckGainRef.current.gain.cancelScheduledValues(stepTime);
          const pulseDepth = clamp(0.08 + pressure * 0.08, 0.06, 0.17) * chaosMixer.kick;
          chaosDuckGainRef.current.gain.setValueAtTime(1 - pulseDepth, stepTime);
          chaosDuckGainRef.current.gain.linearRampToValueAtTime(1, stepTime + 0.18);
        }

        chaosStepRef.current = (chaosStepRef.current + 1) % laneSteps;
        const swingOffset = chaosStepRef.current % 2 === 1 ? chaosSwing : 0;
        nextChaosPulseRef.current += chaosStepSeconds + swingOffset;
        safety += 1;
      }
    } else if (!isChaosMode) {
      nextChaosPulseRef.current = 0;
    }

    const master = clamp(0.14 + 0.14 * pressure, 0.12, 0.24);
    const baseDroneMix = clamp((0.176 + 0.128 * pressure) * placeDroneLevel, 0, 0.84);
    const substructureMix = clamp(baseDroneMix * infrastructurePressure, 0.04, 0.42);
    const chimeLayerMix = clamp(0.24 * chimeOutputAmount, 0, 0.48);
    const lifeMix = clamp(0.06 + 0.24 * birdsLevel * (0.2 + 0.8 * dayness), 0, 0.55);
    const airLayerMix = clamp(airMix * 0.45, 0, 0.8);
    const trafficLayerMix = clamp(isChaosMode ? 0.16 + trafficDensityColor * 0.18 : 0.18 + trafficDensity * 0.28, 0, 0.65);
    const chaosMix = isChaosMode ? clamp(0.22 + pressure * 0.35, 0.2, 0.56) : 0;
    const chaosHatNoiseMix = isChaosMode ? clamp(0.04 + 0.07 * pressure + 0.03 * (windNorm + humidityNorm), 0.035, 0.14) : 0;
    const chaosKickMix = isChaosMode ? clamp(0.7 + pressure * 0.6, 0.7, 1.25) : 0;
    const chaosHatMix = isChaosMode ? clamp(0.55 + pressure * 0.55, 0.5, 1.2) : 0;
    const droneDuck = isChaosMode ? clamp(0.42 - pressure * 0.18, 0.2, 0.42) : 1;
    const monitorState = monitorStateRef.current;
    const naturalBus=mixBuses.current.natural;
    if (naturalBus) for (const layer of layers) {
      setVoice(ctx,naturalBus,bank.current,layer,monitorState[layer] ? p.localLevels[layer]*groups.natural : 0);
    }
    windPan.current?.pan.setTargetAtTime(airWeather.east * 0.72 + 0.13 * Math.sin(now * 0.47), now, 1.2);
    const gate = (active: boolean) => (active ? 1 : 0);

    subRef.current?.frequency.setTargetAtTime(subHz, now, 0.04);
    infraRootRef.current?.frequency.setTargetAtTime(infraRootHz, now, 0.24);
    infraOctaveRef.current?.frequency.setTargetAtTime(infraOctaveHz, now, 0.24);
    infraSubOctaveRef.current?.frequency.setTargetAtTime(infraSubOctaveHz, now, 0.3);
    rootRef.current?.frequency.setTargetAtTime(rootHz, now, 0.04);
    fifthRef.current?.frequency.setTargetAtTime(fifthHz, now, 0.04);
    octaveRef.current?.frequency.setTargetAtTime(octaveHz, now, 0.04);
    // The original three oscillators used fixed harmonic gains (.45/.18/.08).
    // Once reassigned to separate touches, that made every added pitch much
    // quieter than the first. For polyphony, give each real voice a conservative
    // equal-power share and ramp it so chord-size changes do not pump or click.
    if (!isChaosPerformance && voices.length > 1) {
      const perVoiceGain = 0.48 / Math.sqrt(Math.min(voices.length, 3));
      liveSkyGainsRef.current.forEach((gain, index) => {
        gain.gain.setTargetAtTime(index < voices.length ? perVoiceGain : 0, now, 0.055);
      });
    } else {
      [0.45, 0.18, 0.08].forEach((gainValue, index) => {
        liveSkyGainsRef.current[index]?.gain.setTargetAtTime(gainValue, now, 0.055);
      });
    }
    const heldVoices = p.heldSkyVoices ?? [];
    const heldPerVoiceGain = heldVoices.length ? 0.16 / Math.sqrt(Math.min(heldVoices.length, 3)) : 0;
    heldSkyOscillatorsRef.current.forEach((oscillator, index) => {
      const voice = heldVoices[index];
      if (voice) oscillator.frequency.setTargetAtTime(voice.frequencyHz ?? voiceHz(voice.x), now, 0.04);
      heldSkyGainsRef.current[index]?.gain.setTargetAtTime(voice ? heldPerVoiceGain : 0, now, 0.075);
    });

    const windMainCutoffMod = clamp(1 - windInfluence * 0.16 + harmonicExposure * 0.1, 0.72, 1.2);
    const sunMainBrightness = clamp(0.95 + sunInfluence * 0.15 + harmonicExposure * 0.08, 0.9, 1.35);
    baseFilterRef.current?.frequency.setTargetAtTime(
      isChaosPerformance ? chaosBrightness : baseCutoff * windMainCutoffMod * sunMainBrightness,
      now,
      0.14,
    );
    baseFilterRef.current?.Q.setTargetAtTime(clamp(baseQ + atmosphericTurbulence * 0.2 - atmosphericDiffusion * 0.12, 0.45, 1.4), now, 0.16);
    infraFilterRef.current?.frequency.setTargetAtTime(
      clamp(110 + earthExposure * 70 + clearSky * 26 - humidityNorm * 18 + trafficDensity * 18, 90, 220),
      now,
      0.24,
    );
    infraFilterRef.current?.Q.setTargetAtTime(clamp(0.7 + trafficDensity * 0.25 + windNorm * 0.18, 0.68, 1.2), now, 0.26);

    windGainRef.current?.gain.setTargetAtTime(windLevel(windNorm, airWeather.gust, now) * gate(monitorState.wind) * groups.natural, now, 0.1);
    setPrecipitation(ctx, p.conditions);
    rainGainRef.current?.gain.setTargetAtTime(rainLayerLevel * gate(monitorState.rain) * groups.natural, now, 0.1);

    airNoiseFilterRef.current?.frequency.setTargetAtTime(airNoiseBand, now, 0.14);
    airNoiseFilterRef.current?.Q.setTargetAtTime(clamp(3.4 + 3.2 * airDensity, 3.4, 7.2), now, 0.14);
    airNoiseGainRef.current?.gain.setTargetAtTime(airNoiseLevel, now, 0.12);
    airToneFilterRef.current?.frequency.setTargetAtTime(clamp(460 + 620 * airProximity, 420, 1250), now, 0.12);
    airToneFilterRef.current?.Q.setTargetAtTime(clamp(6 + 6 * airTension, 6, 12), now, 0.12);
    airToneGainRef.current?.gain.setTargetAtTime(airToneLevel, now, 0.12);
    airToneRef.current?.frequency.setTargetAtTime(airToneHz, now, 0.12);

    const panTarget = clamp(Math.sin(now * (0.03 + 0.09 * airMotion)) * (0.2 + 0.6 * airDensity), -0.9, 0.9);
    airPanDriftRef.current += (panTarget - airPanDriftRef.current) * 0.04;
    airPannerRef.current?.pan.setTargetAtTime(airPanDriftRef.current, now, 0.2);

    daylifeFilterRef.current?.frequency.setTargetAtTime(clamp(2200 + daylifeActivityRef.current * 2200 + harmonicExposure * 900, 2200, 6000), now, 0.2);
    daylifeFilterRef.current?.Q.setTargetAtTime(2.2, now, 0.18);
    daylifeGainRef.current?.gain.setTargetAtTime(clamp(0.14 + 0.35 * daylifeActivityRef.current, 0.1, 0.55), now, 0.2);

    chimeFilterRef.current?.frequency.setTargetAtTime(clamp(680 + chimeWind * 900 + chimePresence * 170 - precipNorm * 180, 620, 1850), now, 0.22);
    chimeFilterRef.current?.Q.setTargetAtTime(clamp(4.6 + chimeWind * 0.7 + chimeMoonSpace * 1.2 - precipNorm * 0.9, 3.8, 6.8), now, 0.24);
    chimeGainRef.current?.gain.setTargetAtTime(clamp(0.08 + 0.46 * chimeActivityRef.current, 0.04, 0.66), now, 0.22);

    trafficFilterRef.current?.frequency.setTargetAtTime(clamp(70 + 80 * proximity, 60, 170), now, 0.2);
    trafficFilterRef.current?.Q.setTargetAtTime(clamp(0.6 + 0.8 * proximity, 0.6, 1.5), now, 0.2);
    mainSignalPostFilterRef.current?.frequency.setTargetAtTime(
      clamp(900 + 1700 * harmonicExposure + 700 * sunInfluence - 650 * atmosphericDiffusion - 560 * airWeather.fog - 320 * Math.min(1,airWeather.depth/0.15) - 170 * airWeather.dew - 250 * airWeather.change, 520, 4700),
      now,
      0.2,
    );
    mainSignalPostFilterRef.current?.Q.setTargetAtTime(
      clamp(0.68 + 0.22 * atmosphericTurbulence + 0.2 * moonExposure - 0.15 * atmosphericDiffusion + (airWeather.tension - 0.5) * 0.7, 0.6, 1.55),
      now,
      0.2,
    );
    mainSignalShimmerDelayRef.current?.delayTime.setTargetAtTime(clamp(0.14 + moonExposure * 0.055 + airInfluence * 0.02, 0.14, 0.3), now, 0.24);
    mainSignalShimmerGainRef.current?.gain.setTargetAtTime(clamp(0.008 + starExposure * 0.035 + moonExposure * 0.03 + highCloud * 0.009, 0.008, 0.095), now, 0.26);
    mainSignalReverbGainRef.current?.gain.setTargetAtTime(clamp(0.012 + rainInfluence * 0.06 + humidityNorm * 0.055 + fieldDensity * 0.015, 0.01, 0.19), now, 0.26);
    mainSignalCompressorRef.current?.threshold.setTargetAtTime(clamp(-26 + trafficInfluence * 8, -26, -15), now, 0.15);
    mainSignalCompressorRef.current?.ratio.setTargetAtTime(clamp(1.8 + trafficInfluence * 1.6, 1.8, 3.4), now, 0.15);
    mainSignalGateRef.current?.gain.setTargetAtTime(
      clamp(0.965 + Math.sin(now * (0.24 + atmosphericTurbulence * 0.9)) * (0.004 + fieldDensity * 0.012 + trafficInfluence * 0.01), 0.9, 1.05),
      now,
      0.18,
    );
    mainSignalStereoRef.current?.pan.setTargetAtTime(
      clamp(Math.sin(now * (0.035 + atmosphericTurbulence * 0.08 + airInfluence * 0.05)) * (0.04 + clearSky * 0.07 + windNorm * 0.1), -0.45, 0.45),
      now,
      0.3,
    );

    masterGainRef.current?.gain.setTargetAtTime(master, now, 0.12);
    baseDroneGainRef.current?.gain.setTargetAtTime(baseDroneMix * droneDuck * gate(monitorState.baseDrone) * chaosMixer.tone * groups.music, now, 0.22);
    mainSignalGainRef.current?.gain.setTargetAtTime(
      clamp(1 + substructureMix * 0.35, 1, 1.15) * gate(monitorState.baseDrone),
      now,
      0.24,
    );

    celestialGainRef.current?.gain.setTargetAtTime(chimeLayerMix * gate(monitorState.chimes) * groups.music, now, 0.2);
    lifeGainRef.current?.gain.setTargetAtTime(lifeMix * gate(monitorState.birds) * groups.natural, now, 0.2);
    airGainRef.current?.gain.setTargetAtTime(airLayerMix * gate(monitorState.air) * groups.artificial, now, 0.16);
    railGainRef.current?.gain.setTargetAtTime(clamp(p.railLevel??0)*clamp(p.railTrim??1,0,2)*(.065+.035*Math.sin(now*1.8)**2)*groups.artificial,now,.15);
    trafficGainRef.current?.gain.setTargetAtTime((trafficReliable ? trafficLayerMix * trafficRumbleGain * trafficTrim : 0) * gate(monitorState.traffic) * groups.artificial, now, 0.2);
    // Chaos percussion is an instrument output, not part of the traffic monitor.
    chaosGainRef.current?.gain.setTargetAtTime(chaosMix, now, 0.08);
    // Continuous noise previously passed through the hat gain. Retain that
    // factor (at unity trim) without tying it to the new hi-hat fader.
    chaosNoiseGainRef.current?.gain.setTargetAtTime(chaosHatNoiseMix * chaosHatMix * chaosMixer.texture * groups.music, now, 0.06);
    chaosKickGainRef.current?.gain.setTargetAtTime(chaosKickMix * chaosMixer.kick * groups.music, now, 0.04);
    chaosBassGainRef.current?.gain.setTargetAtTime(chaosKickMix * chaosMixer.bass * groups.music, now, 0.04);
    chaosHatGainRef.current?.gain.setTargetAtTime(chaosHatMix * chaosMixer.hat * groups.music, now, 0.04);
    for (const filter of [chaosKickFilterRef.current, chaosBassFilterRef.current]) {
      filter?.frequency.setTargetAtTime(clamp(120 + (1 - y) * 420 + pressure * 220, 90, 700), now, 0.06);
      filter?.Q.setTargetAtTime(clamp(0.8 + pressure * 1.5, 0.8, 2.4), now, 0.06);
    }
    chaosHatFilterRef.current?.frequency.setTargetAtTime(clamp(1300 + (1 - y) * 2600 + windNorm * 380, 1100, 4800), now, 0.08);
    if (!p.pulseLock) chaosDuckGainRef.current?.gain.setTargetAtTime(1, now, 0.2);

    lfoRef.current?.frequency.setTargetAtTime(clamp(0.04 + 0.18 * atmosphericTurbulence + 0.08 * sunNorm, 0.04, 0.42), now, 0.2);
    lfoGainRef.current?.gain.setTargetAtTime(clamp(0.0025 + 0.006 * atmosphericTurbulence + 0.004 * moonExposure + starExposure * 0.002, 0.002, 0.02), now, 0.24);
    airMotionLfoRef.current?.frequency.setTargetAtTime(airMotionLfoRate, now, 0.2);
    airMotionGainRef.current?.gain.setTargetAtTime(airMotionLfoDepth, now, 0.2);
  }

  function stop() {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const now = ctx.currentTime;
    if (masterGainRef.current) {
      masterGainRef.current.gain.setTargetAtTime(0.0001, now, 0.05);
    }

    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
    }

    stopTimeoutRef.current = window.setTimeout(async () => {
      try {
        await ctx.suspend();
        setIsRunning(false);
      } catch {
        // ignore
      }
    }, 120);
  }

  useEffect(() => {
    return () => {
      if (stopTimeoutRef.current !== null) {
        window.clearTimeout(stopTimeoutRef.current);
      }

      const ctx = ctxRef.current;
      if (!ctx) return;
      try {
        ctx.close();
      } catch {
        // ignore
      }
      ctxRef.current = null;
      resetGraph();
      setIsRunning(false);
    };
  }, []);

  function setAudioMonitorState(next: AudioMonitorState) {
    monitorStateRef.current = next;
  }

  const readActivity=useCallback(()=>{
    const result:Record<string,number>={};
    if(ctxRef.current?.state!=="running")return result;
    for(const [id,meter] of meters.current)result[id]=meter.read();
    for(const [id,voice] of bank.current)result[id]=voice.meter.read();
    return result;
  },[]);
  const getRecordingSource=useCallback(()=>{
    const context=ctxRef.current,source=masterGainRef.current;
    return context?.state==="running"&&source?{context,source}:null;
  },[]);
  return { start, update, stop, isRunning, setAudioMonitorState, readActivity, getRecordingSource };
}

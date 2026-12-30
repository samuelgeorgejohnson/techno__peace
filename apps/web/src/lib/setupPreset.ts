import type {ChaosMixerState,ChaosPattern} from "@technopeace/codex-data/types/SignalPayload";
import type {GroupMixerState} from "./groupMixer";
const chaosKeys=["kick","bass","hat","texture","rhythm","tone"] as const;
const groups=["natural","artificial","music"] as const;
const lanes=["kick","bass","hat"] as const;
const blendKeys=["geology","wildlife","lightning","thunder","waterways","waves","tides","wind","rain","humidity","sun","moon","placeDrone","birds","chimes","train","traffic","air","harbor"] as const;
export const PRESET_KEY="technopeace.setup.v1";
export type SetupPreset={schema:1;mixLevels:Record<string,number>;chaosMixer:ChaosMixerState;groupMixer:GroupMixerState;
  tempo:number;octave:-2|-1|0|1|2;pattern:ChaosPattern;bassSequence:number[];kickPitch:number;hatPitch:number;pulseLock:boolean};
const isRecord=(x:unknown):x is Record<string,unknown>=>typeof x==="object"&&x!==null&&!Array.isArray(x);
const range=(x:unknown,lo:number,hi:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=lo&&x<=hi;
export function parseSetupPreset(raw:string):SetupPreset|null {
  try{
    const p:unknown=JSON.parse(raw);
    if(!isRecord(p)||p.schema!==1||!isRecord(p.mixLevels)||!isRecord(p.chaosMixer)||!isRecord(p.groupMixer)||
      !isRecord(p.pattern)||!range(p.tempo,60,160)||!range(p.octave,-2,2)||!Number.isInteger(p.octave)||!Array.isArray(p.bassSequence)||p.bassSequence.length>14||
      !p.bassSequence.every(x=>range(x,0,13)&&Number.isInteger(x))||!range(p.kickPitch,-12,12)||!range(p.hatPitch,-12,12)||typeof p.pulseLock!=="boolean")return null;
    const {mixLevels,chaosMixer,groupMixer,pattern}=p;
    if(!blendKeys.every(k=>range(mixLevels[k],0,200))||!chaosKeys.every(k=>range(chaosMixer[k],0,1)))return null;
    const levels=groupMixer.levels,muted=groupMixer.muted,solo=groupMixer.solo;
    if(!isRecord(levels)||!isRecord(muted)||!groups.every(k=>range(levels[k],0,1)&&typeof muted[k]==="boolean")||
      !(solo===null||groups.some(k=>k===solo)))return null;
    if(!lanes.every(k=>Array.isArray(pattern[k])&&pattern[k].length===16&&pattern[k].every((v:unknown)=>isRecord(v)&&typeof v.on==="boolean"&&(v.accent===undefined||typeof v.accent==="boolean"))))return null;
    // Copy only known keys. Never store coordinates, audio, session or credentials.
    return {schema:1,mixLevels:Object.fromEntries(blendKeys.map(k=>[k,mixLevels[k]])),
      chaosMixer:Object.fromEntries(chaosKeys.map(k=>[k,chaosMixer[k]])),groupMixer:{levels:Object.fromEntries(groups.map(k=>[k,levels[k]])),muted:Object.fromEntries(groups.map(k=>[k,muted[k]])),solo},
      tempo:p.tempo,octave:p.octave,pattern:Object.fromEntries(lanes.map(k=>[k,(pattern[k] as Array<{on:boolean;accent?:boolean}>).map(v=>({on:v.on,accent:Boolean(v.accent)}))])),
      bassSequence:p.bassSequence,kickPitch:p.kickPitch,hatPitch:p.hatPitch,pulseLock:p.pulseLock} as SetupPreset;
  }catch{return null;}
}

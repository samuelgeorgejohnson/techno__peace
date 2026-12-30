// Dormant, pure Chaos Mode research. Deliberately disconnected from production
// playback, tempo, gesture handling, note selection and UI.
export const CHAOS_ENVIRONMENT_DEFAULT_ENABLED = false;
export type EnvironmentInput = {
  wind: number | null; precipitation: number | null; pressureTrend: number | null;
  cloud: number | null; // inputs normalized to 0..1 except signed pressure trend
};
const unit=(x:number)=>Math.max(0,Math.min(1,x));
export function candidateInterval(a:number,b:number,allowed:readonly number[]) {
  if(![a,b].every(Number.isFinite)||!allowed.length||allowed.some(p=>!Number.isFinite(p)||p<0||p>=12))return null;
  const pitch=((12*Math.log2((.15+unit(a))/(.15+unit(b))))%12+12)%12;
  const distance=(p:number)=>Math.min(Math.abs(pitch-p),12-Math.abs(pitch-p));
  return [...allowed].sort((x,y)=>distance(x)-distance(y)||x-y)[0];
}
export function chaosEnvironmentPlan(input:EnvironmentInput,mode:"sky"|"chaos",enabled=CHAOS_ENVIRONMENT_DEFAULT_ENABLED) {
  if(!enabled||mode!=="chaos")return null;
  const {wind,precipitation,pressureTrend,cloud}=input;
  if(wind===null||precipitation===null||pressureTrend===null||cloud===null||
    ![wind,precipitation,pressureTrend,cloud].every(Number.isFinite))return null;
  const severity=unit(unit(wind)*.36+unit(precipitation)*.4+unit(-pressureTrend)*.24);
  return {interval:candidateInterval(wind,precipitation,[0,2,3,5,7,8,10]),
    density:unit(.08+.8*severity),roughness:unit(.1+.7*severity),
    brightness:unit((1-unit(cloud))*.65+.2*severity),severity};
}

/** Developer-only, deterministic event proposal. No scheduler, UI, AudioContext
 * or production imports. The performer/held notes must take precedence in any
 * future integration. Durations are in sequencer steps, not wall-clock time. */
export function chaosEnvironmentEvents(input:EnvironmentInput,mode:"sky"|"chaos",seed:number,enabled=CHAOS_ENVIRONMENT_DEFAULT_ENABLED) {
  const plan=chaosEnvironmentPlan(input,mode,enabled);
  if(!plan||!Number.isSafeInteger(seed))return null;
  let state=seed>>>0;
  const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const events:Array<{step:number;lane:"kick"|"bass"|"hat";velocity:number;durationSteps:number;interval?:number}>=[];
  for(let step=0;step<16;step++){
    if(step%4===0&&rand()<.55+.4*plan.density)events.push({step,lane:"kick",velocity:.35+.35*rand(),durationSteps:1});
    if(step%4===0&&rand()<.3+.4*plan.density)events.push({step,lane:"bass",velocity:.22+.28*rand(),durationSteps:2,interval:plan.interval??0});
    if(step%2===0&&rand()<.15+.8*plan.density)events.push({step,lane:"hat",velocity:.16+.38*rand(),durationSteps:1});
  }
  return {version:"chaos-env-v1" as const,seed,plan,events};
}

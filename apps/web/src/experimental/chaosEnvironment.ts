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

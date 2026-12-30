export const MIX_GROUPS = ["natural","artificial","music"] as const;
export type MixGroup = typeof MIX_GROUPS[number];
export type GroupMixerState = {
  levels: Record<MixGroup,number>;
  muted: Record<MixGroup,boolean>;
  solo: MixGroup | null;
};
export function defaultGroupMixer(): GroupMixerState {
  return {levels:{natural:1,artificial:1,music:1},muted:{natural:false,artificial:false,music:false},solo:null};
}
export function groupMixerGains(state?: GroupMixerState): Record<MixGroup,number> {
  const s=state??defaultGroupMixer();
  return Object.fromEntries(MIX_GROUPS.map(k=>{
    const v=s.levels[k];
    return [k,s.muted[k]||(s.solo!==null&&s.solo!==k)?0:Number.isFinite(v)?Math.max(0,Math.min(1,v)):1];
  })) as Record<MixGroup,number>;
}

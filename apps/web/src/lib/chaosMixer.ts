import type { ChaosMixerState } from "@technopeace/codex-data/types/SignalPayload";

export const DEFAULT_CHAOS_MIX: ChaosMixerState = {
  kick: 1, bass: 1, hat: 1, texture: 1, rhythm: 1, tone: 1,
};

const trim = (value: number | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;

/** A rhythm fader affects all rhythm channels, including those held over in Sky.
 * The separate tone fader is applied exclusively in Chaos performance mode. */
export function chaosMixerGains(
  state: Partial<ChaosMixerState> | undefined,
  mode: "sky" | "chaos" | undefined,
  holdRhythm: boolean,
): ChaosMixerState {
  const rhythm = mode === "chaos" || holdRhythm ? trim(state?.rhythm) : 0;
  return {
    kick: rhythm * trim(state?.kick),
    bass: rhythm * trim(state?.bass),
    hat: rhythm * trim(state?.hat),
    texture: rhythm * trim(state?.texture),
    rhythm,
    tone: mode === "chaos" ? trim(state?.tone) : 1,
  };
}

import { createActivityMeter } from "./mixerActivity.ts";

/** The source gains are independent faders; filters on kick and bass maintain
 * the existing sound while allowing separate metering. No Sky bus is routed here. */
export function wireChaosRhythmBuses(ctx: AudioContext, nodes: {
  kick: GainNode; bass: GainNode; hat: GainNode; texture: GainNode;
  kickFilter: BiquadFilterNode; bassFilter: BiquadFilterNode;
  rhythm: GainNode; duck: GainNode; master: GainNode;
}) {
  nodes.kick.connect(nodes.kickFilter);
  nodes.bass.connect(nodes.bassFilter);
  const meters = new Map([
    ["chaosKick", createActivityMeter(ctx,nodes.kickFilter,nodes.rhythm)],
    ["chaosBass", createActivityMeter(ctx,nodes.bassFilter,nodes.rhythm)],
    ["chaosHat", createActivityMeter(ctx,nodes.hat,nodes.rhythm)],
    ["chaosTexture", createActivityMeter(ctx,nodes.texture,nodes.rhythm)],
  ]);
  nodes.rhythm.connect(nodes.duck);
  meters.set("chaosRhythm",createActivityMeter(ctx,nodes.duck,nodes.master));
  return meters;
}

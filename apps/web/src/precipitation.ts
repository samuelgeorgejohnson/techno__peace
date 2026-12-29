// All amounts below refer to the current reporting interval, except surface history.
export type WeatherInput = {
  status: string; rainMm: number; showersMm: number; precipitationMm: number;
  snowfallCm?: number; weatherCode?: number; surfaceMm?: number;
  temperatureC: number; humidityPct: number; windMps: number;
};
const unit = (x: number) => Math.min(1, Math.max(0, x));
const positive = (x?: number) => Number.isFinite(x) ? Math.max(0, x ?? 0) : 0;

// Hourly totals end at the given time. Exclude forecasts and decay earlier water.
export function surfaceHistory(hourly: { time?: string[]; rain?: number[]; showers?: number[] } | undefined, now: string) {
  const stamp = Date.parse(now + "Z");
  return hourly?.time?.reduce((sum, time, i) => {
    const age = (stamp - Date.parse(time + "Z")) / 3600000;
    if (!(age >= 0 && age < 24)) return sum;
    return sum + (positive(hourly.rain?.[i]) + positive(hourly.showers?.[i])) * Math.exp(-age / 6);
  }, 0) ?? 0;
}

export function precipitation(w: WeatherInput) {
  const live = w.status === "live";
  const code = w.weatherCode ?? -1;
  const freezing = [56, 57, 66, 67].includes(code);
  const snowy = [71, 73, 75, 77, 85, 86].includes(code);
  const snow = live ? positive(w.snowfallCm) / 0.7 : 0;
  const rain = live ? positive(w.rainMm) : 0;
  const showers = live ? positive(w.showersMm) : 0;
  const reported = live ? positive(w.precipitationMm) : 0;
  // Prefer the aggregate. Components describe its composition, not extra water.
  let mm = reported || rain + showers + snow;
  const wetCode = freezing || snowy || [51,53,55,61,63,65,80,81,82].includes(code);
  const trace = live && !mm && wetCode;
  if (trace) mm = 0.05; // sonification floor for rounded-to-zero readings
  const parts = rain + showers + snow;
  const snowShare = parts ? snow / parts : snowy ? 1 : 0;
  const burstShare = rain + showers ? showers / (rain + showers) : [80,81,82].includes(code) ? 1 : 0;
  const mixed = snowShare > 0 && snowShare < 1;
  const pellets = mixed && !freezing && Math.abs(w.temperatureC) <= 2;
  const kind = !live ? "Unavailable" : !mm ? "Dry" : pellets ? "Sleet (estimated)" : mixed ? "Rain + snow"
    : snowShare === 1 ? "Snow" : freezing ? "Freezing rain" : burstShare > 0.5 ? "Showers" : "Rain";
  return { kind, mm, trace, snowShare, burstShare, intensity: unit(mm / 5),
    wet: unit(positive(w.surfaceMm) / 5), humidity: unit(w.humidityPct / 100),
    wind: unit(w.windMps / 20), warmth: unit((w.temperatureC + 10) / 45) };
}
export type Conditions = ReturnType<typeof precipitation>;

// Render isolated impacts at the audio clock rate, independent of UI refresh.
// Buffer wraps tails across the loop boundary. No continuous noise source.
export function renderWeather(left: Float32Array, right: Float32Array, rate: number, p: Conditions) {
  if (!p.intensity) return;
  const seconds = left.length / rate;
  const count = Math.round(seconds * (2 + 23 * Math.sqrt(p.intensity)));
  const clusters = Array.from({length: Math.ceil(seconds / 3)}, () => Math.random() * seconds);
  for (let n = 0; n < count; n++) {
    const flake = Math.random() < p.snowShare;
    const ice = p.kind === "Sleet (estimated)" && Math.random() < 0.65;
    const burst = !flake && Math.random() < p.burstShare * 0.85;
    const time = burst ? clusters[n % clusters.length] + Math.random() * 0.65 : Math.random() * seconds;
    const pan = 0.5 + 0.21 * (Math.random() * 2 - 1) + 0.26 * p.wind * Math.sin(time * 1.7);
    const l = Math.sqrt(1 - pan), r = Math.sqrt(pan);
    const size = Math.random();
    const hz = (ice ? 2800 + 1400 * size : flake ? 350 + 450 * size :
      (750 + 2300 * (1 - size) ** 2) * (1 - 0.28 * p.wet)) * (1.12 - 0.24 * p.warmth);
    const decay = (ice ? 0.004 : flake ? 0.024 : 0.005 + size * 0.009 + p.wet * 0.004)
      * (1.15 - 0.35 * p.humidity);
    const strength = (0.36 + Math.random() * 0.46) * (ice ? 0.8 : flake ? 0.38 : 1);
    const start = Math.floor(time * rate);
    let soft = 0;
    for (let i = 0; i < rate * decay * 7; i++) {
      const t = i / rate;
      const noise = Math.random() * 2 - 1;
      soft += 0.16 * (noise - soft);
      const phase = 2 * Math.PI * hz * (t + 0.001 * (1 - Math.exp(-t / 0.003)));
      const attack = Math.min(1, t / (ice ? 0.0003 : flake ? 0.009 : 0.0007));
      const tap = ice ? 0.76 * Math.sin(phase) + 0.25 * noise
        : flake ? 1.8 * soft + 0.12 * Math.sin(phase)
        : 0.67 * Math.sin(phase) + (0.2 + p.wet * 0.18) * Math.sin(phase * 1.83)
          + (0.45 + 0.18 * p.wind) * noise * Math.exp(-t / 0.002);
      const value = strength * attack * tap * Math.exp(-t / decay);
      const index = (start + i) % left.length;
      left[index] += value * l;
      right[index] += value * r;
    }
  }
}

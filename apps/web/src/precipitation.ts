export type Surface = "Unknown" | "Water" | "Snow" | "Pavement" | "Grass";
type Reading = {
  at: number; place: string; pressure?: number; temp?: number; mm?: number;
};
export type Trends = { pressure: number; temp: number; water: number };
const steady = { pressure: 0, temp: 0, water: 0 };

// Only compare observations of the same place and sampling interval.
// Repeated polls of a single provider timestamp are not new weather.
export function rates(now: Reading, last?: Reading, previous = steady): Trends {
  if (!last || now.place !== last.place) return steady;
  const hours = (now.at - last.at) / 3600000;
  if (hours === 0) return previous;
  if (hours < 0 || hours > 2) return steady;
  const rate = (a?: number, b?: number) =>
    Number.isFinite(a) && Number.isFinite(b) ? (Number(a) - Number(b)) / hours : 0;
  return { pressure: rate(now.pressure, last.pressure), temp: rate(now.temp, last.temp),
    water: rate(now.mm, last.mm) };
}

// A prior hourly reading seeds temperature and pressure on first load.
// Never compare hourly precipitation totals with current interval totals.
export function earlierHour(hourly: { time?: string[]; pressure_msl?: number[]; temperature_2m?: number[] } | undefined, now: Reading, offset: number) {
  let prior: Reading | undefined;
  hourly?.time?.forEach((time,i) => {
    const at = Date.parse(time + "Z") - offset * 1000;
    if (now.at - at >= 3600000 && now.at - at < 7200000) {
      prior = { at, place: now.place, pressure: hourly?.pressure_msl?.[i], temp: hourly?.temperature_2m?.[i] };
    }
  });
  return prior;
}
export type History = { reading: Reading; trend: Trends };
export function observe(reading: Reading, history?: History, prior?: Reading): History {
  const same = history?.reading.place === reading.place;
  const trend = rates(reading, same ? history?.reading : prior, history?.trend);
  return {reading, trend};
}

// All amounts below refer to the current reporting interval, except surface history.
export type WeatherInput = {
  trend?: Trends; pressureHpa?: number; direction?: number; gustMps?: number;
  dewC?: number; depthM?: number; visibilityM?: number;
  low?: number; mid?: number; high?: number;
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

export function precipitation(w: WeatherInput, ground: Surface = "Unknown") {
  const live = w.status === "live";
  const code = live ? w.weatherCode ?? -1 : -1;
  const hail = code === 96 || code === 99;
  const storm = hail || code === 95 || code === 97;
  const trend = live ? w.trend ?? steady : steady;
  const change = Math.max(-1, Math.min(1, -trend.pressure / 4 - trend.temp / 10 + trend.water / 8));
  const depth = live ? positive(w.depthM) : 0;
  const surface = depth > 0.003 && ground !== "Water" ? "Snow" : ground;
  const fog = !live ? 0 : Math.max(code === 45 || code === 48 ? 0.85 : 0,
    unit(1 - (w.visibilityM ?? 5000) / 5000));
  const dew = live && Number.isFinite(w.dewC) ? unit(1 - (w.temperatureC - Number(w.dewC)) / 5) : 0;
  const gust = live ? unit((positive(w.gustMps) - w.windMps) / 15) : 0;
  const east = live ? -Math.sin((w.direction ?? 0) * Math.PI / 180) : 0;
  const tension = live ? unit(0.5 + (1013 - (w.pressureHpa ?? 1013)) / 70 + change * 0.35) : 0.5;
  const freezing = [56, 57, 66, 67].includes(code);
  const snowy = [71, 73, 75, 77, 85, 86].includes(code);
  const snow = live ? positive(w.snowfallCm) / 0.7 : 0;
  const rain = live ? positive(w.rainMm) : 0;
  const showers = live ? positive(w.showersMm) : 0;
  const reported = live ? positive(w.precipitationMm) : 0;
  // Prefer the aggregate. Components describe its composition, not extra water.
  // A dry observation overrides residual totals from the reporting interval.
  const dryCode = [0, 1, 2, 3, 45, 48].includes(code);
  const mm = dryCode ? 0 : reported || rain + showers + snow;
  const wetCode = hail || freezing || snowy || [51,53,55,61,63,65,80,81,82].includes(code);
  const trace = live && !mm && wetCode;
  // Keep code-only traces in diagnostics without generating drops.
  const parts = rain + showers + snow;
  const snowShare = parts ? snow / parts : snowy ? 1 : 0;
  const burstShare = rain + showers ? showers / (rain + showers) : [80,81,82].includes(code) ? 1 : 0;
  const mixed = snowShare > 0 && snowShare < 1;
  const pellets = mixed && !freezing && Math.abs(w.temperatureC) <= 2;
  const kind = !live ? "Unavailable" : hail ? "Hail" : !mm ? (storm ? "Thunderstorm" : "Dry") : pellets ? "Sleet (estimated)" : mixed ? "Rain + snow"
    : snowShare === 1 ? "Snow" : freezing ? "Freezing rain" : burstShare > 0.5 ? "Showers" : "Rain";
  return { kind, mm, trace, storm, hail, surface, depth, fog, dew, east, gust, tension, change, trend,
    low: live ? w.low : undefined, mid: live ? w.mid : undefined, high: live ? w.high : undefined, snowShare, burstShare, intensity: unit(mm / 5),
    wet: surface === "Water" ? 1 : unit(positive(w.surfaceMm) / 5), humidity: unit(w.humidityPct / 100),
    wind: unit(w.windMps / 20), warmth: unit((w.temperatureC + 10) / 45) };
}
export type Conditions = ReturnType<typeof precipitation>;


// Density represents precipitation. Gain is a separate artistic response, not LUFS.
export function weatherGain(p: Conditions, fader: number) {
  const level = p.intensity;
  return 0.36 * Math.pow(level, 0.32) * Math.min(2, Math.max(0, fader));
}

export function renderWeather(left: Float32Array, right: Float32Array, rate: number, p: Conditions) {
  if (!p.intensity) return;
  const seconds = left.length / rate;
  const count = Math.round(seconds * (2 + 23 * Math.sqrt(p.intensity)));
  const clusters = Array.from({length: Math.ceil(seconds / 3)}, () => Math.random() * seconds);
  const sleet = p.kind === "Sleet (estimated)";
  const snowCover = unit(p.depth / 0.15);
  const damp = 1 - 0.28 * snowCover - 0.12 * p.fog;
  const sparkle = {Unknown:0.06, Water:0.09, Snow:0.12, Grass:0.17, Pavement:0.26}[p.surface];
  for (let n = 0; n < count; n++) {
    const snow = !p.hail && !sleet && Math.random() < p.snowShare;
    const burst = !snow && Math.random() < p.burstShare * 0.85;
    const time = burst ? clusters[n % clusters.length] + Math.random() * 0.65 : Math.random() * seconds;
    const gust = (0.5 + 0.5 * Math.sin(time * 1.8)) ** 4 * p.gust;
    const pan = 0.5 + 0.17 * (Math.random() * 2 - 1) + 0.27 * p.east * unit(p.wind + gust);
    const l = Math.sqrt(1 - pan), r = Math.sqrt(pan);
    const size = Math.random();
    const pitch = p.hail ? 2100 + 1700 * size : snow ? 190 + 290 * size :
      sleet ? 410 + 530 * size : (750 + 2300 * (1 - size) ** 2) * (1 - 0.28 * p.wet);
    const hz = pitch * (1.12 - 0.24 * p.warmth);
    const decay = (p.hail ? 0.004 : snow ? 0.027 : sleet ? 0.014 :
      0.005 + size * 0.009 + p.wet * 0.004) * (1.15 - 0.35 * p.humidity + 0.14 * p.dew);
    const strength = (0.36 + Math.random() * 0.46) * (snow ? 0.68 : 1) * damp;
    const start = Math.floor(time * rate);
    let soft = 0, low = 0;
    for (let i = 0; i < rate * decay * 7; i++) {
      const t = i / rate;
      const noise = Math.random() * 2 - 1;
      soft += 0.13 * (noise - soft);
      low += 0.13 * (soft - low);
      const phase = 2 * Math.PI * hz * (t + 0.001 * (1 - Math.exp(-t / 0.003)));
      const attack = Math.min(1, t / (p.hail ? 0.0003 : snow ? 0.004 : 0.0007));
      const tap = p.hail ? 0.76 * Math.sin(phase) + 0.25 * noise
        : snow ? 1.95 * low + 0.19 * Math.sin(phase) + sparkle * Math.sin(phase * 6) * Math.exp(-t / 0.006)
        : sleet ? 0.56 * Math.sin(phase) + 0.26 * Math.sin(phase * 1.58) +
          0.42 * soft + 0.16 * noise * Math.exp(-t / 0.0014)
        : 0.67 * Math.sin(phase) + (0.2 + p.wet * 0.18) * Math.sin(phase * 1.83)
          + (0.45 + 0.18 * gust) * noise * Math.exp(-t / 0.002);
      const value = strength * attack * tap * Math.exp(-t / decay);
      const index = (start + i) % left.length;
      left[index] += value * l;
      right[index] += value * r;
    }
  }
  // Limit the second gain boost from overlapping drops. Never amplify sparse peaks.
  let energy = 0, peak = 0;
  for (let i = 0; i < left.length; i++) {
    energy += left[i] ** 2 + right[i] ** 2;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const scale = Math.min(1, 0.84 / (peak || 1), 0.037 / (Math.sqrt(energy / (2 * left.length)) || 1));
  for (let i = 0; i < left.length; i++) { left[i] *= scale; right[i] *= scale; }
}

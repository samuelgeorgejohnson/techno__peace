import test from "node:test";
import assert from "node:assert/strict";
import { precipitation, renderWeather, surfaceHistory } from "../src/precipitation.ts";

const base = { status: "live", rainMm: 0, showersMm: 0, precipitationMm: 0,
  temperatureC: 1, humidityPct: 78, windMps: 3 };

test("weather history excludes future forecasts and never starts rain", () => {
  const surfaceMm = surfaceHistory({time:["2026-12-29T10:00","2026-12-29T11:00"],rain:[2,25],showers:[1,3]}, "2026-12-29T10:00");
  assert.equal(surfaceMm, 3);
  assert.equal(precipitation({...base, surfaceMm}).intensity, 0);
  assert.equal(precipitation({...base, precipitationMm:1,rainMm:0.7,showersMm:0.3}).mm,1);
  assert.equal(precipitation({...base, snowfallCm:0.7}).mm,1);
});

for (const [kind, input] of [
  ["Dry", {}], ["Rain",{rainMm:0.1}], ["Showers",{showersMm:5}],
  ["Snow",{snowfallCm:1.4}], ["Snow",{weatherCode:73}],
  ["Sleet (estimated)",{rainMm:0.5,snowfallCm:0.35}],
  ["Freezing rain",{rainMm:1,weatherCode:67}],
  ["Rain + snow",{rainMm:0.5,snowfallCm:0.35,temperatureC:3}],
  ["Unavailable",{status:"error",rainMm:5,weatherCode:73}]
]) test(kind + JSON.stringify(input), () => {
  const p = precipitation({...base,...input});
  assert.equal(p.kind,kind);
  const l = new Float32Array(19*24000), r = new Float32Array(l.length);
  renderWeather(l,r,24000,p);
  assert.ok(l.every(Number.isFinite) && r.every(Number.isFinite));
  assert.equal(l.some(x=>x!==0),p.intensity>0);
  assert.equal(r.some(x=>x!==0),p.intensity>0);
});

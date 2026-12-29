import { Body, Equator, Horizon, Illumination, MoonPhase, Observer } from "astronomy-engine";

export type SkyBody = { altitudeDeg: number; azimuthDeg: number; illumination: number };
export type CelestialFrame = { sun: SkyBody; moon: SkyBody; phase: number; timeMs: number };

export function celestialFrame(lat: number, lon: number, timeMs: number): CelestialFrame {
  if (![lat, lon, timeMs].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lon)>180) {
    throw new Error("Invalid celestial observer");
  }
  const date = new Date(timeMs), observer = new Observer(lat, lon, 0);
  const position = (body: Body, illumination: number): SkyBody => {
    const equator = Equator(body, date, observer, true, true);
    const horizon = Horizon(date, observer, equator.ra, equator.dec, "normal");
    return {altitudeDeg:horizon.altitude, azimuthDeg:horizon.azimuth, illumination};
  };
  return {sun:position(Body.Sun,1), moon:position(Body.Moon,Illumination(Body.Moon,date).phase_fraction),
    phase:MoonPhase(date)/360, timeMs};
}

// An all-sky panorama: true north at the left edge, east/south/west at
// 25/50/75%; horizon at y=1, zenith at y=0. This is not a camera view.
export function placeInSky(body: SkyBody) {
  return {visible:body.altitudeDeg>=0, x:((body.azimuthDeg%360+360)%360)/360,
    y:1-Math.min(90,Math.max(0,body.altitudeDeg))/90};
}

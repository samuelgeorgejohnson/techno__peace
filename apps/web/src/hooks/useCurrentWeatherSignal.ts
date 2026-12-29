import { observe, earlierHour, type History, surfaceHistory, type WeatherInput } from "../precipitation";
import { useEffect, useMemo, useState } from "react";
import type { CurrentWeatherSignalPayload } from "@technopeace/codex-data/types/SignalPayload";
import { useLocation } from "@technopeace/codex-map/src/useLocation";

const FALLBACK_COORDS = {
  lat: 40.7128,
  lon: -74.006,
};

const DEFAULT_SIGNAL: CurrentWeatherSignalPayload = {
  cloudCover: 0.35,
  windMps: 3.2,
  humidityPct: 58,
  sunAltitudeDeg: -24,
  moonPhase: 0.5,
  temperatureC: 18,
  isDay: false,
  latitude: FALLBACK_COORDS.lat,
  longitude: FALLBACK_COORDS.lon,
  altitudeM: 10,
  rainMm: 0,
  precipitationMm: 0,
  dailyRainMm: 0,
  showersMm: 0,
  status: "idle",
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function estimateMoonPhase(date: Date) {
  const knownNewMoonUtcMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const synodicMonthMs = 29.530588853 * 24 * 60 * 60 * 1000;
  const elapsed = date.getTime() - knownNewMoonUtcMs;
  const normalized = ((elapsed % synodicMonthMs) + synodicMonthMs) % synodicMonthMs;
  return normalized / synodicMonthMs;
}

function estimateSunAltitude(nowIso: string, sunriseIso?: string, sunsetIso?: string) {
  if (!sunriseIso || !sunsetIso) return 0;

  const now = new Date(nowIso).getTime();
  const sunrise = new Date(sunriseIso).getTime();
  const sunset = new Date(sunsetIso).getTime();

  if (Number.isNaN(now) || Number.isNaN(sunrise) || Number.isNaN(sunset)) return 0;

  if (now >= sunrise && now <= sunset) {
    const daylightProgress = clamp((now - sunrise) / Math.max(sunset - sunrise, 1), 0, 1);
    return Math.sin(daylightProgress * Math.PI) * 90;
  }

  const nextSunrise = now < sunrise ? sunrise : sunrise + 24 * 60 * 60 * 1000;
  const lastSunset = now > sunset ? sunset : sunset - 24 * 60 * 60 * 1000;
  const nightSpan = Math.max(nextSunrise - lastSunset, 1);
  const nightProgress = clamp((now - lastSunset) / nightSpan, 0, 1);
  return -Math.sin(nightProgress * Math.PI) * 90;
}

export function useCurrentWeatherSignal() {
  const { location, error: locationError, source } = useLocation();
  const [signal, setSignal] = useState<CurrentWeatherSignalPayload & Partial<WeatherInput>>(DEFAULT_SIGNAL);

  const coords = useMemo(() => {
    if (source !== "default") {
      return { lat: location.lat, lon: location.lon };
    }

    return FALLBACK_COORDS;
  }, [location.lat, location.lon, source]);

  useEffect(() => {
    const controller = new AbortController();
    let history: History | undefined;
    let inFlight = false;
    let pollHandle: number | null = null;

    async function loadWeather() {
      if (inFlight) return;
      inFlight = true;
      setSignal((current) => ({
        ...(current.latitude === coords.lat && current.longitude === coords.lon ? current : DEFAULT_SIGNAL),
        latitude: coords.lat,
        longitude: coords.lon,
        status: current.latitude === coords.lat && current.longitude === coords.lon && current.status === "live" ? "live" : "loading",
      }));

      const query = new URLSearchParams({
        latitude: coords.lat.toString(),
        longitude: coords.lon.toString(),
        timezone: "auto",
        forecast_days: "1",
        past_days: "1",
        hourly: "rain,showers,pressure_msl,temperature_2m",
        current:
          "temperature_2m,cloud_cover,wind_speed_10m,relative_humidity_2m,is_day,precipitation,rain,showers,snowfall,weather_code,pressure_msl,wind_direction_10m,wind_gusts_10m,dew_point_2m,visibility,snow_depth,cloud_cover_low,cloud_cover_mid,cloud_cover_high",
        daily: "sunrise,sunset,precipitation_sum,rain_sum,showers_sum",
      });

      const request = new AbortController();
      const cancel = () => request.abort();
      controller.signal.addEventListener("abort", cancel);
      const timeout = window.setTimeout(() => request.abort(), 15000);
      try {
        const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query.toString()}`, {
          signal: request.signal,
        });

        if (!response.ok) {
          throw new Error(`weather-http-${response.status}`);
        }

        const payload = await response.json();
        if (controller.signal.aborted) return;
        const currentWeather = payload.current;
        if (!currentWeather?.time) throw new Error("Missing current weather");
        const daily = payload.daily ?? {};

        const currentTime =
          typeof currentWeather.time === "string" ? currentWeather.time : new Date().toISOString();
        const day = daily.time?.indexOf(currentTime.slice(0, 10)) ?? -1;
        const readingTime = Date.parse(currentTime + "Z") - Number(payload.utc_offset_seconds) * 1000;
        if (!Number.isFinite(readingTime) || readingTime > Date.now() + 900000 || Date.now() - readingTime > 3600000) {
          throw new Error("Expired weather interval");
        }
        if (history && readingTime < history.reading.at) return;
        const value = (key: string, scale = 1) => Number.isFinite(currentWeather[key])
          ? currentWeather[key] / scale : undefined;
        const reading = {at: readingTime, place: coords.lat + "," + coords.lon,
          pressure:value("pressure_msl"), temp:value("temperature_2m"), mm:value("precipitation")};
        history = observe(reading, history, earlierHour(payload.hourly, reading, payload.utc_offset_seconds));
        const sunrise = daily.sunrise?.[day];
        const sunset = daily.sunset?.[day];

        setSignal({
          cloudCover: clamp((Number(currentWeather.cloud_cover) || 0) / 100, 0, 1),
          windMps: Math.max(Number(currentWeather.wind_speed_10m) || 0, 0) / 3.6,
          humidityPct: clamp(Number(currentWeather.relative_humidity_2m) || 0, 0, 100),
          sunAltitudeDeg: estimateSunAltitude(currentTime, sunrise, sunset),
          moonPhase: estimateMoonPhase(new Date(currentTime)),
          temperatureC: Number(currentWeather.temperature_2m) || 0,
          isDay: Boolean(currentWeather.is_day),
          latitude: coords.lat,
          longitude: coords.lon,
          altitudeM: Number(payload.elevation) || DEFAULT_SIGNAL.altitudeM,
          trend: history.trend, pressureHpa: reading.pressure,
          direction: value("wind_direction_10m"), gustMps: value("wind_gusts_10m", 3.6),
          dewC: value("dew_point_2m"), visibilityM: value("visibility"), depthM: value("snow_depth"),
          low: value("cloud_cover_low",100), mid: value("cloud_cover_mid",100), high: value("cloud_cover_high",100),
          weatherCode: currentWeather.weather_code ?? -1,
          snowfallCm: Number(currentWeather.snowfall) || 0,
          surfaceMm: surfaceHistory(payload.hourly, currentTime),
          rainMm: Number(currentWeather.rain) || 0,
          precipitationMm: Number(currentWeather.precipitation) || 0,
          dailyRainMm: Number(daily.rain_sum?.[day]) || 0,
          showersMm: Number(currentWeather.showers) || 0,
          status: "live",
        });
      } catch (error) {
        if (controller.signal.aborted) return;

        setSignal((current) => ({
          ...current,
          sunAltitudeDeg: current.status === "live" ? current.sunAltitudeDeg : -24,
          isDay: current.status === "live" ? current.isDay : false,
          latitude: coords.lat,
          longitude: coords.lon,
          altitudeM: current.altitudeM || DEFAULT_SIGNAL.altitudeM,
          status: locationError ? "fallback" : "error",
        }));
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        inFlight = false;
      }
    }

    const resume = () => { if (!document.hidden) void loadWeather(); };
    document.addEventListener("visibilitychange", resume);
    void loadWeather();
    pollHandle = window.setInterval(() => {
      void loadWeather();
    }, 90_000);

    return () => {
      document.removeEventListener("visibilitychange", resume);
      controller.abort();
      if (pollHandle !== null) {
        window.clearInterval(pollHandle);
      }
    };
  }, [coords.lat, coords.lon, locationError]);

  return signal;
}

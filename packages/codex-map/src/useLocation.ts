import { useEffect, useState } from "react";
import type { LocationBundle } from "./LocationBundle";

type LocationSource = "default" | "gps" | "manual";

type LocationState = {
  location: LocationBundle;
  error: string | null;
  isRequesting: boolean;
  source: LocationSource;
};

const STORAGE_KEY = "technopeace.manual-location";

const defaultBundle: LocationBundle = {
  lat: 0,
  lon: 0,
  date: new Date().toISOString().slice(0, 10),
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

const listeners = new Set<(state: LocationState) => void>();

let state: LocationState = {
  location: defaultBundle,
  error: null,
  isRequesting: false,
  source: "default",
};

let isInitialized = false;

function emit() {
  for (const listener of listeners) {
    listener(state);
  }
}

function updateState(partial: Partial<LocationState>) {
  state = { ...state, ...partial };
  emit();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function toManualBundle(input: LocationBundle): LocationBundle {
  return {
    ...input,
    lat: clamp(input.lat, -90, 90),
    lon: clamp(input.lon, -180, 180),
    date: input.date || new Date().toISOString().slice(0, 10),
    timezone: input.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

function hydrateManualLocation() {
  if (typeof window === "undefined") return;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    const parsed = JSON.parse(raw) as Partial<LocationBundle>;
    if (typeof parsed.lat !== "number" || typeof parsed.lon !== "number") return;

    const manual = toManualBundle({
      lat: parsed.lat,
      lon: parsed.lon,
      altitude: typeof parsed.altitude === "number" ? parsed.altitude : undefined,
      placeName: typeof parsed.placeName === "string" ? parsed.placeName : undefined,
      date: typeof parsed.date === "string" ? parsed.date : new Date().toISOString().slice(0, 10),
      timezone:
        typeof parsed.timezone === "string"
          ? parsed.timezone
          : Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    state = {
      ...state,
      location: manual,
      source: "manual",
      error: null,
    };
  } catch {
    // ignore corrupt local storage
  }
}

function persistManualLocation(location: LocationBundle) {
  if (typeof window === "undefined") return;

  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(location)); } catch { /* session only */ }
}

let watch: number | undefined;
let generation = 0;
let denied = false;
let pending: ReturnType<typeof setTimeout> | undefined;
function cancelPending() {
  if (pending !== undefined) clearTimeout(pending);
  pending = undefined;
}

function clearWatch() {
  cancelPending();
  generation++;
  if (watch !== undefined) navigator.geolocation.clearWatch(watch);
  watch = undefined;
}

function requestCurrentLocation(force = false) {
  if (watch !== undefined || (!force && (denied || state.source === "manual"))) return;
  if (!navigator.geolocation) {
    updateState({ error: "geolocation-unavailable", isRequesting: false });
    return;
  }
  const id = ++generation;
  updateState({isRequesting: true, error: null});
  let lastFix = -Infinity;
  watch = navigator.geolocation.watchPosition((pos) => {
    if (id !== generation) return;
    cancelPending();
    const { latitude:lat, longitude:lon, accuracy, altitude } = pos.coords;
    // Ignore jitter and avoid reloading feeds for every GPS fix.
    const meters = 111195 * Math.hypot(lat-state.location.lat,
      (lon-state.location.lon)*Math.cos(lat*Math.PI/180));
    if (state.source === "gps" && !state.error && !state.isRequesting &&
        meters < Math.max(40, Math.min(accuracy, 150))) return;
    if (state.source === "manual") {
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* session only */ }
    }
    const publish = () => {
      if (id !== generation) return;
      lastFix = Date.now();
      denied = false;
      updateState({
        location: { ...defaultBundle, lat, lon, altitude: altitude ?? undefined,
          date: new Date().toISOString().slice(0,10) },
        source: "gps", error: null, isRequesting: false,
      });
    };
    // Limit location-driven network requests but retain the final fix after motion stops.
    const wait = lastFix + 10000 - Date.now();
    if (wait > 0 && !state.error) pending = setTimeout(publish, wait);
    else publish();
  }, (error) => {
    if (id !== generation) return;
    cancelPending();
    if (error.code === 1 || state.source === "manual") {
      denied = error.code === 1;
      clearWatch();
    }
    updateState({error: error.code === 1 ? "geolocation-denied" : "geolocation-unavailable", isRequesting:false});
  }, {enableHighAccuracy:true, maximumAge:10000});
}

function setManualLocation(location: LocationBundle) {
  clearWatch();
  const next = toManualBundle(location);
  persistManualLocation(next);
  updateState({
    location: next, isRequesting:false,
    source: "manual",
    error: null,
  });
}

function init() {
  if (!isInitialized) { isInitialized = true; hydrateManualLocation(); }

  if (state.source !== "manual") {
    requestCurrentLocation();
  }
}

export const useLocation = () => {
  const [snapshot, setSnapshot] = useState(state);

  useEffect(() => {
    const listener = (next: LocationState) => setSnapshot(next);
    listeners.add(listener);
    init();
    // Another subscriber may have hydrated the saved place since render.
    setSnapshot(state);

    return () => {
      listeners.delete(listener);
      if (!listeners.size) queueMicrotask(() => { if (!listeners.size) clearWatch(); });
    };
  }, []);

  return {
    location: snapshot.location,
    error: snapshot.error,
    isRequestingLocation: snapshot.isRequesting,
    source: snapshot.source,
    setLocation: setManualLocation,
    setManualLocation,
    requestCurrentLocation,
  } as const;
};

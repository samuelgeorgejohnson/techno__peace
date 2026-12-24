import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { atlasDoves, placePath, type AtlasPlace } from "../../../../packages/codex-map/src/atlas";

const style = import.meta.env.VITE_ATLAS_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";

export default function AtlasMap({ places }: { places: readonly AtlasPlace[] }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    let map: maplibregl.Map | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style,
        center: [-73.98, 41.3],
        zoom: 8,
        maxZoom: 19,
        cooperativeGestures: true,
        attributionControl: { compact: false },
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      timeout = setTimeout(() => setUnavailable(true), 15000);
      map.on("load", () => {
        clearTimeout(timeout);
        setUnavailable(false);
      });
      map.on("error", () => setUnavailable(true));
    } catch {
      setUnavailable(true);
    }
    return () => {
      clearTimeout(timeout);
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = places.map(place => {
      const marker = document.createElement("a");
      marker.href = placePath(place.id);
      marker.className = "tp-atlas-marker";
      marker.setAttribute("aria-label", "Open " + place.name);
      marker.title = place.name;
      if (atlasDoves.some(dove => dove.placeId === place.id && dove.status === "placed")) {
        const icon = document.createElement("img");
        icon.src = "/assets/logo/technopeace-dove.svg";
        icon.alt = "";
        marker.append(icon);
      }
      return new maplibregl.Marker({ element: marker }).setLngLat([place.lon, place.lat]).addTo(map);
    });
    if (places.length === 1) {
      map.jumpTo({ center: [places[0].lon, places[0].lat], zoom: 12 });
    } else if (places.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      places.forEach(place => bounds.extend([place.lon, place.lat]));
      map.fitBounds(bounds, { padding: 65, maxZoom: 12, duration: 0 });
    }
    return () => markers.forEach(marker => marker.remove());
  }, [places]);

  return (
    <div className="tp-atlas-map-shell">
      <div className="tp-atlas-map" ref={container} aria-label="Interactive map of published listening places" />
      {unavailable && <p className="tp-atlas-map-status" role="status">Basemap unavailable or incomplete. The place directory remains available below.</p>}
    </div>
  );
}

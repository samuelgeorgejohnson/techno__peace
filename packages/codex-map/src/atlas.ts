/** Public, curated Atlas catalog. Never put private or draft records here. */
export type AtlasMedia = {
  id: string;
  title: string;
  creator: string;
  /** A deliberately published, rights-cleared HTTPS or same-origin URL. */
  href: string;
};
export type AtlasPlace = {
  /** Stable URL-safe ID; do not change it when a place is renamed. */
  id: string;
  name: string;
  lat: number;
  lon: number;
  timezone: string;
  description: string;
  compositions: readonly AtlasMedia[];
  recordings: readonly AtlasMedia[];
};
export type AtlasDove = {
  /** Permanent printed identifier; never recycle. */
  id: string;
  placeId: string;
  status: "placed" | "retired";
};

// Populate only after Sam approves the location, publication and media rights.
// No seed points: planned placements and unpublished recordings stay private.
export const atlasPlaces: readonly AtlasPlace[] = [];
export const atlasDoves: readonly AtlasDove[] = [];

export const findAtlasPlace = (id: string) => atlasPlaces.find(place => place.id === id);
export const findAtlasDove = (id: string) => atlasDoves.find(dove => dove.id === id);
export const placePath = (id: string) => "/map/place/" + encodeURIComponent(id);
export const dovePath = (id: string) => "/dove/" + encodeURIComponent(id);
export const ritualPath = (id: string) => "/sky?atlasPlace=" + encodeURIComponent(id);

export function atlasRoute(path: string): { kind: "map" } | { kind: "place" | "dove"; id: string } | null {
  if (path === "/map") return { kind: "map" };
  const match = /^\/(map\/place|dove)\/([a-z0-9][a-z0-9-]{0,79})$/.exec(path);
  if (match) return { kind: match[1] === "dove" ? "dove" : "place", id: match[2] };
  if (path === "/dove" || path.startsWith("/dove/") || path.startsWith("/map/")) {
    return { kind: path.startsWith("/dove") ? "dove" : "place", id: "" };
  }
  return null;
}

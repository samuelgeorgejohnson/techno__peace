export type AtlasPlace = {
  id:string; title:string; area:string; latitude:number; longitude:number;
  coordinateSource:string; placeSource:string; summary:string;
  audio:{kind:"synthetic-study"; title:string; durationSeconds:number};
};
// Public park reference, not a stored user GPS fix or claim of a completed pilgrimage.
// Coordinate is the publicly listed water trail access point.
export const atlasPlaces: readonly AtlasPlace[] = [{
  id:"henry-hudson-park",title:"Henry Hudson Park",area:"Hudson River · Bethlehem, New York",
  latitude:42.54778,longitude:-73.75917,
  coordinateSource:"https://hudsonrivergreenwaywatertrail.org/images/ckeditor/files/MAP2-BW.pdf",
  placeSource:"https://www.townofbethlehem.org/269/Henry-Hudson-Park",
  summary:"A public shoreline on the Hudson River. Begin with the sound of the water, wind and surrounding habitat, then explore a place-derived tuning.",
  audio:{kind:"synthetic-study",title:"River threshold — place study 01",durationSeconds:28},
}];
export function findPlace(id:string){return atlasPlaces.find(p=>p.id===id);}
export const placePath=(id:string)=>"/atlas/p/"+encodeURIComponent(id);

// Stable identifier reserved for a future physical marker; not installed.
export const reservedMarkers = [{id:"hhp-001",placeId:"henry-hudson-park",state:"reserved"}] as const;
export function resolveMarker(id:string){return reservedMarkers.find(marker=>marker.id===id);}

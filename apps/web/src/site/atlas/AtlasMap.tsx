import {useEffect,useRef,useState} from "react";
import {Map,Marker, type StyleSpecification} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type {AtlasPlace} from "./catalog";
import {placePath} from "./catalog";
const style:StyleSpecification={version:8,sources:{osm:{type:"raster",tiles:["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],tileSize:256,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}},layers:[{id:"base",type:"raster",source:"osm"}]};
export default function AtlasMap({places}:{places:readonly AtlasPlace[]}){
  const root=useRef<HTMLDivElement>(null);const [error,setError]=useState(false);
  useEffect(()=>{
    if(!root.current||places.length===0)return;let map:Map|undefined;
    try{
      map=new Map({container:root.current,style,center:[places[0].longitude,places[0].latitude],zoom:10,attributionControl:{compact:false}});
      map.on("error",()=>setError(true));
      for(const p of places){const marker=document.createElement("a");marker.href=placePath(p.id);marker.className="tp-atlas-pin";marker.setAttribute("aria-label",p.title);marker.textContent="◉";new Marker({element:marker}).setLngLat([p.longitude,p.latitude]).addTo(map);}
    }catch{setError(true);}
    return ()=>map?.remove();
  },[places]);
  return <><div className="tp-atlas-map" ref={root} aria-label="Map of Atlas places"/>{error&&<p role="status">Map unavailable. Use the place list below.</p>}</>;
}

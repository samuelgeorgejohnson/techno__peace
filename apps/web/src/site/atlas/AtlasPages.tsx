import {lazy,Suspense,useEffect,useState,useMemo} from "react";
import SiteLayout from "../SiteLayout";
import {atlasPlaces,findPlace,placePath,resolveMarker,type AtlasPlace} from "./catalog";
import {renderStudy,wavBytes} from "./study";
import {derivePlaceBaseFrequency} from "../../lib/placeTuning";
const AtlasMap=lazy(()=>import("./AtlasMap"));

function Study({place}:{place:AtlasPlace}){
  const [url,setUrl]=useState<string|null>(null);const [error,setError]=useState("");
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  function prepare(){try{const s=renderStudy(place.latitude,place.longitude,place.audio.durationSeconds);setUrl(URL.createObjectURL(new Blob([wavBytes(s.samples,s.rate)],{type:"audio/wav"})));}catch{setError("Unable to prepare sound study.");}}
  return <section className="tp-atlas-panel">
    <h2>{place.audio.title}</h2><p>Original procedural composition · {place.audio.durationSeconds}s · generated from the published location’s tuning. Not a field recording or live environmental measurement.</p>
    {!url?<button className="tp-site-primary" onClick={prepare}>Prepare audio</button>:<><audio controls src={url} preload="metadata" aria-label="Original place-based sound study"/><p><a href={url} download="river-threshold.wav">Download study (WAV)</a></p></>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
export function AtlasPage(){
  const [search,setSearch]=useState("");
  const visible=useMemo(()=>atlasPlaces.filter(p=>[p.title,p.area,p.summary].join(" ").toLowerCase().includes(search.trim().toLowerCase())),[search]);
  return <SiteLayout title="Resonance Atlas" subtitle="Listen to a place." description="A growing collection of places, original sound studies and field recordings.">
    <div className="tp-atlas-wrap">{visible.length>0&&<Suspense fallback={<p>Loading map…</p>}><AtlasMap places={visible}/></Suspense>}
      <section aria-label="Atlas places"><label>Search places <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or area"/></label>{visible.length===0&&<p>No matching published places.</p>}{visible.map(p=><article className="tp-atlas-panel" key={p.id}><h2><a href={placePath(p.id)}>{p.title}</a></h2><p>{p.area}</p><p>{p.summary}</p><a href={placePath(p.id)}>Listen and explore</a></article>)}</section></div>
  </SiteLayout>;
}
export function AtlasPlacePage({id}:{id:string}){
  const place=findPlace(id);
  if(!place)return <SiteLayout title="Place not found" description="This Atlas identifier has not been published."><p><a href="/atlas">Return to Atlas</a></p></SiteLayout>;
  const tonic=derivePlaceBaseFrequency(place.latitude,place.longitude);
  return <SiteLayout title={place.title} subtitle={place.area} description={place.summary}>
    <div className="tp-atlas-wrap">
      <section className="tp-atlas-panel"><h2>Place tuning</h2><p>{tonic.toFixed(2)} Hz · coordinate-derived reference, not a measured natural resonance.</p>
        <a className="tp-site-primary" href={`/sky?place=${encodeURIComponent(place.id)}`}>Tune this location</a>
        <p>Public reference: {place.latitude.toFixed(5)}°, {place.longitude.toFixed(5)}°. <a href={place.placeSource}>Park information</a> · <a href={place.coordinateSource}>Water trail coordinates</a>.</p>
      </section>
      <Study place={place}/>
      <section className="tp-atlas-panel"><h2>Field recordings</h2><p>No verified recording has been published here yet. The original sound study above is synthesized; no physical dove has been placed or verified.</p><a href="/field-labs">Read the hydrophone field journal draft</a><p><a href="/d/hhp-001">Reserved dove marker and QR</a></p></section>
      <p><a href="/atlas">Back to Atlas</a></p>
    </div>
  </SiteLayout>;
}

function MarkerQr({id}:{id:string}) {
  const [qr,setQr]=useState<string|null>(null),[error,setError]=useState("");
  const url="https://technopeace.org/d/"+encodeURIComponent(id);
  async function prepare(){try{const {default:QRCode}=await import("qrcode");setQr(await QRCode.toDataURL(url,{width:480,margin:4,errorCorrectionLevel:"M"}));}catch{setError("Unable to prepare QR code.");}}
  return <section className="tp-atlas-panel"><h2>Reserved marker QR</h2><p>{url}</p><p>For review or printing only. The marker is not installed and the production route must be verified before placing it.</p>
    {!qr?<button className="tp-site-primary" onClick={()=>void prepare()}>Prepare QR code</button>:<><img src={qr} width={220} height={220} alt="QR code for this reserved Atlas marker"/><p><a href={qr} download={id+"-qr.png"}>Download printable PNG</a></p></>}{error&&<p role="alert">{error}</p>}
  </section>;
}
export function AtlasMarkerPage({id}:{id:string}){
  const marker=resolveMarker(id);
  if(!marker)return <SiteLayout title="Marker not found" description="No physical marker is registered with this identifier."><p><a href="/atlas">Return to Atlas</a></p></SiteLayout>;
  const place=findPlace(marker.placeId);
  return <SiteLayout title={place?.title??"Atlas marker"} subtitle="Reserved Atlas identifier" description="This URL is reserved for a possible physical dove. No installation is claimed."><div className="tp-atlas-wrap"><p>Marker {marker.id} · reserved, not placed.</p><a className="tp-site-primary" href={placePath(marker.placeId)}>Open place and audio</a><MarkerQr id={marker.id}/></div></SiteLayout>;
}

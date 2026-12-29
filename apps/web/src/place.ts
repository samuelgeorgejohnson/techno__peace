export const layers = ["tides","waterways","waves","geology","wildlife","lightning","thunder"] as const;
export type Layer = typeof layers[number];
export type Levels = Record<Layer,number>;
export const zero: Levels = {tides:0,waterways:0,waves:0,geology:0,wildlife:0,lightning:0,thunder:0};
export type Point = {lat:number;lon:number};
export type Signal = { level:number; note:string; status:"live"|"unavailable"|"fallback"; stamp?:number };
export const silent = (note:string):Signal => ({level:0,note,status:"unavailable"});
const unit = (n:number) => Math.max(0,Math.min(1,n));
const rad = Math.PI/180;
export function km(a:Point,b:Point) {
  const d = Math.sin((b.lat-a.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(unit(d)));
}

type Quake = {properties?:{type:string;time:number;mag:number;magType?:string};geometry?:{coordinates:number[]}};
export function earthquakes(feed:{metadata?:{generated:number};features?:Quake[]}, here:Point, now:number):Signal {
  const stamp = feed.metadata?.generated;
  if (!stamp || now-stamp>600000 || !Array.isArray(feed.features)) return silent("USGS feed stale or missing");
  let result:Signal={level:0,stamp,status:"live",note:"USGS • no earthquakes within 150 km in the last hour"};
  let count=0;
  for (const q of feed.features) {
    const p=q.properties, [lon,lat,depth]=q.geometry?.coordinates??[];
    if (p?.type!=="earthquake" || ![p.time,p.mag,lat,lon].every(Number.isFinite)) continue;
    const distance=km(here,{lat,lon}), age=(now-p.time)/3600000;
    if (distance>=150 || age<0 || age>=1) continue;
    count++;
    const level=unit((p.mag+2)/7)*(1-distance/150)*(1-age);
    if (level>result.level) result={level,stamp,status:"live",
      note:"M"+p.mag.toFixed(1)+(p.magType?" ("+p.magType+")":"")+" • "+distance.toFixed(1)+" km away • "+(Number.isFinite(depth)?depth+" km deep • ":"")+new Date(p.time).toISOString()};
  }
  if(count)result.note="USGS • "+count+" report"+(count===1?"":"s")+" within 150 km / 1 h • strongest mapped activity: "+result.note;
  return result;
}

type RecordItem = {time_observed_at?:string;obscured?:boolean;captive?:boolean;geojson?:{coordinates:number[]};taxon?:{iconic_taxon_name:string}};
export function animals(feed:{results?:RecordItem[]},here:Point,now:number):Signal {
  if (!Array.isArray(feed.results)) return silent("iNaturalist unavailable");
  let count=0, score=0, newest=0;
  const groups=new Set<string>();
  for (const x of feed.results) {
    const group=x.taxon?.iconic_taxon_name, [lon,lat]=x.geojson?.coordinates??[];
    const t=Date.parse(x.time_observed_at??"");
    if (!group || !["Aves","Mammalia","Amphibia","Reptilia","Insecta","Arachnida","Mollusca","Actinopterygii","Animalia"].includes(group)
        || x.obscured || x.captive || ![t,lat,lon].every(Number.isFinite)) continue;
    const age=(now-t)/86400000, distance=km(here,{lat,lon});
    if (age<0 || age>=1 || distance>=5) continue;
    count++; groups.add(group); newest=Math.max(t,newest);
    score+=(1-age)*(1-distance/5);
  }
  return {level:unit(Math.sqrt(score)/3),stamp:now,status:"live",note:"iNaturalist • "+count+" reports within 5 km / 24 h"+
    (count?" • latest "+Math.floor((now-newest)/60000)+" min ago • "+[...groups].join(", "):"")};
}

type Feature = {tags?:Record<string,string>;geometry?:Point[];members?:{geometry?:Point[]}[]};
function distanceToLine(points:Point[],here:Point) {
  let best=Infinity;
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    if (!a || !b) continue;
    const scale=Math.cos(here.lat*rad), x=(a.lon-here.lon)*scale,y=a.lat-here.lat;
    const dx=(b.lon-a.lon)*scale,dy=b.lat-a.lat;
    const t=unit(-(x*dx+y*dy)/(dx*dx+dy*dy||1));
    best=Math.min(best,111195*Math.hypot(x+t*dx,y+t*dy));
  }
  return best;
}
export function nearby(features:Feature[],here:Point) {
  let flow=0,tidal=0,shore=0;
  for (const f of features) {
    const tags=f.tags??{};
    if (tags.intermittent==="yes" || tags.tunnel || tags.covered==="yes" || tags.seasonal==="yes") continue;
    const d=[f.geometry,...(f.members??[]).map(m=>m.geometry)].reduce<number>(
      (min,g)=>g?Math.min(min,distanceToLine(g,here)):min,Infinity);
    const coast=tags.natural==="coastline";
    const river=tags.water==="river" || ["river","riverbank"].includes(tags.waterway);
    const hudson=river && tags.name==="Hudson River" && here.lat<42.75 && here.lat>40.65 && here.lon>-74.4 && here.lon< -73.5;
    if (river || ["stream","canal"].includes(tags.waterway) || tags.water==="canal")
      flow=Math.max(flow,unit(1-d/(river?250:100)));
    if ((coast || hudson || tags.tidal==="yes") && tags.tidal!=="no") tidal=Math.max(tidal,unit(1-d/250));
    if (coast || river || tags.water==="lake" || tags.water==="reservoir")
      shore=Math.max(shore,unit(1-d/180));
  }
  return {flow,tidal,shore};
}
export function tidePhase(rows:{t:string;v:string}[],now:number):Signal {
  const values=rows.map(row=>({time:Date.parse(row.t.replace(" ","T")+"Z"),v:Number(row.v)}));
  const i=values.findIndex(x=>x.time>now);
  if(i<1) return silent("NOAA prediction unavailable");
  const a=values[i-1],b=values[i];
  if(!Number.isFinite(a.v+b.v+a.time+b.time) || b.time-a.time>18*3600000) return silent("No current tide interval");
  const phase=(now-a.time)/(b.time-a.time);
  return {level:unit(Math.abs(b.v-a.v)/1.5)*Math.sin(Math.PI*phase),status:"fallback",stamp:now,
    note:"NOAA prediction • "+(a.v<b.v?"flood":"ebb")+" • "+Math.abs(b.v-a.v).toFixed(2)+" m range"};
}

// Resolve an actual containing polygon or a very close mapped path.
// Avoid guessing a surface from the nearest distant road or park.
export function groundAt(features:Feature[],here:Point) {
  let surface:"Unknown"|"Grass"|"Pavement"|"Water"="Unknown", priority=0;
  for(const f of features) {
    const t=f.tags??{}, g=f.geometry??[];
    if(g.length<2 || t.tunnel || t.bridge) continue;
    let inside=false;
    const closed=g[0].lat===g[g.length-1].lat && g[0].lon===g[g.length-1].lon;
    if(closed && (!t.highway || t.area==="yes")) {
      for(let i=1;i<g.length;i++) {
        const a=g[i-1],b=g[i];
        if((a.lat>here.lat)!==(b.lat>here.lat) && here.lon<(b.lon-a.lon)*(here.lat-a.lat)/(b.lat-a.lat)+a.lon) inside=!inside;
      }
    }
    if(!inside && distanceToLine(g,here)>4) continue;
    if (t.surface==="grass" || ["grass","meadow"].includes(t.landuse)) {
      if(priority<1) {surface="Grass";priority=1;}
    }
    if(t.natural==="water" && inside && priority<2) {surface="Water";priority=2;}
    if(["asphalt","paved","concrete","paving_stones","concrete:plates"].includes(t.surface)) {
      surface="Pavement";priority=3;
    }
  }
  return surface;
}

export const METRO_NORTH_FEED="https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/mnr%2Fgtfs-mnr";
export type RailSignal={status:"live"|"unavailable"|"outside";count:number;distanceKm:number|null;level:number;timestampMs:number|null;note:string};
export function emptyRail(status:RailSignal["status"],note:string):RailSignal{return {status,count:0,distanceKm:null,level:0,timestampMs:null,note};}
type Vehicle={id?:string|null;vehicle?:{timestamp?:unknown;position?:{latitude?:number|null;longitude?:number|null}|null;trip?:{tripId?:string|null}|null}|null};
const timestamp=(v:unknown)=>{try{return v==null?NaN:Number(v)*1000;}catch{return NaN;}};
const validTime=(t:number,now:number)=>Number.isFinite(t)&&now-t<=180000&&t<=now+30000;
export function inMetroNorthRegion(lat:number,lon:number){return lat>=40.45&&lat<=42.4&&lon>=-75&&lon<=-72.7;}
function distance(a:number,b:number,c:number,d:number){
  const rad=Math.PI/180,x=(c-a)*rad,y=(d-b)*rad;
  const h=Math.sin(x/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin(y/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
/** Fresh GPS-position reports only. Trip schedules/stop predictions are not positions. */
export function railFromFeed(feed:{header?:{timestamp?:unknown}|null;entity?:Vehicle[]|null},lat:number,lon:number,now:number):RailSignal {
  if(!inMetroNorthRegion(lat,lon))return emptyRail("outside","Outside Metro-North adapter region");
  const stamp=timestamp(feed.header?.timestamp);
  if(!validTime(stamp,now)||!Array.isArray(feed.entity))return emptyRail("unavailable","MTA feed stale or unavailable");
  const found=new Map<string,number>();let validPositions=0;
  for(const e of feed.entity){
    const v=e.vehicle,p=v?.position;
    if(!p||typeof p.latitude!=="number"||typeof p.longitude!=="number"||!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180||!validTime(timestamp(v?.timestamp),now))continue;
    validPositions++;
    const km=distance(lat,lon,p.latitude,p.longitude),id=v?.trip?.tripId||e.id;
    if(km<=5&&id)found.set(id,Math.min(km,found.get(id)??Infinity));
  }
  if(!validPositions)return emptyRail("unavailable","MTA feed has no verifiable fresh vehicle positions");
  const nearest=found.size?Math.min(...found.values()):null;
  return {status:"live",count:found.size,distanceKm:nearest,level:nearest===null?0:Math.max(0,1-nearest/5),timestampMs:stamp,
    note:found.size?`${found.size} reported Metro-North passenger trains within 5 km · nearest ${nearest!.toFixed(1)} km`:"No fresh reported Metro-North positions within 5 km"};
}

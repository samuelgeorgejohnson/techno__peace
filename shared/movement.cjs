// Feed adapters return movement only. Never send identifiers or keys to the client.
const fresh = (time, now, age) => Number.isFinite(time) && time <= now+30000 && now-time <= age;
function fix(lat,lon,time,speed,kind,source,now,age) {
  if (![lat,lon,time].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lon)>180 ||
      !fresh(time,now,age) || (!lat && !lon)) return null;
  return {lat,lon,time,speed:Number.isFinite(speed)&&speed>=0&&speed<150?speed:null,kind,source};
}
function transit(feed,kind,source,now) {
  if(!feed.header || !Array.isArray(feed.entity)) throw Error("Invalid transit feed");
  const stamp=Number(feed.header.timestamp)*1000;
  if(stamp && !fresh(stamp,now,180000)) throw Error("Stale transit feed");
  return feed.entity.map(({vehicle:v,isDeleted})=>{
    const p=v?.position;
    if(!p || isDeleted) return null;
    const time=Number(v.timestamp)*1000 || stamp;
    return fix(p.latitude,p.longitude,time,Object.hasOwn(p,"speed")?p.speed:null,kind,source,now,180000);
  }).filter(Boolean);
}
function amtrak(data,now) {
  if(!data || typeof data!=="object" || data.error) throw Error("Invalid train feed");
  return Object.values(data).flat().filter(x=>x && x.trainState!=="Completed")
    .map(x=>fix(x.lat,x.lon,Date.parse(x.lastValTS),x.velocity==null?null:Number(x.velocity)*0.44704,
      "passenger","Amtraker",now,360000)).filter(Boolean);
}
function ais(data,now) {
  const ships=data?.data?.vessels ?? data?.data;
  if(!Array.isArray(ships)) throw Error("Invalid AIS feed");
  return ships.map(x=>{
    const stamp = Date.parse(x.last_position_UTC) || Number(x.last_position_epoch)*1000;
    const type = String(x.type_specific||"")+" "+String(x.type||"");
    const kind=/tanker|cargo|bulk|container/i.test(type)?"cargo":/ferry|passenger/i.test(type)?"ferry":
      /tug|tow/i.test(type)?"tug":"vessel";
    return fix(x.lat,x.lon,stamp,x.speed==null?null:Number(x.speed)*0.514444,kind,"Datalastic",now,300000);
  }).filter(Boolean);
}
module.exports={transit,amtrak,ais};

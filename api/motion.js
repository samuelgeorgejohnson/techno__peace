const { transit, amtrak, ais } = require("../shared/movement.cjs");
const {transit_realtime} = require("gtfs-realtime-bindings");
const feeds = {
  mnr:["https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/mnr/gtfs-mnr","passenger","Metro-North"],
  ferry:["https://nycferry.connexionz.net/rtt/public/utility/gtfsrealtime.aspx/vehicleposition","ferry","NYC Ferry"],
  waterway:["https://nywaterway.connexionz.net/rtt/public/utility/gtfsrealtime.aspx/vehicleposition","ferry","NY Waterway"]
};
async function request(url,headers={}) {
  const res=await fetch(url,{headers:{"User-Agent":"TechnoPeace/1.0 (https://technopeace.org)",...headers},
    redirect:"error",signal:AbortSignal.timeout(6500)});
  if(!res.ok) throw Error("Feed unavailable");
  return res;
}
async function read(name) {
  if(name==="amtrak"){
    const data=await (await request("https://api.amtraker.com/v3/trains")).json();
    return amtrak(data,Date.now());
  }
  if(name==="ais"){
    // This optional server-side query is fixed by the operator, never by a browser.
    const key=process.env.DATALASTIC_API_KEY;
    if(!key) return null;
    const url=new URL("https://api.datalastic.com/api/v0/vessel_inradius");
    url.search=new URLSearchParams({lat:"40.99",lon:"-73.99",radius:"28"}).toString();
    return ais(await (await request(url,{"x-api-key":key})).json(),Date.now());
  }
  const [url,kind,label]=feeds[name];
  const bytes=new Uint8Array(await (await request(url)).arrayBuffer());
  return transit(transit_realtime.FeedMessage.decode(bytes),kind,label,Date.now());
}
const cache=new Map();
module.exports=async (req,res)=>{
  const id=req.query.feed;
  if(req.method!=="GET" || typeof id!=="string" || !["mnr","ferry","waterway","amtrak","ais"].includes(id))
    return res.status(400).json({status:"invalid"});
  const seconds=id==="ais"?120:id==="amtrak"?60:25;
  let hit=cache.get(id);
  if(!hit || hit.until<=Date.now()){
    hit={until:Date.now()+seconds*1000,result:read(id).then(positions=>({
      status:positions===null?"unconfigured":"ok",positions:positions??[],checked:Date.now()
    })).catch(()=>({status:"unavailable",positions:[],checked:Date.now()}))};
    cache.set(id,hit);
  }
  const data=await hit.result;
  res.setHeader("Cache-Control","public, max-age=5, s-maxage="+Math.max(1,Math.floor((hit.until-Date.now())/1000)));
  return res.status(200).json(data);
};

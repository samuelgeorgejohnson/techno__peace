// Generated per build. No API responses, GPS history, recordings, credentials,
// private apps, or external map tiles are stored by this service worker.
const CACHE=__CACHE_ID__;
const FILES=__PRECACHE_LIST__;
const staticPaths=new Set(FILES);
const publicPage=path=>/^\/(?:|sky|instrument|app(?:\/sky|\/chaos)?|atlas(?:\/p\/[a-z0-9-]+)?|d\/[a-z0-9-]+|field-labs|artist-statement|field-recordings|about|mission|contact)\/?$/.test(path);
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(path=>new Request(path,{cache:"reload"})))));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("technopeace-shell-")&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=="GET"||url.origin!==self.location.origin)return;
  // Return a coherent cached shell only when a public navigation is offline.
  if(req.mode==="navigate"&&publicPage(url.pathname)) {
    event.respondWith((async()=>{
      // When protected deployment returns login HTML, retain the server response;
      // do not bypass its authentication via the cache on HTTP failures.
      try{return await fetch(req);}catch{
        const shell=await (await caches.open(CACHE)).match("/index.html");
        return shell||Response.error();
      }
    })());return;
  }
  if(!url.search&&staticPaths.has(url.pathname))event.respondWith((async()=>{
    const cached=await (await caches.open(CACHE)).match(url.pathname);
    return cached||fetch(req);
  })());
});

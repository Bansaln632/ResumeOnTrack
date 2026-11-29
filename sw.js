const CACHE='rot-shell-v4';
const ASSETS=['index.html','app.js','manifest.json','icon-192.png','icon-512.png'];
const assetURL=path=>new URL(path,self.registration.scope).href;
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  // A transient cache failure must not prevent registration.
  await Promise.allSettled(ASSETS.map(async path=>{
    const url=assetURL(path),response=await fetch(url,{cache:'reload'});
    if(response.ok)await cache.put(url,response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(/^rot-(?:shell-v\d+|v1)$/.test(k)&&k!==CACHE)await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url),base=new URL(self.registration.scope);
  if(r.method!=='GET'||u.origin!==base.origin||!u.pathname.startsWith(base.pathname)||u.search)return;
  const path=u.pathname.slice(base.pathname.length);
  if(!ASSETS.includes(path)&&path!=='')return;
  e.respondWith((async()=>{try{return await fetch(r)}catch(err){const c=await caches.open(CACHE);return await c.match(assetURL(path||'index.html'))||Response.error()}})());
});

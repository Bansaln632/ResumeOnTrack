import {test,expect} from '@playwright/test';
test('PWA manifest and public icons',async({page,request})=>{
  await page.goto('/');
  const m=await (await request.get('/manifest.json')).json();
  expect(m.display).toBe('standalone');
  for(const n of [192,512]){
    const icon=m.icons.find(i=>i.sizes===n+'x'+n);
    expect(icon.purpose).toContain('maskable');
    const r=await request.get('/'+icon.src);expect(r.ok()).toBeTruthy();
    const b=await r.body();expect(b.readUInt32BE(16)).toBe(n);expect(b.readUInt32BE(20)).toBe(n);
  }
  await expect(page.locator('#installPublic')).toBeVisible();
});
test.describe('PWA lifecycle',()=>{
  test.use({serviceWorkers:'allow'});
  test('service worker registers and activates',async({page})=>{
    await page.goto('/');
    expect(await page.evaluate(()=> 'serviceWorker' in navigator)).toBe(true);
    await page.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js')});
    await expect.poll(()=>page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?.active?.state||r?.installing?.state||r?.waiting?.state||'missing'}),{timeout:45000}).toBe('activated');
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:15000}).toBe(true);
  });
});

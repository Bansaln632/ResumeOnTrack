import {test,expect} from '@playwright/test';
async function offline(page,context,value){await context.setOffline(value);if(await page.evaluate(()=>navigator.onLine)===value){await page.evaluate(v=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!v});window.dispatchEvent(new Event(v?'offline':'online'))},value)}else{await page.evaluate(v=>window.dispatchEvent(new Event(v?'offline':'online')),value)}}
test.beforeEach(async ({page})=>{
 await page.route('https://**/*',r=>r.abort());
 await page.goto('/index.html');
 await expect(page.locator('#login')).toBeVisible();
});
test('offline countdown repeats, manual retry centers happy smiley, reconnect preserves draft',async({page,context})=>{
 await page.locator('#jd').evaluate(e=>e.value='Unsaved test draft');
 await offline(page,context,true);
 await expect(page.locator('#networkRetry')).toBeVisible();
 await expect(page.locator('#authTitle')).toHaveText('Waiting for connection');
 await expect(page.locator('#retryCount')).toContainText('Retrying in');
 await page.locator('#authPlay').focus();
 await page.keyboard.press('ArrowLeft');
 await expect(page.locator('#authMood')).toHaveText('Surprised');
 await expect.poll(async()=>page.locator('#authFace').getAttribute('transform')).not.toBe('translate(160 110)');
 await page.locator('#retryNow').click();
 await expect(page.locator('#authMood')).toHaveText('Happy');
 await expect.poll(async()=>page.locator('#authFace').evaluate(e=>Math.abs(e.transform.baseVal.getItem(0).matrix.e-160))).toBeLessThan(1);
 await expect.poll(async()=>Number(await page.locator('#retryBar').getAttribute('value')),{timeout:5000}).toBeLessThan(9);
 await expect.poll(async()=>Number(await page.locator('#retryBar').getAttribute('value')),{timeout:12000}).toBeGreaterThanOrEqual(9);
 await offline(page,context,false);
 await expect(page.locator('#networkRetry')).toBeHidden({timeout:10000});
 await expect(page.locator('#jd')).toHaveValue('Unsaved test draft');
});
test('manual retry resets mood while probe pending and renewed offline cancels recovery',async({page,context})=>{
 await offline(page,context,true);
 await expect(page.locator('#networkRetry')).toBeVisible();
 let release;const gate=new Promise(r=>release=r);
 await page.route('**/manifest.json?network=*',async route=>{await gate;await route.fulfill({status:200,body:'{}',contentType:'application/json'}).catch(()=>{})});
 await offline(page,context,false);
 await expect(page.locator('#retryCount')).toHaveText('Checking connection…');
 await page.locator('#authPlay').focus();await page.keyboard.press('ArrowLeft');
 await page.locator('#retryNow').click();
 await expect(page.locator('#authMood')).toHaveText('Happy');
 release();
 await expect(page.locator('#authTitle')).toHaveText('Connection restored');
 await offline(page,context,true);
 await expect(page.locator('#authTitle')).toHaveText('Waiting for connection');
 await page.waitForTimeout(900);
 await expect(page.locator('#networkRetry')).toBeVisible();
});

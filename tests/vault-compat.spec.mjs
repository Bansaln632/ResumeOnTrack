import {test,expect} from '@playwright/test';

test('restores an encrypted resume after authorizing and keeps subsequent edits encrypted',async({page})=>{
 const passphrase='synthetic-vault-passphrase';
 const owner='vault-compat-test';
 const resume=['Alex Example','alex@example.test','Engineer','Skills: Java, SQL'];
 await page.route('https://openrouter.ai/api/v1/auth/keys',route=>route.fulfill({json:{key:'mock',user_id:owner}}));
 await page.route('https://openrouter.ai/api/v1/key',route=>route.fulfill({json:{data:{usage:0}}}));
 await page.goto('/');
 await page.evaluate(async ({passphrase,owner,resume})=>{
  const encoder=new TextEncoder();
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const material=await crypto.subtle.importKey('raw',encoder.encode(passphrase),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(owner)},key,
   encoder.encode(JSON.stringify({master:resume,allowed:[3],candidates:[3],analysis:'Saved analysis'})));
  const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('ResumeOnTrack',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('resumes');
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
  });
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('resumes','readwrite');
   tx.objectStore('resumes').put({encrypted:1,salt,iv,ciphertext},owner);
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
  db.close();
  sessionStorage.setItem('rot-pkce',JSON.stringify({state:'vault-test',verifier:'mock',at:Date.now()}));
 },{passphrase,owner,resume});
 let currentPassphrase=passphrase;
 page.on('dialog',dialog=>dialog.accept(currentPassphrase));
 await page.goto('/index.html?state=vault-test&code=mock');
 await expect(page.locator('#workspace')).toBeVisible();
 await expect(page.locator('#master')).toHaveValue(resume.join('\n'));
 await page.evaluate(()=>window.rotNavigate('profile'));
 await page.locator('#lines').evaluate(el=>el.closest('details').open=true);
 await page.locator('#lines button').click();
 await expect(page.locator('#storageInfo')).toHaveText(/Saved on this device/);
 await expect.poll(()=>page.evaluate(async owner=>{
  const db=await new Promise(resolve=>{const req=indexedDB.open('ResumeOnTrack');req.onsuccess=()=>resolve(req.result)});
  return new Promise(resolve=>{
   const req=db.transaction('resumes').objectStore('resumes').get(owner);
   req.onsuccess=()=>{const record=req.result;db.close();resolve(record.encrypted===1&&record.master===undefined&&record.ciphertext.byteLength>0)};
  });
 },owner)).toBe(true);
 await page.reload();
 await expect(page.locator('#master')).toHaveValue(resume.join('\n'));
 await expect(page.locator('#lines input')).not.toBeChecked();
 currentPassphrase='wrong-vault-passphrase';
 await page.reload();
 await expect(page.locator('#connection')).toContainText('Unable to unlock saved resume');
 await expect(page.locator('#workspace')).toBeHidden();
});

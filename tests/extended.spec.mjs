import {fixedModels,mockModels} from './openrouter-fixture.mjs';
import {originalPdf} from './pdf-fixture.mjs';
import {mockDialogs} from './dialogs.mjs';
import {test,expect} from '@playwright/test';
import JSZip from 'jszip';
const resume='Alex Example\nalex@example.com\nEngineer\nSkills: Java, SQL\nExperience: Optimized SQL queries.';
async function setup(page){
 await mockDialogs(page);
 const state={calls:[],mode:'normal'};
 await page.addInitScript(()=>{if(!sessionStorage.getItem('qa-init')){sessionStorage.setItem('qa-init','1');sessionStorage.setItem('rot-account','qa');sessionStorage.setItem('rot-or-key','mock')}});
 await page.route('https://openrouter.ai/api/v1/**',async r=>{
 if(r.request().url().endsWith('/models'))return r.fulfill({json:{data:mockModels}});
 if(r.request().url().endsWith('/key'))return r.fulfill({json:{data:{usage:0,limit:null}}});
 const b=r.request().postDataJSON();state.calls.push(b);
 expect(b.provider).toMatchObject({data_collection:'deny'});
 if(state.mode==='empty'||(state.mode==='retry'&&b.model===fixedModels[0]))return r.fulfill({json:{choices:[{message:{content:''}}]}});
 if(state.mode==='network')return r.abort();
 if(state.mode==='expired')return r.fulfill({status:401,json:{}});
 if(state.mode==='server')return r.fulfill({status:503,json:{}});
 if(state.mode==='mixed'&&b.model!=='openrouter/free')return r.fulfill({status:b.model===fixedModels[0]?429:404,json:{}});
 if(state.mode==='cooldown')return r.fulfill({status:429,headers:{'Retry-After':'120','Access-Control-Expose-Headers':'Retry-After'},json:{}});
 if(state.mode==='account-rate')return r.fulfill({status:429,json:{error:{code:429,metadata:{limit_source:'openrouter_free_tier_per_minute'}}}});
 if(state.mode==='offline-endpoints')return r.fulfill({status:404,json:{}});
 const analysis=b.messages[0].content.startsWith('Identify');
 const data=JSON.parse(b.messages[1].content);
 const result=analysis?{summary:'QA analysis',editable_ids:[3,4]}:{changes:[{id:3,text:'Skills: Java, SQL'+(data.feedback?', query optimization':'')}],missing_skills:['Unverified technology']};
 const json=JSON.stringify(result);
 const content=state.mode==='retry'?[{type:'text',text:'```json\n'},{type:'text',text:{value:json+'\n```'}}]:json;
 return r.fulfill({json:{model:b.model,usage:{total_tokens:10,cost:0},choices:[{message:{content}}]}});
 });
 await page.goto('/');await expect(page.locator('#workspace')).toBeVisible();return state;
}
async function save(page){await page.locator('#master').fill(resume);await page.locator('#save').click();await expect(page.locator('#analysisResult')).toHaveText('QA analysis');await expect(page.locator('#save')).toBeEnabled();}
async function target(page){await page.evaluate(()=>window.rotNavigate('target'));}
async function generate(page,jd){await target(page);await page.locator('#jd').fill(jd);await page.locator('#prompt').click();await expect(page.locator('#approve')).toBeEnabled();}
test('DOCX import including table',async({page})=>{
 await setup(page);const z=new JSZip();z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+resume.split('\n').slice(0,3).map(t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('')+'<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Skills: Java, SQL</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>Experience: Optimized SQL queries.</w:t></w:r></w:p></w:body></w:document>');
 await page.locator('#file').setInputFiles({name:'fixture.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await z.generateAsync({type:'nodebuffer'})});await expect(page.locator('#master')).toHaveValue(resume);await expect(page.locator('#analysisResult')).toHaveText('QA analysis');
});
test('PDF import from a document with a selectable text layer',async({page})=>{
 await setup(page);
 await page.locator('#file').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:originalPdf});
 await expect(page.locator('#master')).toHaveValue(resume,{timeout:30000});
 await expect(page.locator('#analysisResult')).toHaveText('QA analysis',{timeout:30000});
});
test('PDF export produces PDF bytes',async({page})=>{
 await setup(page);await save(page);await generate(page,'Java engineer');await page.locator('#approve').click();await expect(page.locator('#preview')).toContainText('Alex Example');const pending=page.waitForEvent('download');await page.locator('#pdf').click();const file=await pending;const pdf=await (await import('node:fs/promises')).readFile(await file.path());expect(pdf.includes(Buffer.from('resumeontrack.pages.dev'))).toBe(false);expect(pdf.includes(Buffer.from('/CreationDate'))).toBe(false);expect(pdf.subarray(0,5).toString()).toBe('%PDF-');expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);await test.info().attach('export.pdf',{body:pdf,contentType:'application/pdf'});
});
test('feedback and three JDs reuse master analysis',async({page})=>{
 const s=await setup(page);await save(page);for(const jd of ['Java engineer','SQL developer','Backend engineer']){await generate(page,jd);await page.locator('#approve').click();}
 await target(page);await page.locator('#feedback').fill('Highlight query optimization');await generate(page,'Backend engineer');await page.locator('#approve').click();await expect(page.locator('#preview')).toContainText('query optimization');expect(s.calls.length).toBe(5);expect(JSON.parse(s.calls.at(-1).messages[1].content).feedback).toBe('Highlight query optimization');await expect(page.locator('#usedRequests')).toHaveText('5');
});
test('disconnect, reconnect, replace and erase',async({page})=>{
 await setup(page);await save(page);await page.locator('#menuToggle').click();await page.locator('#drawer [data-page="login"]').click();await page.locator('#disconnect').click();await expect(page.locator('#connect')).toBeVisible();await page.evaluate(()=>{sessionStorage.setItem('rot-account','qa');sessionStorage.setItem('rot-or-key','mock')});await page.reload();await expect(page.locator('#master')).toHaveValue(resume);await page.evaluate(()=>window.rotNavigate('profile'));await page.locator('#master').fill(resume.replace('Alex Example','Taylor Example'));await page.locator('#save').click();await expect(page.locator('#analysisResult')).toHaveText('QA analysis');await expect(page.locator('#save')).toBeEnabled();await page.reload();await expect(page.locator('#master')).toHaveValue(/Taylor Example/);await page.evaluate(()=>window.rotNavigate('profile'));await page.locator('#erase').click();await expect(page.locator('#master')).toHaveValue('');await page.reload();await expect(page.locator('#workspace')).toBeVisible();await expect(page.locator('#master')).toHaveValue('');
});
for(const [mode,message] of [['expired','Connection expired'],['server','503'],['network','network request failed']]){
 test('API '+mode+' leaves the rewrite unavailable',async({page})=>{
  const state=await setup(page);await save(page);state.mode=mode;
  await target(page);await page.locator('#jd').fill('SQL engineer');await page.locator('#prompt').click();
  await expect(page.locator('#generationError')).toContainText(message);
  await expect(page.locator('#approve')).toBeDisabled();
  await expect(page.locator('#output')).toBeHidden();
  await expect(page.locator('#prompt')).toBeEnabled();
 });
}
for(const width of [360,393,412])test('mobile '+width,async({page})=>{await page.setViewportSize({width,height:800});await setup(page);await save(page);for(const section of ['profile','target','usage']){await page.evaluate(s=>window.rotNavigate(s),section);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}});

test('section selection and full JD file import',async({page})=>{const s=await setup(page);await save(page);await expect(page.getByRole('checkbox',{name:/Select all points in/})).toHaveCount(2);await page.locator('#lines button').click();await expect(page.locator('#lines > .section-choice > input:checked')).toHaveCount(0);await page.locator('#lines button').click();await expect(page.locator('#lines > .section-choice > input:checked')).toHaveCount(2);await target(page);let jd='Java backend engineer. '.repeat(1000);await page.locator('#jdfile').setInputFiles({name:'job.txt',mimeType:'text/plain',buffer:Buffer.from(jd)});await expect(page.locator('#jd')).toHaveValue(jd);await page.locator('#prompt').click();await expect(page.locator('#approve')).toBeEnabled();expect(JSON.parse(s.calls.at(-1).messages[1].content).jd).toBe(jd);});

test('tries only the three fixed models, then shows a rewrite error',async({page})=>{
 const state=await setup(page);await save(page);state.mode='empty';
 await target(page);await page.locator('#jd').fill('SQL engineer');await page.locator('#prompt').click();
 await expect(page.locator('#generationError')).toContainText('invalid or incomplete response');
 expect(state.calls.slice(1).map(body=>body.model)).toEqual(fixedModels);
 await expect(page.locator('#approve')).toBeDisabled();
 await expect(page.locator('#output')).toBeHidden();
});
test('second model accepts its supported request format and returns structured text',async({page})=>{
 const state=await setup(page);await save(page);state.mode='retry';await generate(page,'Java engineer');
 const attempts=state.calls.slice(1);
 expect(attempts.map(body=>body.model)).toEqual(fixedModels.slice(0,2));
 expect(attempts[0].response_format).toEqual({type:'json_object'});
 expect(attempts[1].response_format).toBeUndefined();
 await expect(page.locator('#generationError')).toBeEmpty();
});

test('PDF original download round-trips the uploaded bytes',async({page})=>{
 await setup(page);
 await page.locator('#file').setInputFiles({name:'original.pdf',mimeType:'application/pdf',buffer:originalPdf});
 await expect(page.locator('#analysisResult')).toHaveText('QA analysis',{timeout:30000});
 await generate(page,'Java engineer');
 await page.locator('#approve').click();
 const pending=page.waitForEvent('download');
 await page.locator('#original').click();
 expect(await (await import('node:fs/promises')).readFile(await (await pending).path())).toEqual(originalPdf);
});

test('supported original PDF edits preserve the source page and its annotation',async({page})=>{
 test.setTimeout(160000);
 await setup(page);
 await page.locator('#file').setInputFiles({name:'courier.pdf',mimeType:'application/pdf',buffer:originalPdf});
 await expect(page.locator('#analysisResult')).toHaveText('QA analysis',{timeout:30000});
 await generate(page,'Java engineer');
 await page.locator('#approve').click();
 await page.locator('#finalEditor').fill(resume.replace('Java','Rust'));
 const pending=page.waitForEvent('download',{timeout:130000});
 const failure=page.locator('#status').filter({hasText:/unavailable|unsupported|failed|error|timed out|changes text width|not uniquely mapped/i}).waitFor({timeout:130000}).then(async()=>{throw Error(await page.locator('#status').textContent())});
 await page.locator('#original').click();
 const file=await Promise.race([pending,failure]);
 const pdf=await (await import('node:fs/promises')).readFile(await file.path());
 const result=await page.evaluate(async bytes=>{
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
  const document=await pdfjs.getDocument({data:new Uint8Array(bytes)}).promise;
  const first=await document.getPage(1);
  return {pages:document.numPages,view:first.view,
   text:(await first.getTextContent()).items.map(item=>item.str).join(' '),
   link:(await first.getAnnotations())[0]?.url};
 },Array.from(pdf));
 expect(result).toMatchObject({pages:1,view:[0,0,460,580],link:'https://example.test/'});
 expect(result.text).toContain('Skills: Rust, SQL');
 expect(result.text).toContain('Experience: Optimized SQL queries.');
});

test('uses only the free router when catalog prices rule out the preferred models',async({page})=>{
 const state=await setup(page);
 await save(page);
 await page.route('https://openrouter.ai/api/v1/models',r=>r.fulfill({json:{data:mockModels.map(model=>fixedModels.includes(model.id)?{...model,pricing:{prompt:'0',completion:'0',request:'1'}}:model)}}));
 await generate(page,'SQL engineer');
 expect(state.calls.slice(1).map(body=>body.model)).toEqual(['openrouter/free']);
 expect(state.calls.at(-1).provider).toMatchObject({data_collection:'deny',max_price:{prompt:0,completion:0,request:0}});
});

test('a 429 and missing endpoints fall back to the free router with the same reviewed input',async({page})=>{
 const state=await setup(page);await save(page);state.mode='mixed';
 await generate(page,'SQL engineer');
 const attempts=state.calls.slice(1);
 expect(attempts.map(body=>body.model)).toEqual([...fixedModels,'openrouter/free']);
 for(const body of attempts){
  expect(body.messages).toEqual(attempts[0].messages);
  expect(body.provider).toMatchObject({data_collection:'deny',max_price:{prompt:0,completion:0,request:0}});
  expect(JSON.stringify(body.messages)).not.toContain('alex@example.com');
 }
 await expect(page.locator('#generationError')).toBeEmpty();
});

for(const mode of ['cooldown','account-rate']){
 test(mode+' stops fallback and blocks another remote submission during the wait',async({page})=>{
  const state=await setup(page);await save(page);state.mode=mode;
  await target(page);await page.locator('#jd').fill('SQL engineer');await page.locator('#prompt').click();
  await expect(page.locator('#generationError')).toContainText('Try again in');
  await page.locator('#prompt').click();
  await expect(page.locator('#generationError')).toContainText('Try again in');
  await expect(page.getByRole('dialog',{name:'Review what goes to OpenRouter'})).toBeHidden();
  expect(state.calls.slice(1).map(body=>body.model)).toEqual(fixedModels.slice(0,1));
  await expect(page.locator('#generationManual')).toBeVisible();
 });
}

test('when all free endpoints are unavailable the user can edit and approve locally',async({page})=>{
 const state=await setup(page);await save(page);state.mode='offline-endpoints';
 await target(page);await page.locator('#jd').fill('SQL engineer');await page.locator('#prompt').click();
 await expect(page.locator('#generationError')).toContainText('No eligible free OpenRouter endpoint');
 await page.getByRole('button',{name:'Edit selected lines locally'}).click();
 await page.locator('#manual textarea').first().fill('Skills: SQL, Java');
 await page.locator('#manualApply').click();
 await page.locator('#approve').click();
 await expect(page.locator('#preview')).toContainText('Skills: SQL, Java');
 expect(state.calls.slice(1).map(body=>body.model)).toEqual([...fixedModels,'openrouter/free']);
});

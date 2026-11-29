import {mockModels,mockEndpoints} from './openrouter-fixture.mjs';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';
import {mockDialogs} from './dialogs.mjs';

const resume='Name: Alex Example\nalex@example.test\nlinkedin.com/in/alex\nSkills: Java, SQL\nExperience: Optimized SQL queries.';
async function connect(page) {
 await page.addInitScript(()=>{
  sessionStorage.setItem('rot-account','format-qa');
  sessionStorage.setItem('rot-or-key','mock');
 });
 await page.route('https://openrouter.ai/api/v1/key',route=>route.fulfill({json:{data:{usage:0}}}));
 await page.goto('/');
 await expect(page.locator('#workspace')).toBeVisible();
}
async function saveText(page) {
 await page.locator('#master').fill(resume);
 await page.locator('#save').click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
}
async function approveManualEdit(page) {
 await page.evaluate(()=>window.rotNavigate('changes'));
 await page.getByText('Or edit selected resume lines yourself').click();
 await page.locator('#manual textarea').first().fill('Skills: SQL, Java');
 await page.locator('#manualApply').click();
 await page.locator('#approve').click();
 await expect(page.locator('#finalEditor')).toBeVisible();
}

test('local analysis sends no resume data and the vault requires its passphrase',async({page})=>{
 await mockDialogs(page,{remote:false});
 const requests=[];
 await page.route('https://openrouter.ai/api/v1/{models,chat/completions}',route=>{
  requests.push(route.request().url());
  return route.abort();
 });
 await connect(page);
 await saveText(page);
 await approveManualEdit(page);
 expect(requests).toEqual([]);
 const stored=await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('ResumeOnTrack');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  return await new Promise((resolve,reject)=>{
   const request=db.transaction('resumes').objectStore('resumes').get('format-qa');
   request.onsuccess=()=>resolve({...request.result,ciphertext:Array.from(new Uint8Array(request.result.ciphertext))});
   request.onerror=()=>reject(request.error);
  });
 });
 expect(Object.keys(stored).sort()).toEqual(['ciphertext','encrypted','iv','salt']);
 expect(stored.encrypted).toBe(1);
 expect(Buffer.from(stored.ciphertext).includes(Buffer.from('Alex Example'))).toBe(false);
 page.removeAllListeners('dialog');
 await mockDialogs(page,{remote:false,passphrase:'wrong-test-passphrase'});
 await page.reload();
 await expect(page.locator('#connection')).toContainText('Unable to unlock');
 await expect(page.locator('#workspace')).toBeHidden();
 page.removeAllListeners('dialog');
 await mockDialogs(page,{remote:false});
 await page.reload();
 await expect(page.locator('#master')).toHaveValue(resume);
});

test('remote review masks header identity and contact data while keeping company context',async({page})=>{
 await mockDialogs(page);
 const requests=[];
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/endpoints/zdr',route=>route.fulfill({json:{data:mockEndpoints}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
  const body=route.request().postDataJSON();
  const analysis=body.messages[0].content.startsWith('Identify');
  requests.push(JSON.parse(body.messages[1].content));
  await route.fulfill({json:{choices:[{message:{content:JSON.stringify(analysis?
   {summary:'Mock analysis',editable_ids:[3,4]}:{changes:[]})}}]}});
 });
 await connect(page);
 await page.locator('#master').fill(resume);
 await page.locator('#save').click();
 await expect(page.locator('#analysisResult')).toHaveText('Mock analysis');
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill('Acme Systems seeks Alex Example. Profile github.com/alex. Email alex@example.test');
 await page.locator('#prompt').click();
 await expect(page.locator('#approve')).toBeEnabled();
 expect(requests).toHaveLength(2);
 expect(requests[0].map(row=>row.id)).toEqual([3,4]);
 expect(requests[1].jd).toContain('Acme Systems');
 for(const value of ['Alex Example','alex@example.test','github.com/alex'])expect(JSON.stringify(requests)).not.toContain(value);
});

test('Word export preserves table, styles, link targets and untouched runs after final edits',async({page})=>{
 await mockDialogs(page,{remote:false});
 await connect(page);
 const fixture=new JSZip();
 fixture.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+
  resume.split('\n').slice(0,3).map(text=>'<w:p><w:r><w:t>'+text+'</w:t></w:r></w:p>').join('')+
  '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Skills: Java, SQL</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'+
  '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Experience: </w:t></w:r><w:r><w:t>Optimized</w:t></w:r><w:hyperlink r:id="job"><w:r><w:rPr><w:i/></w:rPr><w:t> SQL queries.</w:t></w:r></w:hyperlink></w:p></w:body></w:document>');
 const styles='<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>';
 const rels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="job" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.test/job" TargetMode="External"/></Relationships>';
 fixture.file('word/styles.xml',styles);
 fixture.file('word/_rels/document.xml.rels',rels);
 const bytes=await fixture.generateAsync({type:'nodebuffer'});
 await page.locator('#file').setInputFiles({name:'styled.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:bytes});
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await approveManualEdit(page);
 const editor=page.locator('#finalEditor');
 await editor.fill('');
 await expect(page.locator('#original')).toBeDisabled();
 await expect(page.locator('#word')).toBeDisabled();
 await page.getByRole('button',{name:'Reset to approved resume'}).click();
 await editor.fill(resume.replace('Optimized','Improved and monitored'));
 await expect(page.locator('#preview')).toContainText('Improved and monitored SQL queries.');
 const pending=page.waitForEvent('download');
 await page.locator('#original').click();
 const result=await JSZip.loadAsync(await readFile(await (await pending).path()));
 expect(await result.file('word/styles.xml').async('string')).toBe(styles);
 expect(await result.file('word/_rels/document.xml.rels').async('string')).toBe(rels);
 const xml=await result.file('word/document.xml').async('string');
 expect(xml).toContain('<w:tbl>');
 expect(xml).toContain('<w:b/>');
 expect(xml).toContain('<w:i/>');
 expect(xml).toContain('r:id="job"');
 expect(xml).toContain('>Improved and monitored</w:t>');
 expect(xml).toContain('> SQL queries.</w:t>');
});

test('an open tab cannot overwrite a newer vault record',async({page,context})=>{
 await mockDialogs(page,{remote:false});
 await connect(page);
 await saveText(page);
 const another=await context.newPage();
 await mockDialogs(another,{remote:false});
 await connect(another);
 await expect(another.locator('#master')).toHaveValue(resume);
 await page.locator('#master').fill(resume.replace('Alex Example','Taylor Example'));
 await page.locator('#save').click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await another.evaluate(()=>window.rotNavigate('profile'));
 await another.locator('#master').fill(resume.replace('Alex Example','Riley Example'));
 await another.locator('#save').click();
 await expect(another.locator('#status')).toContainText('changed in another tab');
 await another.reload();
 await expect(another.locator('#master')).toHaveValue(/Taylor Example/);
});

test('resume upload shows readable privacy review and editable mobile sections',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockDialogs(page,{autoReview:false});
 await connect(page);
 const source=[
  'Name: Alex Example','alex@example.test','github.com/alex',
  'SUMMARY OF EXPERIENCE','Enterprise software delivery for Acme.',
  'TECHNICAL SKILLS','Cloud platforms: AWS','Languages: Java',
  'EDUCATION','University of Example',
  'PROFESSIONAL EXPERIENCE','Acme Systems','Software Engineer','2021 – 2023','Responsibilities',
  'Coordinate daily operations and support releases.','Maintain production documentation.',
  'Company: Beta Labs','Engineering Manager','2023 – Present','Responsibilities','Lead release planning.',
  'PERSONAL PROJECT','Responsibilities','Maintain project documentation.'
 ].join('\n');
 let remoteCalls=0;
 await page.route('https://openrouter.ai/api/v1/models',route=>{remoteCalls++;return route.abort()});
 await page.locator('#file').setInputFiles({name:'resume.txt',mimeType:'text/plain',buffer:Buffer.from(source)});
 const review=page.getByRole('dialog',{name:'Review what goes to OpenRouter'});
 await expect(review).toBeVisible();
 await expect(review.locator('textarea').first()).toHaveValue('Enterprise software delivery for Acme.');
 expect(await review.locator('textarea').evaluateAll(fields=>fields.map(field=>field.value).join('\n'))).not.toMatch(/editable_ids|alex@example|github\.com\/alex|Alex Example/);
 await review.getByRole('button',{name:'Keep it local'}).click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await page.locator('#lines').evaluate(el=>el.closest('details').open=true);
 const skills=page.locator('#lines .section-choice').filter({hasText:'TECHNICAL SKILLS'});
 await expect(skills.getByRole('checkbox',{name:'Select all points in TECHNICAL SKILLS'})).toBeChecked();
 await expect(skills.locator('small')).toHaveText('2 of 2 selected · 2 editable lines');
 const company=page.locator('.section-choice').filter({hasText:'Acme Systems – Responsibilities'});
 const all=company.getByRole('checkbox',{name:'Select all points in Acme Systems – Responsibilities'});
 const first=company.getByRole('checkbox',{name:'Coordinate daily operations and support releases.'});
 await expect(first).toBeHidden();
 await company.locator('summary').click();
 await first.uncheck();
 await expect(all).toHaveJSProperty('indeterminate',true);
 await expect(company.locator('small')).toContainText('1 of 2 selected');
 await all.check();
 await expect(first).toBeChecked();
 await expect(company.locator('summary')).toBeVisible();
 await expect(page.getByRole('checkbox',{name:'Select all points in Beta Labs – Responsibilities'})).toBeChecked();
 const education=page.locator('#lines .section-choice').filter({hasText:'EDUCATION'});
 await expect(education.locator('small')).toHaveText('Protected · 1 total line');
 await expect(education.locator('input')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill('SQL engineer');
 await page.locator('#prompt').click();
 await review.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page.locator('#prompt')).toBeEnabled();
 await expect(page.locator('#approve')).toBeDisabled();
 await expect(page.locator('#output')).toBeHidden();
 expect(remoteCalls).toBe(0);
});

test('retention is opt-in for one request and does not bypass free or collection restrictions',async({page})=>{
 await mockDialogs(page,{autoReview:false});
 const completions=[];
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/endpoints/zdr',route=>route.fulfill({json:{data:[]}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',route=>{
  completions.push(route.request().postDataJSON());
  return route.fulfill({json:{choices:[{message:{content:JSON.stringify({changes:[{id:3,text:'Skills: SQL, Java'}]})}}]}});
 });
 await connect(page);
 await page.locator('#master').fill(resume);
 await page.locator('#save').click();
 const review=page.getByRole('dialog',{name:'Review what goes to OpenRouter'});
 await review.getByRole('button',{name:'Keep it local'}).click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill('SQL engineer');
 await page.locator('#prompt').click();
 const retention=review.getByRole('checkbox',{name:/Allow a free provider/});
 await expect(retention).not.toBeChecked();
 await review.getByRole('button',{name:'Send to OpenRouter'}).click();
 await expect(page.locator('#generationError')).toContainText('zero-data-retention endpoint');
 expect(completions).toHaveLength(0);
 await page.locator('#prompt').click();
 await retention.check();
 await review.getByRole('button',{name:'Send to OpenRouter'}).click();
 await expect(page.locator('#approve')).toBeEnabled();
 expect(completions).toHaveLength(1);
 expect(completions[0].model).toBe('google/gemma-4-31b-it:free');
 expect(completions[0].provider).toEqual({data_collection:'deny'});
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#prompt').click();
 await expect(retention).not.toBeChecked();
 await review.getByRole('button',{name:'Cancel',exact:true}).click();
 expect(completions).toHaveLength(1);
});

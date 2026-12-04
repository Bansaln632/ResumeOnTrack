import {test,expect} from '@playwright/test';
import {mockDialogs} from './dialogs.mjs';
import {fixedModels,mockModels} from './openrouter-fixture.mjs';

const resume=[
 'Alex Example','alex@example.test','Engineer',
 'TECHNICAL SKILLS','Java, SQL, Redis','Python, SQL (beginner)',
 'EXPERIENCE','- Wrote scripts in order to check data daily.',
 'EDUCATION','- Mentored peers in order to support the cohort.'
].join('\n');
const jd='SQL engineer. Kubernetes is preferred.';
async function setup(page){
 await mockDialogs(page,{autoReview:false});
 await page.addInitScript(()=>{
  sessionStorage.setItem('rot-account','local-draft-qa');
  sessionStorage.setItem('rot-or-key','mock');
 });
 await page.route('https://openrouter.ai/api/v1/key',route=>route.fulfill({json:{data:{usage:0}}}));
 await page.goto('/');
 await expect(page.locator('#workspace')).toBeVisible();
 await page.locator('#master').fill(resume);
 await page.locator('#save').click();
 const dialog=page.getByRole('dialog',{name:'Review what goes to OpenRouter'});
 await dialog.getByRole('button',{name:'Keep it local'}).click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill(jd);
 return dialog;
}
test('429, a missing endpoint and invalid output lead to a labeled local draft that preserves facts',async({page})=>{
 const dialog=await setup(page),calls=[];
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',route=>{
  const model=route.request().postDataJSON().model;calls.push(model);
  if(model===fixedModels[0])return route.fulfill({status:429,json:{}});
  if(model!=='openrouter/free')return route.fulfill({status:404,json:{}});
  return route.fulfill({json:{choices:[{message:{content:'not a draft'}}]}});
 });
 await page.getByRole('button',{name:'Modify resume'}).click();
 await dialog.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.locator('#generationError')).toContainText('invalid or incomplete response');
 await expect(page.locator('#localDraftCount')).toHaveText('2 suggested edits prepared on this device.');
 await expect(page.locator('#approve')).toBeDisabled();
 await page.getByRole('button',{name:'Review local draft'}).click();
 await expect(page.locator('#localDraftNotice')).toContainText('Local draft, not AI-generated');
 const edits=page.locator('#review textarea');
 await expect(edits).toHaveCount(2);
 await expect(edits.nth(0)).toHaveValue('SQL, Java, Redis');
 await expect(edits.nth(1)).toHaveValue('- Wrote scripts to check data daily.');
 await expect(page.locator('#master')).toHaveValue(resume);
 await page.locator('#approve').click();
 await expect(page.locator('#preview')).toContainText('Python, SQL (beginner)');
 await expect(page.locator('#preview')).toContainText('Mentored peers in order to support the cohort.');
 await expect(page.locator('#preview')).not.toContainText('Kubernetes');
 expect(calls).toEqual([...fixedModels,'openrouter/free']);
});
test('makes a local draft before any AI request and keeps approval explicit',async({page})=>{
 const dialog=await setup(page),remote=[];
 await page.route('https://openrouter.ai/api/v1/{models,chat/completions}',r=>{remote.push(r.request().url());return r.abort()});
 await page.getByRole('button',{name:'Review job fit locally'}).click();
 await page.getByRole('button',{name:'Create local draft'}).click();
 await expect(page.locator('#localDraftNotice')).toBeVisible();
 await expect(page.locator('#output')).toBeHidden();
 await expect(dialog).toBeHidden();
 await expect(page.locator('#master')).toHaveValue(resume);
 expect(remote).toEqual([]);
});
test('accepts one valid fenced AI response with a preamble without weakening review validation',async({page})=>{
 const dialog=await setup(page);
 const calls=[];
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',route=>{
  const body=route.request().postDataJSON();calls.push(body);
  const content='Here is the draft:\n```json\n'+JSON.stringify({changes:[{id:4,text:'SQL, Java, Redis',reason:'Emphasizes an existing skill'}]})+'\n```';
  return route.fulfill({json:{choices:[{message:{content}}]}});
 });
 await page.getByRole('button',{name:'Modify resume'}).click();
 await dialog.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.locator('#review textarea')).toHaveValue('SQL, Java, Redis');
 await expect(page.locator('#localDraftNotice')).toBeHidden();
 await expect(page.locator('#approve')).toBeEnabled();
 expect(calls).toHaveLength(1);
 expect(calls[0].provider).toMatchObject({data_collection:'deny',max_price:{prompt:0,completion:0,request:0}});
});

const alternative='baidu/ernie-5.5-flash-preview:free';
for(const config of ['eligible','paid','no-json']){
 test('different free model routing: '+config,async({page})=>{
  const dialog=await setup(page),calls=[];
  const candidate={
   id:alternative,
   pricing:{prompt:'0',completion:config==='paid'?'0.01':'0'},
   context_length:1024000,
   architecture:{input_modalities:['text'],output_modalities:['text']},
   supported_parameters:config==='no-json'?['max_tokens']:['max_tokens','response_format']
  };
  await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:[...mockModels,candidate]}}));
  await page.route('https://openrouter.ai/api/v1/chat/completions',route=>{
   calls.push(route.request().postDataJSON());
   return route.fulfill({json:{choices:[{message:{content:JSON.stringify({
    changes:[{id:4,text:'SQL, Java, Redis',reason:'Emphasizes an existing skill'}],missing_skills:[]
   })}}]}});
  });
  await page.getByRole('button',{name:'Modify resume'}).click();
  expect(calls).toEqual([]);
  await dialog.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.locator('#review textarea')).toHaveValue('SQL, Java, Redis');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
   model:config==='eligible'?alternative:fixedModels[0],
   response_format:{type:'json_object'},
   provider:{data_collection:'deny',require_parameters:true,max_price:{prompt:0,completion:0,request:0}}
  });
 });
}

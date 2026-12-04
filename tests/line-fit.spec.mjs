import {test,expect} from '@playwright/test';
import {mockDialogs} from './dialogs.mjs';
import {fixedModels,mockModels} from './openrouter-fixture.mjs';

const resume=[
 'Alex Example','alex@example.test','Engineer',
 'TECHNICAL SKILLS','SQL','JavaScript','Redis','No Kubernetes experience'
].join('\n');
const jd='Required qualifications:\n- SQL\n- JavaScript and accessibility\n- Java\n- Kubernetes';
async function setup(page){
 await mockDialogs(page,{autoReview:false});
 await page.addInitScript(()=>{
  sessionStorage.setItem('rot-account','line-fit-qa');
  sessionStorage.setItem('rot-or-key','mock');
 });
 await page.route('https://openrouter.ai/api/v1/key',route=>route.fulfill({json:{data:{usage:0}}}));
 await page.goto('/');
 await expect(page.locator('#workspace')).toBeVisible();
 await page.locator('#master').fill(resume);
 await page.locator('#save').click();
 const review=page.getByRole('dialog',{name:'Review what goes to OpenRouter'});
 await review.getByRole('button',{name:'Keep it local'}).click();
 await expect(page.locator('#analysisResult')).toContainText('Sections detected on this device');
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill(jd);
 return review;
}

test('shows one local tip per selected line with no remote inference or resume changes',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const remote=[];
 await page.route('https://openrouter.ai/api/v1/{models,chat/completions}',route=>{remote.push(route.request().url());return route.abort()});
 const review=await setup(page);
 await page.getByRole('button',{name:'Review job fit locally'}).click();
 const panel=page.locator('#lineFitChanges');
 await expect(panel).toBeVisible();
 await expect(panel.locator('.fit-line')).toHaveCount(4);
 await expect(panel.locator('.fit-line').filter({hasText:'Direct wording match'})).toContainText('Job asks: SQL');
 await expect(panel.locator('.fit-line').filter({hasText:'Related wording'})).toContainText('JavaScript and accessibility');
 await expect(panel.locator('.fit-line').filter({hasText:'No clear wording match'})).toContainText('Redis');
 await expect(panel.locator('.fit-line').filter({hasText:'Check the context'})).toContainText('No Kubernetes experience');
 await expect(panel.getByText(/^Suggestion:/)).toHaveCount(4);
 await expect(panel).not.toContainText('alex@example.test');
 await expect(review).toBeHidden();
 await expect(page.locator('#approve')).toBeDisabled();
 await expect(page.locator('#manual textarea').first()).toHaveValue('SQL');
 expect(remote).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.evaluate(()=>window.rotNavigate('target'));
 await page.locator('#jd').fill('Redis');
 await expect(page.locator('#lineFitTarget')).toBeHidden();
 await page.getByRole('button',{name:'Review job fit locally'}).click();
 await expect(panel.locator('.fit-line').filter({hasText:'Direct wording match'})).toContainText('Job asks: Redis');
});

test('mixed 429, missing, and unusable free model responses leave a useful line review',async({page})=>{
 const review=await setup(page);
 const calls=[];
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',route=>{
  const model=route.request().postDataJSON().model;
  calls.push(model);
  if(model===fixedModels[0])return route.fulfill({status:429,json:{}});
  if(model!=='openrouter/free')return route.fulfill({status:404,json:{}});
  return route.fulfill({json:{choices:[{finish_reason:'length',message:{content:'{"changes":[]}'}}]}});
 });
 await page.getByRole('button',{name:'Modify resume'}).click();
 await expect(page.locator('#lineFitTarget .fit-line')).toHaveCount(4);
 expect(calls).toEqual([]);
 await review.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.locator('#generationError')).toContainText('response cut off');
 await expect(page.locator('#generationError')).toContainText('Try with fewer selected lines');
 await expect(page.locator('#lineFitTarget .fit-line')).toHaveCount(4);
 await expect(page.locator('#approve')).toBeDisabled();
 await page.getByRole('button',{name:'Edit selected lines locally'}).click();
 await expect(page.locator('#lineFitChanges')).toBeVisible();
 await page.locator('#manual textarea').first().fill('SQL queries');
 await page.locator('#manualApply').click();
 await expect(page.locator('#lineFitChanges .fit-line')).toHaveCount(4);
 await page.locator('#approve').click();
 await expect(page.locator('#preview')).toContainText('SQL queries');
 expect(calls).toEqual([...fixedModels,'openrouter/free']);
});

test('successful AI rewrite keeps advice for unchanged lines too',async({page})=>{
 const review=await setup(page);
 await page.route('https://openrouter.ai/api/v1/models',route=>route.fulfill({json:{data:mockModels}}));
 await page.route('https://openrouter.ai/api/v1/chat/completions',route=>route.fulfill({json:{
  choices:[{message:{content:JSON.stringify({changes:[{id:4,text:'SQL queries',reason:'Makes the skill easier to scan'}]})}}]
 }}));
 await page.getByRole('button',{name:'Modify resume'}).click();
 await review.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.locator('#lineFitChanges .fit-line')).toHaveCount(4);
 await expect(page.locator('#review textarea')).toHaveCount(1);
 await expect(page.locator('#lineFitChanges .fit-line').filter({hasText:'No clear wording match'})).toContainText('Redis');
 await expect(page.locator('#approve')).toBeEnabled();
});

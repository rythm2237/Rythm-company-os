import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";

const sizes=[[390,844],[768,1024],[1440,900]];
const out="test-results/w20-real";
const evidence=[];
const failures=[];
const tags=["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"];
function save(){
  mkdirSync(out,{recursive:true});
  writeFileSync(out+"/journey.json",JSON.stringify({scope:"real Next/Supabase disposable synthetic routes, automated observation; no human task test or previous screenshot baseline",evidence,failures},null,2));
}
async function tabTo(page,target){
  await target.waitFor({state:"visible"});
  for(let i=0;i<160;i++){
    if(await target.evaluate(e=>document.activeElement===e))return i;
    await page.keyboard.press("Tab");
  }
  throw Error("Target was not reachable within 160 keyboard Tab presses");
}
async function activate(page,target){
  const started=performance.now();
  const tabs=await tabTo(page,target);
  await page.keyboard.press("Enter");
  return {tabs,activations:1,automationMs:Math.round(performance.now()-started)};
}
async function audit(page,width,route,steps){
  await page.locator("main").first().waitFor({state:"visible"});
  const doc=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,heading:document.querySelector("main h1")?.textContent??null}));
  await page.screenshot({animations:"disabled",path:out+"/"+width+"-"+route.replaceAll("/","-").replace(/^-$/,"landing")+".png",fullPage:true});
  const axePath=process.env.W20_AXE_PATH;
  assert.ok(axePath,"W20 requires pinned axe");
  if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
  const axe=await page.evaluate(async tags=>window.axe.run(document,{runOnly:{type:"tag",values:tags}}),tags);
  const violations=axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,failureSummary:n.failureSummary}))}));
  const row={width,route,documentWidth:doc.scrollWidth,viewport:doc.width,heading:doc.heading,steps:steps.map(step=>({...step})),violations,incomplete:axe.incomplete.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,failureSummary:n.failureSummary??null}))}))};
  evidence.push(row);
  if(doc.scrollWidth>doc.width+1)failures.push({width,route,issue:"Document horizontal overflow"});
  if(violations.length)failures.push({width,route,issue:"axe violations",rules:violations.map(v=>v.id)});
  const unsupportedLabels=axe.incomplete.filter(v=>v.id==="aria-prohibited-attr").flatMap(v=>v.nodes).filter(n=>n.target.some(selector=>typeof selector==="string"&&/workspace-company-badge|company-pyramid-root/.test(selector)));
  if(unsupportedLabels.length)failures.push({width,route,issue:"Company label semantics require review",targets:unsupportedLabels.map(n=>n.target)});
  save();
}
async function checkSize(page,width,height,work){
  try{await page.setViewportSize({width,height});await work();}
  catch(error){failures.push({width,issue:String(error.message??error).slice(0,600)});save();}
}
async function skip(page){
  const link=page.locator(".skip-link");
  await activate(page,link);
  assert.ok(await page.evaluate(()=>document.activeElement?.matches("main, [role='main']")),"Skip link must focus main content");
}
export async function observeW20Public(page,app,selection){
  const original=page.viewportSize();mkdirSync(out,{recursive:true});
  for(const [width,height] of sizes)await checkSize(page,width,height,async()=>{
    await page.goto(app+"/");
    await page.locator("main h1").first().waitFor();
    await skip(page);
    await audit(page,width,"/",[]);
    const steps=[];
    if(width<=1100){
      steps.push(await activate(page,page.locator(".marketing-mobile-header button")));
      await page.getByRole("dialog",{name:"Public navigation menu"}).waitFor();
    }
    steps.push(await activate(page,page.locator('#public-navigation a[href="/templates"]')));
    await page.waitForURL(u=>u.pathname==="/templates");
    await audit(page,width,"/templates",steps);
    assert.equal(await page.locator(".marketing-guide-dialog").count(),0,"Tour must not interrupt navigation");
    const signup=page.locator('main a[href^="/signup?"][href*="ready_ai_advertising_agency_v1"]').first();
    steps.push(await activate(page,signup));
    await page.waitForURL(u=>u.pathname==="/signup"&&u.searchParams.get("template")==="ready_ai_advertising_agency_v1");
    await audit(page,width,"/signup",steps);
    assert.ok(await page.evaluate(()=>{const logo=document.querySelector(".auth-home-link")?.getBoundingClientRect();const card=document.querySelector(".auth-card")?.getBoundingClientRect();return Boolean(logo&&card&&(logo.bottom<=card.top||logo.right<=card.left||logo.left>=card.right));}),"Auth logo overlaps form card");
    await page.goto(app+"/signup"+selection+"&error="+encodeURIComponent("Passwords do not match."));
    const error=page.getByRole("alert").filter({hasText:"Passwords do not match."});
    await error.waitFor();
    await page.reload();
    await error.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==="signup-error");
    // Explicit tour entry remains available, with language choice only in the prompt.
    await page.goto(app+"/templates");
    await activate(page,page.locator(".marketing-guide-launcher"));
    const prompt=page.locator(".marketing-guide-dialog.is-prompt");
    await prompt.waitFor();
    await page.waitForFunction(()=>document.querySelector(".marketing-guide-dialog.is-prompt")?.contains(document.activeElement));
    for(let i=0;i<12;i++) { await page.keyboard.press("Tab"); assert.ok(await prompt.evaluate(e=>e.contains(document.activeElement)),"Guide prompt must trap keyboard focus"); }
    for(let i=0;i<12;i++) { await page.keyboard.press("Shift+Tab"); assert.ok(await prompt.evaluate(e=>e.contains(document.activeElement)),"Guide prompt must trap reverse keyboard focus"); }
    assert.equal(await prompt.locator(".education-language-selector").count(),1);
    await activate(page,prompt.locator(".marketing-guide-actions .marketing-button"));
    await page.waitForURL(u=>u.pathname==="/demo");
    const active=page.locator(".marketing-guide-dialog.is-active");
    await active.waitFor();
    assert.equal(await active.locator(".education-language-selector").count(),0);
    await activate(page,active.locator(".marketing-guide-actions .marketing-button"));
    assert.equal(await active.locator(".education-language-selector").count(),0);
    await page.keyboard.press("Escape");
    await active.waitFor({state:"hidden"});
    await page.waitForFunction(()=>Boolean(document.activeElement?.closest(".demo-guide-entry, .demo-education-toolbar, main[tabindex=\"-1\"]")));
    assert.equal(await page.locator(".marketing-stage").evaluate(e=>e.inert),false,"Guide must restore the background after close");

  });
  if(original)await page.setViewportSize(original);
  await page.goto(app+"/signup"+selection);
}
export async function observeW20Workspace(page,app){
  const original=page.viewportSize();mkdirSync(out,{recursive:true});
  for(const [width,height] of sizes)await checkSize(page,width,height,async()=>{
    await page.goto(app+"/company");
    await page.waitForURL(u=>u.pathname==="/company");
    await skip(page);
    await audit(page,width,"/company",[]);
    for(const route of ["/crm","/projects","/meetings","/billing"]){
      const steps=[];
      if(width<=1100 && ["/crm","/projects"].includes(route)){
        steps.push(await activate(page,page.locator(`.app-mobile-bottom a[href="${route}"]`)));
      } else if(width<=1100){
        steps.push(await activate(page,page.locator(".app-mobile-header button")));
        await page.getByRole("dialog",{name:"RYTHM workspace navigation"}).waitFor();
      }
      if(width>1100 || !["/crm","/projects"].includes(route)) steps.push(await activate(page,page.locator('#workspace-navigation a[href="'+route+'"]')));
      await page.waitForURL(u=>u.pathname===route);
      await audit(page,width,route,steps);
    }
  });
  if(original)await page.setViewportSize(original);
}
export function assertW20Journey(){
  save();
  assert.equal(evidence.length,24,"All eight public/workspace routes at all three sizes must be observed");
  assert.deepEqual(failures,[],"W20 real journey has blocking findings; inspect evidence");
}

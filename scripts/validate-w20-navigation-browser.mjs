import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {build} from "esbuild";
import {chromium} from "playwright";

// Real browser + repository UI/CSS; only Next navigation and image transport stubbed.
// This is component evidence, NOT an authenticated or production journey.
const stub={
  "next/link": 'import React from "react"; export default function Link({children,...props}){return <a {...props}>{children}</a>}',
  "next/image": 'import React from "react"; export default function Image({priority,unoptimized,...props}){return <img {...props}/>}',
  "next/navigation": 'export function usePathname(){return window.location.pathname;} export function useRouter(){return {push(path){window.location.assign(path)},replace(path){window.location.replace(path)}};}',
};
const bundle=await build({stdin:{contents:`
import React from "react"; import {createRoot} from "react-dom/client";
import ProductNav from "./components/product-nav/ProductNav";
import ActiveWorkspaceGuide from "./components/onboarding/ActiveWorkspaceGuide";
const access={active:true,agentStudio:true,templates:true,companyBuilder:true,companyLaunch:true,platformAdmin:false};
createRoot(document.getElementById("root")).render(<div className="app-workspace"><ProductNav access={access} organization={null}/><div className="app-stage"><main className="command-shell"><h1>Workspace fixture</h1><button type="button">Fixture task</button></main><ActiveWorkspaceGuide/></div></div>);
`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"next-transport-fixture",setup(b){b.onResolve({filter:/^next\/(link|image|navigation)$/},args=>({path:args.path,namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"tsx",contents:stub[args.path],resolveDir:process.cwd()}));}}]});
const cssFiles=["app/globals.css","app/experience.css","app/project-portfolio.css","app/ui-consistency.css","app/interactions.css","app/mobile-workspace.css","app/customer-management.css","app/mobile-navigation-footer.css","app/workspace-form-hardening.css","app/communication-center.css","app/native-mailbox.css","app/company-operations.css","app/finance-center.css","app/crm-center.css","app/admin-studio.css","app/connection-flight-deck.css","app/workspace-flight-deck-hotfix.css","app/workspace-mobile-hardening-v2.css"];
const css=cssFiles.map(path=>readFileSync(path,"utf8")).join("\n");
const server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("Content-Type","application/javascript");res.end(bundle.outputFiles[0].text);return;}
  if(req.url?.startsWith("/brand/")){res.setHeader("Content-Type","image/svg+xml");res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><rect width="100" height="20" fill="#64748b"/></svg>');return;}
  res.setHeader("Content-Type","text/html");res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>W20 workspace fixture</title><style>'+css+'</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const out="test-results/w20";
mkdirSync(out,{recursive:true});
const reports=[];let browser;
try{
  browser=await chromium.launch({headless:true,channel:process.env.CRM_BROWSER_CHANNEL||undefined});
  const axePath=process.env.W20_AXE_PATH;
  assert.ok(axePath,"W20_AXE_PATH must refer to installed pinned axe-core/axe.min.js");
  for(const [width,height] of [[390,844],[768,1024],[1440,1000]]){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:"reduce"});
    await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(origin+"/home");
    await page.getByRole("heading",{name:"Workspace fixture"}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+": document overflow");
    const desktop=width>1100;
    const nav=page.locator("#workspace-navigation");
    if(!desktop){
      assert.equal(await nav.isVisible(),false,"closed drawer must be hidden");
      const menu=page.getByRole("button",{name:"Menu",exact:true});
      // Tab from body, never click or focus the menu programmatically.
      for(let i=0;i<20;i++){await page.keyboard.press("Tab");if(await menu.evaluate(e=>document.activeElement===e))break;}
      assert.ok(await menu.evaluate(e=>document.activeElement===e),"keyboard reaches menu");
      await page.keyboard.press("Enter");
      const dialog=page.getByRole("dialog",{name:"RYTHM workspace navigation"});
      await dialog.waitFor();
      const close=dialog.getByRole("button",{name:"Close navigation",exact:true});
      await close.waitFor();
      try {
        await page.waitForFunction(()=>document.querySelector("#workspace-navigation")?.contains(document.activeElement),{},{timeout:5000});
      } catch(error) {
        console.error("W20 initial focus diagnostics",await page.evaluate(()=>({active:document.activeElement?.outerHTML.slice(0,180),drawerInert:document.querySelector("#workspace-navigation")?.inert,closeVisibility:getComputedStyle(document.querySelector(".product-nav-close")).visibility,closeDisplay:getComputedStyle(document.querySelector(".product-nav-close")).display})));
        await page.screenshot({path:out+"/"+width+"-focus-failure.png"});
        throw error;
      }
      assert.ok(await dialog.evaluate(e=>e.contains(document.activeElement)),"focus enters drawer, including valid dialog focus fallback");
      for(let i=0;i<25;i++){await page.keyboard.press("Tab");assert.ok(await dialog.evaluate(e=>e.contains(document.activeElement)),"Tab stays inside drawer");}
      for(let i=0;i<25;i++){await page.keyboard.press("Shift+Tab");assert.ok(await dialog.evaluate(e=>e.contains(document.activeElement)),"reverse Tab stays inside drawer");}
      await page.screenshot({path:out+"/"+width+"-drawer.png"});
      if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({path:axePath});
      const opened=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}));
      reports.push({width,state:"drawer-open",violations:opened.violations,incomplete:opened.incomplete});
      await page.keyboard.press("Escape");
      await nav.waitFor({state:"hidden"});
      await page.waitForFunction(()=>document.activeElement?.matches(".app-mobile-header button"),{},{timeout:5000});
      assert.ok(await menu.evaluate(e=>document.activeElement===e),"Escape restores focus");
      const bottom=page.getByRole("navigation",{name:"Mobile workspace navigation"});
      assert.equal(await bottom.getByRole("link",{name:"Customers",exact:true}).getAttribute("href"),"/crm");
    }else{
      assert.equal(await nav.getByRole("link",{name:"Meetings",exact:true}).getAttribute("href"),"/meetings");
      assert.equal(await nav.getByRole("link",{name:"Billing",exact:true}).getAttribute("href"),"/billing");
    }
    assert.equal(await page.getByRole("link",{name:"Admin",exact:true}).count(),0,"non-admin cannot see Admin navigation");
    assert.equal(await page.getByRole("complementary",{name:"Active company setup guide"}).count(),0,"guide must not auto-open");
    await page.screenshot({path:out+"/"+width+"-workspace.png",fullPage:true});
    if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({path:axePath});
    const result=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}));
    reports.push({width,state:"workspace",violations:result.violations,incomplete:result.incomplete});
    assert.deepEqual(errors,[]);
    await context.close();
  }
  assert.deepEqual(reports.flatMap(r=>r.violations.map(v=>({width:r.width,state:r.state,id:v.id,impact:v.impact}))),[],"axe WCAG violations require review");
  console.log("W20 component browser checks passed: 390/768/1440, keyboard drawer, focus restore, direct nav, axe. Full journey remains separate.");
}finally{
  writeFileSync(out+"/axe.json",JSON.stringify(reports,null,2));
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";

const baseline = "ada1b31cf1a44df2b73d4993e36d000116749f91";
const candidate = execFileSync("git", ["rev-parse","HEAD"], {encoding:"utf8"}).trim();
const get = (version,path) => version==="baseline" ? execFileSync("git",["show",baseline+":"+path],{encoding:"utf8",maxBuffer:10*1024*1024}) : readFileSync(path,"utf8");
const navPath="components/product-nav/ProductNav.tsx";
const cssPaths=["app/globals.css","app/experience.css","app/project-portfolio.css","app/ui-consistency.css","app/interactions.css","app/mobile-workspace.css","app/customer-management.css","app/mobile-navigation-footer.css","app/workspace-form-hardening.css","app/communication-center.css","app/native-mailbox.css","app/company-operations.css","app/finance-center.css","app/crm-center.css","app/admin-studio.css","app/connection-flight-deck.css","app/workspace-flight-deck-hotfix.css","app/workspace-mobile-hardening-v2.css"];
// Isolated comparison: actual ProductNav and CSS from each revision; unchanged
// shared dependencies, stub Next transport, no backend or real accounts.
const stubs={
  "next/link":'import React from "react"; export default function Link({children,...props}){return <a {...props}>{children}</a>}',
  "next/image":'import React from "react"; export default function Image({priority,unoptimized,...props}){return <img {...props}/>}',
  "next/navigation":'export function usePathname(){return window.location.pathname;} export function useRouter(){return {push(path){window.location.assign(path)},replace(path){window.location.replace(path)}};}'
};
async function fixture(version){
  const bundle=await build({stdin:{contents:`
import React from "react";import {createRoot} from "react-dom/client";
import ProductNav from "./components/product-nav/ProductNav";
const access={active:true,agentStudio:true,templates:true,companyBuilder:true,companyLaunch:true,platformAdmin:false};
createRoot(document.getElementById("root")).render(<div className="app-workspace"><ProductNav access={access} organization={null}/><div className="app-stage"><main className="command-shell"><h1 data-fixture-route={window.location.pathname}>Workspace fixture</h1></main></div></div>);
`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"w20-comparison-fixture",setup(b){b.onResolve({filter:/^next\/(link|image|navigation)$/},args=>({path:args.path,namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"tsx",contents:stubs[args.path],resolveDir:process.cwd()}));b.onLoad({filter:/ProductNav\.tsx$/},args=>({loader:"tsx",contents:get(version,navPath),resolveDir:process.cwd()+"/components/product-nav"}));}}]});
  const css=cssPaths.map(path=>get(version,path)).join("\n");
  const server=createServer((req,res)=>{
    if(req.url==="/bundle.js"){res.setHeader("Content-Type","application/javascript");res.end(bundle.outputFiles[0].text);return;}
    if(req.url?.startsWith("/brand/")){res.setHeader("Content-Type","image/svg+xml");res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><rect width="100" height="20" fill="#64748b"/></svg>');return;}
    res.setHeader("Content-Type","text/html");res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>W20 comparison fixture</title><style>'+css+'</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return {server,origin:"http://127.0.0.1:"+server.address().port};
}
const fixtures={};let browser;
const rows=[];const out="test-results/w20-comparison";
mkdirSync(out,{recursive:true});
try {
  for(const version of ["baseline","candidate"]) fixtures[version]=await fixture(version);
  browser=await chromium.launch({headless:true,channel:process.env.CRM_BROWSER_CHANNEL||undefined});
  for(const [width,height] of [[390,844],[768,1024],[1440,900]]) {
    for(const route of ["/crm","/company","/projects"]){
      for(let trial=0;trial<6;trial++){
        for(const version of (trial%2===0?["baseline","candidate"]:["candidate","baseline"])){
          const {origin}=fixtures[version];
          const context=await browser.newContext({viewport:{width,height},reducedMotion:"reduce"});
          try{
            await context.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
            const page=await context.newPage();
            await page.goto(origin+"/home");
            await page.locator('[data-fixture-route="/home"]').waitFor();
            await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
            const mobile=width<=1100;
            const bottom=page.locator('.app-mobile-bottom a[href="'+route+'"]');
            const drawer=page.locator('#workspace-navigation a[href="'+route+'"]');
            let actions=0;
            const direct=mobile&&await bottom.count()>0&&await bottom.isVisible();
            const t0=performance.now();
            if(direct){await bottom.click();actions++;}
            else {
              if(mobile){await page.getByRole("button",{name:"Menu",exact:true}).click();actions++;}
              await drawer.click();actions++;
            }
            await page.waitForURL(u=>u.pathname===route);
            await page.locator('[data-fixture-route="'+route+'"]').waitFor();
            const elapsedMs=Math.round(performance.now()-t0);
            if(trial>0) rows.push({version,width,route,trial,actions,elapsedMs});
            assert.equal(actions,mobile&&version==="baseline"&&route==="/crm"?2:1);
          }finally{await context.close();}
        }
      }
    }
  }
  assert.equal(rows.length,90);
  const median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)];
  const summaries=[];
  for(const width of [390,768,1440])for(const route of ["/crm","/company","/projects"]){
    const group={width,route};
    for(const version of ["baseline","candidate"]){
      const samples=rows.filter(r=>r.version===version&&r.width===width&&r.route===route);
      group[version]={actions:samples[0].actions,medianMs:median(samples.map(r=>r.elapsedMs)),samplesMs:samples.map(r=>r.elapsedMs)};
    }
    summaries.push(group);
  }
  writeFileSync(out+"/comparison.json",JSON.stringify({baseline,candidate,scope:"real ProductNav/CSS, local fixture navigation; automated timing only, not human time-to-value or backend performance",summaries,rows},null,2));
  console.log("W20 comparison: "+JSON.stringify(summaries));
}finally{
  if(browser)await browser.close();
  for(const f of Object.values(fixtures))await new Promise(r=>f.server.close(r));
}

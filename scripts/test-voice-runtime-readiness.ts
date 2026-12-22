import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runAgentDetailed } from "../lib/ai/agent-provider";
import { executeAiRequest } from "../lib/ai/request-gateway";
import type { AiGatewayRequest } from "../lib/ai/gateway-contracts";
import type { TenantAiPolicy } from "../lib/ai/routing-types";
import { voiceAgentPolicy, voiceInferenceReadiness, voiceInferenceFeature, voiceInferenceMaxOutputTokens } from "../lib/meetings/voice-inference-policy";

const model="gpt-4.1-mini";
const tenant:TenantAiPolicy={allowedTiers:["luna","terra","sol"],aiBudgetLimit:2,advancedReasoningAllowed:true,userPermissions:["read"]};
const allowance=.035;
const envKeys=Object.keys(process.env).filter(key=>/^RYTHM_MODEL_(LUNA|TERRA|SOL)/.test(key));
function fixture(registered:boolean) {
  for(const key of new Set([...envKeys,...Object.keys(process.env).filter(k=>/^RYTHM_MODEL_(LUNA|TERRA|SOL)/.test(k))])) delete process.env[key];
  process.env.VERCEL_ENV="preview"; process.env.OPENAI_API_KEY="synthetic-no-egress";
  if(registered) Object.assign(process.env,{RYTHM_MODEL_LUNA:model,RYTHM_MODEL_LUNA_INPUT_COST_PER_MILLION_USD:"0.4",RYTHM_MODEL_LUNA_OUTPUT_COST_PER_MILLION_USD:"1.6"});
}
function request(params:Partial<AiGatewayRequest> = {}):AiGatewayRequest {
  return {organizationId:"00000000-0000-4000-8000-000000000001",actor:{type:"agent"},feature:voiceInferenceFeature,
    systemInstructions:"Answer the chair question as a brief professional proposal, using authorized context only.",prompt:JSON.stringify({chairTurn:"T1",turns:[{speaker:"Chair",text:"What is your idea?"}]}),
    agentPolicy:voiceAgentPolicy(model,allowance),tenantPolicy:tenant,mode:"task",maxOutputTokens:voiceInferenceMaxOutputTokens,
    legacyFallback:{provider:"openai",model,reason:"compatibility"},telemetryPolicy:"required",...params};
}
async function exercise(params:Partial<AiGatewayRequest>={}, rejectClaim=false){
  const events:string[]=[];
  const records: {success:boolean;errorClass?:string|null}[]=[];
  const run=executeAiRequest(request({...params,onRoutingDecision:async()=>{events.push("claim");if(rejectClaim)throw new Error("Voice turn reservation rejected.");}}),{
    loadRollout:async()=>({mode:"off",source:"default",policyVersion:"test",killSwitchActive:false,reasonCodes:["missing_configuration","safe_fallback_off"]}),
    telemetryWriter:async row=>{records.push({success:row.success,errorClass:row.errorClass});},
    execute: input=>runAgentDetailed(input,provider=>({id:provider,generateSystemInstruction:async()=>"unused",execute:async concrete=>{
      events.push("adapter");assert.equal(concrete.model,model);return {outputText:'{"kind":"proposal","speech":"I suggest checking a sample.","references":[],"evidence_claims":[]}',providerLatencyMs:1};
    }}))});
  return {run,events,records};
}
test("deployed incident config denies before capture and gateway claim/adapter",async()=>{
  fixture(false); assert.equal(voiceInferenceReadiness(model,"preview",tenant,allowance)?.code,"voice_model_unregistered");
  const {run,events,records}=await exercise(); await assert.rejects(run,{code:"policy_denied"});assert.deepEqual(events,[]);assert.equal(records[0].errorClass,"policy_denied");
});
test("aligned preview registry permits preflight and real gateway using substituted adapter",async()=>{
  fixture(true);assert.equal(voiceInferenceReadiness(model,"preview",tenant,allowance),null);
  const {run,events,records}=await exercise();assert.match((await run).outputText,/checking a sample/);assert.deepEqual(events,["claim","adapter"]);assert.equal(records[0].success,true);
});
test("tenant denial, disabled model, missing key and invalid pricing fail closed",()=>{
  fixture(true);assert.equal(voiceInferenceReadiness(model,"preview",{...tenant,allowedTiers:["terra"]},allowance)?.code,"voice_model_policy_denied");
  assert.equal(voiceInferenceReadiness(model,"preview",tenant,0)?.code,"voice_model_policy_denied");
  process.env.RYTHM_MODEL_LUNA_ENABLED="false";assert.equal(voiceInferenceReadiness(model,"preview",tenant,allowance)?.code,"voice_model_unavailable");
  delete process.env.RYTHM_MODEL_LUNA_ENABLED;process.env.RYTHM_MODEL_LUNA_INPUT_COST_PER_MILLION_USD="0";assert.equal(voiceInferenceReadiness(model,"preview",tenant,allowance)?.code,"voice_model_pricing_missing");
  fixture(true);delete process.env.OPENAI_API_KEY;assert.equal(voiceInferenceReadiness(model,"preview",tenant,allowance)?.code,"voice_provider_unavailable");
});
test("exact oversized input is denied before reservation; failed reservation blocks adapter",async()=>{
  fixture(true);const over=await exercise({prompt:"a".repeat(60_000)});await assert.rejects(over.run,{code:"policy_denied"});assert.deepEqual(over.events,[]);
  const rejected=await exercise({},true); await assert.rejects(rejected.run);assert.deepEqual(rejected.events,["claim"]);
});
test("capture and server start share readiness; typed turns share gateway; voice exit never schedules text",()=>{
  const route=readFileSync("app/api/meetings/voice/route.ts","utf8");const client=readFileSync("app/(app)/meetings/room/VoiceMeeting.tsx","utf8");const exit=readFileSync("app/api/meetings/continue-detached/route.ts","utf8");
  assert.ok(route.indexOf("const readiness = voiceInferenceReadiness")<route.indexOf('step("start"'));
  assert.match(route,/onRoutingDecision: async \(\) => \{ await claimTurn\(\)/);
  assert.ok(client.indexOf('"budget",{},false,preflight.signal')<client.indexOf('await navigator.mediaDevices.getUserMedia'));
  assert.match(client,/function submitTyped[\s\S]*?void respond\(run,floor,text.trim\(\),false\)/);
  assert.match(client,/!error.retryable\) \{ await stop\(error.message\)/);
  assert.ok(exit.indexOf('resolved.meeting.meeting_mode === "voice"')<exit.indexOf('after(async'));
});

test('typed pilot is preview-only, requires a fresh capped session and never renews automatically',async()=>{
  const {readFile}=await import('node:fs/promises');
  const folder='app/(app)/meetings/room/';
  const page=await readFile(folder+'page.tsx','utf8');
  const client=await readFile(folder+'VoiceMeeting.tsx','utf8');
  assert.match(page,/typedPilot=\{voiceEnabled && process\.env\.VERCEL_ENV === "preview" && process\.env\.NEXT_PUBLIC_SUPABASE_URL === "https:\/\/viqjdgohtxqkrdgwtull\.supabase\.co"\}/);
  assert.match(client,/if \(typedOnly && !typedPilot\) return/);
  assert.match(client,/typedOnly && \(result.budget.cap > 1 \|\| result.budget.used !== 0\)/);
  assert.match(client,/typedOnly \? audioContext.createMediaStreamDestination\(\).stream\s*: await navigator.mediaDevices.getUserMedia/);
  assert.match(client,/if \(!typedOnly\) run.silenceTimer/);
  assert.match(client,/Typed pilot time limit reached[\s\S]{1,60}return;\s*\}\s*const renew/);
});

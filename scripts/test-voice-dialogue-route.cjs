/* eslint-disable @typescript-eslint/no-require-imports -- The CommonJS loader hook substitutes only external dependencies before loading the real route. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");

test("Voice POST controls, quick replies, grounded quality gates and failure paths",async()=>{
  const id=randomUUID(), eventId=randomUUID();
  let evidence=[], calls=[], inference=[], spoken=[], denied=false, blocked=false, rejectClaim=false, responseDraft;
  const agents=["Planner","Designer","Reviewer"].map((name,i)=>({
    session_role:i===0?"facilitator":"advisor",
    agents:{id:randomUUID(),name,display_name:name,agent_code:"A-"+i,role_title:["Operations Lead","Research Lead","Risk Lead"][i]}
  }));
  const dbTables={
    meeting_agent_sessions:{id,project_id:id,meeting_id:id,language:"English",decision_question:"How shall we plan a trial?"},
    meetings:{id,title:"Editorial trial",agenda:["Choose the test team","Prepare the checklist"]},
    projects:{id},meeting_agent_participants:agents,
    meeting_voice_runs:{floor_id:eventId,used_agents:[],auto_floor:false},
    meeting_voice_agenda_progress:{agenda_index:0},
    meeting_agent_messages:[]
  };
  function row(turn_index,content,speaker_type="human_ceo",overrides={}){
    return {turn_index,content,speaker_type,message_type:speaker_type==="human_ceo"?"ceo_contribution":"voice_turn",round_no:1,voice_event_id:randomUUID(),...overrides};
  }
  function history(rows){ dbTables.meeting_agent_messages=[...rows].reverse(); }
  const db={
    from(t){
      const p=new Proxy({}, {get:(_,key)=>key==="then"?resolve=>resolve({data:dbTables[t],error:blocked&&t==="meeting_voice_agenda_progress"}):()=>p});
      return p;
    },
    async rpc(n,x){
      if(n==="meeting_project_evidence") {calls.push(["evidence"]);return {data:evidence};}
      if(n==="meeting_voice_chair_command"){
        calls.push(["command",x.p_command]);return {data:{ok:true,command:x.p_command,agendaIndex:1,agendaCount:2}};
      }
      calls.push([x.p_action,x.p]);
      if(x.p_action==="human"){
        const message=row(99,x.p.content,"human_ceo",{voice_event_id:eventId});
        dbTables.meeting_agent_messages.unshift(message);
        dbTables.meeting_voice_runs.addressed_agent=x.p.agentId;
        return {data:{ok:true,message}};
      }
      if(x.p_action==="claim" && rejectClaim) return {data:{error:"Voice state changed"}};
      return {data:{ok:true,continue:true}};
    }
  };
  const mocks={
    "next/server":{NextResponse:Response},
    "api-organization-context":{resolveOwnerApiOrganizationContext:async()=>denied?{ok:false,status:403,error:"Denied"}:{ok:true,user:{id},supabase:db,organizationId:id,entitlement:{}}},
    "production-path-policy":{buildProductionTenantPolicy:()=>({aiBudgetLimit:1})},
    "voice-config":{voicePilotEnabled:()=>true},
    "runtime-config":{getRuntimeConfig:()=>({dryRunModel:"mock",openAIConfigured:true,agentExecutionEnabled:true,monthlyAiBudgetUsd:1})},
    "supabase/server":{createServerSupabaseClient:()=>db},
    "voice-inference-policy":{voiceAgentPolicy:()=>({}),voiceInferenceReadiness:()=>null},
    discovery:{readMeetingFindings:async()=>[]},
    "request-gateway":{executeAiRequest:async input=>{
      await input.onRoutingDecision();inference.push(input);
      return {outputText:JSON.stringify(input.responseSchema?.name==="boardroom_suggestion" ? {kind:responseDraft.kind,speech:responseDraft.speech} : responseDraft)};
    }},
    "voice-openai":{openVoicePcm:async text=>{spoken.push(text);return new Response(new Uint8Array(3840)).body}}
  };
  const nativeLoad=Module._load;
  Module._load=function(x,...args){for(const [k,v] of Object.entries(mocks))if(x.endsWith(k))return v;return nativeLoad.call(this,x,...args)};
  let route;
  try { route=require("../app/api/meetings/voice/route.ts"); } finally { Module._load=nativeLoad; }
  async function run(content,extras={}){
    calls=[];inference=[];spoken=[];
    const res=await route.POST(new Request("https://localhost",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({action:"human",sessionId:id,connectionId:id,eventId,pcm:true,reply:true,content,...extras})}));
    return {status:res.status,body:await res.text()};
  }
  // Existing authenticated, idempotent SQL RPC receives the command; model never decides it.
  for(const [text,command] of [["Okay, let's move on to the next slide.","next_slide"],["OK, go on.","resume"],["End discussion","end_discussion"]]){
    history([]);
    assert.equal(JSON.parse((await run(text)).body).command,command);
    assert.deepEqual(calls.map(x=>x[0]),["human","command"]);
    assert.equal(inference.length,0);assert.equal(spoken.length,0);
  }
  history([row(1,"Which teams should help with the trial?")]);
  assert.match((await run("Can you hear me?")).body,/pcmEnd/);
  assert.match(spoken[0],/hear you.*previous question/);
  assert.equal(inference.length,0);assert(!calls.some(c=>c[0]==="evidence"));
  assert.equal(calls.find(c=>c[0]==="claim")[1].charge,0.025);
  history([]);
  assert.match((await run("I think we can end the meeting.")).body,/pcmEnd/);
  assert.match(spoken[0],/Shall we stop/);assert.equal(inference.length,0);
  assert(!calls.some(c=>c[0]==="command"));
  history([]);
  assert.match((await run("Next slide",{uncertain:true})).body,/pcmEnd/);
  assert.equal(inference.length,0);assert(!calls.some(c=>c[0]==="command"));
  history([row(1,"Which teams should join?"),row(2,"My suggestion: Ask Operations to organize the trial.","agent",{agent_id:agents[0].agents.id})]);
  responseDraft={kind:"proposal",speech:"Ask Research to define a comparison test and include Design to review the findings.",references:[],evidence_claims:[]};
  assert.match((await run("And how about Designer? What's your opinion?")).body,/pcmEnd/);
  assert.equal(inference.length,1);assert.equal(inference[0].actor.agentId,agents[1].agents.id);
  assert.equal(JSON.parse(inference[0].prompt).followUpSubject,"Which teams should join?");
  assert.match(inference[0].systemInstructions,/measurement, comparison or test/);
  history([row(1,"How do we begin?"),row(2,"My suggestion: Review the checklist.","agent",{agent_id:agents[0].agents.id})]);
  responseDraft={kind:"proposal",speech:"Review the checklist.",references:[],evidence_claims:[]};
  const repeated=await run("What is the next step?");
  assert.equal(inference.length,2);assert.equal(spoken.length,0);
  assert.match(repeated.body,/Response validation failed/);
  const fact="The synthetic launch is scheduled for April.";
  evidence=[{id:"synthetic-doc",title:"Synthetic launch note",content:fact}];
  history([row(1,"When is the launch?"),row(2,fact+"\n[Sources: Synthetic launch note]","agent",{agent_id:agents[0].agents.id})]);
  responseDraft={kind:"response",speech:"",references:["D1"],evidence_claims:[{claim:fact,source_document_id:"D1",source_excerpt:fact}]};
  const echoed=await run("What is the launch date?");
  assert.match(echoed.body,/Response validation failed/);assert.equal(spoken.length,0);
  assert.equal(inference.length,2);
  assert.equal(JSON.parse(inference[0].prompt).evidence[0].text,fact);
  history([row(1,"When is the launch?"),row(2,fact+"\n[Sources: Synthetic launch note]","agent",{agent_id:agents[0].agents.id})]);
  assert.match((await run("Please repeat the launch date.")).body,/pcmEnd/);
  assert.equal(spoken[0],fact);
  evidence=[];
  history([]);rejectClaim=true;
  const blockedClaim=await run("Hello");
  assert.equal(spoken.length,0);assert.equal(inference.length,0);assert.equal(blockedClaim.status,409);
  rejectClaim=false;blocked=true;history([]);
  assert.equal((await run("Hello")).status,503);assert.equal(spoken.length,0);
  blocked=false;denied=true;
  assert.equal((await run("Next slide")).status,403);assert.equal(calls.length,0);
});

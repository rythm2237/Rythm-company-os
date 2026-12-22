import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { estimateMeetingModes, voiceMinimumBudget } from "../lib/meetings/meeting-cost";
import { getRuntimeConfig } from "../lib/runtime-config";
import { streamVoiceAudio } from "../lib/meetings/voice-audio-stream";
import { voicePilotEnabled } from "../lib/meetings/voice-config";
import { PGlite } from "@electric-sql/pglite";
import { addressedAgent, clarifyVoiceSpeech, evidenceQuery, requiresVoiceClarification, nextVoiceAgent, parseVoiceReply, voiceForAgent, type VoiceAgent } from "../lib/meetings/voice-turn";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [org, otherOrg, project, otherProject, foreignProject, meeting, session, chair, connection, speech, newSpeech, firstTurn, secondTurn, firstAgent, secondAgent, thirdAgent] =
  Array.from({ length: 16 }, (_, index) => id(index + 1));

const roster: VoiceAgent[] = [
  { id: firstAgent, agent_code: "B-001", name: "Retro Facilitator", display_name: "Mira", role_title: "Facilitator", purpose: "Review delivery and risks", work_style: null, session_role: "synthesizer" },
  { id: secondAgent, agent_code: "D-001", name: "Delivery Planner", display_name: "Sasha", role_title: "Delivery Planner", purpose: "Coordinate rollout schedule and capacity", work_style: null, session_role: "advisor" },
  { id: thirdAgent, agent_code: "F-001", name: "Finance Agent", display_name: "Robin", role_title: "Finance Lead", purpose: "Review funding and cost estimates", work_style: null, session_role: "advisor" },
];

test("pre-entry estimates separate text model usage from the voice reservation", () => {
  const config = { ...getRuntimeConfig(), inputCostPerMillionUsd: 2, outputCostPerMillionUsd: 10 };
  const costs = estimateMeetingModes(config, 3, 2);
  assert.equal(costs.calls, 7);
  assert.equal(costs.textEstimate, 0.105);
  assert.equal(Number(costs.voiceEstimate.toFixed(2)), 0.58);
  assert.equal(voiceMinimumBudget, 0.46);
});

test("stored meeting mode defaults to text and rejects invalid values", async () => {
  const db = new PGlite();
  try {
    await db.exec("create table public.meetings (id integer primary key); insert into public.meetings values (1)");
    await db.exec(await readFile("supabase/migrations/20261215070000_meeting_mode_choice.sql", "utf8"));
    assert.deepEqual((await db.query("select meeting_mode from public.meetings where id = 1")).rows, [{ meeting_mode: "text" }]);
    await db.exec("update public.meetings set meeting_mode = 'voice' where id = 1");
    assert.deepEqual((await db.query("select meeting_mode from public.meetings where id = 1")).rows, [{ meeting_mode: "voice" }]);
    await assert.rejects(db.exec("update public.meetings set meeting_mode = 'invalid' where id = 1"), /check constraint/);
  } finally { await db.close(); }
});

test("production voice expires and is restricted to the configured test meeting and chair", (context) => {
  const values = {
    VERCEL_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: "https://dezbacyuvsdrlpmmpjht.supabase.co",
    RYTHM_MEETING_VOICE_PILOT: "true",
    RYTHM_MEETING_VOICE_ORG_ID: org,
    RYTHM_MEETING_VOICE_CHAIR_ID: chair,
    RYTHM_MEETING_VOICE_PRODUCTION_PILOT: "true",
    RYTHM_MEETING_VOICE_PRODUCTION_SESSION_ID: session,
    RYTHM_MEETING_VOICE_PRODUCTION_EXPIRES_AT: "2026-12-15T16:00:00Z",
  };
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  context.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, values);
  const clock = context.mock.method(Date, "now", () => Date.parse("2026-12-15T15:00:00Z"));
  assert.equal(voicePilotEnabled(org, chair, session), true);
  assert.equal(voicePilotEnabled(otherOrg, chair, session), false);
  assert.equal(voicePilotEnabled(org, firstAgent, session), false);
  assert.equal(voicePilotEnabled(org, chair, otherProject), false);
  assert.equal(voicePilotEnabled(org, chair), false);
  delete process.env.RYTHM_MEETING_VOICE_PRODUCTION_PILOT;
  assert.equal(voicePilotEnabled(org, chair, session), false);
  Object.assign(process.env, values, { NEXT_PUBLIC_SUPABASE_URL: "https://viqjdgohtxqkrdgwtull.supabase.co" });
  assert.equal(voicePilotEnabled(org, chair, session), false);
  process.env.VERCEL_ENV = "preview";
  assert.equal(voicePilotEnabled(org, chair, session), true);
  Object.assign(process.env, values);
  clock.mock.mockImplementation(() => Date.parse(values.RYTHM_MEETING_VOICE_PRODUCTION_EXPIRES_AT));
  assert.equal(voicePilotEnabled(org, chair, session), false);
});

test("turn selection respects the roster, direct address, relevance and prior speakers", () => {
  assert.equal(addressedAgent("Sasha, when is the rollout?", roster)?.id, secondAgent);
  assert.equal(addressedAgent("سؤال از ساشا، زمان شروع کیه؟", roster)?.id, secondAgent);
  assert.equal(nextVoiceAgent(roster, [], null, "What does funding cost?", "Review delivery and risks", "")?.id, thirdAgent);
  assert.equal(nextVoiceAgent(roster, [], secondAgent, "Review finance", "", "")?.id, secondAgent);
  assert.equal(voiceForAgent(roster[0]), "nova");
  assert.equal(voiceForAgent({ ...roster[0], display_name: "Unconfigured" }), "alloy");
  assert.equal(voiceForAgent({ ...roster[0], meeting_voice: "shimmer" }), "shimmer");
  assert.equal(addressedAgent("Hey B-001, please open.", roster)?.id, firstAgent);
  assert.equal(addressedAgent("Sashaville has a problem.", roster), undefined);
  assert.equal(nextVoiceAgent(roster, [], null, "Confirm schedule and capacity", "Rollout", "")?.id, secondAgent);
  assert.equal(nextVoiceAgent(roster, [secondAgent], secondAgent, "Follow up", "", ""), undefined);
  assert.equal(nextVoiceAgent(roster, [firstAgent], null, "Funding and cost", "", "Check the estimate")?.id, thirdAgent);
  assert.equal(requiresVoiceClarification("What do you need to confirm an unspecified new rollout date?"), true);
  assert.equal(requiresVoiceClarification("I confirm the rollout date of March 18."), false);
  assert.match(clarifyVoiceSpeech("English", "Was the rollout for another date?"), /Which date/);
  assert.match(evidenceQuery("Can you check the rollout date?", ""), /rollout OR date/);
  assert.throws(() => parseVoiceReply('{"kind":"response","speech":"It is approved.","references":["D52"]}', new Set(["D1"])), /evidence/);
  assert.equal(parseVoiceReply('{"kind":"clarify","speech":"Which date?","references":[]}', new Set()).kind, "clarify");
});

test("voice SQL isolates project evidence and persists only confirmed or interrupted turns", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role service_role; create role anon;
      create table projects(id uuid primary key,organization_id uuid);
      create table meetings(id uuid primary key,organization_id uuid,project_id uuid,status text,human_join_allowed boolean);
      create table meeting_agent_sessions(id uuid primary key,organization_id uuid,meeting_id uuid,project_id uuid,status text,
        external_research_allowed boolean,budget_cap_usd numeric,estimated_cost_usd numeric);
      create table agents(id uuid primary key,organization_id uuid,enabled boolean);
      create table meeting_agent_participants(session_id uuid,organization_id uuid,agent_id uuid,explicitly_authorized_by_ceo boolean);
      create table meeting_agent_messages(id uuid default gen_random_uuid(),organization_id uuid,meeting_id uuid,session_id uuid,
        agent_id uuid,turn_index integer,round_no integer,speaker_type text,message_type text,content text,unique(session_id,turn_index));
      create table project_documents(id uuid,organization_id uuid,project_id uuid,file_name text,confidentiality text,legal_document boolean,extraction_status text);
      create table project_document_chunks(id uuid,document_id uuid,organization_id uuid,project_id uuid,confidentiality text,content text,search_vector tsvector);
      grant select on projects,project_documents,project_document_chunks to authenticated;
      alter table project_documents enable row level security;
      create policy fixture_tenant on project_documents to authenticated using (organization_id='${org}');
      insert into projects values ('${project}','${org}'),('${otherProject}','${org}'),('${foreignProject}','${otherOrg}');
      insert into meetings values ('${meeting}','${org}','${project}','running',true);
      insert into meeting_agent_sessions values ('${session}','${org}','${meeting}','${project}','ready',false,2,0);
      insert into agents values ('${firstAgent}','${org}',true),('${secondAgent}','${org}',true),('${thirdAgent}','${otherOrg}',true);
      insert into meeting_agent_participants select '${session}','${org}',id,true from agents;
      insert into project_documents values
        ('${id(20)}','${org}','${project}','Rollout schedule','operational',false,'completed'),
        ('${id(21)}','${org}','${otherProject}','Rollout schedule','operational',false,'completed'),
        ('${id(22)}','${otherOrg}','${foreignProject}','Rollout schedule','operational',false,'completed'),
        ('${id(23)}','${org}','${project}','Rollout schedule','contract',true,'completed');
      insert into project_document_chunks
      select gen_random_uuid(),id,organization_id,project_id,confidentiality,
        'Rollout is ' || right(id::text,2),to_tsvector('simple','Rollout')
      from project_documents;
      insert into project_document_chunks values
        (gen_random_uuid(),'${id(21)}','${org}','${project}','operational','Rollout spoof',to_tsvector('simple','Rollout'));
    `);
    await db.exec(await readFile("supabase/migrations/20261212070000_meeting_voice_pilot.sql", "utf8"));
    const step = async (action: string, payload: object = {}, tenant = org, run = connection) => {
      const result = await db.query<{ result: { error?: string; continue?: boolean; message?: { message_type: string; content: string } } }>(
        "select meeting_voice_step($1,$2,$3,$4,$5,$6::jsonb) as result",
        [tenant, session, chair, run, action, JSON.stringify({ ceiling: 2, ...payload })],
      );
      return result.rows[0].result;
    };
    await db.exec("set role authenticated");
    await assert.rejects(step("start", { charge: 0.4 }), /permission denied/);
    const getEvidence = (tenantId: string, projectId: string) => db.query<{ content: string }>(
      "select content from meeting_project_evidence($1,$2,'rollout')", [tenantId, projectId],
    );
    assert.deepEqual((await getEvidence(org, project)).rows, [{ content: "Rollout is 20" }]);
    assert.deepEqual((await getEvidence(otherOrg, foreignProject)).rows, []);
    await db.exec("set role service_role");
    assert.ok((await step("start", { charge: 0.4 }, otherOrg)).error);
    assert.ok((await step("start", { charge: 3 })).error);
    assert.equal((await step("start", { charge: 0.4 })).error, undefined);
    assert.ok((await step("start", { charge: 0.4 })).error);
    assert.equal((await step("connect", { callId: "rtc_fixture" })).error, undefined);
    await step("speech", { eventId: speech, sequence: 1 });
    await step("human", { eventId: speech, content: "Please review the rollout." });
    await step("human", { eventId: speech, content: "Duplicate must not be written." });
    assert.ok((await step("claim", { eventId: speech, agentId: thirdAgent, turnId: firstTurn, charge: 0.05 })).error);
    assert.equal((await step("claim", { eventId: speech, agentId: firstAgent, turnId: firstTurn, charge: 0.05 })).error, undefined);
    assert.ok((await step("claim", { eventId: speech, agentId: secondAgent, turnId: secondTurn, charge: 0.05 })).error);
    await step("prepare", { eventId: firstTurn, content: "First delivered statement." });
    assert.equal((await step("delivered", { eventId: firstTurn })).message?.content, "First delivered statement.");
    await step("delivered", { eventId: firstTurn });
    await step("claim", { eventId: speech, agentId: secondAgent, turnId: secondTurn, charge: 0.05 });
    await step("prepare", { eventId: secondTurn, content: "Unheard material statement." });
    assert.equal((await step("speech", { eventId: newSpeech, sequence: 2 })).message?.message_type, "voice_interrupted");
    assert.ok((await step("delivered", { eventId: secondTurn })).error);
    assert.ok((await step("speech", { eventId: speech, sequence: 1 })).error);
    assert.ok((await step("claim", { eventId: speech, agentId: firstAgent, turnId: firstTurn, charge: 0.05 })).error);
    await step("human", { eventId: newSpeech, content: "Mira, can you clarify?", agentId: firstAgent });
    assert.ok((await step("claim", { eventId: newSpeech, agentId: secondAgent, turnId: firstTurn, charge: 0.05 })).error);
    const question = id(30);
    await step("claim", { eventId: newSpeech, agentId: firstAgent, turnId: question, charge: 0.05 });
    await step("prepare", { eventId: question, content: "Which date?", clarify: true });
    assert.equal((await step("delivered", { eventId: question })).continue, false);
    await step("stop");
    await db.exec("reset role");
    const messages = (await db.query<{ content: string }>("select content from meeting_agent_messages order by turn_index")).rows;
    assert.equal(messages.length, 5);
    assert.ok(messages.every(({ content }) => !/Unheard material|Duplicate must/.test(content)));
  } finally { await db.close(); }
});

test("owner-approved voice top-ups use the initial cap and cannot increase it twice on retry", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role service_role; create role anon;
      create table agents(id uuid primary key);
      create table organizations(id uuid primary key,owner_user_id uuid);
      create table organization_members(organization_id uuid,user_id uuid,role text,membership_status text);
      create table organization_entitlements(organization_id uuid,status text,ai_budget_limit numeric,starts_at timestamptz,ends_at timestamptz);
      create table meetings(id uuid primary key,organization_id uuid,project_id uuid,status text,meeting_mode text);
      create table meeting_agent_sessions(id uuid primary key,organization_id uuid,meeting_id uuid,project_id uuid,
        status text,external_research_allowed boolean,budget_cap_usd numeric,estimated_cost_usd numeric,updated_at timestamptz);
      insert into organizations values ('${org}','${chair}');
      insert into organization_members values ('${org}','${chair}','owner','active');
      insert into organization_entitlements values ('${org}','active',10,null,null);
      insert into meetings values ('${meeting}','${org}','${project}','running','voice');
      insert into meeting_agent_sessions values ('${session}','${org}','${meeting}','${project}','ready',false,2,1.9,now());
      grant select on organizations,organization_members,organization_entitlements,meetings,meeting_agent_sessions to service_role;
      grant update on meeting_agent_sessions to service_role;
    `);
    await db.exec(await readFile("supabase/migrations/20261215080000_voice_meeting_budget_topups.sql", "utf8"));
    const budget = async (request: string | null, multiplier: number | null, user = chair) => {
      const result = await db.query<{ result: { initial?: number; cap?: number; error?: string; increase?: number } }>(
        "select meeting_voice_budget($1,$2,$3,10,$4,$5) as result", [org, session, user, request, multiplier],
      );
      return result.rows[0].result;
    };
    await db.exec("set role authenticated");
    await assert.rejects(budget(speech, 0.5), /permission denied/);
    await db.exec("reset role; set role service_role");
    assert.ok((await budget(speech, 0.5, firstAgent)).error);
    assert.deepEqual(await budget(null, null), { initial: 2, cap: 2, used: 1.9, ceiling: 10, increase: null });
    assert.equal((await budget(speech, 0.5)).cap, 3);
    const retried = await budget(speech, 0.5);
    assert.equal(retried.cap, 3);
    assert.equal(retried.increase, null);
    assert.ok((await budget(speech, 2)).error);
    assert.equal((await budget(firstTurn, 1)).cap, 5);
    assert.equal((await budget(secondTurn, 2)).cap, 9);
    assert.ok((await budget(newSpeech, 1)).error);
    assert.equal((await budget(null, null)).cap, 9);
  } finally { await db.close(); }
});

test("first audio is sent while continuation is still generating", async () => {
  let completeContinuation!: (value: { speech: string; content: string }) => void;
  const continuation = new Promise<{ speech: string; content: string }>((resolve) => { completeContinuation = resolve; });
  let continuationStarted = false;
  const saved: string[] = [];
  const output = streamVoiceAudio({
    turnId: firstTurn,
    participant: { speaker: "Mira", speakerCode: "B-001" },
    opening: "Capacity comes first.",
    continuation: () => { continuationStarted = true; return continuation; },
    synthesize: async (speech) => "audio:" + speech,
    turnCurrent: async () => true,
    saveContinuation: async (content) => { saved.push(content); return true; },
    discard: async () => { assert.fail("A valid reply must not be discarded."); },
  });
  const reader = output.body!.getReader();
  const result = await reader.read();
  assert.equal(continuationStarted, true);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(result.value)), {
    speaker: "Mira", speakerCode: "B-001", audio: "audio:Capacity comes first.", content: "Capacity comes first.",
  });
  assert.deepEqual(saved, []);
  completeContinuation({ speech: "Then rollout can start.", content: "Capacity comes first. Then rollout can start." });
  const tail = await reader.read();
  assert.match(new TextDecoder().decode(tail.value), /audio:Then rollout can start/);
  const marker = await reader.read();
  assert.deepEqual(JSON.parse(new TextDecoder().decode(marker.value)), { turnId: firstTurn });
  assert.equal((await reader.read()).done, true);
  assert.deepEqual(saved, ["Capacity comes first. Then rollout can start."]);
});

test("cancelled playback does not synthesize or save a later sentence", async () => {
  const simulated = Promise.withResolvers<{ speech: string; content: string }>();
  const synthesized: string[] = [];
  let saved = false;
  const output = streamVoiceAudio({
    turnId: firstTurn,
    participant: { speaker: "Sasha", speakerCode: "V-002" },
    opening: "The capacity check comes first.",
    continuation: () => simulated.promise,
    synthesize: async (speech) => { synthesized.push(speech); return "audio"; },
    turnCurrent: async () => true,
    saveContinuation: async () => { saved = true; return true; },
    discard: async () => undefined,
  });
  const reader = output.body!.getReader();
  assert.equal((await reader.read()).done, false);
  await reader.cancel();
  simulated.resolve({ speech: "The rollout follows.", content: "The capacity check comes first. The rollout follows." });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(synthesized, ["The capacity check comes first."]);
  assert.equal(saved, false);
});

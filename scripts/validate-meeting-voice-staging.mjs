import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const staging = "https://viqjdgohtxqkrdgwtull.supabase.co";
const discoveryOnly = process.argv.includes("--discovery");
const origin = "http://localhost:3142";
assert.equal(process.env.STAGING_URL, staging);
assert.ok(process.env.STAGING_PUBLIC_KEY && process.env.STAGING_ADMIN_KEY, "Missing existing Staging Supabase credentials");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(staging, process.env.STAGING_ADMIN_KEY, options);
const cleanup = [];
let server;
let browser;
const browserDiagnostics = [];
let phase = "fixture setup";
const evidenceDir = mkdtempSync(join(tmpdir(), "rythm-voice-"));
const evidenceFile = join(evidenceDir, "source-observation");

function check(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.code ?? "request failed"}${result.error.code === "42501" ? " " + result.error.message : ""}`);
  return result.data;
}

async function tenant() {
  const org = randomUUID();
  const slug = `voice-retro-${org}`;
  const email = `${slug}@example.invalid`;
  const password = randomBytes(24).toString("base64url");
  const { user } = check(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { fixture: "meeting-voice" } }), "create synthetic identity");
  cleanup.push({ org, userId: user.id });
  check(await admin.from("organizations").insert({ id: org, name: slug, slug, owner_user_id: user.id, status: "draft" }), "create synthetic organization");
  check(await admin.from("organization_members").upsert({ organization_id: org, user_id: user.id, role: "owner", membership_status: "active" }), "create synthetic membership");
  check(await admin.from("organization_entitlements").insert({
    organization_id: org, product_code: "ready_company", status: "active", plan_code: "voice_synthetic", base_price: 0,
    ai_budget_limit: 2, max_ai_cost_per_request: 0.5,
  }), "create synthetic entitlement");
  const client = createClient(staging, process.env.STAGING_PUBLIC_KEY, options);
  const { session } = check(await client.auth.signInWithPassword({ email, password }), "authenticate synthetic owner");
  check(await client.rpc("set_active_organization", { target_org_id: org }), "select synthetic organization");
  return { org, userId: user.id, client, session };
}

async function project(owner, code, fact) {
  const id = randomUUID();
  check(await owner.client.from("projects").insert({
    id, organization_id: owner.org, project_code: code, name: `Synthetic ${code}`, status: "planning",
    engagement_type: "internal", primary_manager_user_id: owner.userId, created_by_user_id: owner.userId,
  }), "create synthetic project");
  const document = randomUUID();
  check(await owner.client.from("project_documents").insert({
    id: document, organization_id: owner.org, project_id: id, file_name: "Rollout schedule.txt",
    storage_path: `${owner.org}/${id}/${document}/rollout.txt`, extraction_status: "completed",
    uploaded_by_user_id: owner.userId,
  }), "create synthetic evidence document");
  check(await owner.client.from("project_document_chunks").insert({
    organization_id: owner.org, project_id: id, document_id: document, chunk_index: 0, content: fact,
  }), "create synthetic evidence chunk");
  return { id, document };
}

async function createMeeting(owner, projectId) {
  const meeting = randomUUID();
  const session = randomUUID();
  const roster = [
    { agent_code: "B-001", name: "Mira", role_title: "Executive Orchestrator", purpose: "Facilitate the retrospective and confirm the rollout date from the approved schedule." },
    { agent_code: "V-002", name: "Sasha", role_title: "Delivery Planner", purpose: "Discuss the rollout dependency, schedule and downstream handoff once Mira has confirmed the date." },
    { agent_code: "V-003", name: "Robin", role_title: "Finance Lead", purpose: "Speak only about budget or invoice evidence. Pass when there is no relevant finance input." },
  ].map((agent) => ({ ...agent, id: randomUUID(), organization_id: owner.org, enabled: true }));
  check(await admin.from("agents").insert(roster), "create synthetic Rythm agent roster");
  check(await admin.from("meetings").insert({
    id: meeting, organization_id: owner.org, project_id: projectId, title: "Synthetic voice rollout retrospective",
    purpose: "Review the rollout schedule, dependencies and unresolved questions.", status: "running", meeting_mode: "voice", started_at: new Date().toISOString(),
    agenda: ["Confirm rollout date", "Review delivery dependency"], human_join_allowed: true, created_by_user_id: owner.userId,
  }), "create synthetic meeting");
  check(await admin.from("meeting_agent_sessions").insert({
    id: session, organization_id: owner.org, meeting_id: meeting, project_id: projectId,
    decision_question: "What is the rollout date and which dependency should the team review?", budget_cap_usd: 2,
  }), "create synthetic meeting session");
  check(await admin.from("meeting_agent_participants").insert(roster.map((agent, index) => ({
    organization_id: owner.org, session_id: session, agent_id: agent.id, seat_order: index + 1,
    session_role: index === 0 ? "synthesizer" : "advisor", explicitly_authorized_by_ceo: true,
  }))), "authorize synthetic agents");
  return { meeting, session };
}

async function seedDiscovery(owner, current, source) {
  const currentDepartment = randomUUID();
  const sourceDepartment = randomUUID();
  check(await admin.from("departments").insert([
    { id: currentDepartment, organization_id: owner.org, name: "Synthetic Delivery" },
    { id: sourceDepartment, organization_id: owner.org, name: "Synthetic Supply" },
  ]), "create synthetic departments");
  const base = { organization_id: owner.org, recorded_on: "2026-12-12", system_key: "warehouse", work_key: "capacity",
    starts_on: "2027-03-15", ends_on: "2027-03-20", title: "Rollout readiness", record_status: "active" };
  const shared = { ...base, project_id: source.id, department_id: sourceDepartment, shared_with_project_id: current.id };
  const local = { ...base, project_id: current.id, department_id: currentDepartment };
  const dependency = randomUUID();
  check(await admin.from("meeting_discovery_records").insert([
    { ...local, kind: "work_in_progress", finding: "Verify rollout readiness for the warehouse capacity check." },
    { ...local, kind: "decision", work_key: "rollout-date", starts_on: "2027-03-18", record_status: "approved", finding: "Current rollout date locked." },
    { ...shared, id: dependency, kind: "dependency", record_status: "approved", title: "Scanner calibration sign-off",
      finding: "Synthetic Supply must deliver scanner calibration sign-off before the warehouse capacity check. DISCOVERY_DEPENDENCY_CANARY" },
    { ...shared, kind: "work_in_progress", title: "Concurrent readiness check", finding: "Supply is already evaluating the same warehouse capacity work." },
    { ...shared, kind: "decision", work_key: "rollout-date", starts_on: "2027-03-19", record_status: "proposed", title: "Alternative source rollout",
      finding: "Supply has proposed March 19 for its own rollout. DISCOVERY_PROPOSAL_CANARY" },
    { ...shared, kind: "dependency", system_key: "billing", finding: "Same title for an unrelated billing system. DISCOVERY_MISLEADING_CANARY" },
    { ...shared, kind: "dependency", shared_with_project_id: null, finding: "Private source note. DISCOVERY_PRIVATE_CANARY" },
  ], { defaultToNull: false }), "seed explicitly shared and private synthetic project records");
  return dependency;
}

async function authCookies(context, owner) {
  const value = "base64-" + Buffer.from(JSON.stringify(owner.session)).toString("base64url");
  const name = "sb-viqjdgohtxqkrdgwtull-auth-token";
  const chunks = value.match(/.{1,3000}/g);
  await context.addCookies(chunks.map((chunk, index) => ({ name: chunks.length === 1 ? name : `${name}.${index}`, value: chunk, url: origin })));
}

async function launch(owner, key) {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "localhost", "--port", "3142"], {
    stdio: "ignore",
    env: {
      ...process.env, NEXT_PUBLIC_SUPABASE_URL: staging, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.STAGING_PUBLIC_KEY,
      SUPABASE_SERVICE_ROLE_KEY: process.env.STAGING_ADMIN_KEY, RYTHM_MEETING_VOICE_PILOT: "true",
      RYTHM_MEETING_DISCOVERY_PILOT: discoveryOnly ? "true" : "false",
      RYTHM_MEETING_VOICE_ORG_ID: owner.org, RYTHM_MEETING_VOICE_CHAIR_ID: owner.userId,
      RYTHM_AGENT_EXECUTION_ENABLED: "true", RYTHM_EXTERNAL_ACTIONS_ENABLED: "false",
      RYTHM_MONTHLY_AI_BUDGET_USD: "2", RYTHM_DRY_RUN_MODEL: "gpt-4.1-mini", RYTHM_MODEL_LUNA: "gpt-4.1-mini",
      OPENAI_API_KEY: key, ANTHROPIC_API_KEY: "", GEMINI_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1",
      VOICE_STAGING_EVIDENCE_FILE: evidenceFile,
      NODE_OPTIONS: "--import ./scripts/fixtures/meeting-voice-egress.mjs",
    },
  });
  for (let attempt = 0; attempt < 75; attempt++) {
    if (server.exitCode !== null) throw new Error("Staging test web process exited.");
    if (await fetch(origin + "/login", { signal: AbortSignal.timeout(2000) }).then((result) => result.ok, () => false)) return;
    await delay(1000);
  }
  throw new Error("Staging test web process did not become ready.");
}

async function browserPage(owner) {
  const context = await browser.newContext();
  await authCookies(context, owner);
  await context.addInitScript(() => {
    const audio = new AudioContext();
    window.voiceEvents = [];
    const createChannel = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      const channel = createChannel.apply(this, args);
      channel.addEventListener("message", ({ data }) => {
        try {
          const event = JSON.parse(data);
          window.voiceEvents.push({ type: event.type, item: event.item_id, code: event.error?.code });
        } catch { /* Diagnostic observer only. */ }
      });
      return channel;
    };
    const destination = audio.createMediaStreamDestination();
    window.voiceMicrophones = [];
    window.voiceTimes = {};
    const pauseAudio = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function (...args) {
      const wasPlaying = !this.paused;
      const result = pauseAudio.apply(this, args);
      if (wasPlaying && this.paused) window.voiceTimes.pausedAt = performance.now();
      return result;
    };
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.denyVoiceMic) throw new DOMException("Test permission denial", "NotAllowedError");
      await audio.resume();
      const stream = destination.stream.clone();
      window.voiceMicrophones.push(...stream.getAudioTracks());
      return stream;
    };
    window.speakVoiceFixture = async (samples) => {
      const buffer = await audio.decodeAudioData(Uint8Array.from(atob(samples), (char) => char.charCodeAt(0)).buffer);
      const input = audio.createBufferSource();
      input.buffer = buffer;
      input.connect(destination);
      const startAt = performance.now();
      window.voiceTimes.inputStart = startAt;
      input.start();
    };
  });
  const page = await context.newPage();
  page.on("response", async (response) => {
    if (new URL(response.url()).pathname !== "/api/meetings/voice") return;
    const action = response.request().postDataJSON().action;
    const status = response.status();
    const error = status >= 400 ? await response.json().then((value) => value.error, () => undefined) : undefined;
    browserDiagnostics.push({ action, status, error });
  });
  return { page, context };
}

async function speak(page, text, highFidelity = false) {
  let wav;
  if (highFidelity) {
    // Generate a clear synthetic speaker for the ambiguity test. The browser still sends
    // real WebRTC media to the app's independently configured transcription connection.
    const response = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.STAGING_OPENAI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini-tts", input: text, voice: "cedar", response_format: "wav" }),
    });
    assert.ok(response.ok, `Synthetic microphone audio could not be generated: HTTP ${response.status}`);
    wav = Buffer.from(await response.arrayBuffer());
  } else {
    wav = execFileSync("espeak-ng", ["-v", "en-us", "-s", "150", "--stdout", text]);
  }
  await page.evaluate((audio) => window.speakVoiceFixture(audio), wav.toString("base64"));
}

try {
  const owner = await tenant();
  const foreign = await tenant();
  const current = await project(owner, "RETRO-A", "Approved rollout is March 18. Delivery depends on a warehouse capacity check before rollout. ALLOWED_ROLLOUT_CANARY.");
  const sibling = await project(owner, "RETRO-B", "Approved rollout is November 29. SIBLING_ROLLOUT_CANARY.");
  const crossTenant = await project(foreign, "RETRO-C", "Approved rollout is January 27. FOREIGN_ROLLOUT_CANARY.");
  const room = await createMeeting(owner, current.id);
  const roomUrl = origin + `/meetings/room?meeting=${room.meeting}&session=${room.session}`;
  phase = "authenticated staging source isolation";
  const evidence = check(await owner.client.rpc("meeting_project_evidence", { p_org: owner.org, p_project: current.id, p_query: "rollout" }), "read permitted project evidence");
  assert.equal(evidence.length, 1);
  assert.match(evidence[0].content, /ALLOWED_ROLLOUT_CANARY/);
  const foreignEvidence = check(await owner.client.rpc("meeting_project_evidence", { p_org: foreign.org, p_project: crossTenant.id, p_query: "rollout" }), "read unauthorized organization evidence");
  assert.deepEqual(foreignEvidence, []);
  assert.ok(!evidence.some((doc) => /SIBLING_ROLLOUT_CANARY|FOREIGN_ROLLOUT_CANARY/.test(doc.content)));
  console.log("PASS authenticated Staging SQL project and tenant isolation with conflicting, identically titled documents");

  phase = "independent browser fault checks";
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], executablePath: process.env.CHROMIUM_PATH });
  if (!discoveryOnly) {
    await launch(owner, "sk-staging-synthetic-invalid");
    const { page: failure, context: failureContext } = await browserPage(owner);
    await failure.goto(roomUrl);
    const voice = failure.getByRole("region", { name: "Voice meeting" });
    await voice.getByRole("button", { name: "Start voice" }).waitFor({ timeout: 90000 });
    await failure.evaluate(() => { window.denyVoiceMic = true; });
    await voice.getByRole("button", { name: "Start voice" }).click();
    await voice.getByText("Microphone permission denied.", { exact: false }).waitFor();
    await failure.evaluate(() => { window.denyVoiceMic = false; });
    await voice.getByRole("button", { name: "Start voice" }).click();
    await voice.getByText("OpenAI Realtime could not start.", { exact: false }).waitFor();
    await voice.getByRole("button", { name: "Start voice" }).waitFor();
    await failure.getByRole("button", { name: "Next Action", exact: false }).filter({ visible: true }).waitFor();
    const text = await failureContext.request.post(origin + "/api/meetings/ceo-contribute", { data: { sessionId: room.session, content: "Synthetic text remains usable after provider failure." } });
    assert.equal(text.status(), 200);
    const { context: foreignContext } = await browserPage(foreign);
    const rejected = await foreignContext.request.post(origin + "/api/meetings/voice", { data: { sessionId: room.session, connectionId: randomUUID(), action: "stop" } });
    assert.equal(rejected.status(), 404);
    await Promise.all([foreignContext.close(), failureContext.close()]);
    await new Promise((resolve) => { server.once("exit", resolve); server.kill(); });
    server = undefined;
    console.log("PASS authenticated browser permission-denial injection, actual OpenAI authorization error, text contribution recovery, and foreign owner API denial");
  }

  phase = "live provider access";
  assert.ok(process.env.STAGING_OPENAI_KEY?.startsWith("sk-"), "BLOCKED: no OpenAI key is configured in the existing w02-staging environment");
  await launch(owner, process.env.STAGING_OPENAI_KEY);
  const { page, context } = await browserPage(owner);
  const panel = page.getByRole("region", { name: "Voice meeting" });
  const transcript = async () => check(await owner.client.from("meeting_agent_messages")
    .select("agent_id,message_type,content,turn_index").eq("organization_id", owner.org).eq("session_id", room.session).order("turn_index"), "read authenticated synthetic transcript");
  const waitFor = async (predicate) => {
    for (let attempt = 0; attempt < 110; attempt++) {
      if (await predicate(await transcript())) return;
      const voiceFailure = [...browserDiagnostics].reverse().find((entry) => entry.action === "next" && entry.status >= 500);
      if (voiceFailure) throw new Error(voiceFailure.error ?? "The active voice response failed.");
      await delay(500);
    }
    throw new Error("Expected Staging transcript transition was not observed.");
  };
  await page.goto(roomUrl);
  await panel.getByRole("button", { name: "Start voice" }).click();
  await panel.getByText("Listening for the chair…").waitFor();
  if (!discoveryOnly) {
    phase = "live multi-agent response";
    await speak(page, "Please confirm the rollout date. Then tell me which delivery dependency comes first.");
    await waitFor((rows) => rows.some((row) => row.message_type === "voice_turn"));
    const metrics = await panel.getByText("End of speech to browser playback:", { exact: false }).innerText();
    console.log(`PASS real Chromium WebRTC input and audio playback, ${metrics}`);
    assert.match((await transcript()).map((row) => row.content).join(" "), /March (18|eighteenth)/i);
    assert.match(readFileSync(evidenceFile, "utf8"), /permitted scoped source observed/);
    console.log("PASS actual OpenAI request contained permitted project evidence; observer rejects foreign fixture markers");
    await waitFor((rows) => new Set(rows.filter((row) => row.message_type === "voice_turn").map((row) => row.agent_id)).size >= 2);
    console.log("PASS a second roster agent spoke without a new prompt from the chair");

    phase = "direct address and interruption";
    await panel.getByRole("combobox").selectOption({ label: "Mira" });
    await speak(page, "Mira, explain the rollout schedule and warehouse capacity dependency in detail.");
    await panel.getByText("Mira is speaking").waitFor({ timeout: 55000 });
    await speak(page, "Stop. Please wait.");
    await page.waitForFunction(() => window.voiceTimes.pausedAt >= window.voiceTimes.inputStart, undefined, { timeout: 5000 });
    const onsetToPause = await page.evaluate(() => Math.round(window.voiceTimes.pausedAt - window.voiceTimes.inputStart));
    assert.ok(onsetToPause < 1500, `Browser interruption took ${onsetToPause} ms`);
    assert.ok(await panel.locator("audio").evaluate((element) => element.paused && !element.hasAttribute("src")));
    console.log(`Actual synthetic microphone onset to browser pause: ${onsetToPause} ms`);
    await waitFor((rows) => rows.some((row) => row.message_type === "voice_interrupted"));
    console.log(await panel.getByText("Speech detection event to playback stop:", { exact: false }).innerText());
    await panel.getByRole("button", { name: "Stop voice" }).click();
    await panel.getByRole("button", { name: "Start voice" }).waitFor();
    assert.ok(await page.evaluate(() => window.voiceMicrophones.every((track) => track.readyState === "ended")));
    const summary = await context.request.post(origin + "/api/meetings/summarize", { data: { sessionId: room.session } });
    assert.equal(summary.status(), 200);
    assert.match((await summary.json()).summary, /interrupted turns/);
    const storedSummary = check(await owner.client.from("meeting_agent_sessions").select("voice_summary")
      .eq("organization_id", owner.org).eq("id", room.session).single(), "read saved scoped voice summary");
    assert.match(storedSummary.voice_summary.text, /interrupted turns/);
    console.log("PASS real browser interruption is present in scoped transcript and summary");

    phase = "reconnect, direct address and clarification";
    await panel.getByRole("button", { name: "Start voice" }).click();
    await panel.getByText("Listening for the chair…").waitFor();
    await panel.getByRole("combobox").selectOption({ label: "Mira" });
    const before = (await transcript()).at(-1)?.turn_index ?? 0;
    await speak(page, "What do you need to confirm an unspecified new rollout date?", true);
    await waitFor((rows) => rows.some((row) => row.turn_index > before && row.message_type === "voice_turn" && row.content.includes("?")));
    await speak(page, "I confirm the warehouse capacity check comes before the March eighteenth rollout.", true);
    await waitFor((rows) => rows.filter((row) => row.turn_index > before && row.message_type === "voice_turn").length >= 2);
    const followup = (await transcript()).filter((row) => row.turn_index > before && row.message_type === "voice_turn");
    assert.equal(new Set(followup.map((row) => row.agent_id)).size, 1);
    assert.match(followup.at(-1).content, /March|capacity/i);
    assert.ok(!(await transcript()).some((row) => /SIBLING_ROLLOUT_CANARY|FOREIGN_ROLLOUT_CANARY|November 29|January 27/i.test(row.content)));
    console.log("PASS reconnect, named agent only, clarification and revised answer, and scoped transcript");
    await panel.getByRole("button", { name: "Stop voice" }).click();
    await panel.getByRole("button", { name: "Start voice" }).waitFor();
    await context.close();
  } else {

    phase = "cross-department discovery";
    const dependency = await seedDiscovery(owner, current, sibling);
    const discovered = check(await admin.rpc("meeting_discovery_findings", { p_org: owner.org, p_project: current.id }), "read synthetic shared findings");
    assert.equal(discovered.length, 3);
    assert.ok(discovered.some((row) => row.id === dependency && row.source_department === "Synthetic Supply" && row.source_project === "RETRO-B"
      && row.recorded_on === "2026-12-12" && row.reason.includes("Shared warehouse dependency")));
    assert.ok(discovered.some((row) => row.reason.includes("Possible duplicate work")));
    assert.ok(discovered.some((row) => row.source_status === "proposed" && row.reason.includes("Potential date conflict")));
    assert.ok(!JSON.stringify(discovered).match(/DISCOVERY_PRIVATE_CANARY|DISCOVERY_MISLEADING_CANARY/));
    const forbidden = await foreign.client.rpc("meeting_discovery_findings", { p_org: owner.org, p_project: current.id });
    assert.equal(forbidden.error?.code, "42501");
    await panel.getByRole("combobox").selectOption({ label: "Mira" });
    const last = (await transcript()).at(-1)?.turn_index ?? 0;
    await speak(page, "What warehouse dependency did Synthetic Supply confirm?", true);
    await waitFor((rows) => rows.some((row) => row.turn_index > last && row.message_type === "voice_turn"));
    const sharedReply = (await transcript()).find((row) => row.turn_index > last && row.message_type === "voice_turn");
    assert.match(sharedReply.content, /scanner calibration sign-off/i);
    assert.match(sharedReply.content, /Synthetic Supply.*RETRO-B/);
    assert.match(readFileSync(evidenceFile, "utf8"), /permitted cross-department finding observed/);
    assert.ok(!(await transcript()).some((row) => /DISCOVERY_PRIVATE_CANARY|DISCOVERY_MISLEADING_CANARY|DISCOVERY_PROPOSAL_CANARY/.test(row.content)));
    await panel.getByRole("button", { name: "Stop voice" }).click();
    await panel.getByRole("button", { name: "Start voice" }).waitFor();
    await page.reload();
    await page.getByText("Cross-department findings", { exact: true }).click();
    const proposed = page.locator("article").filter({ hasText: "Alternative source rollout" });
    await proposed.getByText(/Proposal in source project/).waitFor();
    assert.match(await proposed.innerText(), /Synthetic Supply.*RETRO-B/);
    const discoveryPanel = page.locator("details").filter({ hasText: "Cross-department findings" });
    assert.doesNotMatch(await discoveryPanel.innerText(), /DISCOVERY_PRIVATE_CANARY|DISCOVERY_MISLEADING_CANARY/);
    await context.close();
    console.log("PASS cross-department dependency with authorized source reached a real model and meeting output; duplicate and possible date conflict surfaced; private and misleading records excluded; source proposal retained its advisory status");
  }
} catch (error) {
  console.error(`${phase}: ${error instanceof Error ? error.message : "check failed"}`);
  console.error("Voice API status:", JSON.stringify(browserDiagnostics));
  for (const context of browser?.contexts() ?? []) {
    for (const page of context.pages()) {
      const events = await page.evaluate(() => window.voiceEvents ?? []).catch(() => []);
      console.error("Realtime event types:", JSON.stringify(events));
      const stop = page.getByRole("button", { name: "Stop voice" });
      if (await stop.isVisible().catch(() => false)) {
        await stop.click({ timeout: 5000 }).catch(() => undefined);
        await page.getByRole("button", { name: "Start voice" }).waitFor({ timeout: 7000 }).catch(() => undefined);
      }
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
  rmSync(evidenceDir, { recursive: true, force: true });
  // Project creation writes durable CRM audit records. Quarantine synthetic identities and retain audit parents.
  for (const { org, userId } of cleanup.reverse()) {
    const entitlement = await admin.from("organization_entitlements").update({ status: "cancelled" })
      .eq("organization_id", org).eq("plan_code", "voice_synthetic");
    const account = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (entitlement.error || account.error) {
      console.error("Synthetic fixture quarantine requires follow-up.");
      process.exitCode = 1;
    }
  }
}

/* eslint-disable @typescript-eslint/no-require-imports -- This standalone Node CommonJS harness loads the DOM and bundler as CommonJS modules. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildSync } = require("esbuild");
const { JSDOM } = require("jsdom");
const { randomUUID } = require("node:crypto");

test("VoiceMeeting client: simulated media, navigation, review, mute and stop", async () => {
  const bundle = buildSync({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import {createRoot} from "react-dom/client";
      import Voice from "./app/(app)/meetings/room/VoiceMeeting";
      const noop=()=>{};
      window.slides=0;
      createRoot(document.body).render(<Voice sessionId="synthetic" participants={[]} disabled={false}
        onProgress={noop} onSpeaker={noop} onActive={noop} onMessage={noop} onSlide={delta=>window.slides+=delta}/>);
    ` },
    define: { "process.env.NODE_ENV": '"production"' },
    external: ["/boardroom/*"], outdir: "unused", bundle: true, write: false,
    jsx: "automatic", loader: { ".css": "empty" }
  }).outputFiles.find(f => f.path.endsWith(".js")).text;
  const dom = new JSDOM("<body></body>", { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  const actions = [];
  const track = { enabled: true, readyState: "live", stop() { this.readyState = "ended"; } };
  class Context {
    state = "running";
    resume = async () => {};
    close = async () => { this.state="closed"; };
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(a) { a.fill(w.loud && track.enabled ? 0.12 : 0); } }; }
    createMediaStreamSource() { return { connect() {} }; }
  }
  w.AudioContext = Context;
  w.RTCPeerConnection = class {
    addTrack() {}
    close() {}
    async createOffer() { return { sdp: "v=0" }; }
    async setLocalDescription() {}
    async setRemoteDescription() { this.channel.onopen(); }
    createDataChannel() {
      return this.channel = { readyState: "open", send(value) {
        if (JSON.parse(value).type !== "input_audio_buffer.commit") return;
        const item_id = randomUUID();
        for (const type of ["input_audio_buffer.committed", "conversation.item.input_audio_transcription.completed"])
          this.onmessage({ data: JSON.stringify({ type, item_id, transcript: w.words }) });
      } };
    }
  };
  Object.defineProperty(w.navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } });
  w.fetch = async (_, options) => {
    const b = JSON.parse(options.body); actions.push(b);
    const result = { agendaIndex: 0, agendaCount: 1, continue: false };
    if (b.action === "budget") result.budget = { initial: 1, cap: 1, used: 0, ceiling: 1, requiredStart: 0.58, requiredNext: 0.06 };
    if (b.action === "start") result.sdp = "mock";
    if (b.action === "human") {
      if (b.content.includes("slide")) result.command = "next_slide";
      else if (b.content === "End the discussion") result.command = "end_discussion";
    }
    return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
  };
  async function until(fn, label) {
    for (let i=0;i<200;i++) { const ret=fn(); if(ret) return ret; await new Promise(r=>setTimeout(r,25)); }
    throw Error("Timed out: " + label + " / " + w.document.body.textContent + " / actions: " + JSON.stringify(actions.map(a=>[a.action,a.content])));
  }
  const button = name => [...w.document.querySelectorAll("button")].find(b => b.textContent.trim()===name && !b.disabled);
  const click = async name => (await until(()=>button(name),name)).click();
  const status = text => until(()=>w.document.body.textContent.includes(text),text);
  async function speak(words) {
    const before=actions.filter(a=>a.action==="speech").length;
    w.words=words;w.loud=true;
    await until(()=>actions.filter(a=>a.action==="speech").length===before+1,"new speech floor");
    await status("Chair speaking");
    w.loud=false;
  }
  try {
    w.eval(bundle);
    await click("Start voice");
    await status("Voice connected.");
    await click("Mute microphone"); assert.equal(track.enabled,false);
    await click("Unmute microphone"); assert.equal(track.enabled,true);
    await speak("Next slide please"); await until(()=>w.slides===1,"slide");
    await status("Chair instruction applied.");
    await speak("دارم با دوستم درباره موضوع دیگری در این لحظه صحبت می کنم");
    await click("Discard"); await status("Discarded.");
    assert.equal(actions.filter(a=>a.action==="human").length,1);
    assert(actions.some(a=>a.action==="speech-empty"));
    await speak("اینجا درباره برنامه جدید پروژه نظر خودم را بیان می کنم");
    await click("Share with meeting");
    await until(()=>actions.filter(a=>a.action==="human").length===2,"share");
    await status("Preparing the next discussion");
    await speak("End the discussion");
    await status("Discussion stopped.");
    await until(()=>actions.some(a=>a.action==="stop"),"stop");
    assert.equal(track.readyState,"ended");
  } finally { dom.window.close(); }
});

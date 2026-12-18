import test from "node:test";
import assert from "node:assert/strict";
import { pcmFrames } from "../lib/meetings/voice-pcm.ts";
import { createPlayout } from "../lib/meetings/voice-playout.ts";
import { streamVoiceAudio } from "../lib/meetings/voice-audio-stream.ts";
const defaults = {
  turnId: "test", opening: "first", participant: {speaker:"A", speakerCode:"a"},
  synthesize: async () => "legacy", turnCurrent: async () => true,
  continuation: async () => null, saveContinuation: async () => true, discard: async () => {},
};
test("opening bytes before EOF and continuation, aligned samples", async () => {
  const {readable,writable} = new TransformStream();
  const writer = writable.getWriter();
  const wait = Promise.withResolvers();
  const reader = streamVoiceAudio({...defaults,continuation:()=>wait.promise,
    pcm: (_,s)=>pcmFrames(readable,s)}).body.getReader();
  await writer.write(Buffer.alloc(1,1));
  await writer.write(Buffer.alloc(3841,2));
  const read = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value));
  const first = Buffer.from((await read()).pcm,"base64");
  assert.equal(first.length,3840);
  assert.equal(first[0],1);
  await writer.close();
  assert.equal(Buffer.from((await read()).pcm,"base64").length,2);
  assert.ok((await read()).pcmEnd);
  wait.resolve(null);
  assert.equal((await read()).turnId,"test");
});
test("no speech for expired turn",async()=>{
  let calls=0;
  const text=await streamVoiceAudio({...defaults,turnCurrent:async()=>false,synthesize:async()=>++calls}).text();
  assert.equal(calls,0);
  assert.doesNotMatch(text,/turnId/);
});
test("old media fallback and continuation ordering",async()=>{
  const text=await streamVoiceAudio({...defaults,continuation:async()=>({speech:"second",content:"both"})}).text();
  assert.deepEqual(text.trim().split("\n").map(x=>JSON.parse(x).content),["first","second",undefined]);
});
test("cancel propagates to speech",async()=>{
  let signal;
  const reader=streamVoiceAudio({...defaults,pcm:async function*(_,s){
    signal=s; yield "AAA="; await new Promise(resolve=>s.addEventListener("abort",resolve,{once:true}));
  }}).body.getReader();
  await reader.read(); await reader.cancel();
  assert.equal(signal.aborted,true);
});
for (const length of [0,1,3000001]) test("reject invalid audio length "+length,async()=>{
  const stream=new ReadableStream({start(c){c.enqueue(Buffer.alloc(length));c.close()}});
  await assert.rejects(Array.fromAsync(pcmFrames(stream,new AbortController().signal)));
});
test("no overlap, stop scheduled nodes and unblock drain",async()=>{
  const times=[]; let stopped=0;
  const q=createPlayout({state:"running",currentTime:0,
    createBuffer:()=>({duration:0.08,getChannelData:()=>new Float32Array(1920)}),
    createBufferSource:()=>({connect(){},disconnect(){},start(t){times.push(t)},stop(){stopped++}})});
  q.push("AAA="); q.push("AAA=");
  const done=q.drain(); q.cancel();
  assert.equal(await done,false);
  assert.equal(times[1],times[0]+0.08);
  assert.equal(stopped,2);
  assert.throws(()=>q.push("AAA="));
});

import { reviewSpokenEvidence } from "../lib/meetings/evidence-quality.ts";
const claim = {claim:"Revenue is 42.",source_excerpt:"Revenue is 42.",source_document_id:"D1"};
const docs = [{id:"D1",summary:claim.claim}];
for (const [label,speech,claims,blocked] of [
  ["supported",claim.claim,[claim],false],
  ["missing",claim.claim,[],true],
  ["extra assertion",claim.claim+" Approved.",[claim],true],
  ["unknown document",claim.claim,[{...claim,source_document_id:"D2"}],true],
  ["wrong amount","Revenue is 99.",[{...claim,claim:"Revenue is 99."}],true],
]) test(label,()=>assert.equal(reviewSpokenEvidence(speech,claims,docs).human_review_required,blocked));

test("aborted request cannot start provider work", async()=>{
  let called=false;
  const text=await streamVoiceAudio({...defaults,signal:AbortSignal.abort(),
    continuation:async()=>{called=true}}).text();
  assert.equal(called,false);
  assert.doesNotMatch(text,/turnId/);
});

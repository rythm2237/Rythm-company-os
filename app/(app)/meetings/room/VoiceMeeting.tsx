"use client";

import { useEffect, useRef, useState } from "react";
import { takeVoiceEntry } from "./MeetingEntryButton";
import styles from "./boardroom-immersive.module.css";
import { createPlayout } from "@/lib/meetings/voice-playout";
import { dominantScript, reviewBeforeSharing, silenceForUtterance, uncertainTranscription } from "@/lib/meetings/conversation-intent";
import { voiceSpeechThreshold } from "@/lib/meetings/voice-agenda";

import {voiceRemaining,voiceHeadroomCents,voiceStartAllowed,voiceStartPossibleAtCeiling,voiceIncreaseOptions,voiceApprovalSufficient,type VoiceBudgetSnapshot} from "@/lib/meetings/voice-budget-policy";
type Budget = VoiceBudgetSnapshot;
const formatUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const connectionMs = 4.5 * 60_000;



type Message = {
  id: string;
  turn_index: number;
  round_no: number;
  message_type: string;
  content: string;
  agent_id: string | null;
};

type Result = {
  pcm?: string;
  pcmEnd?: boolean;
  command?: string;
  paused?: boolean;
  deferredIndices?: number[];
  recovery?: string;
  error?: string;
  errorCode?: string;
  retryable?: boolean;
  budget?: Budget;
  budgetBlocked?: boolean;
  sdp?: string;
  message?: Message;
  humanMessage?: Message;
  continue?: boolean;
  audio?: string;
  speaker?: string;
  speakerCode?: string;
  content?: string;
  turnId?: string;
  agendaIndex?: number;
  agendaCount?: number;
  needsChair?: boolean;
};

type Floor = {
  eventId: string;
  ready: Promise<Result>;
  endedAt?: number;
  finalized?: boolean;
  typedInput?: boolean;
  committedAt?: number;
  responding?: boolean;
  automatic?: boolean;
  chunks: TranscriptionChunk[];
  lastCommitAt: number;
  startedAt?: number;
  abort: AbortController;
};
type TranscriptionChunk = { floor: Floor; id: string; final: boolean; done?: boolean; text?: string; uncertain?: boolean; failed?: boolean };

type Run = {
  typedOnly?: boolean;
  reviewPending?: boolean;
  script?: ReturnType<typeof dominantScript>;
  id: string;
  sequence: number;
  peer: RTCPeerConnection;
  microphone?: MediaStream;
  timer?: number;
  silenceTimer?: number;
  agendaTimer?: number;
  agendaIndex: number;
  agendaCount: number;
  agendaPaused: boolean;
  lastBufferClear: number;
  audioContext?: AudioContext;
  floor?: Floor;
  committing: TranscriptionChunk[];
  transcripts: Map<string, TranscriptionChunk>;
  lastLoudAt: number;
  playback?: { url: string; cancel: () => void };
};

type Participant = { id: string; name: string };
type Props = {
  sessionId: string;
  participants: Participant[];
  disabled: boolean;
  autoStart?: boolean;
  typedPilot?: boolean;
  onActive: (active: boolean) => void;
  onSpeaker: (code: string) => void;
  onMessage: (message: Message) => void;
  onProgress: (index: number, count: number, deferred?:number[]) => void;
  onSlide: (delta:number) => void;
};

class VoiceBudgetError extends Error {
  constructor(readonly budget?: Budget, readonly humanMessage?: Message) { super("The chair can approve more voice budget."); }
}

class VoiceRequestError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly humanMessage?: Message) {super(message);}
}

function voiceRequest(sessionId: string, connectionId: string, action: string, payload: object, keepalive = false, signal?: AbortSignal) {
  return fetch("/api/meetings/voice", {
    method: "POST", headers: { "Content-Type": "application/json" }, keepalive, signal,
    body: JSON.stringify({ sessionId, connectionId, action, ...payload }),
  });
}

async function parseResponse(response: Response) {
  const result = await response.json() as Result;
  if (result.budgetBlocked) throw new VoiceBudgetError(result.budget, result.humanMessage);
  if (!response.ok) throw new VoiceRequestError(result.error ?? "Voice meeting request failed.",result.retryable !== false,result.humanMessage);
  return result;
}

async function postVoice(sessionId: string, run: Pick<Run, "id">, action: string, payload: object = {}, keepalive = false) {
  return parseResponse(await voiceRequest(sessionId, run.id, action, payload, keepalive));
}

async function* voiceFrames(response:Response):AsyncGenerator<Result>{
  const reader=response.body?.getReader();if(!reader)throw new Error("Missing audio stream");
  const decoder=new TextDecoder();let buffer="",bytes=0;
  try {for(;;){const {value,done}=await reader.read();bytes+=value?.byteLength??0;if(bytes>5_000_000)throw new Error("Audio stream limit exceeded");buffer+=decoder.decode(value,{stream:!done});const lines=buffer.split("\n");buffer=lines.pop()??"";for(const line of lines)if(line)yield JSON.parse(line) as Result;if(done){if(buffer.trim())throw new Error("Incomplete audio frame");break;}}}finally{await reader.cancel().catch(()=>undefined);}
}

function disposeRun(run: Run, preserveContext = false) {
  window.clearTimeout(run.timer);
  window.clearInterval(run.silenceTimer);
  window.clearTimeout(run.agendaTimer);
  run.floor?.abort.abort();
  if (!preserveContext) void run.audioContext?.close().catch(() => undefined);
  run.playback?.cancel();
  for (const track of run.microphone?.getTracks() ?? []) track.stop();
  run.peer.close();
}

export default function VoiceMeeting({ sessionId, participants, disabled, autoStart, typedPilot, onActive, onSpeaker, onMessage, onProgress,onSlide }: Props) {
  const runRef = useRef<Run | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recipientRef = useRef("");
  const autoAttempted = useRef(false);
  const pendingBudget = useRef<(() => void) | null>(null);
  const budgetRequest = useRef<{ amountCents: number; id: string } | null>(null);
  const savingRef=useRef(false);
  const preflightRef=useRef<AbortController|null>(null);
  const [starting,setStarting]=useState(false);
  const [budget, setBudget] = useState<Budget>();
  const [budgetBlocked, setBudgetBlocked] = useState(false);
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [budgetFeedback, setBudgetFeedback] = useState("");
  const [review,setReview] = useState<{floor:Floor;text:string;uncertain:boolean}>();
  const mutedRef = useRef(false);
  const [muted, setMuted] = useState(false);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Start voice to begin the agenda. You can speak at any time.");
  const [agendaPaused, setAgendaPaused] = useState(false);
  const [caption, setCaption] = useState("");
  const [typed,setTyped]=useState("");
  const [recovery,setRecovery]=useState(false);
  const [liveText, setLiveText] = useState("");
  const [metrics, setMetrics] = useState<{ response?: number; scheduled?:number; silence?:number; transcription?:number; interrupt?: number }>({});

  function applyProgress(result: Result, run?: Run) {
    if (typeof result.agendaIndex !== "number" || typeof result.agendaCount !== "number") return;
    if (run) { run.agendaIndex=result.agendaIndex; run.agendaCount=result.agendaCount; if(typeof result.paused==="boolean"){run.agendaPaused=result.paused;setAgendaPaused(result.paused);} }
    onProgress(run?.agendaIndex ?? result.agendaIndex, result.agendaCount,result.deferredIndices);
  }
  async function readBudget(connection?: string) {
    try {
      const result = await postVoice(sessionId, { id: connection ?? crypto.randomUUID() }, "budget");
      if (result.budget) setBudget(result.budget);
      if (!runRef.current) applyProgress(result);
    } catch { /* Older deployments and temporary network errors leave the last confirmed budget visible. */ }
  }

  function waitForApproval(error: VoiceBudgetError, resume: () => void) {
    if (error.budget) setBudget(error.budget);
    pendingBudget.current = resume;
    setBudgetBlocked(true);
    setStatus("The chair can approve more AI budget to continue.");
  }

  async function approveBudget(amountCents: number) {
    if (savingRef.current || !budget || !Number.isSafeInteger(amountCents) || amountCents<=0 || amountCents>voiceHeadroomCents(budget)) return;
    if (budgetRequest.current?.amountCents !== amountCents) budgetRequest.current = { amountCents, id: crypto.randomUUID() };
    savingRef.current=true; setBudgetFeedback(""); setBudgetSaving(true);
    try {
      const result = await postVoice(sessionId, { id: runRef.current?.id ?? crypto.randomUUID() },
        "budget-increase", { amountCents, requestId: budgetRequest.current.id });
      if (!result.budget) throw new Error("Budget approval could not be verified.");
      setBudget(result.budget); applyProgress(result,runRef.current??undefined);
      budgetRequest.current=null;
      if (!voiceApprovalSufficient(result.budget,Boolean(runRef.current))) {
        setBudgetBlocked(true);setStatus("The approved budget is still insufficient. No additional connection has been opened.");return;
      }
      const resume=pendingBudget.current; pendingBudget.current=null; setBudgetBlocked(false);
      if (runRef.current && resume) resume();
      else if (!runRef.current) setStatus("Budget approved. Select Start voice to begin.");
    } catch (error) {
      setBudgetFeedback(error instanceof Error ? error.message : "The budget increase could not be confirmed.");
    } finally { savingRef.current=false;setBudgetSaving(false); }
  }

  async function stop(message = "Voice stopped.", preserveContext = false) {
    const run = runRef.current;
    if (!run) return;
    runRef.current = null;
    disposeRun(run, preserveContext);
    setReview(undefined);
    setCaption(""); setLiveText(""); setAgendaPaused(false); setStatus(message); onSpeaker("");
    try {
      const result = await postVoice(sessionId, run, "stop", {}, true);
      if (result.message) onMessage(result.message);
      applyProgress(result);
    } catch { /* The microphone and local playback are already closed. */ }
    finally { setActive(false); onActive(false); }
  }

  useEffect(() => {
    const leave = () => {
      preflightRef.current?.abort();
      const run = runRef.current;
      if (!run) return;
      runRef.current = null;
      disposeRun(run);
      void postVoice(sessionId, run, "stop", {}, true).catch(() => undefined);
    };
    void readBudget();
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); leave(); };
  }, [sessionId]);

  function play(run: Run, result: Result, endedAt?: number) {
    const audio = audioRef.current;
    if (!audio || !result.audio) return Promise.resolve(false);
    const bytes = Uint8Array.from(atob(result.audio), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
    return new Promise<boolean>((resolve, reject) => {
      const clear = () => {
        audio.onended = null; audio.onerror = null; audio.onplaying = null;
        audio.pause(); audio.removeAttribute("src"); audio.load();
        URL.revokeObjectURL(url);
        run.playback = undefined;
      };
      run.playback = { url, cancel: () => { clear(); resolve(false); } };
      audio.onended = () => { clear(); onSpeaker(""); setStatus("Agents are preparing the next response…"); resolve(true); };
      audio.onerror = () => { clear(); reject(new Error("Agent audio could not play. Check browser audio output.")); };
      audio.onplaying = () => {
        if (endedAt !== undefined) setMetrics((prior) => ({ ...prior, response: Math.round(performance.now() - endedAt) }));
        onSpeaker(result.speakerCode ?? "");
        setStatus(`${result.speaker} is speaking`);
        setLiveText("");
        setCaption(result.content?.split("\n[Sources:")[0] ?? "");
      };
      audio.src = url;
      void audio.play().catch((error: unknown) => { if (run.playback?.url === url) { clear(); reject(new Error(error instanceof DOMException && error.name === "NotAllowedError" ? "Browser blocked agent audio. Stop and start voice again, and allow site audio." : "Agent audio could not play. Check browser audio output.")); } });
    });
  }

  function scheduleAgenda(run: Run, delay=350) {
    window.clearTimeout(run.agendaTimer);
    if(runRef.current!==run || run.agendaPaused || run.reviewPending || pendingBudget.current) return;
    if(run.agendaCount>0 && run.agendaIndex>=run.agendaCount) {
      setStatus("Agenda end reached. Speak for follow-up or revisit a topic; stop voice to request a summary.");
      return;
    }
    const previous=run.floor;
    run.agendaTimer=window.setTimeout(()=>{
      if(runRef.current!==run || run.agendaPaused || run.reviewPending || run.floor!==previous || previous?.responding || (previous && !previous.finalized)) return;
      const eventId=crypto.randomUUID();
      const floor:Floor={eventId,ready:postVoice(sessionId,run,"agenda",{eventId,sequence:++run.sequence}),endedAt:performance.now(),finalized:true,automatic:true,chunks:[],lastCommitAt:performance.now(),abort:new AbortController()};
      run.floor=floor;
      void respond(run,floor,"",false,true);
    },delay);
  }
  async function respond(run: Run, floor: Floor, content: string, uncertain: boolean, recorded = false) {
    const isCurrent = () => runRef.current === run && run.floor === floor && !floor.abort.signal.aborted;
    if (!isCurrent() || floor.responding) return;
    floor.responding = true;
    const startingAgenda=run.agendaIndex;
    let resumeAgenda=false;
    try {
      const ready=await floor.ready;
      if (!isCurrent()) return;
      applyProgress(ready,run);
      if(floor.automatic && ready.continue===false) { setStatus(run.agendaPaused?"Agenda paused. Speak or resume.":"Agenda end reached. Speak for follow-up or revisit a topic."); return; }
      setLiveText(""); setStatus(floor.automatic ? "Agents are discussing the agenda…" : "Agents are considering your question…"); onSpeaker("");
      if (floor.committedAt && floor.endedAt) {
        const silence = Math.round(floor.committedAt - floor.endedAt);
        const transcription = Math.round(performance.now() - floor.committedAt);
        setMetrics(prior=>({...prior,silence,transcription,scheduled:undefined}));
      }
      let measureAt=floor.endedAt;
      let needsChair=false;
      for (let attempt=0;attempt<3&&isCurrent();attempt++){
        const response=await voiceRequest(sessionId,run.id,recorded?"next":"human",{
          eventId:floor.eventId,typedInput:Boolean(floor.typedInput),pcm:run.audioContext?.state==="running",...(recorded?{}:{reply:true,content,uncertain,recipient:recipientRef.current||undefined}),
        },false,floor.abort.signal);
        if(response.ok||response.status===402) recorded=true;
        let turn:Result;
        if(response.ok&&response.headers.get("content-type")?.includes("application/x-ndjson")) {
          let queue:ReturnType<typeof createPlayout>|undefined;
          let turnId:string|undefined, ended=false, hadAudio=false;
          try {
            for await(const frame of voiceFrames(response)) {
              if(!isCurrent()) return;
              if(frame.humanMessage) onMessage(frame.humanMessage);
              if(frame.error) throw new Error(frame.error);
              if(frame.pcm) {
                if(!run.audioContext||ended||turnId) throw new Error("Invalid PCM sequence");
                if(!queue) { queue=createPlayout(run.audioContext);run.playback=queue;onSpeaker(frame.speakerCode??"");setStatus((frame.speaker??"Agent")+" is speaking");setCaption(frame.content??"");if(measureAt!==undefined){const delay=Math.round(performance.now()-measureAt);setMetrics(prior=>({...prior,scheduled:delay}));} }
                queue.push(frame.pcm);hadAudio=true;
              } else if(frame.pcmEnd) {
                if(!queue) throw new Error("Missing audio frames.");
                const drained = await queue.drain();
                if(!isCurrent()) return;
                if(!drained) throw new Error("Audio playback interrupted. Ask again or resume.");
                onSpeaker("");
                if(run.playback===queue)run.playback=undefined;queue=undefined;ended=true;
              } else if(frame.turnId) { if(!ended||!hadAudio||turnId)throw new Error("Incomplete audio");turnId=frame.turnId; }
            }
            if(!turnId||queue||!ended)throw new Error("Audio stream ended early. Try typing your question.");
            turn={turnId};
          } finally {queue?.cancel();if(queue&&run.playback===queue)run.playback=undefined;}
        } else {
          turn=await parseResponse(response);
          if(!isCurrent()) return;
          applyProgress(turn,run);
          if(turn.humanMessage) onMessage(turn.humanMessage);
          if(turn.command){
            if(turn.command==="next_slide")onSlide(1);if(turn.command==="previous_slide")onSlide(-1);
            if (turn.command==="end_discussion") {
              await stop("Discussion stopped. Review the transcript and select Summary before closing the meeting.");
              return;
            }
            resumeAgenda=!run.agendaPaused;
            setStatus(run.agendaPaused?"Discussion paused. Speak or resume.":turn.command==="advance"?"Agenda item deferred. Continuing to the next topic.":turn.command==="slow"?"Speaking pace set to slow.":"Chair instruction applied.");
            return;
          }
          if(turn.recovery){onSpeaker("");setCaption("");setRecovery(true);setStatus(turn.recovery);return;}
          needsChair=Boolean(turn.needsChair);
          if(!turn.turnId) { if(turn.continue&&!needsChair) continue; break; }
          if(!turn.audio) throw new Error("No agent audio was available. Speak again to retry.");
          if(!await play(run,turn,measureAt)||!isCurrent()) return;
        }
        if(!isCurrent())return;
        measureAt=performance.now();
        const delivered=await postVoice(sessionId,run,"delivered",{eventId:turn.turnId});
        if(delivered.message&&runRef.current===run) onMessage(delivered.message);
        if(!isCurrent()) return;
        applyProgress(delivered,run);
        needsChair=Boolean(delivered.needsChair);
        onSpeaker("");
        if(!delivered.continue||needsChair) break;
      }
      if(isCurrent()){
        if(needsChair) {setRecovery(true);setStatus("The discussion is waiting for your input. Ask another question, supply evidence, or resume the agenda.");}
        else if(floor.automatic&&run.agendaIndex<=startingAgenda) setStatus("The agenda item is not yet complete. Speak to the agents to continue.");
        else if(run.typedOnly) setStatus("Ready for the next typed question.");
        else { resumeAgenda=true; setStatus(run.agendaPaused?"Agenda paused. Speak or resume.":"Preparing the next discussion…"); }
      }
    } catch(error){
      if(!isCurrent()) return;
      if(error instanceof VoiceBudgetError){
        if(error.humanMessage) onMessage(error.humanMessage);
        waitForApproval(error,()=>{if(isCurrent()) void respond(run,floor,content,uncertain,recorded);});
      } else {
        if(error instanceof VoiceRequestError && error.humanMessage) onMessage(error.humanMessage);
        if(error instanceof VoiceRequestError && !error.retryable) { await stop(error.message); return; }
        setRecovery(true);setStatus(error instanceof Error?error.message:"Voice response failed. Try another question."); onSpeaker("");
      }
    } finally {
      floor.responding=false;
      if(isCurrent()) { void readBudget(run.id); if(resumeAgenda) scheduleAgenda(run); }
    }
  }

  async function reviewSpeech(share:boolean) {
    const run=runRef.current;
    if (!review || !run || run.floor!==review.floor || review.floor.abort.signal.aborted) return;
    const {floor,text,uncertain}=review;
    run.reviewPending=false;
    setReview(undefined);
    if (share) {
      if (!uncertain) run.script=dominantScript(text) ?? run.script;
      await respond(run,floor,text,uncertain);
      return;
    }
    try {
      await floor.ready;
      if (runRef.current!==run || run.floor!==floor) return;
      await postVoice(sessionId,run,"speech-empty",{eventId:floor.eventId});
      if (runRef.current===run && run.floor===floor) setStatus("Discarded. Speak again or resume the agenda.");
    } catch {
      if (runRef.current===run && run.floor===floor) setStatus("Unable to clear the speaking turn. Restart voice.");
    }
  }

  function submitTyped(text:string){
    const run=runRef.current; if(!run||!text.trim()||text.length>4000)return;
    window.clearTimeout(run.agendaTimer);run.floor?.abort.abort();run.playback?.cancel();pendingBudget.current=null;
    const eventId=crypto.randomUUID();const now=performance.now();
    const ready=postVoice(sessionId,run,"speech",{eventId,sequence:++run.sequence});
    const floor:Floor={eventId,ready,endedAt:now,typedInput:true,finalized:true,chunks:[],lastCommitAt:now,abort:new AbortController()};
    run.reviewPending=false;setReview(undefined);run.floor=floor;setTyped("");setRecovery(false);void respond(run,floor,text.trim(),false);
  }
  async function start(preparedContext?: AudioContext, typedOnly = false) {
    if (typedOnly && !typedPilot) return;
    if (runRef.current || disabled || preflightRef.current || savingRef.current) {
      void preparedContext?.close().catch(() => undefined);
      return;
    }
    if ((!typedOnly && !navigator.mediaDevices?.getUserMedia) || typeof RTCPeerConnection === "undefined" || typeof AudioContext === "undefined") {
      setStatus("Voice requires a supported browser and a secure connection.");
      void preparedContext?.close().catch(() => undefined);
      return;
    }
    const audioContext = preparedContext ?? new AudioContext();
    void audioContext.resume().catch(()=>undefined);
    const preflight=new AbortController();preflightRef.current=preflight;setStarting(true);setStatus(typedOnly ? "Checking model readiness and budget…" : "Checking model readiness and budget before opening the microphone…");
    try {
      const result=await parseResponse(await voiceRequest(sessionId,crypto.randomUUID(),"budget",{},false,preflight.signal));
      if(preflight.signal.aborted) {void audioContext.close().catch(()=>undefined);return;}
      if(!result.budget) throw new Error("Voice budget could not be verified.");
      if (typedOnly && (result.budget.cap > 1 || result.budget.used !== 0)) throw new Error("Typed pilot requires an unused meeting capped at $1 or less.");
      setBudget(result.budget);applyProgress(result);
      if(!voiceStartAllowed(result.budget)) {
        void audioContext.close().catch(()=>undefined);setBudgetBlocked(true);
        setStatus(voiceStartPossibleAtCeiling(result.budget)?"Approve enough budget for the remaining agenda, then start voice.":"The workspace limit cannot fund the remaining agenda. No microphone or AI connection was opened.");return;
      }
      setBudgetBlocked(false);
    } catch(error) {
      void audioContext.close().catch(()=>undefined);
      if(!preflight.signal.aborted)setStatus(error instanceof Error?error.message:"Voice budget could not be verified.");return;
    } finally {preflightRef.current=null;setStarting(false);}
    const run: Run = { typedOnly, id: crypto.randomUUID(), sequence: 0, peer: new RTCPeerConnection(), lastLoudAt: 0, committing: [], transcripts: new Map(), agendaIndex:0, agendaCount:0, agendaPaused:false,lastBufferClear:0 };
    run.audioContext = audioContext;
    runRef.current = run;
    recipientRef.current = "";
    setActive(true); onActive(true); setAgendaPaused(false); setMetrics({}); setStatus(typedOnly ? "Connecting with typed input only…" : "Connecting microphone…");
    try {
      // Keep the normal server connection, entitlement and reservation checks.
      // The test stream has no input source and cannot capture room sound.
      const microphone = typedOnly ? audioContext.createMediaStreamDestination().stream
        : await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (runRef.current !== run) { microphone.getTracks().forEach((track) => track.stop()); return; }
      run.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        if (!typedOnly) track.enabled = !mutedRef.current;
        run.peer.addTrack(track, microphone);
        track.onended = () => { if (runRef.current === run) void stop("Microphone disconnected. Start voice to reconnect."); };
      }
      const channel = run.peer.createDataChannel("oai-events");
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(microphone).connect(analyser);
      const waveform = new Float32Array(analyser.fftSize);
      let loudSamples = 0;
      function commit(floor: Floor, final: boolean, now: number) {
        const chunk = { floor, final, id: `commit-${floor.eventId}-${floor.chunks.length}` };
        floor.chunks.push(chunk);
        floor.lastCommitAt = now;
        run.committing.push(chunk);
        channel.send(JSON.stringify({ type: "input_audio_buffer.commit", event_id: chunk.id }));
      }

      function finishFloor(floor: Floor) {
        if (floor.finalized || !floor.chunks.at(-1)?.final || !floor.chunks.every((chunk) => chunk.done)) return;
        floor.finalized = true;
        const transcript = floor.chunks.map((chunk) => chunk.text).filter(Boolean).join(" ").trim();
        if (runRef.current!==run || run.floor!==floor || floor.abort.signal.aborted) return;
        const uncertain = floor.chunks.some(c=>c.failed || (c.text && c.uncertain));
        if (transcript && reviewBeforeSharing(transcript,run.script)) {
          setLiveText(""); onSpeaker("");
          run.reviewPending=true;
          setReview({floor,text:transcript,uncertain});
          setStatus("The language changed. Share this transcript with the meeting?");
          return;
        }
        if (transcript) {
          if (!uncertain) run.script = dominantScript(transcript) ?? run.script;
          void respond(run, floor, transcript, uncertain);
        }
        else {
          setLiveText(""); setRecovery(true);setStatus("No speech was transcribed. Speak again or type the question."); onSpeaker("");
          void postVoice(sessionId,run,"speech-empty",{eventId:floor.eventId}).then(result=>{
            if (runRef.current===run && run.floor===floor) { applyProgress(result,run); }
          }).catch(()=>{ if (runRef.current===run && run.floor===floor) setStatus("Speech could not be transcribed. Please repeat."); });
        }
      }

      if (!typedOnly) run.silenceTimer = window.setInterval(() => {
        if (runRef.current !== run || audioContext.state !== "running" || channel.readyState !== "open") return;
        if (run.reviewPending) {
          if (performance.now()-run.lastBufferClear>=900 && run.committing.length===0 && run.transcripts.size===0) {
            channel.send(JSON.stringify({type:"input_audio_buffer.clear"}));
            run.lastBufferClear=performance.now();
          }
          loudSamples=0;
          return;
        }
        analyser.getFloatTimeDomainData(waveform);
        const level = Math.sqrt(waveform.reduce((sum, sample) => sum + sample * sample, 0) / waveform.length);
        const now = performance.now();
        const speechGate=voiceSpeechThreshold(Boolean(run.playback));
        loudSamples = level > speechGate.level ? loudSamples + 1 : 0;
        if (loudSamples > 0) run.lastLoudAt = now;
        const floor = run.floor;
        if (loudSamples >= speechGate.frames && (!floor || floor.endedAt !== undefined)) {
          window.clearTimeout(run.agendaTimer);
          const started = performance.now();
          if (run.playback) {
            run.playback.cancel();
            setMetrics((prior) => ({ ...prior, interrupt: Math.round(performance.now() - started) }));
          }
          floor?.abort.abort();
          pendingBudget.current = null;
          const eventId = crypto.randomUUID();
          const ready = postVoice(sessionId, run, "speech", { eventId, sequence: ++run.sequence });
          run.reviewPending=false;
          setReview(undefined);
          run.floor = { eventId, ready, chunks: [], lastCommitAt: now, startedAt:now, abort: new AbortController() };
          void ready.then((result) => {
            if (result.message && runRef.current === run) onMessage(result.message);
          }).catch(() => {
            if (runRef.current === run && run.floor?.eventId === eventId) void stop("Voice state changed. Start voice to reconnect.");
          });
          setCaption(""); setLiveText(""); setStatus("Chair speaking…"); onSpeaker("CEO");
        } else if (floor && floor.endedAt === undefined) {
          const silence = now - run.lastLoudAt;
          if (silence >= silenceForUtterance(floor.chunks.map(c=>c.text??"").join(" "),now-(floor.startedAt??now))) {
            floor.endedAt = run.lastLoudAt;
            floor.committedAt = now;
            commit(floor, true, now);
          } else if ((silence >= 300 && now - floor.lastCommitAt >= 8_000) || now - floor.lastCommitAt >= 18_000) {
            commit(floor, false, now);
          }
        } else if (loudSamples===0 && now-run.lastBufferClear>=900 && run.committing.length===0 && run.transcripts.size===0) {
          // Do not transcribe several minutes of idle or speaker-echo audio on the next short chair turn.
          channel.send(JSON.stringify({type:"input_audio_buffer.clear"}));
          run.lastBufferClear=now;
        }
      }, 50);
      channel.onopen = () => { if (!typedOnly && runRef.current === run) { setStatus("Voice connected. Preparing the agenda…"); scheduleAgenda(run,800); } };
      channel.onclose = () => { if (!typedOnly && runRef.current === run) void stop("Voice connection lost. Start voice to reconnect."); };
      run.peer.onconnectionstatechange = () => {
        if (!typedOnly && runRef.current === run && ["disconnected", "failed"].includes(run.peer.connectionState)) {
          void stop("Voice connection lost. Start voice to reconnect.");
        }
      };
      channel.onmessage = ({ data }) => {
        if (runRef.current !== run) return;
        try {
          const event = JSON.parse(String(data));
          const floor = run.floor;
          if (event.type === "input_audio_buffer.committed") {
            const committed = run.committing.shift();
            if (committed) run.transcripts.set(event.item_id, committed);
            return;
          }
          if (event.type === "error") {
            if (event.error?.code === "input_audio_buffer_commit_empty") {
              const empty = run.committing.find((pending) => event.error.event_id === pending.id);
              run.committing = run.committing.filter((pending) => pending !== empty);
              if (empty && empty.floor === floor) { empty.done = true; finishFloor(empty.floor); }
              return;
            }
            void stop("OpenAI Realtime disconnected. Start voice to reconnect.");
            return;
          }
          const chunk = run.transcripts.get(event.item_id);
          if (!floor || !chunk) return;
          if (chunk.floor !== floor) { run.transcripts.delete(event.item_id); return; }
          if (event.type === "conversation.item.input_audio_transcription.delta") {
            setLiveText((text) => (text + String(event.delta ?? "")).slice(0, 4000));
          }
          if (event.type === "conversation.item.input_audio_transcription.failed" || event.type === "conversation.item.input_audio_transcription.completed") {
            run.transcripts.delete(event.item_id);
            chunk.done = true;
            chunk.text = String(event.transcript ?? "").trim();
            const failed = String(event.type).endsWith(".failed");
            chunk.failed = failed;
            chunk.uncertain = uncertainTranscription(chunk.text,failed,event.logprobs);
            finishFloor(floor);
          }
        } catch { void stop("Invalid Realtime event. Start voice to reconnect."); }
      };
      const offer = await run.peer.createOffer();
      await run.peer.setLocalDescription(offer);
      if (runRef.current !== run) return;
      const result = await postVoice(sessionId, run, "start", { sdp: offer.sdp });
      if (runRef.current !== run) { void postVoice(sessionId, run, "stop", {}, true).catch(() => undefined); return; }
      if (!result.sdp) throw new Error("Realtime returned no WebRTC answer.");
      applyProgress(result,run);
      await run.peer.setRemoteDescription({ type: "answer", sdp: result.sdp });
      if (runRef.current === run) {
        void readBudget(run.id);
        if (typedOnly) {
          // Typed questions and synthesized audio use HTTP, independent of the
          // transcription channel. Start only after the server authorizes the run.
          setStatus("Typed pilot · microphone off. Preparing the agenda…");
          scheduleAgenda(run,800);
          run.timer = window.setTimeout(() => void stop("Typed pilot time limit reached."), connectionMs);
          return;
        }
        const renew = async () => {
          if (runRef.current !== run) return;
          if (run.reviewPending) { await stop("Voice connection expired while reviewing the transcript. No transcript was shared. Start voice to continue."); return; }
          if (run.playback || run.floor?.responding || (run.floor && run.floor.endedAt === undefined)) {
            run.timer = window.setTimeout(() => void renew(), 900);
            return;
          }
          if (run.agendaPaused || (run.agendaCount>0 && run.agendaIndex>=run.agendaCount)) { await stop("Agenda paused or complete. Start voice for another discussion."); return; }
          await stop("Voice connection time limit reached. Select Start voice to reconnect using the remaining approved budget.");
        };
        run.timer = window.setTimeout(() => void renew(), connectionMs);
      }
    } catch (error) {
      if (runRef.current === run) {
        if (error instanceof VoiceBudgetError) {
          await stop("The voice connection needs more AI budget.");
          waitForApproval(error, () => setStatus("Budget approved. Select Start voice to begin."));
          return;
        }
        const message = error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone permission denied. Allow microphone access and start voice again."
          : error instanceof Error ? error.message : "Voice could not start.";
        void stop(message);
      }
    }
  }

  useEffect(() => {
    if (!autoStart || autoAttempted.current || disabled) return;
    const timer = window.setTimeout(() => {
      autoAttempted.current = true;
      const url = new URL(window.location.href);
      url.searchParams.delete("voiceStart");
      window.history.replaceState(window.history.state, "", url);
      const context = takeVoiceEntry(sessionId);
      if (context) void start(context);
    }, 0);
    return () => window.clearTimeout(timer);
    // The automatic start applies only to the initial authorized entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, disabled, sessionId]);

  const remaining=budget?voiceRemaining(budget):Infinity;
  const startBlocked=Boolean(budget&&!active&&!voiceStartAllowed(budget));
  const budgetLow=remaining<=Math.max(0.18,(budget?.cap??0)*0.2);
  const amountOptions=budget?voiceIncreaseOptions(budget,active):[];
  return <section aria-label="Voice meeting">
    {budget && (budgetLow || budgetBlocked || startBlocked) ? <aside className={styles.voiceBudgetWarning} aria-label="Voice AI budget">
      <strong>{budgetBlocked || startBlocked ? "Voice budget needs approval" : "Voice budget is low"}</strong>
      <p>{formatUsd.format(remaining)} remaining of {formatUsd.format(budget.cap)} · workspace limit {formatUsd.format(budget.ceiling)}</p>
      {startBlocked ? <p>{formatUsd.format(budget.requiredStart)} reserved budget required for the planned remaining agenda. No connection is opened until funded.</p> : null}
      {startBlocked&&!voiceStartPossibleAtCeiling(budget)?<p role="alert">The workspace limit is too low to fund this meeting. Increasing the meeting budget alone will not enable voice.</p>:null}
      {amountOptions.map(amountCents=><button key={amountCents} className="secondary-button" type="button" disabled={budgetSaving || starting}
        onClick={()=>void approveBudget(amountCents)}>Approve +{formatUsd.format(amountCents/100)}{amountCents===voiceHeadroomCents(budget)?" (maximum)":""}</button>)}
      <p role="status">{budgetFeedback || (!amountOptions.length ? "No further budget can be approved under the workspace limit." : "")}</p>
    </aside> : null}

    <audio ref={audioRef} preload="none" />
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <button type="button" className="secondary-button" disabled={(disabled && !active) || starting || budgetSaving}
        onClick={() => { pendingBudget.current = null; setBudgetBlocked(false); return active ? void stop() : void start(); }}>
        {active ? "Stop voice" : starting ? "Checking budget…" : "Start voice"}
      </button>
      {typedPilot && !active ? <button type="button" className="secondary-button" disabled={disabled || starting || budgetSaving}
        onClick={() => void start(undefined, true)}>Start typed pilot · no microphone</button> : null}
      {active ? <label>Address <select defaultValue="" onChange={(event) => { recipientRef.current = event.target.value; }}>
        <option value="">Entire meeting</option>
        {participants.map((participant) => <option key={participant.id} value={participant.id}>{participant.name}</option>)}
      </select></label> : null}
      {active ? <button type="button" className="secondary-button" onClick={()=>submitTyped(agendaPaused?"Resume the meeting":"Pause the meeting")}>{agendaPaused ? "Resume agenda" : "Pause agenda"}</button> : null}
      {active && !runRef.current?.typedOnly ? <button className="secondary-button" type="button" aria-pressed={muted}
        onClick={()=>{
          const run=runRef.current;
          if (!run || run.typedOnly) return;
          const next=!mutedRef.current;
          mutedRef.current=next;
          for (const track of run.microphone?.getAudioTracks() ?? []) track.enabled=!next;
          setMuted(next);
        }}>{muted ? "Unmute microphone" : "Mute microphone"}</button> : null}
      <small>Agent voices are AI-generated.</small>
    </div>
    <div role="status">{status.length > 85 ? <details><summary>{status.slice(0,65)}…</summary>{status}</details> : status}</div>
    {active && review ? <div role="group" aria-label="Review transcript">
      <p dir="auto">{review.text}</p>
      <button type="button" className="secondary-button" onClick={()=>void reviewSpeech(true)}>Share with meeting</button>
      <button type="button" className="secondary-button" onClick={()=>void reviewSpeech(false)}>Discard</button>
    </div> : null}
    {active ? <form onSubmit={event=>{event.preventDefault();submitTyped(typed);}}><label>{recovery?"Type a question, evidence, or chair instruction":"Type a question or chair instruction"}<input value={typed} onChange={event=>setTyped(event.target.value)} maxLength={4000}/></label><button type="submit" disabled={!typed.trim()}>Send</button></form>:null}
    {liveText || caption ? <details><summary>Live transcript</summary>{liveText || caption}</details> : null}
    {metrics.response != null || metrics.scheduled != null || metrics.interrupt != null ? <small>
      {metrics.silence != null && metrics.transcription != null ? `End detection: ${metrics.silence} ms · transcript and floor ready: ${metrics.transcription} ms. ` : ""}
      {metrics.scheduled != null ? `First PCM queued: ${metrics.scheduled} ms. ` : ""}
      {metrics.response != null ? `Previous turn to browser playback: ${metrics.response} ms. ` : ""}
      {metrics.interrupt != null ? `Speech detection event to playback stop: ${metrics.interrupt} ms.` : ""}
    </small> : null}
  </section>;
}

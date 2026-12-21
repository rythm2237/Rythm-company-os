"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { takeVoiceEntry } from "./MeetingEntryButton";
import styles from "./boardroom-immersive.module.css";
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
  error?: string;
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
  responding?: boolean;
  automatic?: boolean;
  chunks: TranscriptionChunk[];
  lastCommitAt: number;
  abort: AbortController;
};
type TranscriptionChunk = { floor: Floor; id: string; final: boolean; done?: boolean; text?: string; uncertain?: boolean };

type Run = {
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
  onActive: (active: boolean) => void;
  onSpeaker: (code: string) => void;
  onMessage: (message: Message) => void;
  onProgress: (index: number, count: number) => void;
};

class VoiceBudgetError extends Error {
  constructor(readonly budget?: Budget, readonly humanMessage?: Message) { super("The chair can approve more voice budget."); }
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
  if (!response.ok) throw new Error(result.error ?? "Voice meeting request failed.");
  return result;
}

async function postVoice(sessionId: string, run: Pick<Run, "id">, action: string, payload: object = {}, keepalive = false) {
  return parseResponse(await voiceRequest(sessionId, run.id, action, payload, keepalive));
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

export default function VoiceMeeting({ sessionId, participants, disabled, autoStart, onActive, onSpeaker, onMessage, onProgress }: Props) {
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
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Start voice to begin the agenda. You can speak at any time.");
  const [agendaPaused, setAgendaPaused] = useState(false);
  const [caption, setCaption] = useState("");
  const [liveText, setLiveText] = useState("");
  const [metrics, setMetrics] = useState<{ response?: number; interrupt?: number }>({});

  function applyProgress(result: Result, run?: Run) {
    if (typeof result.agendaIndex !== "number" || typeof result.agendaCount !== "number") return;
    if (run) { run.agendaIndex=Math.max(run.agendaIndex,result.agendaIndex); run.agendaCount=result.agendaCount; }
    onProgress(run?.agendaIndex ?? result.agendaIndex, result.agendaCount);
  }
  async function readBudget(connection?: string) {
    try {
      const result = await postVoice(sessionId, { id: connection ?? crypto.randomUUID() }, "budget");
      if (result.budget) setBudget(result.budget);
      if (!connection || runRef.current?.id === connection) applyProgress(result,runRef.current ?? undefined);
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
    if(runRef.current!==run || run.agendaPaused || pendingBudget.current) return;
    if(run.agendaCount>0 && run.agendaIndex>=run.agendaCount) {
      setStatus("Agenda discussion complete. Speak for follow-up, or stop voice to request a summary.");
      return;
    }
    const previous=run.floor;
    run.agendaTimer=window.setTimeout(()=>{
      if(runRef.current!==run || run.agendaPaused || run.floor!==previous || previous?.responding || (previous && !previous.finalized)) return;
      const eventId=crypto.randomUUID();
      const floor:Floor={eventId,ready:postVoice(sessionId,run,"agenda",{eventId,sequence:++run.sequence}),endedAt:performance.now(),finalized:true,automatic:true,chunks:[],lastCommitAt:performance.now(),abort:new AbortController()};
      run.floor=floor;
      void respond(run,floor,"",false,true);
    },delay);
  }
  async function respond(run: Run, floor: Floor, content: string, uncertain: boolean, recorded = false) {
    const isCurrent = () => runRef.current === run && run.floor === floor && !floor.abort.signal.aborted;
    floor.responding = true;
    const startingAgenda=run.agendaIndex;
    let resumeAgenda=false;
    try {
      const ready=await floor.ready;
      if (!isCurrent()) return;
      applyProgress(ready,run);
      if(floor.automatic && ready.continue===false) { setStatus("Agenda discussion complete. Speak for follow-up."); return; }
      setLiveText(""); setStatus(floor.automatic ? "Agents are discussing the agenda…" : "Agents are considering your question…"); onSpeaker("");
      let measureAt=floor.endedAt;
      let needsChair=false;
      for (let attempt=0;attempt<3&&isCurrent();attempt++){
        const response=await voiceRequest(sessionId,run.id,recorded?"next":"human",{
          eventId:floor.eventId,...(recorded?{}:{reply:true,content,uncertain,recipient:recipientRef.current||undefined}),
        },false,floor.abort.signal);
        if(response.ok||response.status===402) recorded=true;
        const turn=await parseResponse(response);
        if(!isCurrent()) return;
        applyProgress(turn,run);
        if(turn.humanMessage) onMessage(turn.humanMessage);
        needsChair=Boolean(turn.needsChair);
        if(!turn.turnId) { if(turn.continue&&!needsChair) continue; break; }
        if(!turn.audio) throw new Error("No agent audio was available. Speak again to retry.");
        const played=await play(run,turn,measureAt);
        if(!isCurrent()) return;
        if(!played) throw new Error("Agent audio could not play.");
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
        if(needsChair) setStatus("The agents need your input before continuing.");
        else if(floor.automatic&&run.agendaIndex<=startingAgenda) setStatus("The agenda item is not yet complete. Speak to the agents to continue.");
        else { resumeAgenda=true; setStatus(run.agendaPaused?"Agenda paused. Speak or resume.":"Preparing the next discussion…"); }
      }
    } catch(error){
      if(!isCurrent()) return;
      if(error instanceof VoiceBudgetError){
        if(error.humanMessage) onMessage(error.humanMessage);
        waitForApproval(error,()=>{if(isCurrent()) void respond(run,floor,content,uncertain,recorded);});
      } else {
        setStatus(error instanceof Error?error.message:"Voice response failed. Try another question."); onSpeaker("");
      }
    } finally {
      floor.responding=false;
      if(isCurrent()) { void readBudget(run.id); if(resumeAgenda) scheduleAgenda(run); }
    }
  }

  async function start(preparedContext?: AudioContext) {
    if (runRef.current || disabled || preflightRef.current || savingRef.current) {
      void preparedContext?.close().catch(() => undefined);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined" || typeof AudioContext === "undefined") {
      setStatus("Voice requires a supported browser and a secure connection.");
      void preparedContext?.close().catch(() => undefined);
      return;
    }
    const audioContext = preparedContext ?? new AudioContext();
    void audioContext.resume().catch(()=>undefined);
    const preflight=new AbortController();preflightRef.current=preflight;setStarting(true);setStatus("Checking budget before opening the microphone…");
    try {
      const result=await parseResponse(await voiceRequest(sessionId,crypto.randomUUID(),"budget",{},false,preflight.signal));
      if(preflight.signal.aborted) {void audioContext.close().catch(()=>undefined);return;}
      if(!result.budget) throw new Error("Voice budget could not be verified.");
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
    const run: Run = { id: crypto.randomUUID(), sequence: 0, peer: new RTCPeerConnection(), lastLoudAt: 0, committing: [], transcripts: new Map(), agendaIndex:0, agendaCount:0, agendaPaused:false,lastBufferClear:0 };
    run.audioContext = audioContext;
    runRef.current = run;
    recipientRef.current = "";
    setActive(true); onActive(true); setAgendaPaused(false); setMetrics({}); setStatus("Connecting microphone…");
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (runRef.current !== run) { microphone.getTracks().forEach((track) => track.stop()); return; }
      run.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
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
        if (transcript) void respond(run, floor, transcript, floor.chunks.some((chunk) => chunk.uncertain));
        else {
          setLiveText(""); setStatus("No speech was transcribed. Speak again, or the agenda will resume."); onSpeaker("");
          void postVoice(sessionId,run,"speech-empty",{eventId:floor.eventId}).then(result=>{
            if (runRef.current===run && run.floor===floor) { applyProgress(result,run); scheduleAgenda(run,1600); }
          }).catch(()=>{ if (runRef.current===run && run.floor===floor) setStatus("Speech could not be transcribed. Please repeat."); });
        }
      }

      run.silenceTimer = window.setInterval(() => {
        if (runRef.current !== run || audioContext.state !== "running" || channel.readyState !== "open") return;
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
          run.floor = { eventId, ready, chunks: [], lastCommitAt: now, abort: new AbortController() };
          void ready.then((result) => {
            if (result.message && runRef.current === run) onMessage(result.message);
          }).catch(() => {
            if (runRef.current === run && run.floor?.eventId === eventId) void stop("Voice state changed. Start voice to reconnect.");
          });
          setCaption(""); setLiveText(""); setStatus("Chair speaking…"); onSpeaker("CEO");
        } else if (floor && floor.endedAt === undefined) {
          const silence = now - run.lastLoudAt;
          if (silence >= 420) {
            floor.endedAt = run.lastLoudAt;
            commit(floor, true, now);
          } else if ((silence >= 120 && now - floor.lastCommitAt >= 2_500) || now - floor.lastCommitAt >= 6_000) {
            commit(floor, false, now);
          }
        } else if (loudSamples===0 && now-run.lastBufferClear>=900 && run.committing.length===0 && run.transcripts.size===0) {
          // Do not transcribe several minutes of idle or speaker-echo audio on the next short chair turn.
          channel.send(JSON.stringify({type:"input_audio_buffer.clear"}));
          run.lastBufferClear=now;
        }
      }, 50);
      channel.onopen = () => { if (runRef.current === run) { setStatus("Voice connected. Preparing the agenda…"); scheduleAgenda(run,800); } };
      channel.onclose = () => { if (runRef.current === run) void stop("Voice connection lost. Start voice to reconnect."); };
      run.peer.onconnectionstatechange = () => {
        if (runRef.current === run && ["disconnected", "failed"].includes(run.peer.connectionState)) {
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
            chunk.uncertain = event.type.endsWith(".failed")
              || (Array.isArray(event.logprobs) && event.logprobs.some((token: { logprob?: number }) => (token.logprob ?? 0) < -1.5));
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
        const renew = async () => {
          if (runRef.current !== run) return;
          if (run.playback || run.floor?.responding || (run.floor && run.floor.endedAt === undefined)) {
            run.timer = window.setTimeout(() => void renew(), 900);
            return;
          }
          if (run.agendaPaused || (run.agendaCount>0 && run.agendaIndex>=run.agendaCount)) { await stop("Agenda paused or complete. Start voice for another discussion."); return; }
          const context = run.audioContext;
          await stop("Renewing the voice connection…", Boolean(context));
          void start(context);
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
    {budget && (budgetLow || budgetBlocked || startBlocked) ? createPortal(<aside className={styles.voiceBudgetWarning} aria-label="Voice AI budget">
      <strong>{budgetBlocked || startBlocked ? "Voice budget needs approval" : "Voice budget is low"}</strong>
      <p>{formatUsd.format(remaining)} remaining of {formatUsd.format(budget.cap)} · workspace limit {formatUsd.format(budget.ceiling)}</p>
      {startBlocked ? <p>{formatUsd.format(budget.requiredStart)} reserved budget required for the planned remaining agenda. No connection is opened until funded.</p> : null}
      {startBlocked&&!voiceStartPossibleAtCeiling(budget)?<p role="alert">The workspace limit is too low to fund this meeting. Increasing the meeting budget alone will not enable voice.</p>:null}
      {amountOptions.map(amountCents=><button key={amountCents} className="secondary-button" type="button" disabled={budgetSaving || starting}
        onClick={()=>void approveBudget(amountCents)}>Approve +{formatUsd.format(amountCents/100)}{amountCents===voiceHeadroomCents(budget)?" (maximum)":""}</button>)}
      <p role="status">{budgetFeedback || (!amountOptions.length ? "No further budget can be approved under the workspace limit." : "")}</p>
    </aside>, document.body) : null}

    <audio ref={audioRef} preload="none" />
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <button type="button" className="secondary-button" disabled={(disabled && !active) || starting || budgetSaving}
        onClick={() => { pendingBudget.current = null; setBudgetBlocked(false); return active ? void stop() : void start(); }}>
        {active ? "Stop voice" : starting ? "Checking budget…" : "Start voice"}
      </button>
      {active ? <label>Address <select defaultValue="" onChange={(event) => { recipientRef.current = event.target.value; }}>
        <option value="">Entire meeting</option>
        {participants.map((participant) => <option key={participant.id} value={participant.id}>{participant.name}</option>)}
      </select></label> : null}
      {active ? <button type="button" className="secondary-button" onClick={()=>{
        const run=runRef.current; if(!run) return; run.agendaPaused=!run.agendaPaused; setAgendaPaused(run.agendaPaused);
        if(run.agendaPaused) { window.clearTimeout(run.agendaTimer); if(!run.floor?.responding) setStatus("Agenda paused. Speak to the agents or resume."); }
        else if(!run.floor?.responding && (!run.floor || run.floor.finalized)) scheduleAgenda(run,300);
      }}>{agendaPaused ? "Resume agenda" : "Pause after agenda item"}</button> : null}
      <small>Agent voices are AI-generated.</small>
    </div>
    <p role="status">{status}</p>
    {liveText || caption ? <p>{liveText || caption}</p> : null}
    {metrics.response != null || metrics.interrupt != null ? <small>
      {metrics.response != null ? `Previous turn to browser playback: ${metrics.response} ms. ` : ""}
      {metrics.interrupt != null ? `Speech detection event to playback stop: ${metrics.interrupt} ms.` : ""}
    </small> : null}
  </section>;
}

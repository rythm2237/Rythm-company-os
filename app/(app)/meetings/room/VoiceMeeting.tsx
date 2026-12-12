"use client";

import { useEffect, useRef, useState } from "react";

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
  sdp?: string;
  message?: Message;
  continue?: boolean;
  audio?: string;
  speaker?: string;
  speakerCode?: string;
  content?: string;
  turnId?: string;
};

type Run = {
  id: string;
  sequence: number;
  peer: RTCPeerConnection;
  microphone?: MediaStream;
  timer?: number;
  silenceTimer?: number;
  audioContext?: AudioContext;
  floor?: { providerId: string; eventId: string; ready: Promise<Result>; endedAt?: number; finalized?: boolean; manualCommit?: string };
  lastLoudAt: number;
  playback?: { url: string; cancel: () => void };
};

type Participant = { id: string; name: string };
type Props = {
  sessionId: string;
  participants: Participant[];
  disabled: boolean;
  onActive: (active: boolean) => void;
  onSpeaker: (code: string) => void;
  onMessage: (message: Message) => void;
};

async function postVoice(sessionId: string, run: Run, action: string, payload: object = {}, keepalive = false) {
  const response = await fetch("/api/meetings/voice", {
    method: "POST", headers: { "Content-Type": "application/json" }, keepalive,
    body: JSON.stringify({ sessionId, connectionId: run.id, action, ...payload }),
  });
  const result = await response.json() as Result;
  if (!response.ok) throw new Error(result.error ?? "Voice meeting request failed.");
  return result;
}

function disposeRun(run: Run) {
  window.clearTimeout(run.timer);
  window.clearInterval(run.silenceTimer);
  void run.audioContext?.close().catch(() => undefined);
  run.playback?.cancel();
  for (const track of run.microphone?.getTracks() ?? []) track.stop();
  run.peer.close();
}

export default function VoiceMeeting({ sessionId, participants, disabled, onActive, onSpeaker, onMessage }: Props) {
  const runRef = useRef<Run | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recipientRef = useRef("");
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("");
  const [caption, setCaption] = useState("");
  const [liveText, setLiveText] = useState("");
  const [metrics, setMetrics] = useState<{ response?: number; interrupt?: number }>({});

  async function stop(message = "Voice stopped.") {
    const run = runRef.current;
    if (!run) return;
    runRef.current = null;
    disposeRun(run);
    setCaption(""); setLiveText(""); setStatus(message); onSpeaker("");
    try {
      const result = await postVoice(sessionId, run, "stop", {}, true);
      if (result.message) onMessage(result.message);
    } catch { /* The microphone and local playback are already closed. */ }
    finally { setActive(false); onActive(false); }
  }

  useEffect(() => {
    const leave = () => {
      const run = runRef.current;
      if (!run) return;
      runRef.current = null;
      disposeRun(run);
      void postVoice(sessionId, run, "stop", {}, true).catch(() => undefined);
    };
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
      audio.onended = () => { clear(); resolve(true); };
      audio.onerror = () => { clear(); reject(new Error("Agent audio could not play.")); };
      audio.onplaying = () => {
        if (endedAt !== undefined) setMetrics((prior) => ({ ...prior, response: Math.round(performance.now() - endedAt) }));
        onSpeaker(result.speakerCode ?? "");
        setStatus(`${result.speaker} is speaking`);
        setLiveText("");
        setCaption(result.content?.split("\n[Sources:")[0] ?? "");
      };
      audio.src = url;
      void audio.play().catch((error: unknown) => { if (run.playback?.url === url) { clear(); reject(error); } });
    });
  }

  async function respond(run: Run, floor: NonNullable<Run["floor"]>, content: string, uncertain: boolean) {
    const isCurrent = () => runRef.current === run && run.floor === floor;
    try {
      await floor.ready;
      if (!isCurrent()) return;
      const human = await postVoice(sessionId, run, "human", {
        eventId: floor.eventId, content, uncertain, recipient: recipientRef.current || undefined,
      });
      if (human.message && runRef.current === run) onMessage(human.message);
      if (!isCurrent()) return;
      setLiveText(""); setStatus("Agents are considering the question…"); onSpeaker("");
      let measureAt = floor.endedAt;
      for (let attempt = 0; attempt < 3 && isCurrent(); attempt++) {
        const turn = await postVoice(sessionId, run, "next", { eventId: floor.eventId });
        if (!isCurrent()) return;
        if (!turn.turnId) {
          if (turn.continue) continue;
          break;
        }
        const heard = await play(run, turn, measureAt);
        measureAt = undefined;
        if (!heard || !isCurrent()) return;
        const delivered = await postVoice(sessionId, run, "delivered", { eventId: turn.turnId });
        if (delivered.message && runRef.current === run) onMessage(delivered.message);
        if (!isCurrent()) return;
        onSpeaker("");
        if (!delivered.continue) break;
      }
      if (isCurrent()) setStatus("Listening for the chair…");
    } catch (error) {
      if (isCurrent()) void stop(error instanceof Error ? error.message : "Voice response failed.");
    }
  }

  async function start() {
    if (runRef.current || active || disabled) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setStatus("Voice requires a supported browser and a secure connection.");
      return;
    }
    const run: Run = { id: crypto.randomUUID(), sequence: 0, peer: new RTCPeerConnection(), lastLoudAt: 0 };
    if (typeof AudioContext !== "undefined") {
      run.audioContext = new AudioContext();
      void run.audioContext.resume().catch(() => undefined);
    }
    runRef.current = run;
    recipientRef.current = "";
    setActive(true); onActive(true); setMetrics({}); setStatus("Connecting microphone…");
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (runRef.current !== run) { microphone.getTracks().forEach((track) => track.stop()); return; }
      run.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        run.peer.addTrack(track, microphone);
        track.onended = () => { if (runRef.current === run) void stop("Microphone disconnected. Start voice to reconnect."); };
      }
      const channel = run.peer.createDataChannel("oai-events");
      if (run.audioContext) {
        const analyser = run.audioContext.createAnalyser();
        analyser.fftSize = 1024;
        run.audioContext.createMediaStreamSource(microphone).connect(analyser);
        const waveform = new Float32Array(analyser.fftSize);
        run.silenceTimer = window.setInterval(() => {
          if (runRef.current !== run || run.audioContext?.state !== "running" || channel.readyState !== "open") return;
          analyser.getFloatTimeDomainData(waveform);
          const level = Math.sqrt(waveform.reduce((sum, sample) => sum + sample * sample, 0) / waveform.length);
          const now = performance.now();
          if (level > 0.012) run.lastLoudAt = now;
          const floor = run.floor;
          // Some WebRTC streams suppress trailing silence. Give server VAD time to commit
          // automatically, then explicitly commit only if it never reported an end.
          if (!floor || floor.endedAt !== undefined || now - run.lastLoudAt < 1200) return;
          floor.endedAt = run.lastLoudAt;
          floor.manualCommit = "commit-" + floor.eventId;
          channel.send(JSON.stringify({ type: "input_audio_buffer.commit", event_id: floor.manualCommit }));
        }, 50);
      }
      channel.onopen = () => { if (runRef.current === run) setStatus("Listening for the chair…"); };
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
          if (event.type === "input_audio_buffer.speech_started") {
            if (run.floor?.providerId === event.item_id) return;
            const started = performance.now();
            if (run.playback) {
              run.playback.cancel();
              setMetrics((prior) => ({ ...prior, interrupt: Math.round(performance.now() - started) }));
            }
            const eventId = crypto.randomUUID();
            const ready = postVoice(sessionId, run, "speech", { eventId, sequence: ++run.sequence });
            run.floor = { providerId: event.item_id, eventId, ready };
            run.lastLoudAt = performance.now();
            void ready.then((result) => {
              if (result.message && runRef.current === run) onMessage(result.message);
            }).catch(() => { if (runRef.current === run && run.floor?.eventId === eventId) void stop("Voice state changed. Start voice to reconnect."); });
            setCaption(""); setLiveText(""); setStatus("Chair speaking…"); onSpeaker("CEO");
            return;
          }
          const floor = run.floor;
          if (event.type === "error") {
            if (floor?.manualCommit && event.error?.event_id === floor.manualCommit && event.error?.code === "input_audio_buffer_commit_empty") return;
            void stop("OpenAI Realtime disconnected. Start voice to reconnect.");
            return;
          }
          if (!floor) return;
          if (event.type === "input_audio_buffer.committed" && floor.manualCommit && !floor.finalized) {
            floor.providerId = event.item_id;
            floor.manualCommit = undefined;
          }
          if (floor.providerId !== event.item_id) return;
          if (event.type === "input_audio_buffer.speech_stopped") {
            floor.endedAt ??= performance.now();
            floor.manualCommit = undefined;
          }
          if (event.type === "conversation.item.input_audio_transcription.delta") {
            setLiveText((text) => (text + String(event.delta ?? "")).slice(0, 4000));
          }
          if (event.type === "conversation.item.input_audio_transcription.failed") {
            setLiveText(""); setStatus("Speech could not be transcribed. Please repeat."); onSpeaker("");
          }
          if (event.type === "conversation.item.input_audio_transcription.completed" && !floor.finalized) {
            floor.finalized = true;
            const transcript = String(event.transcript ?? "").trim();
            const uncertain = Array.isArray(event.logprobs) && event.logprobs.some((token: { logprob?: number }) => (token.logprob ?? 0) < -1.5);
            if (transcript) void respond(run, floor, transcript, uncertain);
            else { setLiveText(""); setStatus("No speech was transcribed. Please repeat."); onSpeaker(""); }
          }
        } catch { void stop("Invalid Realtime event. Start voice to reconnect."); }
      };
      const offer = await run.peer.createOffer();
      await run.peer.setLocalDescription(offer);
      if (runRef.current !== run) return;
      const result = await postVoice(sessionId, run, "start", { sdp: offer.sdp });
      if (runRef.current !== run) { void postVoice(sessionId, run, "stop", {}, true).catch(() => undefined); return; }
      if (!result.sdp) throw new Error("Realtime returned no WebRTC answer.");
      await run.peer.setRemoteDescription({ type: "answer", sdp: result.sdp });
      if (runRef.current === run) run.timer = window.setTimeout(() => void stop("Voice time limit reached. Start voice to reconnect."), 4.5 * 60_000);
    } catch (error) {
      if (runRef.current === run) {
        const message = error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone permission denied. Allow microphone access or use the text meeting."
          : error instanceof Error ? error.message : "Voice could not start.";
        void stop(message);
      }
    }
  }

  return <section aria-label="Voice meeting">
    <audio ref={audioRef} preload="none" />
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <button type="button" className="secondary-button" disabled={disabled && !active}
        onClick={() => active ? void stop() : void start()}>
        {active ? "Stop voice" : "Start voice"}
      </button>
      {active ? <label>Address <select defaultValue="" onChange={(event) => { recipientRef.current = event.target.value; }}>
        <option value="">Entire meeting</option>
        {participants.map((participant) => <option key={participant.id} value={participant.id}>{participant.name}</option>)}
      </select></label> : null}
      <small>Agent voices are AI-generated.</small>
    </div>
    <p role="status">{status}</p>
    {liveText || caption ? <p>{liveText || caption}</p> : null}
    {metrics.response != null || metrics.interrupt != null ? <small>
      {metrics.response != null ? `End of speech to browser playback: ${metrics.response} ms. ` : ""}
      {metrics.interrupt != null ? `Speech detection event to playback stop: ${metrics.interrupt} ms.` : ""}
    </small> : null}
  </section>;
}

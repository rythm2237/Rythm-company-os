"use client";

import { readableMeetingMessage } from "@/lib/meetings/message-content";

import { Button } from "@/components/ui/Button";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AgentPortrait } from "@/app/components/agent-portrait";
import styles from "./boardroom-immersive.module.css";
import type { MeetingFinding } from "@/lib/meetings/discovery";
import VoiceMeeting from "./VoiceMeeting";
import { canRunTextDeliberation } from "@/lib/meetings/meeting-mode-policy";
import PresentationScreen from "./PresentationScreen";
import { assignSeats, SEATS } from "./presentation-layout";

type TranscriptMessage = { id?: string; turnIndex: number; roundNo: number; messageType: string; content: string; speakerCode: string; speakerName: string; speakerRole?: string };
type Participant = { id: string; agentCode: string; name: string; roleTitle: string; avatarUrl: string | null; enabled: boolean };
type LegalReview = { id?: string; status?: string; outcome?: string | null; executive_note?: string | null; risk_summary?: string | null; conditions?: unknown; jurisdictions?: unknown; licensed_counsel_required?: boolean; estimated_cost_usd?: number; error_message?: string | null };
type Props = {
  sessionId: string;
  meetingMode: "text" | "voice";
  voiceEnabled?: boolean;
  voiceAutoStart?: boolean;
  typedPilot?: boolean;
  discoveryEnabled?: boolean;
  discovery?: MeetingFinding[] | null;
  initialVoiceSummary?: string;
  meetingStatus: string;
  initialStatus: string;
  initialMessages: TranscriptMessage[];
  initialError?: string | null;
  meetingTitle: string;
  decisionQuestion: string;
  maxRounds: number;
  budgetCapUsd: number;
  participants: Participant[];
  meetingAgenda?: string[];
  meetingStartedAt?: string | null;
  humanAvatarUrl?: string | null;
  humanName?: string | null;
};
type RailMode = "transcript" | "summary" | "governance";
type LeftMode = "agenda" | "decisions";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const excerpt = (value: string, max = 190) => value.replace(/[#*_`>-]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) + (value.length > max ? "…" : "");


async function jsonPost(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify(body) });
  const raw = await response.text();
  let payload: Record<string, any> = {};
  if (raw) { try { payload = JSON.parse(raw); } catch { throw new Error(`Meeting runtime returned HTTP ${response.status} with a non-JSON response.`); } }
  if (!response.ok || !payload.ok) throw new Error(String(payload.error ?? `Request failed with HTTP ${response.status}.`));
  return payload;
}
async function jsonGet(path: string) {
  const response = await fetch(path, { headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store" });
  const raw = await response.text();
  let payload: Record<string, any> = {};
  if (raw) { try { payload = JSON.parse(raw); } catch { throw new Error(`Meeting runtime returned HTTP ${response.status} with a non-JSON response.`); } }
  if (!response.ok || !payload.ok) throw new Error(String(payload.error ?? `Request failed with HTTP ${response.status}.`));
  return payload;
}
async function postMeetingTurn(sessionId: string) {
  let last: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try { return await jsonPost("/api/meetings/deliberate", { sessionId }); }
    catch (cause) {
      last = cause;
      const network = cause instanceof TypeError || (cause instanceof Error && cause.message === "Failed to fetch");
      if (!network || attempt === 3) throw cause;
      await delay(900 * attempt);
    }
  }
  throw last instanceof Error ? last : new Error("Meeting runtime could not be reached.");
}

export default function DeliberationConsole({
  sessionId, meetingMode, meetingStatus, initialStatus, initialMessages, initialError, meetingTitle, decisionQuestion,
  maxRounds, budgetCapUsd, participants, meetingAgenda = [], meetingStartedAt, humanAvatarUrl, humanName, voiceEnabled, typedPilot, voiceAutoStart, initialVoiceSummary, discoveryEnabled, discovery,
}: Props) {
  const router = useRouter();
  const pauseRef = useRef(false);
  const ceoInputRef = useRef<HTMLInputElement>(null);
  const [meetingState, setMeetingState] = useState(meetingStatus);
  const [status, setStatus] = useState(initialStatus);
  const [messages, setMessages] = useState(initialMessages);
  const voiceSelected = meetingMode === "voice";
  const [voiceActive, setVoiceActive] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(initialError ?? "");
  const [progressText, setProgressText] = useState("");
  const [activeSpeaker, setActiveSpeaker] = useState("");
  const [paused, setPaused] = useState(false);
  const [ceoText, setCeoText] = useState("");
  const [ceoSending, setCeoSending] = useState(false);
  const [recipient, setRecipient] = useState("ALL");
  const [chairClosing, setChairClosing] = useState(false);
  const [summary, setSummary] = useState(initialVoiceSummary ?? "");
  const [summarizing, setSummarizing] = useState(false);
  const [summaryLanguage, setSummaryLanguage] = useState("__meeting__");
  const [customSummaryLanguage, setCustomSummaryLanguage] = useState("");
  const [legalTriage, setLegalTriage] = useState<"pending" | "recommended" | "not_indicated">("pending");
  const [legalTriageReason, setLegalTriageReason] = useState("");
  const [legalReview, setLegalReview] = useState<LegalReview | null>(null);
  const [legalReviewRunning, setLegalReviewRunning] = useState(false);
  const [railMode, setRailMode] = useState<RailMode>("transcript");
  const [railOpen, setRailOpen] = useState(false);
  const [leftMode, setLeftMode] = useState<LeftMode>("agenda");
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [focusRoom, setFocusRoom] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [voiceAgenda, setVoiceAgenda] = useState({index:0,count:Math.max(1,meetingAgenda.length),deferred:[] as number[]});
  useEffect(()=>{ if(meetingMode==="voice") setSlideOffset(0); },[meetingMode,voiceAgenda.index]);
  const [elapsed, setElapsed] = useState(0);
  const [slideCount, setSlideCount] = useState(4);
  const [mobileSlideCount, setMobileSlideCount] = useState(4);
  const [endConfirm, setEndConfirm] = useState(false);
  const seatsRef = useRef(new Map<string, string>());
  seatsRef.current = assignSeats(participants.map((p) => p.id), seatsRef.current);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setEndConfirm(false); setNavOpen(false); setRailOpen(false); setFocusRoom(false); }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("rythm-boardroom-managed");
    return () => document.documentElement.classList.remove("rythm-boardroom-managed");
  }, []);
  useEffect(() => {
    if (dismissed) return;
    if (window.matchMedia("(min-width: 901px) and (max-width: 1100px)").matches) { setLeftCollapsed(true); setRightCollapsed(true); }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.classList.add("rythm-boardroom-active");
    return () => { document.body.style.overflow = previousOverflow; document.documentElement.classList.remove("rythm-boardroom-active"); };
  }, [dismissed]);
  useEffect(() => { try { const saved = localStorage.getItem(`rythm:boardroom:ceo:${sessionId}`); if (saved) setCeoText(saved); } catch {} }, [sessionId]);
  useEffect(() => { try { if (ceoText) localStorage.setItem(`rythm:boardroom:ceo:${sessionId}`, ceoText); else localStorage.removeItem(`rythm:boardroom:ceo:${sessionId}`); } catch {} }, [ceoText, sessionId]);
  useEffect(() => {
    setMeetingState(meetingStatus);
    setStatus(initialStatus);
    setMessages((current) => {
      const currentTurn = current.reduce((max, message) => Math.max(max, Number(message.turnIndex ?? 0)), 0);
      const incomingTurn = initialMessages.reduce((max, message) => Math.max(max, Number(message.turnIndex ?? 0)), 0);
      return incomingTurn > currentTurn || initialMessages.length > current.length ? initialMessages : current;
    });
  }, [meetingStatus, initialStatus, initialMessages]);
  useEffect(() => {
    if (meetingState !== "running" || voiceActive) return;
    const timer = window.setInterval(() => router.refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [meetingState, router, voiceActive]);
  useEffect(() => {
    const recorded = Date.parse(meetingStartedAt ?? "");
    const start = Number.isFinite(recorded) ? recorded : voiceSelected && meetingState === "running" ? Date.now() : NaN;
    const update = () => {
      if (!Number.isFinite(start)) { setElapsed(0); return; }
      setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };
    update();
    if (meetingState !== "running") return;
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [meetingStartedAt, meetingState, voiceSelected]);
  useEffect(() => {
    if (status !== "completed" || meetingState !== "completed") return;
    let cancelled = false;
    (async () => {
      try {
        const triage = await jsonGet(`/api/meetings/legal-triage?sessionId=${encodeURIComponent(sessionId)}`);
        if (cancelled) return;
        let triageStatus = (triage.status ?? "pending") as "pending" | "recommended" | "not_indicated";
        let reason = String(triage.reason ?? "");
        if (triageStatus === "pending") {
          const completedTriage = await jsonPost("/api/meetings/legal-triage", { sessionId });
          triageStatus = (completedTriage.status ?? "pending") as typeof triageStatus;
          reason = String(completedTriage.reason ?? "");
        }
        if (!cancelled) { setLegalTriage(triageStatus); setLegalTriageReason(reason); }
        const reviewPayload = await jsonGet(`/api/meetings/legal-review?sessionId=${encodeURIComponent(sessionId)}`);
        if (!cancelled) setLegalReview((reviewPayload.review ?? null) as LegalReview | null);
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : "Legal governance status could not be loaded."); }
    })();
    return () => { cancelled = true; };
  }, [sessionId, status, meetingState]);

  const agentTurns = useMemo(() => messages.filter((m) => m.speakerCode !== "CEO" && m.speakerCode !== "SYSTEM" && ["position", "challenge", "synthesis", "chair_follow_up"].includes(m.messageType)).length, [messages]);
  const canRun = canRunTextDeliberation(meetingMode, meetingState, status, voiceActive);
  const awaitingChairClose = meetingState === "running" && status === "completed";
  const expectedSpeaker = () => {
    const last = messages.at(-1);
    if (last?.speakerCode === "CEO" && agentTurns >= participants.length * maxRounds) return participants.find((p) => p.agentCode === "B-001")?.agentCode ?? "B-001";
    return participants.length ? participants[agentTurns % participants.length]?.agentCode ?? "" : "";
  };
  const appendTurn = (payload: Record<string, any>) => {
    if (!payload.content) return;
    const next: TranscriptMessage = { turnIndex: Number(payload.turnIndex ?? 0), roundNo: Number(payload.roundNo ?? 1), messageType: String(payload.phase ?? "position"), content: String(payload.content), speakerCode: String(payload.speaker?.code ?? "B-001"), speakerName: String(payload.speaker?.name ?? "Executive Orchestrator"), speakerRole: String(payload.speaker?.role ?? "Meeting synthesis") };
    setMessages((current) => current.some((message) => message.turnIndex === next.turnIndex) ? current : [...current, next]);
    setActiveSpeaker(next.speakerCode);
  };

  const stepMeeting = async () => {
    if (running || !canRun) return;
    pauseRef.current = false; setPaused(false); setRunning(true); setError(""); setActiveSpeaker(expectedSpeaker()); setProgressText("Running one governed turn…");
    try {
      const payload = await postMeetingTurn(sessionId); appendTurn(payload); setStatus(String(payload.status ?? "running"));
      if (payload.status === "completed") { setProgressText("Agent synthesis is complete. Human CEO closure is required."); setActiveSpeaker(""); router.refresh(); }
      else { pauseRef.current = true; setPaused(true); setProgressText(`${payload.speaker?.code ?? "Agent"} completed one turn. Meeting paused for Chair review.`); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Meeting execution failed."); }
    finally { setRunning(false); }
  };
  const runMeeting = async () => {
    if (running || !canRun) return;
    pauseRef.current = false; setPaused(false); setRunning(true); setError(""); setProgressText("Governed deliberation running…");
    try {
      for (let step = 0; step < 40; step += 1) {
        if (pauseRef.current) { setPaused(true); setProgressText("Paused by Human CEO at a safe turn boundary."); return; }
        setActiveSpeaker(expectedSpeaker());
        const payload = await postMeetingTurn(sessionId); appendTurn(payload); setStatus(String(payload.status ?? "running"));
        if (payload.status === "completed") { setProgressText("Agent synthesis complete. Awaiting Human CEO closure."); setActiveSpeaker(""); router.refresh(); return; }
        setProgressText(`${payload.speaker?.code ?? "Agent"} completed ${payload.phase ?? "turn"}. ${Number(payload.remainingTurns ?? 0)} turns remain.`);
        await delay(600);
      }
      throw new Error("Meeting exceeded the maximum client orchestration steps.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Meeting execution failed."); router.refresh(); }
    finally { setRunning(false); if (!pauseRef.current) setActiveSpeaker(""); }
  };
  const pauseAgents = () => { pauseRef.current = true; setPaused(true); setProgressText("Pause requested. The current safe turn will finish before Agents stop."); };
  const continueDiscussion = () => { if (!canRun) return; pauseRef.current = false; setPaused(false); setActiveSpeaker(""); setProgressText("Human CEO released the floor. Agents are continuing deliberation…"); void runMeeting(); };
  const managerIntervention = () => {
    if (running) pauseAgents();
    setRailMode("transcript"); setRailOpen(true);
    if (!voiceSelected) window.setTimeout(() => ceoInputRef.current?.focus(), 80);
  };
  const sendCeoContribution = async () => {
    const text = ceoText.trim(); if (text.length < 2 || ceoSending || voiceActive || voiceSelected) return;
    setCeoSending(true); setError("");
    try {
      const target = recipient === "ALL" ? "EVERYONE" : recipient;
      const content = `CHAIR MESSAGE TO ${target} — ${text}`;
      const payload = await jsonPost("/api/meetings/ceo-contribute", { sessionId, content });
      setMessages((current) => [...current, { turnIndex: Number(payload.turnIndex ?? current.length + 1), roundNo: Number(payload.roundNo ?? 1), messageType: "ceo_contribution", content: String(payload.content ?? content), speakerCode: "CEO", speakerName: "Human CEO", speakerRole: "Meeting Chair" }]);
      setStatus(String(payload.sessionStatus ?? status)); setCeoText(""); setPaused(true); pauseRef.current = true; setActiveSpeaker("CEO"); setProgressText(`Chair message recorded for ${target}. Select Next Action to let Agents respond.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "CEO contribution could not be added."); }
    finally { setCeoSending(false); }
  };
  const closeMeeting = async () => {
    if (!awaitingChairClose || chairClosing) return;
    setEndConfirm(false); setChairClosing(true); setError("");
    try { await jsonPost("/api/meetings/close", { sessionId }); setMeetingState("completed"); setActiveSpeaker(""); setPaused(true); setProgressText("Meeting closed by Human CEO. Decision governance is available."); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Meeting could not be closed."); }
    finally { setChairClosing(false); }
  };
  const requestSummary = async () => {
    if (summarizing || voiceActive) return;
    const requested = summaryLanguage === "__meeting__" ? "" : summaryLanguage === "__other__" ? customSummaryLanguage.trim() : summaryLanguage;
    if (summaryLanguage === "__other__" && requested.length < 2) { setError("Enter the summary language."); return; }
    if (messages.length < 2) { setRailMode("summary"); setRailOpen(true); return; }
    setSummarizing(true); setError("");
    try { const payload = await jsonPost("/api/meetings/summarize", { sessionId, summaryLanguage: requested }); setSummary(String(payload.summary ?? "")); setRailMode("summary"); setRailOpen(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Meeting summary failed."); }
    finally { setSummarizing(false); }
  };
  const requestLegalReview = async () => {
    if (legalReviewRunning) return;
    setLegalReviewRunning(true); setError("");
    try { const payload = await jsonPost("/api/meetings/legal-review", { sessionId }); setLegalReview((payload.review ?? null) as LegalReview | null); setRailMode("governance"); setRailOpen(true); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "AI legal review failed."); }
    finally { setLegalReviewRunning(false); }
  };

  const displayMessages = useMemo(() => messages.map(message => ({ ...message, content: readableMeetingMessage(message.content) })), [messages]);
  const latest = [...displayMessages].slice(-20).reverse();
  const lastAgentMessage = [...displayMessages].reverse().find((m) => !["CEO", "SYSTEM"].includes(m.speakerCode));
  const currentRound = lastAgentMessage?.roundNo ?? 1;
  const active = participants.find((p) => p.agentCode === activeSpeaker);
  const completed = status === "completed";
  const lastMessage = messages.at(-1);
  const chairHasFloor = canRun && paused && lastMessage?.speakerCode === "CEO";
  const synthesis = [...displayMessages].reverse().find((m) => m.messageType === "synthesis");
  const recentChallenges = [...displayMessages].filter((m) => m.messageType === "challenge").slice(-3);
  const recentPositions = [...displayMessages].filter((m) => m.messageType === "position").slice(-3);
  const voiceAgendaItems=meetingAgenda.length?meetingAgenda:[decisionQuestion];
  const voiceAgendaComplete=voiceAgenda.index>=voiceAgenda.count;
  const currentVoiceMessages=displayMessages.filter(m=>m.messageType==="voice_turn"&&!/^(I couldn't verify an answer|نتوانستم پاسخ را|Ich konnte die Antwort|A rendelkezésre álló bizonyítékok)/i.test(m.content)&&m.roundNo===Math.min(voiceAgenda.index+1,voiceAgenda.count)).slice(-2);
  const slideDeck = useMemo(() => [
    { eyebrow: "MEETING OBJECTIVE", title: decisionQuestion, bullets: meetingAgenda.length ? meetingAgenda : ["Clarify the decision to be made.", "Surface strategic and operational constraints.", "Challenge assumptions before recommendation."], footer: "Human CEO retains final authority." },
    { eyebrow: `ROUND ${currentRound} · POSITIONS`, title: "Current executive positions", bullets: recentPositions.length ? recentPositions.map((m) => `${m.speakerName}: ${m.content}`) : ["Positions will appear as Agents complete governed turns."], footer: "Only authorized meeting participants are represented in this room." },
    { eyebrow: `ROUND ${currentRound} · CHALLENGE`, title: "Assumptions under challenge", bullets: recentChallenges.length ? recentChallenges.map((m) => `${m.speakerName}: ${m.content}`) : ["Challenge rounds will surface risk, evidence and execution constraints."], footer: "The Human CEO can intervene at any safe turn boundary." },
    { eyebrow: "DECISION BRIEF", title: synthesis ? "Synthesis ready for Human CEO" : "Decision synthesis", bullets: synthesis ? synthesis.content.split(/\n+/).filter(Boolean) : ["The final synthesis appears here after governed deliberation."], footer: "AI recommendation is advisory and non-binding." },
  ], [decisionQuestion, meetingAgenda, currentRound, recentPositions, recentChallenges, synthesis]);
  const activeDeck=voiceSelected?[{eyebrow:voiceAgendaComplete?(voiceAgenda.deferred.length?"AGENDA END REACHED":"AGENDA DISCUSSION COMPLETE"):`AGENDA ${voiceAgenda.index+1} OF ${voiceAgenda.count}`,title:voiceAgendaComplete?"Review the discussion with the Human CEO":voiceAgendaItems[Math.min(voiceAgenda.index,voiceAgendaItems.length-1)],bullets:currentVoiceMessages.length?currentVoiceMessages.map(m=>`${m.speakerName}: ${excerpt(m.content,150)}`):[voiceAgendaComplete?"End of the agenda reached. Review any deferred topics and request a summary.":"Agents discuss this agenda item; the chair may speak or pause."],footer:"Human CEO retains final authority."}]:slideDeck;
  const progressDenominator = Math.max(1, participants.length * maxRounds + 1);
  const progressPct = voiceSelected ? Math.min(100,Math.round(100*voiceAgenda.index/Math.max(1,voiceAgenda.count))) : Math.min(100, Math.round((agentTurns / progressDenominator) * 100));
  const agendaItems = voiceSelected?voiceAgendaItems:meetingAgenda.length ? meetingAgenda : ["Meeting objective", "Agent positions", "Challenge round", "Synthesis", "Human CEO decision"];
  const formatElapsed = (seconds: number) => `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const roomState = voiceSelected && !completed ? (voiceAgendaComplete ? (voiceAgenda.deferred.length?"Agenda end reached; deferred topics remain":"Agenda discussion complete") : voiceActive ? "Voice active" : voiceEnabled ? "Voice not started" : "Voice unavailable") : chairHasFloor ? "Chair has floor" : paused ? "Paused" : running ? "Running" : completed ? "Synthesis ready" : "Ready";
  const managerDisplayName = humanName?.trim() || "Human CEO";

  if (dismissed) return null;

  return <section className={`${styles.immersiveBoardroom} ${leftCollapsed ? styles.leftCollapsed : ""} ${rightCollapsed ? styles.rightCollapsed : ""} ${focusRoom ? styles.focusRoom : ""}`} aria-label="RYTHM executive boardroom">
    <div className={styles.desktopExperience} inert={endConfirm}>
      <header className={styles.controlHeader}>
        <div className={styles.brandCluster}>
          <Image src="/brand/logo-navbar-inverse.svg" width={154} height={38} alt="RYTHM Company OS" priority />
        </div>
        <div className={styles.meetingIdentity}><span className={styles.liveDot} /><div><strong>{meetingTitle}</strong><small>Live governed meeting</small></div></div>
        <div className={styles.headerMetrics}>
          <div><small>Meeting time</small><strong>{formatElapsed(elapsed)}</strong></div>
          <div><small>Participants</small><strong>{participants.length + 1}</strong></div>
          <div className={styles.currentSpeaker}><small>Current speaker</small><strong>{active?.name ?? (activeSpeaker === "CEO" ? managerDisplayName : roomState)}</strong><span className={styles.headerWave}>▮▮▮▮▮</span></div>
        </div>
        <div className={styles.headerActions}>
          <Button onClick={() => setFocusRoom(true)}>Focus Room</Button>
          <Button onClick={() => meetingState === "completed" ? router.push("/meetings") : document.querySelector<HTMLButtonElement>(".boardroom-leave-room")?.click()}>Leave room</Button>
          <Button onClick={async () => { try { await document.documentElement.requestFullscreen?.(); } catch { setProgressText("Fullscreen is unavailable in this browser."); } }} aria-label="Enter fullscreen">Full screen</Button>
          <Button onClick={() => setRailOpen((v) => !v)}>{railOpen ? "Close Notes" : "Notes"}</Button>
        </div>
      </header>

      <aside className={styles.leftSidebar}>
        <Button aria-expanded={!leftCollapsed} className={styles.collapseLeft} onClick={() => setLeftCollapsed((v) => !v)} aria-label="Toggle left menu">{leftCollapsed ? "›" : "‹"}</Button>
        <nav className={styles.leftNav}>
          <Button title="Meeting Room" className={leftMode === "agenda" ? styles.navActive : ""} onClick={() => setLeftMode("agenda")}><span>◫</span><b>Meeting Room</b></Button>
          <Button title="Agenda" onClick={() => { setLeftCollapsed(false); setLeftMode("agenda"); }}><span>☷</span><b>Agenda</b></Button>
          <Button title="Key Decisions" className={leftMode === "decisions" ? styles.navActive : ""} onClick={() => { setLeftMode("decisions"); setRailMode("governance"); setRailOpen(true); }}><span>◇</span><b>Key Decisions</b></Button>
          <Button title="Files & Docs" onClick={() => router.push("/company-library")}><span>▤</span><b>Files & Docs</b></Button>
          <Button title="Reports" onClick={() => router.push("/command-center")}><span>▥</span><b>Reports</b></Button>
          <Button title="Settings" onClick={() => router.push("/settings")}><span>⚙</span><b>Settings</b></Button>
          <Button title="Meeting History" onClick={() => router.push("/meetings")}><span>↶</span><b>Meeting History</b></Button>
        </nav>
        {!leftCollapsed ? <div className={styles.leftPanelContent}>
          {leftMode === "agenda" ? <div className={styles.panelCard}><div className={styles.panelTitle}><strong>Agenda</strong><span>{progressPct}%</span></div><div className={styles.progressBar}><i style={{ width: `${progressPct}%` }} /></div><ol>{agendaItems.map((item, index) => <li key={`${item}-${index}`} className={index === Math.min(agendaItems.length - 1, voiceSelected ? voiceAgenda.index : Math.floor((progressPct / 100) * agendaItems.length)) ? styles.agendaActive : ""}><span>{index + 1}</span><b title={item}>{item}{voiceSelected&&voiceAgenda.deferred.includes(index)?" (Deferred)":""}</b></li>)}</ol></div> : <div className={styles.panelCard}><div className={styles.panelTitle}><strong>Key Decisions</strong><span>{completed ? "Ready" : "Open"}</span></div><div className={styles.decisionCard}><b>{completed ? "Synthesis available for Human CEO review" : "No final decision yet"}</b><small>{completed ? "Review governance before recording the Human CEO decision." : "The decision remains open while deliberation is running."}</small></div><Button className={styles.panelAction} onClick={() => { setRailMode("governance"); setRailOpen(true); }}>Open Governance</Button></div>}
        </div> : null}
      </aside>

      <main className={styles.roomStage}><div className={styles.roomCanvas}>
        <Image src="/boardroom/boardroom-room-8bf0f8f2.png" alt="RYTHM executive boardroom" fill priority unoptimized className={styles.roomScene} />
        <PresentationScreen slides={activeDeck} index={slideOffset} onCount={setSlideCount} />
        {participants.filter((agent) => seatsRef.current.has(agent.id)).map((agent) => {
          const seat = SEATS.find((item) => item.id === seatsRef.current.get(agent.id))!;
          const { x, y } = seat;
          const speaking = activeSpeaker === agent.agentCode;
          const seatStyle = { "--seat-x": x, "--seat-y": y, "--seat-scale": seat.id.endsWith("rear") ? .92 : seat.id.endsWith("front") ? 1.04 : 1 } as CSSProperties;
          return <Button key={agent.id} data-seat-id={seat.id} data-speaking={speaking} title={`${agent.name} · ${agent.roleTitle}${speaking ? (voiceSelected ? " · Speaking" : " · Responding") : ""}`} aria-label={`Address ${agent.name}, ${agent.roleTitle}`} type="button" className={`${styles.agentSeat} ${speaking ? styles.agentSeatActive : ""}`} style={seatStyle} onClick={() => { setRecipient(agent.agentCode); managerIntervention(); }}>
            <AgentPortrait agentCode={agent.agentCode} avatarUrl={agent.avatarUrl} alt={agent.name} className={styles.seatAvatar} />
            <span><b>{agent.name}</b><small>{agent.roleTitle}</small></span>
            {speaking ? <em>▮▮▮▮</em> : null}
          </Button>;
        })}
        <div className={styles.managerSeat}>
          {humanAvatarUrl ? <Image src={humanAvatarUrl} width={42} height={42} alt={managerDisplayName} className={styles.managerAvatar} unoptimized /> : <span className={styles.managerMonogram}>YOU</span>}
          <span><b>{managerDisplayName}</b><small>Meeting Manager · Final authority</small></span>
        </div>
        </div>{participants.length > SEATS.length ? <Button className={styles.extraParticipants} onClick={() => setRightCollapsed(false)}>All {participants.length} AI participants →</Button> : null}<div className={styles.stageStatus} role="status"><b>{active ? `${active.name} is ${voiceSelected ? "speaking" : "responding"}` : activeSpeaker === "CEO" ? `${managerDisplayName} has the floor` : roomState}</b><span>{lastAgentMessage ? excerpt(lastAgentMessage.content, 170) : progressText || "Boardroom ready for governed deliberation."}</span></div>
        {error ? <div className={styles.stageError} role="alert">{error}</div> : null}
        {focusRoom ? <Button className={styles.exitFocus} onClick={() => setFocusRoom(false)}>Exit Focus Room</Button> : null}
      </main>

      <aside className={styles.rightSidebar}>
        <Button aria-expanded={!rightCollapsed} className={styles.collapseRight} onClick={() => setRightCollapsed((v) => !v)} aria-label="Toggle participants panel">{rightCollapsed ? "‹" : "›"}</Button>
        {!rightCollapsed ? <><div className={styles.participantHeader}><strong>Participants ({participants.length + 1})</strong></div><div className={styles.managerRow}>{humanAvatarUrl ? <Image src={humanAvatarUrl} width={42} height={42} alt={managerDisplayName} className={styles.listAvatar} unoptimized /> : <span className={styles.listMonogram}>YOU</span>}<div><b>{managerDisplayName}</b><small>Human CEO · Final authority</small></div></div><div className={styles.sectionLabel}>AI Agents</div><div className={styles.participantList}>{participants.map((agent) => { const speaking = activeSpeaker === agent.agentCode; return <Button key={agent.id} title={`${agent.name} · ${agent.roleTitle}`} aria-label={`Address ${agent.name}, ${agent.roleTitle}`} className={speaking ? styles.participantActive : ""} onClick={() => { setRecipient(agent.agentCode); managerIntervention(); }}><AgentPortrait agentCode={agent.agentCode} avatarUrl={agent.avatarUrl} alt={agent.name} className={styles.listAvatar} /><span><b>{agent.name}</b><small>{agent.roleTitle}</small></span>{speaking ? <em>{voiceSelected ? "Speaking" : "Responding"}</em> : <i title={agent.enabled ? "Present" : "Disabled"} />}</Button>; })}</div></> : null}
      </aside>

      <footer className={styles.controlDock}>
        <div className={styles.primaryControls}>
          {completed ? <Button className={styles.approveAction} onClick={() => { setRailMode("governance"); setRailOpen(true); }}>Review synthesis</Button> : null}
          <Button className={styles.nextSlideAction} onClick={() => setSlideOffset((v) => (v + 1) % slideCount)}>Next Slide →</Button>
          <Button className={styles.nextAction} title={voiceSelected ? "Use Start voice and speak to the chair" : !canRun ? "Available while a governed session is ready or running" : "Run one authorized turn"} onClick={() => (chairHasFloor ? continueDiscussion() : stepMeeting())} disabled={running || !canRun}>{running ? "Agent working…" : "Next Action ↗"}</Button>
        </div>
        <div className={styles.secondaryControls}>
          <Button onClick={() => running ? pauseAgents() : continueDiscussion()} disabled={!canRun || (running && paused)}>{running ? (paused ? "Pausing…" : "Ⅱ Pause") : "▷ Resume"}</Button>
          <Button onClick={requestSummary} disabled={summarizing || voiceActive} title="Generate a summary from recorded contributions">{summarizing ? "Summarizing…" : "Summary"}</Button>
          <Button onClick={() => { setRailMode("transcript"); setRailOpen(true); }}>Notes</Button>
          <Button onClick={managerIntervention}>Intervene</Button>
        </div>
        <Button className={styles.endAction} onClick={() => setEndConfirm(true)} title={!awaitingChairClose ? "Complete Agent synthesis before closing the meeting" : "Close this meeting as Human CEO"} disabled={!awaitingChairClose || chairClosing}>{chairClosing ? "Closing…" : "End Meeting"}</Button>
      </footer>
    </div>

    <div className={styles.mobileExperience} inert={endConfirm}>
      <header className={styles.mobileHeader}><Button onClick={() => setNavOpen((v) => !v)}>☰</Button><div><small>RYTHM BOARDROOM</small><strong>{meetingTitle}</strong></div><Button onClick={() => setRailOpen((v) => !v)}>Notes</Button></header>
      <main className={styles.mobileMain}>
        <div className={styles.mobileRoomImage} aria-hidden="true" />
        <div className={styles.mobileStatus} role="status">{active?.name ? `${active.name} · ${voiceSelected ? "Speaking" : "Responding"}` : roomState} · {formatElapsed(elapsed)}</div>
        <PresentationScreen mobile slides={activeDeck} index={slideOffset} onCount={setMobileSlideCount} />
        <div className={styles.mobileSlideNav}><Button onClick={() => setSlideOffset((v) => Math.max(0, v - 1))} disabled={slideOffset === 0}>← Previous</Button><Button onClick={() => setSlideOffset((v) => (v + 1) % mobileSlideCount)}>Next Slide →</Button></div>
        <details className={styles.mobilePeople}><summary>Participants · {participants.length + 1}</summary><p>{managerDisplayName} · Human CEO</p>{participants.map((agent) => <Button key={agent.id} onClick={() => { setRecipient(agent.agentCode); managerIntervention(); }} title={agent.roleTitle}>{agent.name} · {activeSpeaker === agent.agentCode ? (voiceSelected ? "Speaking" : "Responding") : agent.roleTitle}</Button>)}</details>
        <details className={styles.mobilePeople}><summary>Agenda · {progressPct}%</summary><ol>{agendaItems.map((item, i) => <li key={i}>{item}{voiceSelected&&voiceAgenda.deferred.includes(i)?" (Deferred)":""}</li>)}</ol></details>
        {error ? <p role="alert" className={styles.mobileError}>{error}</p> : null}
      </main>
      <div className={styles.mobileControls}><Button onClick={stepMeeting} disabled={!canRun || running}>{running ? "Working…" : "Next Action"}</Button><Button onClick={() => running ? pauseAgents() : continueDiscussion()} disabled={!canRun || (running && paused)}>{running ? "Pause" : "Resume"}</Button><Button onClick={managerIntervention}>Intervene</Button><Button onClick={() => { setRailMode("summary"); setRailOpen(true); }}>Summary</Button><Button onClick={() => setEndConfirm(true)} disabled={!awaitingChairClose || chairClosing}>End</Button></div>
    </div>

    {voiceSelected && !voiceEnabled && meetingState === "running" && !completed ? <div className={styles.voicePilot} role="alert">Voice runtime is unavailable for this meeting. Text deliberation will not start automatically.</div> : null}
    {voiceEnabled && meetingState === "running" && ["ready", "running"].includes(status) ? <div className={styles.voicePilot} inert={endConfirm}>
      <VoiceMeeting typedPilot={typedPilot} sessionId={sessionId} autoStart={voiceAutoStart} participants={participants.filter((agent) => agent.enabled)} disabled={running || ceoSending || summarizing}
        onActive={(active) => { setVoiceActive(active); if (active) setRailMode("transcript"); }}
        onSpeaker={setActiveSpeaker} onProgress={(index,count,deferred)=>setVoiceAgenda(current=>({index,count,deferred:deferred??current.deferred}))} onSlide={delta=>setSlideOffset(v=>Math.max(0,Math.min(slideCount-1,v+delta)))} onMessage={(message) => {
          const agent = participants.find((participant) => participant.id === message.agent_id);
          setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, {
            id: message.id, turnIndex: message.turn_index, roundNo: message.round_no, messageType: message.message_type, content: message.content,
            speakerCode: agent?.agentCode ?? "CEO", speakerName: agent?.name ?? managerDisplayName, speakerRole: agent?.roleTitle ?? "Meeting Chair",
          }].sort((a, b) => a.turnIndex - b.turnIndex));
        }} />
      {discoveryEnabled ? <details>
        <summary>Cross-department findings</summary>
        {discovery?.length ? discovery.map((finding) => <article key={finding.id}>
          <strong>{finding.title}</strong>
          <p>{finding.finding}</p>
          <p>{finding.reason}</p>
          <small>{finding.source_department} · {finding.source_project} · {finding.source_status === "proposed" ? "Proposal in source project" : `${finding.source_status} in source project`} · {finding.recorded_on}</small>
        </article>) : <p>{discovery === null ? "Shared findings are temporarily unavailable." : "No relevant shared records."}</p>}
      </details> : null}
    </div> : null}
    {endConfirm ? <div className={styles.confirmBackdrop}><div role="alertdialog" aria-modal="true" aria-labelledby="end-meeting-title" className={styles.confirmDialog}><h2 id="end-meeting-title">End this meeting?</h2><p>The Agent synthesis is complete. Close the meeting to continue to the Human CEO decision gate.</p><Button autoFocus onClick={() => setEndConfirm(false)}>Keep meeting open</Button><Button className={styles.endAction} onClick={closeMeeting} disabled={chairClosing}>Confirm End Meeting</Button></div></div> : null}
    {navOpen ? <div className={styles.navDrawerBackdrop} onClick={() => setNavOpen(false)}><nav className={styles.navDrawer} onClick={(e) => e.stopPropagation()}><Button onClick={() => meetingState === "completed" ? router.push("/meetings") : document.querySelector<HTMLButtonElement>(".boardroom-leave-room")?.click()}>Leave room</Button><div><strong>RYTHM Workspace</strong><Button onClick={() => setNavOpen(false)}>×</Button></div><Button title="Meeting History" onClick={() => router.push("/meetings")}>Meetings</Button><Button title="Reports" onClick={() => router.push("/command-center")}>Command Center</Button><Button title="Files & Docs" onClick={() => router.push("/company-library")}>Company Library</Button><Button onClick={() => router.push("/studio/agents")}>Agent Studio</Button><Button onClick={() => router.push("/projects")}>Projects</Button><Button onClick={() => router.push("/settings")}>Settings</Button><Button onClick={() => { setRailMode("governance"); setRailOpen(true); setNavOpen(false); }}>Key Decisions</Button></nav></div> : null}

    <aside aria-label="Meeting notes and governance" inert={!railOpen || endConfirm} className={`${styles.liveRail} ${railOpen ? styles.liveRailOpen : ""}`}>
      <nav className={styles.railTabs}><Button className={railMode === "transcript" ? styles.railTabActive : ""} onClick={() => setRailMode("transcript")}>Live</Button><Button className={railMode === "summary" ? styles.railTabActive : ""} onClick={() => setRailMode("summary")}>Summary</Button><Button className={railMode === "governance" ? styles.railTabActive : ""} onClick={() => setRailMode("governance")}>Governance</Button><Button aria-label="Close meeting panel" onClick={() => setRailOpen(false)}>×</Button></nav>
      {railMode === "transcript" ? <div className={styles.railScroll}><div className={styles.railTools}><select value={recipient} onChange={(e) => setRecipient(e.target.value)}><option value="ALL">To: Everyone</option>{participants.map((agent) => <option key={agent.id} value={agent.agentCode}>To: {agent.name}</option>)}</select><input ref={ceoInputRef} value={ceoText} onChange={(e) => setCeoText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendCeoContribution(); } }} disabled={voiceSelected} placeholder={voiceSelected ? "Use the voice panel to speak" : "Message, question, challenge or direction…"} /><Button onClick={() =>sendCeoContribution()} disabled={voiceSelected || voiceActive || ceoSending || ceoText.trim().length < 2}>{ceoSending ? "Sending…" : "Send"}</Button></div>{latest.length ? latest.map((m, index) => <article key={`${m.turnIndex}-${index}`} className={`${styles.liveMessage} ${m.speakerCode === "CEO" ? styles.liveMessageCeo : ""}`}><div><strong>{m.speakerName}</strong><span>R{m.roundNo}</span></div><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.content}</p></article>) : <p className={styles.railEmpty}>{voiceSelected ? "No transcript yet. Start voice, then speak." : "No transcript yet. Use Next Action or Play to begin."}</p>}</div> : null}
      {railMode === "summary" ? <div className={styles.railScroll}><div className={styles.railTools}><select value={summaryLanguage} onChange={(e) => setSummaryLanguage(e.target.value)}><option value="__meeting__">Meeting language</option><option value="English">English</option><option value="German">German</option><option value="Hungarian">Hungarian</option><option value="__other__">Other…</option></select>{summaryLanguage === "__other__" ? <input value={customSummaryLanguage} onChange={(e) => setCustomSummaryLanguage(e.target.value)} placeholder="Language" /> : null}<Button onClick={() =>requestSummary()} disabled={summarizing || voiceActive || messages.length < 2}>{summarizing ? "Working…" : "Generate summary"}</Button></div><div className={styles.summaryPane}>{summary || "No summary generated yet."}</div></div> : null}
      {railMode === "governance" ? <div className={styles.railScroll}><div className={styles.governancePane}><strong>Human CEO authority</strong><p>No Agent can finalize consequential decisions or authorize external actions.</p><strong>Legal triage</strong><p>{legalTriageReason || legalTriage}</p>{legalTriage === "recommended" && !legalReview ? <Button onClick={requestLegalReview} disabled={legalReviewRunning}>{legalReviewRunning ? "Running A-106…" : "Run A-106 review"}</Button> : null}{legalReview ? <><strong>{legalReview.outcome}</strong><p>{legalReview.executive_note}</p><p>{legalReview.risk_summary}</p></> : null}<p>Budget cap: ${budgetCapUsd.toFixed(2)}</p>{meetingState === "completed" ? <Button onClick={() => setDismissed(true)}>Open Human CEO decision form</Button> : null}</div></div> : null}
    </aside>
  </section>;
}

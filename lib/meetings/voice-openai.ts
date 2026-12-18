import { createHash } from "node:crypto";

const endpoint = "https://api.openai.com/v1";

function headers(chair: string) {
  if (typeof window !== "undefined") throw new Error("OpenAI audio transport is server-only.");
  return {
    Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    "OpenAI-Safety-Identifier": createHash("sha256").update(chair).digest("hex"),
  };
}

export async function connectVoiceTranscription(sdp: string, chair: string) {
  const body = new FormData();
  body.set("sdp", sdp);
  body.set("session", JSON.stringify({
    type: "transcription",
    audio: { input: {
      transcription: { model: "gpt-4o-mini-transcribe-2025-12-15" },
      noise_reduction: { type: "near_field" },
      turn_detection: null,
    } },
    include: ["item.input_audio_transcription.logprobs"],
  }));
  const response = await fetch(`${endpoint}/realtime/calls`, {
    method: "POST", redirect: "error", headers: headers(chair), body, signal: AbortSignal.timeout(12_000),
  });
  const callId = response.headers.get("location")?.split("/").at(-1);
  if (!response.ok || !callId || !/^[\w-]+$/.test(callId)) throw new Error("Realtime connection failed.");
  return { sdp: await response.text(), callId };
}

export async function disconnectVoiceTranscription(callId: string, chair: string) {
  await fetch(`${endpoint}/realtime/calls/${encodeURIComponent(callId)}/hangup`, {
    method: "POST", redirect: "error", headers: headers(chair), signal: AbortSignal.timeout(4_000),
  }).catch(() => undefined);
}

async function requestSpeech(format: "mp3" | "pcm", speech: string, voice: string, chair: string, signal?: AbortSignal) {
  const response = await fetch(`${endpoint}/audio/speech`, {
    method: "POST", redirect: "error", headers: { ...headers(chair), "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini-tts", input: speech, voice, response_format: format, instructions: "Speak briefly and naturally, as a colleague seated in a live meeting. Use a conversational pace and avoid a formal announcer tone." }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Voice synthesis failed.");
  return response;
}

export async function openVoicePcm(speech: string, voice: string, chair: string, signal: AbortSignal) {
  const response = await requestSpeech("pcm", speech, voice, chair, signal);
  if (!response.body) throw new Error("Missing speech stream");
  return response.body;
}

export async function synthesizeVoice(speech: string, voice: string, chair: string, signal?: AbortSignal) {
  const response = await requestSpeech("mp3", speech, voice, chair, signal);
  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length || audio.length > 1_000_000) throw new Error("Voice synthesis returned invalid audio.");
  return audio.toString("base64");
}

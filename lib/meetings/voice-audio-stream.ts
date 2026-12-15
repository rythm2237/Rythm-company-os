type Clip = { audio: string; speaker: string; speakerCode: string; content: string };

type StreamOptions = {
  turnId: string;
  participant: { speaker: string; speakerCode: string };
  humanMessage?: object;
  opening: string;
  continuation: () => Promise<{ speech: string; content: string } | null>;
  synthesize: (speech: string, signal: AbortSignal) => Promise<string>;
  turnCurrent: () => Promise<boolean>;
  saveContinuation: (content: string) => Promise<boolean>;
  discard: () => Promise<unknown>;
};

export function streamVoiceAudio(options: StreamOptions) {
  const abort = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (message: { turnId?: string; error?: string; humanMessage?: object } | Clip) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(message) + "\n"));
      };
      try {
        if (options.humanMessage) emit({ humanMessage: options.humanMessage });
        const continuation = options.continuation().catch(() => null);
        const firstAudio = await options.synthesize(options.opening, abort.signal);
        emit({ ...options.participant, audio: firstAudio, content: options.opening });
        const following = await continuation;
        if (following && !abort.signal.aborted && await options.turnCurrent()) {
          const audio = await options.synthesize(following.speech, abort.signal).catch(() => null);
          if (audio && !abort.signal.aborted && await options.saveContinuation(following.content)) {
            emit({ ...options.participant, audio, content: following.speech });
          }
        }
        emit({ turnId: options.turnId });
      } catch {
        await options.discard();
        emit({ error: "Agent audio could not start. Try another question." });
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform" } });
}

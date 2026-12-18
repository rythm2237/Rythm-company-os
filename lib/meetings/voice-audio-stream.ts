type Clip = { audio: string; speaker: string; speakerCode: string; content: string };

type StreamOptions = {
  signal?: AbortSignal;
  pcm?: (speech: string, signal: AbortSignal) => AsyncIterable<string>;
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
  const signal = options.signal ? AbortSignal.any([options.signal, abort.signal]) : abort.signal;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (message: { turnId?: string; error?: string; humanMessage?: object } | Clip | { pcm: string; content: string; speaker: string; speakerCode: string } | { pcmEnd: true }) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(message) + "\n"));
      };
      try {
        if (options.humanMessage) emit({ humanMessage: options.humanMessage });
        async function speak(text: string) {
          signal.throwIfAborted();
          if (!options.pcm) {
            const audio = await options.synthesize(text, signal);
            signal.throwIfAborted();
            emit({ ...options.participant, audio, content: text });
            return;
          }
          let first = true;
          for await (const pcm of options.pcm(text, signal)) {
            signal.throwIfAborted();
            emit({ ...options.participant, pcm, content: first ? text : "" });
            first = false;
          }
          if (first) throw new Error("Empty speech");
          emit({ pcmEnd: true });
        }
        signal.throwIfAborted();
        if (!await options.turnCurrent()) throw new Error("Expired");
        signal.throwIfAborted();
        const continuation = options.continuation().catch(() => null);
        await speak(options.opening);
        signal.throwIfAborted();
        const following = await continuation;
        signal.throwIfAborted();
        if (!await options.turnCurrent()) throw new Error("Expired");
        if (following) {
          if (!await options.saveContinuation(following.content)) throw new Error("Expired");
          await speak(following.speech);
        }
        signal.throwIfAborted();
        emit({ turnId: options.turnId });
      } catch {
        await options.discard().catch(() => undefined);
        emit({ error: "Audio stopped. Continue in text." });
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform" } });
}

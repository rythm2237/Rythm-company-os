// Raw mono signed little-endian PCM. Keep sample boundaries across HTTP reads.
export async function* pcmFrames(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  let pending = Buffer.alloc(0);
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 3_000_000) throw new Error("Audio limit exceeded");
      pending = Buffer.concat([pending, value]);
      while (pending.length >= 3840) {
        signal.throwIfAborted();
        yield pending.subarray(0, 3840).toString("base64");
        pending = pending.subarray(3840);
      }
    }
    if (!size || size % 2) throw new Error("Incomplete speech");
    if (pending.length) yield pending.toString("base64");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

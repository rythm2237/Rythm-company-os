export function createPlayout(ctx: AudioContext) {
  const sources = new Set<AudioBufferSourceNode>();
  let cursor = 0;
  let stopped = false;
  let resolve: (() => void) | undefined;
  function cancel() {
    stopped = true;
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
    resolve?.();
  }
  return {
    url: "pcm",
    cancel,
    push(data: string) {
      if (stopped || ctx.state !== "running") throw new Error("Audio paused. Continue in text.");
      const bytes = atob(data);
      if (!bytes.length || bytes.length % 2 || bytes.length > 3840) throw new Error("Invalid speech");
      const buffer = ctx.createBuffer(1, bytes.length / 2, 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const word = bytes.charCodeAt(2*i) | (bytes.charCodeAt(2*i+1) << 8);
        samples[i] = (word << 16 >> 16) / 32768;
      }
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      sources.add(node);
      node.onended = () => {
        sources.delete(node);
        node.disconnect();
        if (!sources.size) resolve?.();
      };
      cursor = Math.max(cursor, ctx.currentTime + 0.025);
      node.start(cursor);
      cursor += buffer.duration;
    },
    async drain() {
      if (sources.size) await new Promise<void>(done => { resolve = done; });
      return !stopped;
    },
  };
}

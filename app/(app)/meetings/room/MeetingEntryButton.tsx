"use client";

import { Button } from "@/components/ui/Button";

let pendingEntry: { sessionId: string; context: AudioContext; timer: number } | null = null;

export function takeVoiceEntry(sessionId: string) {
  if (pendingEntry?.sessionId !== sessionId) return null;
  const entry = pendingEntry;
  pendingEntry = null;
  window.clearTimeout(entry.timer);
  return entry.context;
}

export default function MeetingEntryButton({ sessionId }: { sessionId: string }) {
  return <Button type="submit" className="primary-button" onClick={(event) => {
    const form = event.currentTarget.form;
    if (!form || new FormData(form).get("meetingMode") !== "voice" || typeof AudioContext === "undefined") return;
    if (pendingEntry) {
      window.clearTimeout(pendingEntry.timer);
      void pendingEntry.context.close().catch(() => undefined);
    }
    const context = new AudioContext();
    void context.resume().catch(() => undefined);
    pendingEntry = {
      sessionId, context, timer: window.setTimeout(() => {
        if (pendingEntry?.context !== context) return;
        pendingEntry = null;
        void context.close().catch(() => undefined);
      }, 20_000),
    };
  }}>Start meeting</Button>;
}

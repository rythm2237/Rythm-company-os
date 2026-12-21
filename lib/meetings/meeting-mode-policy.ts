// Meeting mode is persisted by the authorized room start action. Fail closed on unknown modes.
export function allowsTextDeliberation(mode: unknown): boolean {
  return mode === "text";
}

export function canRunTextDeliberation(mode: unknown, meetingState: string, sessionStatus: string, voiceActive: boolean): boolean {
  return allowsTextDeliberation(mode) && !voiceActive && meetingState === "running" && ["ready", "running"].includes(sessionStatus);
}

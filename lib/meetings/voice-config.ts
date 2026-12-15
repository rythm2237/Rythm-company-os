const stagingUrl = "https://viqjdgohtxqkrdgwtull.supabase.co";
const productionUrl = "https://dezbacyuvsdrlpmmpjht.supabase.co";
const maxProductionPilotWindowMs = 24 * 60 * 60 * 1_000;

export function voicePilotEnabled(organizationId: string, chairId: string, sessionId?: string) {
  if (
    process.env.RYTHM_MEETING_VOICE_PILOT !== "true"
    || process.env.RYTHM_MEETING_VOICE_ORG_ID !== organizationId
    || process.env.RYTHM_MEETING_VOICE_CHAIR_ID !== chairId
  ) return false;

  if (process.env.VERCEL_ENV !== "production") {
    return process.env.NEXT_PUBLIC_SUPABASE_URL === stagingUrl;
  }

  const remainingMs = Date.parse(process.env.RYTHM_MEETING_VOICE_PRODUCTION_EXPIRES_AT ?? "") - Date.now();
  return process.env.NEXT_PUBLIC_SUPABASE_URL === productionUrl
    && process.env.RYTHM_MEETING_VOICE_PRODUCTION_PILOT === "true"
    && Boolean(sessionId && process.env.RYTHM_MEETING_VOICE_PRODUCTION_SESSION_ID === sessionId)
    && remainingMs > 0
    && remainingMs <= maxProductionPilotWindowMs;
}

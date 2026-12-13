const stagingUrl = "https://viqjdgohtxqkrdgwtull.supabase.co";

export function voicePilotEnabled(organizationId: string, chairId: string) {
  return process.env.RYTHM_MEETING_VOICE_PILOT === "true"
    && process.env.VERCEL_ENV !== "production"
    && process.env.NEXT_PUBLIC_SUPABASE_URL === stagingUrl
    && process.env.RYTHM_MEETING_VOICE_ORG_ID === organizationId
    && process.env.RYTHM_MEETING_VOICE_CHAIR_ID === chairId;
}

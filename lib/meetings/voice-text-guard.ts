import { createServerSupabaseClient } from "@/lib/supabase/server";
import { voicePilotEnabled } from "@/lib/meetings/voice-config";

export async function voiceOwnsMeetingFloor(organizationId: string, chairId: string, sessionId: string) {
  if (!voicePilotEnabled(organizationId, chairId, sessionId)) return false;
  const admin = createServerSupabaseClient();
  if (!admin) return false;
  const { data } = await admin.from("meeting_voice_runs").select("session_id")
    .eq("organization_id", organizationId).eq("session_id", sessionId)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  return Boolean(data);
}

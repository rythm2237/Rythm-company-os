import { voicePilotEnabled } from "@/lib/meetings/voice-config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type MeetingFinding = {
  id: string;
  source_project_id: string;
  source_project: string;
  source_department: string;
  source_kind: string;
  source_status: string;
  recorded_on: string;
  title: string;
  finding: string;
  reason: string;
};

export function meetingDiscoveryEnabled(organizationId: string, chairId: string) {
  return process.env.RYTHM_MEETING_DISCOVERY_PILOT === "true" && voicePilotEnabled(organizationId, chairId);
}

/** Call with the owner-authorized meeting's project, never a project ID from the browser. */
export async function readMeetingFindings(organizationId: string, chairId: string, projectId: string) {
  if (!meetingDiscoveryEnabled(organizationId, chairId)) return [];
  const admin = createServerSupabaseClient();
  if (!admin) throw new Error("Meeting discovery runtime is unavailable.");
  const { data, error } = await admin.rpc("meeting_discovery_findings", { p_org: organizationId, p_project: projectId });
  if (error) throw new Error("Shared meeting findings are unavailable.");
  return (data ?? []) as MeetingFinding[];
}

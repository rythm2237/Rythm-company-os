import type { SupabaseClient } from "@supabase/supabase-js";
import { compileRoadmapTasks } from "@/lib/projects/roadmap-task-graph";
import { getApprovedProjectRoadmap } from "@/lib/projects/project-roadmap";

/**
 * Starts durable project execution from the manager-approved roadmap baseline.
 * Readiness remains advisory; task-level dependencies, approvals and connection/data
 * waits determine which branches can execute. Project progress is measured against
 * the same approved roadmap, so task count can never masquerade as project progress.
 */
export async function startProjectExecutionWithoutGlobalGate(
  supabase: SupabaseClient,
  organizationId: string,
  projectId: string,
  userId: string,
) {
  const project = await supabase
    .from("projects")
    .select("id,name,project_code,readiness_score,status,autonomy_mode,budget_cap_usd")
    .eq("organization_id", organizationId)
    .eq("id", projectId)
    .single();

  if (project.error || !project.data) throw new Error("Project not found.");

  const active = await supabase
    .from("project_executions")
    .select("id,execution_no,status,roadmap_id")
    .eq("project_id", projectId)
    .in("status", ["queued", "running", "paused"])
    .maybeSingle();

  if (active.error) throw new Error(`Unable to check active project execution: ${active.error.message}`);
  if (active.data) return active.data;

  const roadmap = await getApprovedProjectRoadmap(supabase, organizationId, projectId);
  if (!roadmap) throw new Error("Approve a project roadmap before execution can start.");

  const latest = await supabase
    .from("project_executions")
    .select("execution_no")
    .eq("project_id", projectId)
    .order("execution_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latest.error) throw new Error(`Unable to read project execution history: ${latest.error.message}`);

  const tasks = compileRoadmapTasks(roadmap.phases);

  const executionNo = Number(latest.data?.execution_no ?? 0) + 1;
  const now = new Date().toISOString();

  const executionFields = {
    organization_id: organizationId,
    project_id: projectId,
    roadmap_id: roadmap.id,
    execution_no: executionNo,
    // The worker only claims queued/running executions. Keep this paused until
    // every task and its approval gate has been persisted successfully.
    status: "paused",
    execution_context: {
      project_code: project.data.project_code,
      autonomy_mode: project.data.autonomy_mode,
      readiness_at_start: Number(project.data.readiness_score ?? 0),
      global_readiness_gate: false,
      roadmap_id: roadmap.id,
      roadmap_version: roadmap.version,
    },
    plan_snapshot: {
      roadmap: { id: roadmap.id, version: roadmap.version, title: roadmap.title, phases: roadmap.phases },
      tasks,
    },
    budget_snapshot: { ai_budget_usd: project.data.budget_cap_usd },
    started_by_user_id: userId,
    started_at: now,
    last_heartbeat_at: now,
  };
  const insertExecution = (attestInitiator: boolean) => {
    const row: typeof executionFields & { crm_initiator_verified?: boolean } = { ...executionFields };
    if (attestInitiator) row.crm_initiator_verified = true;
    return supabase.from("project_executions")
      .insert(row)
      .select("id,execution_no,status,roadmap_id")
      .single();
  };
  let execution = await insertExecution(true);
  // PostgREST rejects an unknown column before executing the INSERT.
  // During cutover, allow an unattested execution while the schema cache catches up.
  if (execution.error?.code === "PGRST204" && execution.error.message.includes("crm_initiator_verified")) {
    execution = await insertExecution(false);
  }

  if (execution.error || !execution.data) {
    throw new Error(execution.error?.message || "Unable to create project execution.");
  }

  const createdApprovalIds: string[] = [];
  const createdActionIds: string[] = [];
  try {
  const agentIds = [...new Set(tasks.map((task) => task.agentId).filter(Boolean))] as string[];
  for (const agentId of agentIds) {
    const assignment = await supabase.from("project_agents").upsert(
      {
        project_id: projectId,
        agent_id: agentId,
        organization_id: organizationId,
        assignment_role: "Execution team member",
        status: "active",
        assigned_at: now,
        authority_scope: { project_execution: true },
      },
      { onConflict: "project_id,agent_id" },
    );
    if (assignment.error) throw new Error(`Unable to assign project agent: ${assignment.error.message}`);
    const capacity = await supabase.from("project_agent_capacity").upsert(
      {
        organization_id: organizationId,
        project_id: projectId,
        agent_id: agentId,
        allocation_percent: 25,
        priority: Number(project.data.readiness_score ?? 0) >= 80 ? 2 : 3,
      },
      { onConflict: "project_id,agent_id" },
    );
    if (capacity.error) throw new Error(`Unable to assign agent capacity: ${capacity.error.message}`);
  }

  for (const task of tasks) {
    let actionId: string | null = null;
    const action = await supabase
      .from("action_items")
      .insert({
        organization_id: organizationId,
        project_id: projectId,
        action_code: `${project.data.project_code}-${task.key}`.slice(0, 120),
        title: task.title,
        description: task.description,
        status: "open",
        priority: task.priority,
        assigned_agent_id: task.agentId ?? null,
        dependencies: task.dependencies,
        success_criteria: [],
        evidence_required: [],
        risk_level: task.risk,
      })
      .select("id")
      .maybeSingle();
    if (action.error || !action.data) throw new Error(`Unable to create project action: ${action.error?.message ?? "No row returned."}`);
    actionId = action.data.id;
    createdActionIds.push(action.data.id);

    let approvalId: string | null = null;
    if (task.requiresApproval) {
      const approval = await supabase
        .from("approval_requests")
        .insert({
          organization_id: organizationId,
          project_id: projectId,
          subject_type: "project_task",
          subject_id: actionId,
          title: `Decision required: ${task.title}`,
          summary: task.approvalReason || `Authorization is required before ${task.title} can execute.`,
          risk_level: task.risk,
          requested_by_agent_id: task.agentId ?? null,
          status: "pending",
          conditions: ["Authorization applies only to this scoped project task."],
        })
        .select("id")
        .single();
      if (approval.error || !approval.data) throw new Error(`Unable to create task approval: ${approval.error?.message ?? "No row returned."}`);
      approvalId = approval.data.id;
      createdApprovalIds.push(approval.data.id);
    }

    const taskRun = await supabase.from("project_task_runs").insert({
      organization_id: organizationId,
      project_id: projectId,
      execution_id: execution.data.id,
      roadmap_id: roadmap.id,
      roadmap_phase_id: task.phaseId,
      action_item_id: actionId,
      task_key: task.key,
      title: task.title,
      assigned_agent_id: task.agentId ?? null,
      status: approvalId ? "waiting_for_approval" : "queued",
      priority: task.priority,
      dependencies: task.dependencies,
      waiting_on_approval_id: approvalId,
      work_weight: Math.max(0.1, Number(task.workWeight || 1)),
      idempotency_key: `project:${projectId}:execution:${executionNo}:task:${task.key}`,
      input: { description: task.description, risk: task.risk, satisfied_governance_dependencies: task.roadmapApprovalDependency ? ["approved_roadmap_baseline"] : [], roadmap_id: roadmap.id, roadmap_version: roadmap.version, roadmap_phase_id: task.phaseId, roadmap_phase_key: task.phaseKey },
    });
    if (taskRun.error) throw new Error(`Unable to create project task: ${taskRun.error.message}`);
  }

  const projectUpdate = await supabase
    .from("projects")
    .update({ status: "active", stage: "execution", progress_percent: 0, last_heartbeat_at: now, updated_at: now })
    .eq("id", projectId)
    .eq("organization_id", organizationId);
  if (projectUpdate.error) throw new Error(`Unable to activate project: ${projectUpdate.error.message}`);

  const activity = await supabase.from("project_activity_events").insert({
    organization_id: organizationId,
    project_id: projectId,
    execution_id: execution.data.id,
    event_type: "project.execution.started",
    headline: "Project execution started from approved roadmap",
    detail: `Execution #${executionNo} started from roadmap v${roadmap.version} with ${tasks.length} tasks. Progress is measured against weighted roadmap work, not raw task count.`,
    importance: "major",
    metadata: { readiness_at_start: Number(project.data.readiness_score ?? 0), global_readiness_gate: false, roadmap_id: roadmap.id, roadmap_version: roadmap.version },
  });
  if (activity.error) throw new Error(`Unable to record execution start: ${activity.error.message}`);

  const activation = await supabase.from("project_executions")
    .update({ status: "running", updated_at: new Date().toISOString() })
    .eq("id", execution.data.id).eq("organization_id", organizationId).eq("status", "paused")
    .select("id,execution_no,status,roadmap_id").single();
  if (activation.error || !activation.data) throw new Error(`Unable to activate project execution: ${activation.error?.message ?? "No row returned."}`);

  return { ...activation.data, taskCount: tasks.length, roadmapVersion: roadmap.version };
  } catch (error) {
    // No queued work is claimable while this execution is paused. Cancel all
    // partial records before reporting a failed start so a retry can create a
    // clean execution number and cannot inherit an orphaned approval gate.
    const cancelledAt = new Date().toISOString();
    const cancelledExecution = await supabase.from("project_executions")
      .update({ status: "cancelled", cancelled_at: cancelledAt, updated_at: cancelledAt })
      .eq("id", execution.data.id).eq("organization_id", organizationId).eq("status", "paused");
    const cleanup = await Promise.all([
      supabase.from("project_task_runs").update({ status: "cancelled", updated_at: cancelledAt })
        .eq("execution_id", execution.data.id).eq("organization_id", organizationId),
      ...(createdApprovalIds.length ? [supabase.from("approval_requests").update({ status: "cancelled" })
        .eq("organization_id", organizationId).in("id", createdApprovalIds).eq("status", "pending")] : []),
      ...(createdActionIds.length ? [supabase.from("action_items").update({ status: "cancelled" })
        .eq("organization_id", organizationId).in("id", createdActionIds)] : []),
    ]);
    const failedCleanup = [cancelledExecution, ...cleanup].find((result) => result.error);
    if (failedCleanup?.error) throw new Error(`Project execution start failed and cleanup needs attention: ${failedCleanup.error.message}`, { cause: error });
    throw error;
  }
}

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create table public.projects(id uuid primary key,organization_id uuid,status text,lifecycle_state text,blocker_type text,priority int);
    create table public.project_completion_criteria(project_id uuid,organization_id uuid,required boolean,state text,metadata jsonb);
    create table public.project_executions(id uuid,organization_id uuid,project_id uuid,status text,last_heartbeat_at timestamptz,created_at timestamptz);
    create table public.project_task_runs(id uuid,organization_id uuid,project_id uuid,execution_id uuid,status text,next_attempt_at timestamptz,lease_expires_at timestamptz,dependencies jsonb,task_key text,assigned_agent_id uuid,priority int,created_at timestamptz,lease_owner text,attempt_count int,started_at timestamptz,updated_at timestamptz);
    alter table public.project_executions add primary key (id);
    alter table public.project_task_runs add primary key (id);
    create index project_task_runs_dispatch_idx on public.project_task_runs(status,next_attempt_at,priority,created_at);
    create index project_task_runs_project_idx on public.project_task_runs(project_id,execution_id,status);
    create table public.project_agent_capacity(project_id uuid,agent_id uuid,allocation_percent int);
    create table public.meetings(id uuid,organization_id uuid,project_id uuid,involvement_mode text);
    create table public.project_autonomous_meeting_jobs(id uuid,organization_id uuid,project_id uuid,meeting_id uuid,status text,next_attempt_at timestamptz,lease_expires_at timestamptz,created_at timestamptz,lease_owner text,attempt_count int,updated_at timestamptz);
  `);
  const target = process.argv[2] ?? "repository";
  assert.ok(["repository", "staging-snapshot"].includes(target), "Unknown queue test target");
  if (target === "staging-snapshot") {
    const migration = await readFile("supabase/migrations/20260912205000_project_os_scheduler_hardening.sql", "utf8");
    const definition = migration.match(/^create or replace function public\.claim_project_task_runs_v1\([\s\S]*?^end \$\$;/m)?.[0];
    assert.ok(definition, "Missing staging queue function definition");
    await db.exec(definition);
  } else {
    await db.exec(await readFile("supabase/migrations/20261118144000_internal_review_dispatch_continuation.sql", "utf8"));
  }

  async function claim(worker, limit = 6) {
    return (await db.query("select id, organization_id from public.claim_project_task_runs_v1($1,$2,240)", [worker, limit])).rows;
  }

  for (const organizations of [10, 100, 1000]) {
    await db.exec("truncate public.project_task_runs, public.project_executions, public.projects");
    await db.query(`
      insert into public.projects
      select gen_random_uuid(), gen_random_uuid(), 'active', 'ACTIVE', null, 3
      from generate_series(1, $1::integer)
    `, [organizations]);
    await db.exec(`
      insert into public.project_executions
      select gen_random_uuid(), organization_id, id, 'running', now(), now()
      from public.projects;
      insert into public.project_task_runs
        (id, organization_id, project_id, execution_id, status, dependencies, task_key, priority, created_at, attempt_count)
      select gen_random_uuid(), organization_id, project_id, id, 'queued', '[]', 'baseline', 3, now(), 0
      from public.project_executions;
    `);
    const burst = Math.ceil(organizations * 0.1);
    await db.query(`
      insert into public.project_task_runs
        (id, organization_id, project_id, execution_id, status, dependencies, task_key, priority, created_at, attempt_count)
      select gen_random_uuid(), e.organization_id, e.project_id, e.id, 'queued', '[]',
        'burst-' || s, 3, now(), 0
      from (select * from public.project_executions order by id limit 1) e
      cross join generate_series(1,$1::integer) s
    `, [burst]);

    const timings = [];
    const seen = new Set();
    const served = new Set();
    for (;;) {
      const started = performance.now();
      const batch = await claim("w24-local-worker");
      if (!batch.length) break;
      timings.push(performance.now() - started);
      for (const task of batch) {
        assert.ok(!seen.has(task.id), "A leased task must never be double-claimed");
        seen.add(task.id);
        served.add(task.organization_id);
      }
    }
    assert.equal(seen.size, organizations + burst);
    assert.equal(served.size, organizations);
    const retryId = [...seen][0];
    await db.query("update public.project_task_runs set status='retrying', lease_owner=null, lease_expires_at=null, next_attempt_at=now()+interval '1 minute' where id=$1", [retryId]);
    assert.deepEqual(await claim("w24-early-worker"), []);
    await db.query("update public.project_task_runs set next_attempt_at=now()-interval '1 second' where id=$1", [retryId]);
    assert.deepEqual((await claim("w24-retry-worker")).map(task => task.id), [retryId]);
    assert.deepEqual(await claim("w24-overlap-worker"), []);
    timings.sort((a,b)=>a-b);
    console.log(JSON.stringify({environment:"local embedded PostgreSQL",target,organizations,burst,
      uniqueClaims:seen.size,companiesServed:served.size,claimBatches:timings.length,
      claimP95Ms:Number(timings[Math.ceil(timings.length*0.95)-1].toFixed(2)),
      earlyRetry:0,dueRetry:1,duplicateClaims:0}));
  }
} finally {
  await db.close();
}

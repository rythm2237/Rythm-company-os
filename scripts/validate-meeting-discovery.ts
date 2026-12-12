import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [org, foreignOrg, current, other, foreign, delivery, supply, foreignDept] =
  Array.from({ length: 8 }, (_, index) => id(index + 1));

test("discovery finds shared work, a real dependency and a conflicting proposal without leaking private records", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create table organizations(id uuid primary key);
      create table projects(id uuid primary key,organization_id uuid,project_code text);
      create table departments(id uuid primary key,organization_id uuid,name text,status text);
      grant select on projects,departments to service_role;
      insert into organizations values ('${org}'),('${foreignOrg}');
      insert into projects values ('${current}','${org}','RETRO-A'),('${other}','${org}','RETRO-B'),('${foreign}','${foreignOrg}','RETRO-C');
      insert into departments values ('${delivery}','${org}','Delivery','active'),('${supply}','${org}','Supply','active'),('${foreignDept}','${foreignOrg}','Foreign','active');
    `);
    await db.exec(await readFile("supabase/migrations/20261212080000_meeting_discovery_pilot.sql", "utf8"));
    const records = [
      [10, org, current, delivery, null, "work_in_progress", "active", "warehouse", "capacity", "2027-01-03", "Local work"],
      [11, org, current, delivery, null, "decision", "approved", "warehouse", "date", "2027-01-03", "Local decision"],
      [12, org, other, supply, current, "dependency", "approved", "warehouse", "capacity", "2027-01-04", "Capacity gate"],
      [13, org, other, supply, current, "work_in_progress", "active", "warehouse", "capacity", "2027-01-04", "Similar work"],
      [14, org, other, supply, current, "decision", "proposed", "warehouse", "date", "2027-01-05", "Source proposal"],
      [15, org, other, supply, null, "dependency", "approved", "warehouse", "capacity", "2027-01-04", "Private"],
      [16, org, other, supply, current, "dependency", "approved", "billing", "capacity", "2027-01-04", "Capacity gate"],
      [17, foreignOrg, foreign, foreignDept, current, "dependency", "approved", "warehouse", "capacity", "2027-01-04", "Foreign"],
    ] as const;
    for (const [index, tenant, project, department, target, kind, status, system, work, start, title] of records) {
      await db.query(`insert into meeting_discovery_records values (
        $1,$2,$3,$4,$5,$6,$7,'2026-12-12',$8,$9,$10,'2027-01-10',$11,$12)`,
      [id(index), tenant, project, department, target, kind, status, system, work, start, title, `Source record ${index}`]);
    }
    const query = () => db.query<{ id: string; source_project: string; source_department: string; source_status: string; recorded_on: Date; reason: string }>(
      "select * from meeting_discovery_findings($1,$2)", [org, current],
    );
    await db.exec("set role authenticated");
    await assert.rejects(query(), /permission denied/);
    await db.exec("set role service_role");
    const result = await query();
    assert.deepEqual(result.rows.map((row) => row.id), [id(12), id(13), id(14)]);
    assert.ok(result.rows.every((row) => row.source_project === "RETRO-B" && row.source_department === "Supply" && row.recorded_on));
    assert.match(result.rows[0].reason, /Shared warehouse dependency/);
    assert.match(result.rows[1].reason, /Possible duplicate work/);
    assert.match(result.rows[2].reason, /Potential date conflict/);
    assert.equal(result.rows[2].source_status, "proposed");
    await db.query("update meeting_discovery_records set shared_with_project_id=null where id=$1", [id(12)]);
    assert.deepEqual((await query()).rows.map((row) => row.id), [id(13), id(14)]);
  } finally { await db.close(); }
});

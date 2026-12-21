import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [org,chair,project,meeting,session,connection,other,agent]=Array.from({length:8},(_,i)=>id(i+1));
test('chair commands: scope, replay, skip vs completion, slide isolation, rewind, pause and preference',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table organizations(id uuid primary key,owner_user_id uuid);create table organization_members(organization_id uuid,user_id uuid,role text,membership_status text);
 create table projects(id uuid primary key,organization_id uuid);create table meetings(id uuid primary key,organization_id uuid,project_id uuid,status text,human_join_allowed boolean,meeting_mode text,agenda jsonb);
 create table meeting_agent_sessions(id uuid primary key,organization_id uuid,meeting_id uuid,project_id uuid,status text,external_research_allowed boolean,budget_cap_usd numeric,estimated_cost_usd numeric,updated_at timestamptz);
 create table agents(id uuid primary key,organization_id uuid,enabled boolean);create table meeting_agent_participants(session_id uuid,organization_id uuid,agent_id uuid,explicitly_authorized_by_ceo boolean);
 create table meeting_agent_messages(id uuid default gen_random_uuid(),organization_id uuid,meeting_id uuid,session_id uuid,agent_id uuid,turn_index integer,round_no integer,speaker_type text,message_type text,content text,unique(session_id,turn_index));
 create table project_documents(id uuid,organization_id uuid,project_id uuid,file_name text,confidentiality text,legal_document boolean,extraction_status text);create table project_document_chunks(id uuid,document_id uuid,organization_id uuid,project_id uuid,confidentiality text,content text,search_vector tsvector);
 create table organization_entitlements(organization_id uuid,status text,ai_budget_limit numeric,starts_at timestamptz,ends_at timestamptz);
 insert into organizations values('${org}','${chair}');insert into organization_members values('${org}','${chair}','owner','active');insert into projects values('${project}','${org}');insert into meetings values('${meeting}','${org}','${project}','running',true,'voice','["A","B","C"]');
 insert into meeting_agent_sessions values('${session}','${org}','${meeting}','${project}','ready',false,2,0,now());insert into agents values('${agent}','${org}',true);insert into meeting_agent_participants values('${session}','${org}','${agent}',true);`);
 for(const name of ['20261212070000_meeting_voice_pilot.sql','20261215080000_voice_meeting_budget_topups.sql','20261221075941_voice_agenda_autonomous_checkpoint_v2.sql','20261221111121_voice_budget_exact_approval_and_preflight.sql','20261221153000_voice_chair_commands.sql'])await db.exec(await readFile('supabase/migrations/'+name,'utf8'));
 const step=async(action:string,p:object={})=>(await db.query<{r:Record<string,unknown>}>('select meeting_voice_step_v2($1,$2,$3,$4,$5,$6::jsonb) r',[org,session,chair,connection,action,JSON.stringify({ceiling:2,...p})])).rows[0].r;
 let seq=0,event=id(100);
 const floor=async(text:string)=>{event=id(100+(++seq));assert.equal((await step('speech',{eventId:event,sequence:seq})).error,undefined);assert.equal((await step('human',{eventId:event,content:text})).error,undefined);};
 const command=async(command:string,tenant=org,actor=chair,conn=connection,e=event)=>(await db.query<{r:Record<string,unknown>}>('select meeting_voice_chair_command($1,$2,$3,$4,$5,$6) r',[tenant,session,actor,conn,e,command])).rows[0].r;
 await db.exec('set role authenticated');await assert.rejects(command('advance'),/permission denied/);await db.exec('reset role;set role service_role');
 assert.equal((await step('start',{charge:0.4})).error,undefined);assert.equal((await step('connect',{callId:'fixture'})).error,undefined);
 assert.ok((await command('advance')).error);await floor('Next agenda item');const first=event;
 assert.ok((await command('advance',other)).error);assert.ok((await command('advance',org,other)).error);assert.ok((await command('advance',org,chair,other)).error);
 const advanced=await command('advance');assert.equal(advanced.agendaIndex,1);assert.equal(advanced.disposition,'deferred');assert.deepEqual(advanced.deferredIndices,[0]);assert.deepEqual(await command('advance'),advanced);assert.ok((await command('pause')).error);
 await floor('next slide');assert.equal((await command('next_slide')).agendaIndex,1);assert.ok((await command('advance',org,chair,connection,first)).error);
 await floor('return to previous topic');assert.equal((await command('revisit')).agendaIndex,0);
 await floor('pause');assert.equal((await command('pause')).paused,true);assert.ok((await step('agenda',{eventId:id(900),sequence:seq+1})).error);
 await floor('resume');assert.equal((await command('resume')).paused,false);
 await floor('speak slowly');assert.equal((await command('slow')).preference,'slow');
 await floor('end discussion');assert.equal((await command('end_discussion')).paused,true);
 await db.exec('reset role');assert.equal((await db.query<{c:number}>('select count(*)::int c from meeting_voice_chair_commands')).rows[0].c,7);
 assert.equal((await db.query<{s:string}>('select status s from meetings')).rows[0].s,'running');
 assert.equal((await db.query<{c:number}>("select count(*)::int c from meeting_agent_messages where speaker_type='agent'")).rows[0].c,0);
 }finally{await db.close();}
});

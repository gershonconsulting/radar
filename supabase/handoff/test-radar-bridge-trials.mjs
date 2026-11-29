// Optional isolated verification. Point PGLITE_MODULE at the installed PGlite module entry
// in a scratch dependency directory; this test never connects to a database service.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const sql=async (q,v=[]) => (await db.query(q,v)).rows;
const value=async (q,v=[]) => Object.values((await sql(q,v))[0])[0];
await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.bridges(owner_key text, urn text, connection text, active boolean, primary key(owner_key,urn)); grant select,update on public.bridges to service_role;");
const trialFile=new URL('../migrations/202611290002_radar_bridge_trial_evidence.sql',import.meta.url);
await db.exec(await readFile(trialFile,'utf8'));
for(const role of ['anon','authenticated']) {
 assert.equal(await value("select has_function_privilege($1,'public.radar_start_bridge_trial(text,text,text[])','execute')",[role]),false);
 assert.equal(await value("select has_table_privilege($1,'public.radar_bridge_trial_checks','select')",[role]),false);
}
await db.exec("insert into public.bridges values ('alice','u1','1st',true),('bob','u1','1st',true),('alice','u3','2nd',true),('alice','u4','',true); set role service_role;");
const start=async (owner='alice',urn='u1',refs=['p1:r1','p2:r4']) => value('select public.radar_start_bridge_trial($1,$2,$3::text[])',[owner,urn,refs]);
let trial=await start();
assert.equal(await start('alice','u1',['p2:r4','p1:r1','p2:r4']),trial);
await assert.rejects(start('alice','u3'),/active first-degree/);
await assert.rejects(start('alice','u4'),/active first-degree/);
await assert.rejects(start('alice','u1',['new:r1']),/close prior trial/);
const bob=await start('bob');
assert.notEqual(trial,bob);
await sql("update public.radar_bridge_trials set first_degree_confirmed_at=now()-interval '31 days' where id=$1::uuid",[trial]); // fixture-only time travel
const ref=(n)=>'00000000-0000-4000-8000-'+n.toString().padStart(12,'0');
const record=(n,ago,coverage='complete',revs=['p1:r1','p2:r4'],matches=0,owner='alice')=>value("select public.radar_record_bridge_trial_check($1,'u1',$2::uuid,$3::uuid,((((now() at time zone 'America/New_York')::date - $4::integer) + time '12:00') at time zone 'America/New_York'),$5,$6::text[],$7::integer)",[owner,trial,ref(n),ago,coverage,revs,matches]);
const review=(owner='alice',refs=['p1:r1','p2:r4'])=>value("select public.radar_review_bridge_trial($1,'u1',$2::text[])",[owner,refs]);
await assert.rejects(record(1,30,'complete',['p1:r1']),/check must be observed|exact persona/);
await assert.rejects(record(1,29,'complete',['p1:r1']),/exact persona/);
await assert.rejects(record(1,-1),/not in the future/);
await assert.rejects(record(1,25,'complete',['p1:r1','p2:r4'],0,'bob'),/owner-scoped/);
assert.equal(await record(1,25),true);
assert.equal(await record(1,17),false); // same stable ID cannot count twice or replace prior evidence
assert.equal(await record(2,25),true); // same ET day still counts once
assert.equal(await record(3,19,'failed',[],null),true);
assert.equal(await record(4,18,'incomplete',['p1:r1'],null),true);
assert.equal(await record(5,17),true);
assert.deepEqual(await review(),{disposition:'insufficient-evidence',trial_id:trial,complete_zero_days:2,covered_days:8});
assert.equal(await record(6,11),true);
assert.deepEqual(await review(),{disposition:'eligible-for-disable-review',trial_id:trial,complete_zero_days:3,covered_days:14});
assert.equal(await value("select active from public.bridges where owner_key='alice' and urn='u1'"),true,'review never disables');
assert.equal((await review('alice',['new:r1'])).disposition,'insufficient-evidence');
assert.equal((await review('bob')).complete_zero_days,0);
assert.equal(await record(7,10,'complete',['p1:r1','p2:r4'],3),true);
assert.equal((await review()).disposition,'productive');
await sql("update public.bridges set active=false where owner_key='alice' and urn='u1'");
assert.equal((await review()).disposition,'inactive-retain-history');
assert.equal(await value("select count(*) from public.radar_bridge_trial_checks where trial_id=$1::uuid",[trial]),7);
assert.equal(await value("select public.radar_close_bridge_trial('alice','u1',$1::uuid,'disabled')",[trial]),true);
assert.equal(await value("select public.radar_close_bridge_trial('alice','u1',$1::uuid,'disabled')",[trial]),false);
await sql("update public.bridges set active=true where owner_key='alice' and urn='u1'");
const second=await start('alice','u1',['new:r1']); assert.notEqual(second,trial);
assert.equal((await review('alice',['new:r1'])).complete_zero_days,0);
console.log('PASS PostgreSQL fixture: client ACLs denied; trial state boundaries, evidence dedup, exact persona coverage, 14-day rule, historically retained evidence.');
await db.close();

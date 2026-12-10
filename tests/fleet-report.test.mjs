import test from 'node:test';
import assert from 'node:assert/strict';
import {ACCOUNTS,diagnose,render,reportWindow,workingHoursSince} from '../supabase/functions/fleet-report/model.ts';
const now=new Date('2026-12-07T13:00:00Z');
const healthy={owner:'fixture',name:'Fixture',exists:true,status:'active',sources:5,sourcesNew:1,bridges:8,bridgesNew:2,activeBridges:4,newProspects:10,previous:6,qualified:8,ungraded:0,listed:10,backlog:0,lastRun:'2026-12-07T12:00Z',lastCapture:'2026-12-04T12:00Z',version:'1.19.0',latest:'1.19.0',runs:5,completed:5,pages:10,holds:[],listConfigured:true,gate:'open',safetySignal:false,stats:{}};
test('scope contains exactly the eight managed accounts and excludes retired/prospect/shared identities',()=>{
 assert.equal(ACCOUNTS.length,8); assert.equal(new Set(ACCOUNTS.map(x=>x[0])).size,8);
 for(const k of ['XdlrntJsNt','cjzJZHqxQy','yjJ0k4gBep','C1EbqbtNPB','MDJBNVGzwJ']) assert.ok(!ACCOUNTS.some(x=>x[0]===k));
});
test('daily is quiet only with verified healthy evidence; missing safety is orange',()=>{
 assert.deepEqual(diagnose(healthy,now),[]);
 assert.equal(render('daily',[healthy],now,{fromDay:'2026-11-30',throughDay:'2026-12-06'}).quiet,true);
 assert.ok(diagnose({...healthy,gate:null},now).some(i=>i.level==='orange'));
 assert.equal(render('daily',[],now,{fromDay:'x',throughDay:'y'},['Database unavailable']).quiet,false);
});
test('pause remains red even with production; missing setup and absent telemetry cannot be green',()=>{
 for(const change of [{gate:'paused'},{sources:0},{activeBridges:0},{exists:false},{lastRun:null},{safetySignal:true}]) assert.ok(diagnose({...healthy,...change},now).some(i=>i.level==='red'));
 assert.ok(diagnose({...healthy,version:''},now).some(i=>i.why.includes('non confirmée')));
});
test('weekend silence is not two working days; long silence is',()=>{
 assert.equal(workingHoursSince('2026-12-04T21:00Z',now),16);
 assert.ok(workingHoursSince('2026-12-02T12:00Z',now)>=48);
});
test('weekly uses completed Monday to Sunday with DST-aware boundaries',()=>{
 const w=reportWindow('weekly',now); assert.equal(w.days[0],'2026-11-30');assert.equal(w.end,'2026-12-06');
 const dst=reportWindow('weekly',new Date('2026-11-02T13:00Z'));assert.equal(dst.from,'2026-10-26T04:00:00.000Z');assert.equal(dst.until,'2026-11-02T05:00:00.000Z');
});
test('weekly includes all statuses, escapes user content, and distinguishes new from writes',()=>{
 const r=render('weekly',[healthy,{...healthy,name:'<script>bad</script>',gate:'paused'},{...healthy,name:'Unknown version',version:''}],now,{fromDay:'2026-11-30',throughDay:'2026-12-06'});
 assert.equal(r.green,1);assert.equal(r.red,1);assert.equal(r.orange,1);assert.ok(r.html.includes('&lt;script&gt;'));assert.ok(!r.html.includes('<script>'));assert.ok(r.html.includes('première apparition'));assert.ok(r.html.includes('toutes dates confondues'));
});

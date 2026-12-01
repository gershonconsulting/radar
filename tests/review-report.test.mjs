import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeReviewPolicy, nyMidnight, rankBridges, reportWindow } from '../supabase/functions/review-report/model.ts';

test('daily and weekly periods use completed ET dates and handle the DST change', () => {
  const now = new Date('2026-11-29T17:00Z');
  assert.deepEqual(reportWindow('daily', now).days, ['2026-11-22','2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-11-28']);
  assert.equal(reportWindow('weekly', now).end, '2026-11-22');
  assert.equal(reportWindow('weekly', new Date('2026-11-30T05:00Z')).end, '2026-11-29');
  assert.throws(() => reportWindow('weekly', now, '2026-11-29'));
  assert.throws(() => reportWindow('daily', now, '2026-11-31'));
  assert.equal(nyMidnight('2026-11-01'), '2026-11-01T04:00:00.000Z');
  assert.equal(nyMidnight('2026-11-02'), '2026-11-02T05:00:00.000Z');
  assert.equal(nyMidnight('2026-03-08'), '2026-03-08T05:00:00.000Z');
  assert.equal(nyMidnight('2026-03-09'), '2026-03-09T04:00:00.000Z');
});

const b = (name, urn, active=true) => ({name, urn, active, connection: '1st', last_scraped_at: null, health: null});
const t = (radar_person, grade) => ({ first_seen_at: '2026-11-27T16:00Z', radar_person, grade });
test('only unambiguous current attribution ranks; zero volume is not inactivity', () => {
  const r = rankBridges([t(' One ', 'A'), t('One', 'B'), t('Two', 'D'), t('Two', 'A'), t('Two','?'), t('Dup','A'),t('Unknown','B')],
    [b('One','a',false), b('Two','b'), b('Dup','c'), b('dup','d'),b('Not observed','e')]);
  assert.deepEqual(r.qualifying.map(x => [x.urn,x.icp,x.active]), [['a',2,false], ['b',1,true]]);
  assert.deepEqual(r.observed.map(x => [x.urn,x.seen]), [['b',3], ['a',2]]);
  assert.equal(r.unattributed, 2);
});

test('bridge review never auto-disables; it requires spaced successful checks for the same persona version', () => {
  const check = (day, checkId, outcome='zero', personaVersion='policy-9') => ({day,checkId,outcome,personaVersion});
  const state = { active:true, connection:'first', connectedOn:'2026-11-01', through:'2026-11-29', personaVersion:'policy-9' };
  const spaced = [check('2026-11-02','1'),check('2026-11-09','2'),check('2026-11-16','3')];
  assert.equal(bridgeReviewPolicy({...state,checks:spaced}), 'eligible-for-disable-review');
  assert.equal(bridgeReviewPolicy({...state,checks:spaced,active:false}), 'disabled-retain-history');
  assert.equal(bridgeReviewPolicy({...state,checks:spaced,connection:'not-first'}), 'invitation-review-only');
  assert.equal(bridgeReviewPolicy({...state,checks:spaced,connection:'unknown'}), 'insufficient-evidence');
  assert.equal(bridgeReviewPolicy({...state,checks:spaced,connectedOn:'2026-11-03'}), 'insufficient-evidence');
  assert.equal(bridgeReviewPolicy({...state,checks:[...spaced,check('2026-11-18','x','matched')]}), 'productive');
  assert.equal(bridgeReviewPolicy({...state,checks:[...spaced.slice(0,2),check('2026-11-15','3')]}), 'insufficient-evidence');
  assert.equal(bridgeReviewPolicy({...state,checks:[...spaced.slice(0,2),check('2026-11-16','2')]}), 'insufficient-evidence');
  assert.equal(bridgeReviewPolicy({...state,checks:[...spaced.slice(0,2),check('2026-11-16','3','failed')]}), 'insufficient-evidence');
  assert.equal(bridgeReviewPolicy({...state,checks:[...spaced.slice(0,2),check('2026-11-16','3','zero','old')]}), 'insufficient-evidence');
});

const secret = 'fixture_only_0123456789_0123456789_';
const env = {SUPABASE_URL:'https://db.fixture',SUPABASE_SERVICE_ROLE_KEY:'only-fixture',RADAR_REVIEW_REPORT_SECRET:secret};
globalThis.Deno={env:{get:k=>env[k]},serve:()=>{}};
const {handler}=await import('../supabase/functions/review-report/index.ts');
const now = new Date('2026-11-30T17:00Z');
const invoke = (body,s=secret) => handler(new Request('https://fixture/review-report',{method:'POST',headers:{'x-radar-review-secret':s},body: JSON.stringify(body)}), now);
test('endpoint fails closed and matches owner/weekly windows; only fixture GETs and the read-only stats RPC', async () => {
  const calls=[];
  globalThis.fetch=async (url,options)=> {
    calls.push({url,options}); const u = new URL(url);
    const user = {owner_key:'ann',display_name:'Ann & <QA>',status:'active',is_admin:false};
    const second = {owner_key:'ben',display_name:'Ben Example',status:'active',is_admin:false};
    const ok = data => new Response(JSON.stringify(data));
    if (u.pathname.endsWith('/users')) return ok([user,second,{owner_key:'other',status:'pending'}]);
    if (u.pathname.endsWith('/targets')) return ok([t('Alice & <QA>',u.searchParams.get('owner_key') === 'eq.ann' ? 'A' : 'C')]);
    if (u.pathname.endsWith('/bridges')) return ok([b('Alice & <QA>','urn1')]);
    if (u.pathname.endsWith('/rpc/radar_daily_stats')) return ok({runs:1,saved:8});
    assert.fail('unexpected fetch '+url);
  };
  delete env.RADAR_REVIEW_REPORT_SECRET;
  assert.equal((await invoke({mode:'daily',owner:'ann'})).status,503);
  env.RADAR_REVIEW_REPORT_SECRET=secret;
  assert.equal((await invoke({mode:'daily',owner:'ann'},'wrong')).status,401);
  assert.equal((await invoke({mode:'daily',owner:'ann',to:'external@example.test'})).status,400);
  assert.equal((await invoke({mode:'weekly',date:'2026-11-30'})).status,400);
  assert.equal(calls.length,0);
  const one=await invoke({mode:'daily',owner:'ann',date:'2026-11-27'});
  assert.equal(one.status,200);
  const h=await one.text();
  assert.match(h,/Ann &amp; &lt;QA&gt;/);
  assert.match(h,/Alice &amp; &lt;QA&gt;/);
  assert.doesNotMatch(h,/Ben|<QA>/);
  assert.match(h,/New prospects · 7-day trend/);
  assert.match(h,/width:100%/);
  assert.match(h,/Disabled|Active/);
  assert.ok(calls.filter(c=>c.url.includes('/targets')||c.url.includes('/bridges')).every(c=>c.url.includes('owner_key=eq.ann')));
  calls.length=0;
  const two=await invoke({mode:'weekly'});
  const weekly=await two.text();
  assert.equal(two.status,200);
  assert.match(weekly,/2026-11-23 to 2026-11-29/);
  assert.match(weekly,/Ben Example/);
  assert.match(weekly,/browser activity not linked to a registered account is not included/);
  assert.equal(calls.filter(x=>x.url.endsWith('radar_daily_stats')).length,14);
  assert.ok(calls.every(c=>c.url.startsWith('https://db.fixture/rest/v1/') && (c.options.method==='GET'||c.url.endsWith('radar_daily_stats'))));
  globalThis.fetch=async () => new Response('unavailable',{status:500});
  assert.equal((await invoke({mode:'weekly'})).status,502);
});

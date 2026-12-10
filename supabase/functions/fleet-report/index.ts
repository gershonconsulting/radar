import postgres from 'npm:postgres@3.4.5';
import { sendResend } from '../_shared/resend.ts';
import { sameSecret } from '../review-report/auth.ts';
import { ACCOUNTS, render, reportWindow, nyMidnight, shiftDay, nyDay, type Evidence } from './model.ts';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:1});
const json = (o: unknown,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function vault(name: string) { const r=await sql`select decrypted_secret from vault.decrypted_secrets where name=${name} limit 1`; return r[0]?.decrypted_secret||''; }
async function load(owner: string,name: string,from: string,until: string,previousFrom: string,gate: string|null): Promise<Evidence> {
  const rows = await sql`select
    (select count(*)::int from users where owner_key=${owner}) > 0 as exists,
    (select status from users where owner_key=${owner} limit 1) as status,
    (select count(*)::int from sources where owner_key=${owner}) as sources,
    (select count(*)::int from sources where owner_key=${owner} and added_date>=${from}::timestamptz and added_date<${until}::timestamptz) as "sourcesNew",
    (select count(*)::int from bridges where owner_key=${owner}) as bridges,
    (select count(*)::int from bridges where owner_key=${owner} and active) as "activeBridges",
    (select count(*)::int from bridges where owner_key=${owner} and added_date>=${from}::timestamptz and added_date<${until}::timestamptz) as "bridgesNew",
    (select count(*)::int from targets where owner_key=${owner} and first_seen_at>=${from}::timestamptz and first_seen_at<${until}::timestamptz) as "newProspects",
    (select count(*)::int from targets where owner_key=${owner} and first_seen_at>=${previousFrom}::timestamptz and first_seen_at<${from}::timestamptz) as previous,
    (select count(*)::int from targets where owner_key=${owner} and first_seen_at>=${from}::timestamptz and first_seen_at<${until}::timestamptz and grade in ('A','B')) as qualified,
    (select count(*)::int from targets where owner_key=${owner} and first_seen_at>=${from}::timestamptz and first_seen_at<${until}::timestamptz and coalesce(grade,'') !~ '^[A-F]$') as ungraded,
    (select count(*)::int from targets where owner_key=${owner} and first_seen_at>=${from}::timestamptz and first_seen_at<${until}::timestamptz and salesnav_listed_at is not null) as listed,
    (select count(*)::int from targets where owner_key=${owner} and selected and salesnav_listed_at is null) as backlog,
    (select max(at)::text from activity_log where owner_key=${owner} and action='sync_log') as "lastRun",
    (select max(first_seen_at)::text from targets where owner_key=${owner}) as "lastCapture",
    exists(select 1 from config where owner_key=${owner} and key='salesnav_list_url' and value like 'https://www.linkedin.com/sales/lists/people/%') as "listConfigured",
    public.radar_daily_stats(${owner},${from}::timestamptz,${until}::timestamptz) as stats,
    public.radar_ext_activity(${owner},${from}::timestamptz,${until}::timestamptz) as activity,
    public.radar_ext_activity(${owner},now()-interval '24 hours',now()) as current_activity,
    public.radar_daily_stats(${owner},now()-interval '7 days',now()) as current_stats,
    exists(select 1 from activity_log where owner_key=${owner} and action='sync_log' and at>now()-interval '36 hours'
      and (detail->>'log') ~* '(checkpoint|authwall|session expired|not authorized|captcha|account.{0,20}restrict|account.{0,20}lock)') as "safetySignal",
    (select value from config where key='latest_ext_version' and owner_key='xTVW0K1qKi') as latest`;
  const r=rows[0], s=r.stats||{}, a=r.activity||{}, c=r.current_stats||{}, ca=r.current_activity||{};
  return {...r,owner,name,gate,version:c.ext_version||'',runs:Number(s.runs||0),completed:Number(s.run_done||0),pages:a.pages_read==null?null:Number(a.pages_read),holds:Array.isArray(ca.gate_held)?ca.gate_held.filter(Boolean):[],lastRun:c.last_run_at||r.lastRun} as Evidence;
}
export async function handler(req: Request,now=new Date()) {
  if(req.method!=='POST') return json({error:'POST required'},405);
  let b: Record<string,unknown>;
  try { b=await req.json(); } catch {return json({error:'invalid JSON'},400);}
  let secret: string;
  try { secret=await vault('radar_fleet_report_secret'); } catch { return json({error:'authentication unavailable'},503); }
  if(!secret || !sameSecret(String(b.secret||''),secret)) return json({error:'forbidden'},403);
  if((b.mode!=='daily' && b.mode!=='weekly') || Object.keys(b).some(k=>!['mode','secret','dry'].includes(k))) return json({error:'daily or weekly mode only; no recipient or date overrides'},400);
  const mode=b.mode, win=reportWindow(mode,now), unavailable: string[]=[];
  // Olivier 2026-12-07: "Don't create report for week-ends." No daily fleet report on a Saturday or Sunday (New York).
  if(mode==='daily' && [0,6].includes(new Date(nyDay(now)+'T12:00:00Z').getUTCDay())) return json({sent:false,skipped:'weekend',mode,day:nyDay(now)});
  const gates = new Map<string,string>();
  try {
    const token=await vault('li_health_bridge_token');
    const r=await fetch('https://zywlzopoxhkbblembkja.supabase.co/functions/v1/gate-bridge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,q:'gateAccounts39',params:[]}),signal:AbortSignal.timeout(10000)});
    const data=await r.json(); if(!r.ok||!Array.isArray(data.rows)) throw new Error();
    for(const a of data.rows) gates.set(String(a.account_key),String(a.status));
  } catch { unavailable.push('Contrôle de sécurité LinkedIn indisponible'); }
  const accounts: Evidence[]=[];
  for(const [owner,name] of ACCOUNTS) {
    try { accounts.push(await load(owner,name,win.from,win.until,nyMidnight(shiftDay(win.days[0],-7)),gates.get('radar-'+owner)||null)); }
    catch { unavailable.push(name+' : données Radar indisponibles'); }
  }
  const rendered=render(mode,accounts,now,{fromDay:win.days[0],throughDay:win.end},unavailable);
  const to=mode==='weekly'?'report@gershonconsulting.com':'juliana.ravao@gershonconsulting.com';
  if(b.dry===true) return json({dry:true,to,...rendered,accounts});
  if(rendered.quiet) return json({quiet:true,sent:false});
  const keyEnv=Deno.env.get('RESEND_API_KEY');
  const keys=keyEnv?[]:await sql`select value from config where key='resend_api_key' and value<>'' order by (owner_key='xTVW0K1qKi') desc limit 1`;
  const key=keyEnv||keys[0]?.value;
  if(!key) return json({error:'email delivery unavailable'},503);
  // One permanent claim per recipient/mode/local date. Unknown outcomes stay held for manual review.
  const day=mode==='daily'?nyDay(now):win.end;
  const claim=crypto.randomUUID();
  const claimed=await sql`insert into public.radar_fleet_deliveries(mode,report_day,claim_id) values(${mode},${day}::date,${claim}::uuid) on conflict do nothing returning claim_id`;
  if(!claimed.length) return json({sent:false,duplicate:true,mode,day});
  const result=await sendResend(key,{from:'GC Radar <radar@gershon.ai>',to:[to],subject:rendered.subject,html:rendered.html,text:rendered.text},{idempotencyKey:'radar-fleet-v1/'+mode+'/'+day,label:'radar-fleet-'+mode});
  await sql`update public.radar_fleet_deliveries set status=${result.ok && result.id?'sent':'held'},provider_id=${result.id||null},finished_at=now() where mode=${mode} and report_day=${day}::date and claim_id=${claim}::uuid`;
  return json({sent:result.ok && !!result.id,providerId:result.id||null,to,mode,day,red:rendered.red,orange:rendered.orange,green:rendered.green,incomplete:unavailable.length>0},result.ok?200:502);
}
Deno.serve(req=>handler(req).catch(()=>json({error:'report generation failed; no successful delivery confirmed'},500)));

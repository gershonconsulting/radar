// Radar — botdog-push (v3, 2026-11-10)
//
// v3: send the LinkedIn URL exactly as stored (percent-encoded) first. Botdog rejects a DECODED
// URL that contains emoji ("LinkedIn URL must be a valid profile URL") but accepts the encoded
// form. Decoded form is kept only as a fallback on a 400.
// v2: NEVER push 1st-degree contacts (Olivier's firm rule, 2026-07-23). Radar stores the degree
// as '1' as well as '1st'; v1 had no degree filter at all. NULL/blank degree is kept.
// Botdog is ONLY for Olivier's own outreach — client accounts have no key and are skipped.
//
// v1 notes: pushed server-side by pg_cron (radar-botdog-push, every 10 min), paced 3.5s/call, a
// 429 is retried once after 25s then the run stops; botdog_pushed is only stamped after a 2xx.
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Server secret (2026-12-24): lives only in Supabase Vault (radar_server_secret) and is checked in the database.
// It replaces the shared value that used to be written here and in the browser. Fails closed.
async function serverSecretOk(provided: unknown): Promise<boolean> {
  const p = String(provided ?? '');
  if (p.length < 32) return false;
  try {
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/radar_server_secret_ok`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p }) });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}
const BOTDOG_ADD = 'https://api.botdog.co/v1/leads/add_to_campaign';

const PACE_MS = 3500;
const DEFAULT_CAP = 25;
const MAX_CAP = 60;
const RETRY_PAUSE_MS = 25000;

const enc = encodeURIComponent;
const sleep = (ms:number)=>new Promise(r=>setTimeout(r,ms));
function json(o:unknown,s=200){return new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});}

async function sb(path:string,opts:any={}){
  const r=await fetch(`${SB_URL}/rest/v1/${path}`,{...opts,headers:{apikey:SB_KEY,Authorization:`Bearer ${SB_KEY}`,'Content-Type':'application/json',Prefer:opts.prefer||'return=representation',...(opts.headers||{})}});
  const text=await r.text();
  let body:any=null;try{body=text?JSON.parse(text):null;}catch{body=text;}
  if(!r.ok)throw new Error(`supabase ${r.status}: ${String(text).slice(0,180)}`);
  return body;
}

function isFirstDegree(c:any){const s=String(c??'').trim().toLowerCase();return s==='1'||s==='1st';}

async function postLead(key:string,campaign:string,u:string,lead:any){
  const r=await fetch(BOTDOG_ADD,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key},body:JSON.stringify({campaignId:campaign,leads:[{linkedinUrl:u,name:lead.name||undefined,title:lead.title||undefined,company:lead.company||undefined}]})});
  if(r.status>=200&&r.status<300)return{ok:true} as any;
  const t=await r.text();
  return{ok:false,status:r.status,body:t.slice(0,80)} as any;
}

async function botdogAdd(key:string,campaign:string,lead:any){
  const raw=String(lead.linkedin_url||'').split('?')[0];
  if(!/linkedin\.com\/in\//i.test(raw))return{skip:true} as any;
  let res=await postLead(key,campaign,raw,lead);
  if(!res.ok&&res.status===400){
    let dec=raw;try{dec=decodeURIComponent(raw);}catch(_){}
    if(dec!==raw){await sleep(PACE_MS);res=await postLead(key,campaign,dec,lead);}
  }
  return res;
}

async function readConfig(o:string){const rows=await sb(`config?owner_key=eq.${enc(o)}`);const c:any={};(rows||[]).forEach((r:any)=>c[r.key]=r.value);return c;}

async function pushForOwner(own:string,cap:number){
  const c=await readConfig(own);
  const key=c.botdog_api_key;
  const campaign=c.botdog_campaign_id;
  if(!key)return{owner:own,ok:false,reason:'no botdog key',pushed:0,attempted:0,remaining:0,rate_limited:false};
  if(!campaign)return{owner:own,ok:false,reason:'no prospects campaign configured',pushed:0,attempted:0,remaining:0,rate_limited:false};

  const rows=await sb(`targets?owner_key=eq.${enc(own)}&selected=eq.true&linkedin_url=ilike.*linkedin.com/in/*&botdog_pushed=is.null&select=lead_id,first_name,last_name,title,company,linkedin_url,connection&order=collected_date.asc&limit=2000`);
  const all=(rows||[]).filter((t:any)=>!isFirstDegree(t.connection));
  const todo=all.slice(0,cap);
  let pushed=0,attempted=0,rateLimited=false;
  const errs:string[]=[];

  for(const t of todo){
    attempted++;
    const nm=((t.first_name||'')+' '+(t.last_name||'')).trim();
    const lead={linkedin_url:t.linkedin_url,name:nm,title:t.title,company:t.company};
    let res=await botdogAdd(key,campaign,lead);
    if(res.skip)continue;
    if(!res.ok&&res.status===429){
      await sleep(RETRY_PAUSE_MS);
      res=await botdogAdd(key,campaign,lead);
      if(!res.ok&&res.status===429){rateLimited=true;break;}
    }
    if(res.ok){
      await sb(`targets?owner_key=eq.${enc(own)}&lead_id=eq.${enc(t.lead_id)}`,{method:'PATCH',body:JSON.stringify({botdog_pushed:new Date().toISOString()}),prefer:'return=minimal'});
      pushed++;
    }else if(!res.skip){
      errs.push(String(t.lead_id).slice(0,12)+':'+res.status+':'+res.body);
    }
    await sleep(PACE_MS);
  }

  return{owner:own,ok:true,reason:'',pushed,attempted,remaining:Math.max(0,all.length-pushed),rate_limited:rateLimited,campaign,errors:errs.slice(0,8)};
}

Deno.serve(async (req)=>{
  try{
    const url=new URL(req.url);
    let p:any={};
    if(req.method==='POST'){try{p=JSON.parse(await req.text());}catch{p={};}}
    const secret=p.secret||url.searchParams.get('secret')||'';
    if(!(await serverSecretOk(secret)))return json({ok:false,error:'unauthenticated'},401);
    const cap=Math.min(Math.max(parseInt(String(p.cap||url.searchParams.get('cap')||DEFAULT_CAP),10)||DEFAULT_CAP,1),MAX_CAP);
    const only=p.owner||url.searchParams.get('owner')||'';
    let owners:string[];
    if(only){owners=[String(only)];}
    else{
      const cfg=await sb(`config?key=eq.botdog_api_key&select=owner_key,value`);
      owners=(cfg||[]).filter((r:any)=>r.value).map((r:any)=>r.owner_key);
    }
    const results=[];
    for(const o of owners){
      try{results.push(await pushForOwner(o,cap));}
      catch(e){results.push({owner:o,ok:false,reason:String((e as Error).message||e),pushed:0,attempted:0,remaining:0,rate_limited:false});}
    }
    const total=results.reduce((n:number,r:any)=>n+(r.pushed||0),0);
    const worthLogging=total>0||results.some((r:any)=>r.rate_limited||(r.errors&&r.errors.length));
    if(worthLogging){
      try{await sb('activity_log',{method:'POST',body:JSON.stringify([{owner_key:owners[0]||'system',action:'botdog_push',detail:{pushed:total,results}}]),prefer:'return=minimal'});}catch(_){}
    }
    return json({ok:true,owners:owners.length,pushed:total,results});
  }catch(e){return json({ok:false,error:String((e as Error).message||e)},500);}
});

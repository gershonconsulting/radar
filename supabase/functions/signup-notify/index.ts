// Radar — signup-notify edge function.
// Fires an email to the platform owner every time a NEW user row is created in public.users
// (i.e. every new registration on radar.gershon.ai). Called by the AFTER INSERT trigger
// `users_notify_signup` on public.users via pg_net, and callable by hand for testing:
//   POST { secret, user_id }            -> notify about that user
//   POST { secret, user_id, dry: true } -> render the HTML, send nothing
//   GET  ?secret=...&user_id=...&dry=1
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
const GLOBAL_OWNER_KEY = 'xTVW0K1qKi';
const FALLBACK_TO = 'report@gershonconsulting.com';
const CORS = { 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type' };
const enc = encodeURIComponent;
function json(o:unknown,s=200){return new Response(JSON.stringify(o),{status:s,headers:{...CORS,'Content-Type':'application/json'}});}
async function sb(path:string,opts:any={}){const r=await fetch(`${SB_URL}/rest/v1/${path}`,{...opts,headers:{apikey:SB_KEY,Authorization:`Bearer ${SB_KEY}`,'Content-Type':'application/json',Prefer:opts.prefer||'return=representation',...(opts.headers||{})}});const t=await r.text();let b:any=null;try{b=t?JSON.parse(t):null;}catch{b=t;}if(!r.ok)throw new Error(`sb ${r.status}: ${String(t).slice(0,150)}`);return b;}
async function cfg(key:string){try{const a=await sb(`config?key=eq.${enc(key)}&owner_key=eq.${enc(GLOBAL_OWNER_KEY)}&select=value&limit=1`);if(a&&a.length&&a[0].value)return a[0].value as string;}catch(_){}try{const a=await sb(`config?key=eq.${enc(key)}&select=value&limit=1`);if(a&&a.length&&a[0].value)return a[0].value as string;}catch(_){}return null;}
async function countUsers(){const r=await fetch(`${SB_URL}/rest/v1/users?select=id`,{headers:{apikey:SB_KEY,Authorization:`Bearer ${SB_KEY}`,Prefer:'count=exact',Range:'0-0','Range-Unit':'items'}});const n=parseInt(((r.headers.get('content-range')||'').split('/')[1]||'0'),10);return isNaN(n)?0:n;}
function fmtET(iso:string){try{return new Date(iso).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'})+' ET';}catch(_){return iso;}}
// Subject standard (EMAIL_SUBJECT_STANDARD.md): TOOL by Gershon.AI - COMPANY - What - who. Company = the email's own domain.
const PERSONAL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|free|orange|wanadoo|laposte|sfr)\./i;
export function signupSubject(u:any){const clean=(s:unknown)=>String(s??'').replace(/\s+/g,' ').trim();const d=clean(u?.email).split('@')[1]?.toLowerCase()||'';return ['Radar by Gershon.AI',d&&!PERSONAL.test(d)?d:'Unknown company','New registration',clean(u?.display_name)||clean(u?.email)||clean(u?.owner_key)].join(' - ');}
function esc(s:unknown){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function row(label:string,value:string){return `<tr><td style="padding:7px 0;color:#94a3b8;font-size:13px;width:130px;vertical-align:top;">${label}</td><td style="padding:7px 0;color:#0f172a;font-size:14px;font-weight:600;">${value}</td></tr>`;}
function html(u:any,total:number){
  const name = esc(u.display_name || '(no name)');
  const email = u.email ? `<a href="mailto:${esc(u.email)}" style="color:#d11200;text-decoration:none;">${esc(u.email)}</a>` : '<span style="color:#94a3b8;font-weight:400;">not shared by LinkedIn</span>';
  const li = u.linkedin_url ? `<a href="${esc(u.linkedin_url)}" style="color:#d11200;text-decoration:none;">${esc(u.linkedin_url)}</a>` : '<span style="color:#94a3b8;font-weight:400;">—</span>';
  const how = u.status === 'invited' ? 'Invited from the admin panel' : (u.invited_by ? `Invited by ${esc(u.invited_by)}` : 'Signed up with LinkedIn');
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;"><table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;"><tr><td align="center" style="padding:24px 12px;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">
<tr><td style="background:#FE1B04;padding:20px 24px;color:#fff;font-size:19px;font-weight:700;">🎉 New Radar registration</td></tr>
<tr><td style="padding:22px 24px 6px;color:#334155;font-size:15px;line-height:1.6;"><p style="margin:0 0 14px;"><strong>${name}</strong> just created a Radar account.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2e8f0;">
${row('Name', name)}
${row('Email', email)}
${row('LinkedIn', li)}
${row('Registered', esc(fmtET(u.created_at)))}
${row('How', how)}
${row('Status', esc(u.status))}
${row('Account key', `<code style="font-size:13px;">${esc(u.owner_key)}</code>`)}
${row('Total users', String(total))}
</table></td></tr>
<tr><td style="padding:8px 24px 22px;text-align:center;"><a href="https://radar.gershon.ai/admin" style="display:inline-block;background:#FE1B04;color:#fff;text-decoration:none;font-weight:600;padding:12px 26px;border-radius:9px;">Open the admin panel</a></td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;">Registration is open to anyone with a LinkedIn account. New accounts start active with their own isolated data — suspend one from the admin panel if you need to.</td></tr>
</table></td></tr></table></body></html>`;
}
async function send(key:string,to:string[],subject:string,body:string){const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from:'Radar <radar@gershon.ai>',to,reply_to:'support@gershonconsulting.com',subject,html:body})});if(!r.ok)throw new Error('resend '+r.status+': '+(await r.text()).slice(0,140));}
Deno.serve(async (req)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:CORS});
  const url=new URL(req.url);
  let b:any={};
  if(req.method==='POST'){try{b=await req.json();}catch(_){b={};}}
  const provided=b?.secret??url.searchParams.get('secret');
  if(!(await serverSecretOk(provided)))return json({ok:false,error:'unauthorized'},401);
  const dry=b?.dry===true||url.searchParams.get('dry')==='1';
  const userId=b?.user_id??url.searchParams.get('user_id');
  let u:any=b?.record??null;
  if(userId){try{const rows=await sb(`users?id=eq.${enc(String(userId))}&select=*&limit=1`);u=rows&&rows.length?rows[0]:u;}catch(e){return json({ok:false,error:'load user: '+String(e)},200);}}
  if(!u)return json({ok:false,error:'no user'},200);
  const total=await countUsers();
  const to=(b?.to??url.searchParams.get('to')??(await cfg('report_email'))??FALLBACK_TO).split(',').map((s:string)=>s.trim()).filter(Boolean);
  const subject=signupSubject(u);
  const doc=html(u,total);
  if(dry)return new Response(doc,{headers:{...CORS,'Content-Type':'text/html; charset=utf-8'}});
  const key=Deno.env.get('RESEND_API_KEY')||await cfg('resend_api_key'); // one shared Gershon key for every account
  if(!key)return json({ok:false,error:'no resend key'},200);
  try{await send(key,to,subject,doc);}catch(e){return json({ok:false,error:String(e)},200);}
  return json({ok:true,sent:1,recipients:to,user:u.email||u.owner_key});
});

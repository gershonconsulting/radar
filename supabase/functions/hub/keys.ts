// Radar hub: the few lines that handle outside keys (Botdog, Resend, Pappers) and the extension's public value.
// No key is written here: they come from the account's own settings row.
const enc = encodeURIComponent;
// The extension's shared value is public by nature (it ships in the Chrome extension); only its fingerprint is kept here.
const EXT_VALUE_SHA256 = 'b6595f8a31aebdd6db1289ffb2eecdfcaaea266fa9ecad7ec29a0ae77207265c';
export async function extValueOk(v:unknown){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(v??'')));return Array.from(new Uint8Array(d)).map(b=>b.toString(16).padStart(2,'0')).join('')===EXT_VALUE_SHA256;}
export const SOLO_OWNER = 'xTVW0K1qKi';
const BOTDOG_ADD = 'https://api.botdog.co/v1/leads/add_to_campaign';
async function testOne(fn:()=>Promise<boolean>){try{return await fn();}catch(_){return false;}}
export async function botdogAdd(key:string,campaign:string,lead:any){const u=(()=>{let x=String(lead.linkedin_url||'').split('?')[0];try{x=decodeURIComponent(x);}catch(_){}return x;})();if(!/linkedin\.com\/in\//i.test(u))return{skip:true};const r=await fetch(BOTDOG_ADD,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key},body:JSON.stringify({campaignId:campaign,leads:[{linkedinUrl:u,name:lead.name||undefined,title:lead.title||undefined,company:lead.company||undefined}]})});if(r.status>=200&&r.status<300)return{ok:true};const t=await r.text();return{ok:false,status:r.status,body:t.slice(0,60)};}
export async function checkKeys(c:any){let bv=false,rv=false,pv=false;
  if(c.botdog_api_key)bv=await testOne(async()=>{const r=await fetch('https://api.botdog.co/v1/campaigns',{headers:{'x-api-key':c.botdog_api_key}});return r.status>=200&&r.status<300;});
  if(c.resend_api_key)rv=await testOne(async()=>{const r=await fetch('https://api.resend.com/domains',{headers:{Authorization:'Bearer '+c.resend_api_key}});return r.status>=200&&r.status<300;});
  if(c.pappers_api_key)pv=await testOne(async()=>{const r=await fetch('https://api.pappers.fr/v2/recherche?api_token='+enc(c.pappers_api_key)+'&q=a&par_page=1');return r.status!==401&&r.status!==403&&r.status<500;});
  return {bv,rv,pv};
}

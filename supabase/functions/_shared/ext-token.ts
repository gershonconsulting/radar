// Who is calling from the Chrome extension? (2026-12-24, extension 1.20)
// 1.20+  sends x-radar-ext: a key made for ONE account (public.radar_ext_token). Wrong key = refused.
// <=1.19 sends no key. Accepted until the account is switched over: config ext_token_required = 'on' for that account,
//        or ext_token_required_all = 'on' on the default account for everybody. Fails closed.
const DEFAULT_OWNER = 'xTVW0K1qKi';
export async function extCaller(owner: string, token: string | null): Promise<'token' | 'legacy' | 'refused'> {
  const url = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  try {
    if (token !== null) {
      if (!owner || !/^[0-9a-f]{64}$/.test(token)) return 'refused';
      const r = await fetch(`${url}/rest/v1/rpc/radar_ext_token_ok`, { method: 'POST', headers, body: JSON.stringify({ o: owner, t: token }) });
      return r.ok && (await r.json()) === true ? 'token' : 'refused';
    }
    const r = await fetch(`${url}/rest/v1/config?key=in.(ext_token_required,ext_token_required_all)&value=eq.on&select=owner_key,key`, { headers });
    if (!r.ok) return 'refused';
    const on = (await r.json()) || [];
    return on.some((x: any) => (x.key === 'ext_token_required' && x.owner_key === owner) || (x.key === 'ext_token_required_all' && x.owner_key === DEFAULT_OWNER)) ? 'refused' : 'legacy';
  } catch { return 'refused'; }
}

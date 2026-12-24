// release-upload (v4, 2026-12-24) — stores a Radar extension build in the public 'radar-releases' bucket.
// POST raw zip bytes, headers x-radar-server (Vault radar_server_secret) + x-file (radar-extension-vX.Y.Z.zip),
// or x-file: latest.json with body {"version":"X.Y.Z"} to announce a version that is already uploaded.
// v4: needs the server secret (it used to accept the value shipped in the extension) and never overwrites a published zip.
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
async function put(name: string, body: Uint8Array, type: string, upsert: boolean) {
  const r = await fetch(`${SB_URL}/storage/v1/object/radar-releases/${name}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': type, 'x-upsert': upsert ? 'true' : 'false', 'cache-control': 'max-age=30' }, body });
  return new Response(JSON.stringify({ status: r.status, bytes: body.length, detail: (await r.text()).slice(0, 200) }), { status: r.ok ? 200 : 409, headers: { 'Content-Type': 'application/json' } });
}
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  if (!(await serverSecretOk(req.headers.get('x-radar-server')))) return new Response('unauthenticated', { status: 401 });
  const name = String(req.headers.get('x-file') || '');
  const body = new Uint8Array(await req.arrayBuffer());
  if (name === 'latest.json') {
    let v = '';
    try { v = String(JSON.parse(new TextDecoder().decode(body)).version || ''); } catch (_) { /* checked below */ }
    if (!/^\d+\.\d+\.\d+$/.test(v)) return new Response('bad version', { status: 400 });
    const chk = await fetch(`${SB_URL}/storage/v1/object/public/radar-releases/radar-extension-v${v}.zip`, { method: 'HEAD' });
    if (!chk.ok) return new Response('zip for that version is not uploaded yet', { status: 409 });
    return put('latest.json', new TextEncoder().encode(JSON.stringify({ version: v, at: new Date().toISOString() })), 'application/json', true);
  }
  if (!/^radar-extension-v\d+\.\d+\.\d+\.zip$/.test(name)) return new Response('bad name', { status: 400 });
  if (body.length < 1000 || body[0] !== 0x50 || body[1] !== 0x4b) return new Response('not a zip', { status: 400 });
  return put(name, body, 'application/zip', false);
});

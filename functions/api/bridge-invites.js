// functions/api/bridge-invites.js (2026-12-02, app v1.29.0)
// Settings switch for bridge invitations. Olivier 2026-12-02: "I don't see where is the settings for
// the on off of invitation of bridges on the platform." Until now the extension (1.18.0+) read the
// per-account config key bridge_invites ('on' | 'dry' | anything else = off) but nothing in the app
// showed or changed it. The extension reads the key at the start of each run, so a change applies
// from the account's next collection run. Limits (2/day, 10/week for new accounts) are unchanged.
//
// GET  /api/bridge-invites            -> { success, mode: 'on'|'off'|'dry', stored, note_set, can_edit }
// POST /api/bridge-invites {mode}     -> { success, mode }   (mode 'on' or 'off'; Owner / Full only)
import { json, sb, ownerFromSession } from '../_lib/owner.js';
import { invitesMode } from '../../supabase/functions/_shared/onboarding-checklist.js';

const enc = encodeURIComponent;

// invitesMode mirrors salesnav-radar-extension/sync-core.js: 'on' sends, 'dry' logs only, anything else is off.
export { invitesMode };

export function parseModeBody(body) {
  const m = body && typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';
  return m === 'on' || m === 'off' ? m : null;
}

export async function onRequest({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ success: false, error: 'not configured' }, 500);
  const write = request.method === 'POST';
  const owner = await ownerFromSession(request, env, { write });
  if (!owner) return json({ success: false, error: 'not signed in' }, 401);
  if (owner.denied) return json({ success: false, error: 'Your access level cannot change Settings.' }, 403);
  try {
    if (request.method === 'GET') {
      const rows = await sb(env, `config?owner_key=eq.${enc(owner)}&key=in.(bridge_invites,bridge_invite_note)&select=key,value`);
      const m = {}; (rows || []).forEach(r => { m[r.key] = r.value; });
      const canEdit = !(await ownerFromSession(request, env, { write: true }).then(o => o && o.denied).catch(() => true));
      return json({ success: true, mode: invitesMode(m.bridge_invites), stored: m.bridge_invites ?? null, note_set: !!String(m.bridge_invite_note || '').trim(), can_edit: canEdit });
    }
    if (request.method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (e) {}
      const mode = parseModeBody(body);
      if (!mode) return json({ success: false, error: "mode must be 'on' or 'off'" }, 400);
      await sb(env, 'config?on_conflict=owner_key,key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ owner_key: owner, key: 'bridge_invites', value: mode, updated_at: new Date().toISOString() }])
      });
      return json({ success: true, mode });
    }
    return json({ success: false, error: 'method not allowed' }, 405);
  } catch (e) {
    return json({ success: false, error: String(e && e.message || e) }, 500);
  }
}

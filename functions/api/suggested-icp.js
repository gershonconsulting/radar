// functions/api/suggested-icp.js (2026-12-02, app v1.30.0)
// Settings > ICP: "Suggested ICP" built from the account's personas, refined by its past leads.
//
// GET  /api/suggested-icp?pick=..  -> { success, url }   (preview link for an edited pick, nothing saved)
// GET  /api/suggested-icp          -> { success, can_edit, suggestion, pick, url, validated, has_icp_link }
//      suggestion.status 'ready' | 'not_enough' (reason no_personas / few_personas: fewer than MIN_PERSONAS
//      personas and fewer than MIN_LEADS titled past leads, nothing is suggested)
// POST /api/suggested-icp {pick}   -> { success, url, validated }   (Owner / Full only)
//      Validate: builds the Sales Navigator search from the (possibly edited) pick, saves it as the
//      account's ICP link (config salesnav_search_template, read by the extension at the start of each
//      run) and records config suggested_icp {status:'validated', url, pick, validated_at, previous_template}.
// Nothing is used by Radar until Validate is pressed. Owner comes only from the session cookie.
import { json, sb, ownerFromSession } from '../_lib/owner.js';
import { buildSuggestion, defaultPick, normalizePick, hasTarget, searchUrlFrom, parseStored, isValidated } from '../_lib/suggested-icp.js';

const enc = encodeURIComponent;
const MAX_PROSPECTS = 3000;

async function loadInputs(env, owner) {
  const o = enc(owner);
  const [cfgRows, prospects] = await Promise.all([
    sb(env, `config?owner_key=eq.${o}&key=in.(recommended_leads,suggested_icp,salesnav_search_template)&select=key,value`),
    sb(env, `targets?owner_key=eq.${o}&title=not.is.null&title=neq.&select=title,country,grade&order=first_seen_at.desc.nullslast&limit=${MAX_PROSPECTS}`).catch(() => [])
  ]);
  const cfg = {}; (cfgRows || []).forEach(r => { cfg[r.key] = r.value; });
  const reco = parseStored(cfg.recommended_leads);
  return { cfg, prospects: prospects || [], recommended: (reco && Array.isArray(reco.leads)) ? reco.leads : [], stored: parseStored(cfg.suggested_icp) };
}

export async function onRequest({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ success: false, error: 'not configured' }, 500);
  const write = request.method === 'POST';
  if (write && request.headers.get('Origin') && request.headers.get('Origin') !== new URL(request.url).origin) return json({ success: false, error: 'origin not allowed' }, 403);
  const owner = await ownerFromSession(request, env, { write });
  if (!owner) return json({ success: false, error: 'not signed in' }, 401);
  if (owner.denied) return json({ success: false, error: 'Your access level cannot change Settings.' }, 403);
  try {
    const { cfg, prospects, recommended, stored } = await loadInputs(env, owner);
    const suggestion = buildSuggestion(prospects, recommended);
    const tpl = String(cfg.salesnav_search_template || '').trim();
    if (request.method === 'GET') {
      // ?pick=<json> -> the Sales Navigator link for an edited pick, to preview it before validating.
      const raw = new URL(request.url).searchParams.get('pick');
      if (raw) {
        let p = null; try { p = JSON.parse(raw); } catch (e) {}
        const n = normalizePick(p);
        return json({ success: true, url: hasTarget(n) ? searchUrlFrom(n, tpl) : null });
      }
      const canEdit = !(await ownerFromSession(request, env, { write: true }).then(o => o && o.denied).catch(() => true));
      const validated = isValidated(stored) ? { at: stored.validated_at, url: stored.url, in_use: tpl === stored.url, pick: stored.pick } : null;
      const pick = suggestion.status === 'ready' ? defaultPick(suggestion) : null;
      return json({ success: true, can_edit: canEdit, suggestion, pick, url: pick ? searchUrlFrom(pick, tpl) : null, validated, has_icp_link: !!tpl });
    }
    if (request.method === 'POST') {
      if (suggestion.status !== 'ready') return json({ success: false, error: 'Not enough past leads yet to suggest an ICP.' }, 409);
      let body = {}; try { body = await request.json(); } catch (e) {}
      const pick = normalizePick(body && body.pick);
      if (!hasTarget(pick)) return json({ success: false, error: 'Keep at least one job title, seniority or industry.' }, 400);
      const url = searchUrlFrom(pick, tpl);
      const now = new Date().toISOString();
      const record = { status: 'validated', url, pick, validated_at: now, previous_template: tpl || null, based_on: suggestion.based_on };
      await sb(env, 'config?on_conflict=owner_key,key', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([
          { owner_key: owner, key: 'salesnav_search_template', value: url, updated_at: now },
          { owner_key: owner, key: 'suggested_icp', value: JSON.stringify(record), updated_at: now }
        ])
      });
      try {
        await sb(env, 'activity_log', { method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify([{ owner_key: owner, at: now, action: 'icp_validated', detail: { source: 'suggested_icp', titles: pick.titles.length, replaced_previous: !!tpl } }]) });
      } catch (e) {}
      return json({ success: true, url, validated: { at: now, url, in_use: true, pick } });
    }
    return json({ success: false, error: 'method not allowed' }, 405);
  } catch (e) {
    return json({ success: false, error: 'Suggested ICP is temporarily unavailable' }, 503);
  }
}

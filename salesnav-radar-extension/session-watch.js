// Radar ext 1.21.0 - tells the Gershon team when something is wrong with this account.
// Loaded by sync-core.js (worker only). Same idea as the Social extension's gx-session-watch.js.
//  - Is LinkedIn signed in? Answered from this browser's own cookie jar (li_at present: yes or no). No request goes to
//    LinkedIn, and the cookie's value is never stored, logged or sent.
//  - Every 30 minutes, and at once when LinkedIn signs in or out, Radar's server gets { linkedin: in | out | unknown,
//    since, version }. When these stop arriving, the server knows that Chrome or the extension is off.
//  - The email is sent by the server (function radar-watch), to our team only. Nothing here emails or signs in.
// Runs only after the collection disclosure was accepted, and only when this browser is linked to a Radar account.
const SESSION_KEY    = 'radar_li_session';       // { state: 'in' | 'out', since }
const SESSION_WAIT   = 'radar_wait_sign_in';     // a run was refused because LinkedIn is signed out
const BEAT_ALARM     = 'radarBeat';
const BEAT_MINUTES   = 30;
const SESSION_SETTLE_MS = 15000;                 // a cookie being renewed disappears for a moment
let SESSION_TIMER = null;

async function linkedInSignedIn() {
  try { const c = await chrome.cookies.get({ url: 'https://www.linkedin.com/', name: 'li_at' }); return !!(c && c.value); }
  catch (e) { return null; }                     // cannot tell: never treated as signed out
}
async function sessionWatchAllowed() {
  try { if (!await self.RadarConsent.accepted()) return false; } catch (e) { return false; }
  await OWNER_READY;
  return !!(CURRENT_OWNER && CURRENT_TOKEN);
}
async function checkLinkedInSession() {
  if (!await sessionWatchAllowed()) return null;
  const signedIn = await linkedInSignedIn();
  let st = null;
  try { st = (await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY] || null; } catch (e) {}
  if (signedIn !== null) {
    const state = signedIn ? 'in' : 'out', before = st && st.state;
    if (before !== state) {
      st = { state: state, since: new Date().toISOString() };
      try { await chrome.storage.local.set({ [SESSION_KEY]: st }); } catch (e) {}
      if (state === 'out') {
        await log('error', 'linkedin:signed-out', { note: 'Radar waits until LinkedIn is signed in again in this browser.' });
        notify('LinkedIn is signed out', 'Radar is waiting. Sign in to LinkedIn in this Chrome and Radar starts again by itself.', 'error');
      } else if (before === 'out') await log('info', 'linkedin:signed-in', {});
    }
    // Signed in again while a run was waiting: start it after a short, irregular pause.
    if (signedIn) {
      try {
        if ((await chrome.storage.local.get(SESSION_WAIT))[SESSION_WAIT]) {
          await chrome.storage.local.remove(SESSION_WAIT);
          await scheduleResumeAt(new Date(Date.now() + randInt(10, 30) * 60000), 'signed_in');
        }
      } catch (e) {}
    }
  }
  try {
    await fetch(WATCH_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ event: 'extState', owner: CURRENT_OWNER, linkedin: signedIn === null ? 'unknown' : (signedIn ? 'in' : 'out'), since: st && st.since, version: EXT_VERSION }) });
  } catch (e) {}
  return signedIn;
}
// Called at the start of a run. true = LinkedIn is signed out, do not start (the day is not used up).
async function waitForSignIn() {
  if (await linkedInSignedIn() !== false) return false;
  try { await chrome.storage.local.set({ [SESSION_WAIT]: true }); } catch (e) {}
  await checkLinkedInSession();
  await log('warn', 'run:waiting-for-sign-in', {});
  return true;
}
function ensureBeat() {
  try { chrome.alarms.get(BEAT_ALARM, a => { if (!a) chrome.alarms.create(BEAT_ALARM, { delayInMinutes: 1, periodInMinutes: BEAT_MINUTES }); }); } catch (e) {}
}
// A reload or update of the extension drops its alarms: put back the one that restarts a waiting run.
async function rearmResume() {
  try {
    const p = (await chrome.storage.local.get(GATE_RESUME_KEY))[GATE_RESUME_KEY];
    if (p && p.at) chrome.alarms.create('gateResume', { delayInMinutes: Math.max(1, (new Date(p.at).getTime() - Date.now()) / 60000) });
  } catch (e) {}
}
try {
  chrome.cookies.onChanged.addListener(info => {
    const c = info && info.cookie;
    if (!c || c.name !== 'li_at' || !/(^|\.)linkedin\.com$/i.test(c.domain || '')) return;
    if (info.removed && (info.cause === 'overwrite' || info.cause === 'expired_overwrite')) return;   // renewed, not signed out
    if (SESSION_TIMER) clearTimeout(SESSION_TIMER);
    SESSION_TIMER = setTimeout(() => { SESSION_TIMER = null; checkLinkedInSession(); }, SESSION_SETTLE_MS);
  });
} catch (e) {}
// Alarm, startup and install events are handled by the listeners in sync-core.js.
ensureBeat();

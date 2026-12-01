// Radar ext 1.19.1 - service worker entry (manifest background.service_worker).
// Collection consent gate (PR #42, T0.5) wrapped AROUND sync-core.js, which is loaded unchanged:
//  - every fetch from the worker fails closed until the user accepted the disclosure in the popup;
//  - the startup / alarm triggers do nothing before consent (no tabs opened, no LinkedIn actions);
//  - app/popup messages that can reach LinkedIn or a server are refused before consent; local-only ones
//    (owner relay, logs, schedule) still work so the app can detect the extension;
//  - only the extension's own popup can grant consent (the radar.gershon.ai page relay cannot);
//  - install, or an update without a stored acceptance, opens the disclosure.
// If the gate cannot be installed, sync-core.js is NOT loaded (collection stays off).
importScripts('consent.js');
(function (root) {
  const PRE_CONSENT_ACTIONS = ['setOwner', 'getLog', 'getNotifLog', 'clearLog', 'getSchedule', 'setSchedule', 'setBridgeInvites', 'setBotdogConfig'];
  const accepted = () => root.RadarConsent.accepted();
  const popupUrl = () => chrome.runtime.getURL('popup.html');

  function wrapEvent(ev, wrap) {
    const orig = ev.addListener.bind(ev);
    const patched = function (fn) { return orig(wrap(fn)); };
    ev.addListener = patched;
    if (ev.addListener !== patched) throw new Error('consent gate: cannot wrap event listener');
  }

  function onMessageGate(fn) {
    return function (msg, sender, sendResponse) {
      msg = msg || {}; sender = sender || {};
      if (msg.action === 'acceptConsent') {
        if (sender.id !== chrome.runtime.id || sender.url !== popupUrl()) {
          sendResponse({ ok: false, error: 'Consent must be accepted in the Radar popup.' });
          return false;
        }
        root.RadarConsent.accept().then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false, error: 'Could not save consent.' }));
        return true;
      }
      if (msg.action === 'consentStatus') {
        accepted().then(a => sendResponse({ ok: true, accepted: a }));
        return true;
      }
      if (PRE_CONSENT_ACTIONS.indexOf(msg.action) >= 0) return fn(msg, sender, sendResponse);
      accepted().then(ok => {
        if (!ok) { sendResponse({ ok: false, consentRequired: true, error: 'Open the Radar extension and accept the collection disclosure first.' }); return; }
        fn(msg, sender, sendResponse);
      }).catch(() => sendResponse({ ok: false, error: 'Could not read consent.' }));
      return true;
    };
  }

  try {
    const origFetch = root.fetch.bind(root);
    root.fetch = async function (input, init) {
      if (!await accepted()) throw new Error('collection-consent-required');
      return origFetch(input, init);
    };
    wrapEvent(chrome.runtime.onMessage, onMessageGate);
    wrapEvent(chrome.runtime.onStartup, fn => async (...a) => { if (await accepted()) return fn(...a); });
    wrapEvent(chrome.alarms.onAlarm, fn => async (...a) => { if (await accepted()) return fn(...a); });
    wrapEvent(chrome.runtime.onInstalled, fn => async (...a) => {
      try { await fn(...a); } finally {
        if (!await accepted()) { try { await chrome.tabs.create({ url: popupUrl() }); } catch (e) {} }
      }
    });
  } catch (e) {
    console.error('[Radar] consent gate failed - collection stays off', e);
    root.RADAR_CONSENT_GATE_FAILED = true;
  }
  if (!root.RADAR_CONSENT_GATE_FAILED) importScripts('sync-core.js');
})(globalThis);

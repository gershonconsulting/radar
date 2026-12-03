// Test accounts must never appear in internal reports (Radar 1.29.2, 2026-12-02).
// On 2026-12-01 the first monthly estate report counted the test account "zzTestPrio1".
// A test account = display name starting with "zz" or "Test" (as a word), or an email whose local part does.
export function isTestAccount(...parts) {
  return parts.some((p) => {
    const v = String(p ?? '').trim();
    if (!v) return false;
    const local = v.includes('@') ? v.split('@')[0] : v;
    return /^(zz|test([\s_.\-0-9]|$))/i.test(v) || /^(zz|test([_.\-0-9]|$))/i.test(local);
  });
}

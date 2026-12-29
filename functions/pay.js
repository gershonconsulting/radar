// functions/pay.js (2026-12-29, app v1.35.0) - radar.gershon.ai/pay?k=<personal code>: the link given to whoever pays.
// Shows what is being paid for; the button opens Stripe's own payment page. No sign-in: the payer may have no account.
import { billing } from './_lib/billing.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | Gershon.AI</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
main{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:36px;max-width:420px;margin:20px;box-sizing:border-box}
.by{color:#FE1B04;font-weight:800}h1{font-size:1.35rem;margin:10px 0}p{color:#475569;margin:0 0 14px}
button{background:#FE1B04;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-family:inherit;font-weight:700;font-size:1rem;cursor:pointer;width:100%}button:hover{background:#d11200}
.test{background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:10px;padding:10px 14px;font-size:.88rem}</style></head>
<body><main><div class="by">Gershon.AI</div><h1>${title}</h1>${body}</main></body></html>`, {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex' } });
const said = {
  done: () => page('Payment received', '<p>Thank you. Stripe handles the payment and the receipt. You can close this page.</p>'),
  paid: () => page('Already paid', '<p>This subscription is running. There is nothing to pay here.</p>'),
  closed: () => page('This link is no longer active', '<p>Ask your contact at Gershon Consulting for a new one.</p>', 404),
  later: () => page('Please try again', '<p>The payment page could not be opened. Nothing was charged. Try again in a minute.</p>', 503)
};

export async function onRequest({ request, env }) {
  const k = new URL(request.url).searchParams.get('k') || '';
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response('method not allowed', { status: 405 });
  if (k === 'done') return said.done();
  if (!/^[a-f0-9]{64}$/.test(k)) return said.closed();
  try {
    if (request.method === 'POST') {
      const { data } = await billing(env, { action: 'pay', token: k });
      if (data.url && new URL(data.url).protocol === 'https:') return new Response(null, { status: 303, headers: { Location: data.url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
      return (said[data.message] || said.later)();
    }
    const { data } = await billing(env, { action: 'offer', token: k });
    if (!data.product) return (said[data.message] || said.later)();
    return page(`${esc(data.product)}, $${esc(data.amount)} a month`,
      `<p>One user${data.name ? ': <strong>' + esc(data.name) + '</strong>' : ''}.</p><p>$${esc(data.amount)} (US dollars) is charged today and then every month until it is cancelled.</p>`
      + (data.test ? '<p class="test">This is a test. No real card is charged.</p>' : '')
      + '<form method="post"><button type="submit">Continue to payment</button></form><p style="margin:12px 0 0;font-size:.85rem">You pay on Stripe\'s secure page.</p>');
  } catch (e) { return said.later(); }
}

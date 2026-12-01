import test from 'node:test';
import assert from 'node:assert/strict';

const secret = 'fixture_only_0123456789_0123456789_';
const env = {
  SUPABASE_URL:'https://db.fixture', SUPABASE_SERVICE_ROLE_KEY:'fixture-db',
  RADAR_REVIEW_DELIVERY_ENABLED:'1', RADAR_REVIEW_DELIVERY_SECRET:secret, RESEND_API_KEY:'fixture-mail'
};
globalThis.Deno = {env:{get:k=>env[k]},serve:()=>{}};
const {handler}=await import('../supabase/functions/review-delivery/index.ts');
const monday = new Date('2026-11-30T12:00Z');
const invoke = (input, now=monday, key=secret) => handler(new Request('https://only.fixture/delivery', {
  method:'POST',headers:{'x-radar-delivery-secret':key},body:JSON.stringify(input)
}),now);

function fixture(overrides={}) {
  const ledger = new Map();
  const mail = [];
  let n = 0;
  const users = ['ann','ben'].map(owner_key=>({owner_key,display_name:owner_key,status:'active',email:owner_key+'@external.fixture'}));
  const ok = data => new Response(JSON.stringify(data));
  globalThis.fetch = async (url,opt) => {
    const u = new URL(url), payload = opt.body ? JSON.parse(opt.body) : undefined;
    if (u.hostname === 'api.resend.com') {
      mail.push({payload,key:opt.headers['Idempotency-Key']});
      if (overrides.badProviderId) return ok({accepted:true});
      return ok({id:'fixture-provider-id-' + (++n)});
    }
    assert.equal(u.hostname, 'db.fixture', 'non-fixture application fetch');
    if (u.pathname.endsWith('/users')) return ok(users);
    if (u.pathname.endsWith('/targets') || u.pathname.endsWith('/bridges')) return ok([]);
    if (u.pathname.endsWith('/rpc/radar_daily_stats')) return ok({runs:0,saved:0});
    const rowKey = [payload.p_mode,payload.p_through,payload.p_owner_slot].join('|');
    if (u.pathname.endsWith('/rpc/radar_claim_review_delivery')) {
      if (ledger.has(rowKey)) return ok(false);
      ledger.set(rowKey,payload.p_claim);
      if (overrides.unknownClaim) return new Response('{}',{status:502});
      return ok(true);
    }
    if (u.pathname.endsWith('/rpc/radar_finish_review_delivery')) {
      assert.equal(ledger.get(rowKey), payload.p_claim);
      if (overrides.unknownFinish) return new Response('{}',{status:502});
      ledger.set(rowKey,payload);
      return ok(true);
    }
    assert.fail('unexpected fixture call '+url);
  };
  return {ledger,mail};
}

test('activation, header and request fields guard fixed-recipient delivery', async () => {
  const {mail,ledger}=fixture();
  delete env.RADAR_REVIEW_DELIVERY_ENABLED;
  assert.equal((await invoke({mode:'weekly'})).status,503);
  env.RADAR_REVIEW_DELIVERY_ENABLED='1';
  assert.equal((await invoke({mode:'weekly'},monday,'wrong')).status,401);
  for (const extra of [{to:'out@external.fixture'},{owner:'ann'},{date:'2026-12-06'},{force:true}]) {
    assert.equal((await invoke({mode:'weekly',...extra})).status,400);
  }
  assert.equal(mail.length,0);
  assert.equal(ledger.size,0);
});

test('concurrent repeated daily calls send one internal report per account with no recipient fallback', async () => {
  const {mail,ledger}=fixture();
  const many=await Promise.all(Array.from({length:4},()=>invoke({mode:'daily'})));
  const parsed=await Promise.all(many.map(x=>x.json()));
  assert.equal(parsed.reduce((sum,r)=>sum+r.sent,0),2);
  assert.equal(parsed.reduce((sum,r)=>sum+r.skipped,0),6);
  assert.deepEqual(mail.map(x=>x.payload.to),[['olivier@gershonconsulting.com'],['olivier@gershonconsulting.com']]);
  assert.deepEqual(mail.map(x=>x.key).sort(),['radar-review/daily/2026-11-29/account:ann','radar-review/daily/2026-11-29/account:ben']);
  assert.ok(mail.every(x=>!x.payload.cc&&!x.payload.bcc&&/GC Radar/.test(x.payload.from)));
  assert.ok([...ledger.values()].every(x=>x.p_status==='sent' && x.p_provider_id));
});

test('weekly report selects previous complete ET week until Sunday actually ends, then one master', async () => {
  const {mail}=fixture();
  const before = await (await invoke({mode:'weekly'}, new Date('2026-11-30T04:59:59Z'))).json();
  assert.equal(before.periodEnd,'2026-11-22');
  const results = await Promise.all([invoke({mode:'weekly'},new Date('2026-11-30T05:00Z')),invoke({mode:'weekly'},monday)]);
  const parsed=await Promise.all(results.map(r=>r.json()));
  assert.ok(parsed.every(r=>r.periodEnd==='2026-11-29'));
  assert.equal(parsed.reduce((sum,r)=>sum+r.sent,0),1);
  assert.equal(parsed.reduce((sum,r)=>sum+r.skipped,0),1);
  assert.deepEqual(mail.map(x=>x.key),['radar-review/weekly/2026-11-22/master','radar-review/weekly/2026-11-29/master']);
});

test('lost claim, unknown provider ID and lost final write never re-send', async () => {
  const claim=fixture({unknownClaim:true});
  assert.equal((await invoke({mode:'weekly'})).status,502);
  assert.equal((await (await invoke({mode:'weekly'})).json()).skipped,1);
  assert.equal(claim.mail.length,0);
  const accepted=fixture({badProviderId:true});
  assert.equal((await (await invoke({mode:'weekly'})).json()).held,1);
  assert.equal((await (await invoke({mode:'weekly'})).json()).skipped,1);
  assert.equal(accepted.mail.length,1);
  assert.equal([...accepted.ledger.values()][0].p_status,'held');
  const finish=fixture({unknownFinish:true});
  assert.equal((await (await invoke({mode:'weekly'})).json()).held,1);
  assert.equal((await (await invoke({mode:'weekly'})).json()).skipped,1);
  assert.equal(finish.mail.length,1);
});

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validatePersonaIcps } from '../functions/_lib/persona-icps.js'
import { onRequest } from '../functions/api/persona-icps.js'

const url = q => 'https://www.linkedin.com/sales/search/people?query='+encodeURIComponent(q)+'&trackingId=not-kept'
const p = (name, suffix) => ({name,url:url('(filters:List((type:INDUSTRY,values:List((id:'+suffix+',selectionType:INCLUDED)))))')})
test('stores multiple distinct named searches stripped of ancillary query parameters', () => {
  const profiles = validatePersonaIcps([p('  Founder ', '10'),p('Operator','11')])
  assert.deepEqual(profiles.map(x=>x.name),['Founder','Operator'])
  assert.ok(profiles.every(x=>!x.url.includes('trackingId')))
  assert.deepEqual(validatePersonaIcps([]),[])
})
test('rejects spoofed hosts, bridge filters, repeated names and same query', () => {
  assert.throws(()=>validatePersonaIcps([{name:'A',url:p('A','10').url.replace('www.linkedin.com','linkedin.com.invalid')}]),/LinkedIn/)
  assert.throws(()=>validatePersonaIcps([{name:'A',url:url('(filters:List((type:CONNECTION_OF)))')}]),/Connection of/)
  assert.throws(()=>validatePersonaIcps([p('A','10'),p('a','11')]),/unique/)
  assert.throws(()=>validatePersonaIcps([p('A','10'),p('B','10')]),/already/)
})
test('rejects cross-origin writes and unauthenticated reads before storage access', async () => {
  const url='https://radar.example/api/persona-icps', env={SUPABASE_SERVICE_KEY:'fixture',SESSION_SECRET:'fixture'}
  assert.equal((await onRequest({request:new Request(url,{method:'POST',headers:{Origin:'https://other.example'}}),env})).status,403)
  assert.equal((await onRequest({request:new Request(url),env})).status,401)
})

test('writes only the signed active account, ignoring owner fields in input', async (t) => {
  const { sign } = await import('../functions/_lib/session.js')
  const url = 'https://radar.example/api/persona-icps'
  const env = { SUPABASE_SERVICE_KEY:'fixture',SESSION_SECRET:'fixture' }
  const token = await sign({sub:'fixture-sub',owner_key:'fixture-own',iat:Date.now()},env.SESSION_SECRET)
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,opt) => {
    calls.push([url,opt])
    if (new URL(url).pathname.endsWith('/users')) return Response.json([{owner_key:'fixture-own',status:'active'}])
    return new Response(null,{status:204})
  })
  const response = await onRequest({request:new Request(url,{
    method:'POST',headers:{Origin:'https://radar.example',Cookie:'radar_session='+token},
    body:JSON.stringify({owner_key:'untrusted-other',profiles:[p('Founder','10'),p('Operator','11')]}),
  }),env})
  assert.equal(response.status,200)
  assert.equal(JSON.parse(calls[1][1].body)[0].owner_key,'fixture-own')
  assert.equal((await response.json()).profiles.length,2)
  const old = await sign({sub:'fixture-sub',owner_key:'fixture-own',iat:1},env.SESSION_SECRET)
  const expired = await onRequest({request:new Request(url,{headers:{Cookie:'radar_session='+old}}),env})
  assert.equal(expired.status,401)
  assert.equal(calls.length,2)
})

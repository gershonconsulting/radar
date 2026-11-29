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

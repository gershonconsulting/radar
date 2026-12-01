import { verify } from '../_lib/session.js'
import { TEAM_KEY, parseTeam, findMember, canEditSettings } from '../_lib/team.js'
import { validatePersonaIcps } from '../_lib/persona-icps.js'

const ORIGIN = 'https://pkzeeqehwmtnqxdpdesl.supabase.co'
const KEY = 'persona_icp_templates'
const SESSION_MAX_AGE = 30 * 86400000
const enc = encodeURIComponent
const json = (o,s=200) => new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}})
async function read(env, path, opt = {}) {
  const h = env.SUPABASE_SERVICE_KEY
  const response = await fetch(ORIGIN + '/rest/v1/' + path, {...opt, headers:{
    apikey:h, Authorization:'Bearer '+h, 'Content-Type':'application/json', ...opt.headers,
  }, signal:AbortSignal.timeout(10000)})
  if (!response.ok) throw new Error('Settings store unavailable')
  return response.status === 204 ? null : response.json()
}

export async function onRequest({request,env}) {
  const fail = (message,status) => json({success:false,error:message},status)
  const write = request.method === 'POST'
  if (!write && request.method !== 'GET') return fail('Method not allowed',405)
  if (write && request.headers.get('Origin') !== new URL(request.url).origin) return fail('Origin not allowed',403)
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return fail('Not configured',503)
  try {
    const jwt = /(?:^|;\s*)radar_session=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1]
    const session = jwt ? await verify(jwt,env.SESSION_SECRET) : null
    const age = Date.now() - session?.iat
    if (!session?.sub || !Number.isFinite(age) || age < -60000 || age > SESSION_MAX_AGE) return fail('Sign in to Radar',401)
    const filter = session.owner_key ? 'owner_key=eq.'+enc(session.owner_key) : 'linkedin_sub=eq.'+enc(session.sub)
    const [user] = await read(env, 'users?'+filter+'&select=owner_key,status&limit=1')
    if (!user?.owner_key || user.status !== 'active') return fail('Account unavailable',403)
    const owner = user.owner_key
    const getConfig = k => read(env,'config?owner_key=eq.'+enc(owner)+'&key=eq.'+enc(k)+'&select=value&limit=1')
    let canEdit = true
    if (session.role) {
      const [team] = await getConfig(TEAM_KEY)
      const member = findMember(parseTeam(team?.value),session)
      if (!member) return fail('Account unavailable',403)
      canEdit = canEditSettings(member.role)
    }
    if (write && !canEdit) return fail('Your access level cannot change Settings',403)
    if (!write) {
      const [row] = await getConfig(KEY)
      return json({success:true, canEdit, profiles:row?.value ? validatePersonaIcps(JSON.parse(row.value)) : []})
    }
    const payload = await request.text()
    if (payload.length > 75000) return fail('Settings are too large',413)
    let profiles
    try { profiles = validatePersonaIcps(JSON.parse(payload)?.profiles) }
    catch (error) { return fail(error instanceof SyntaxError ? 'Invalid JSON' : error.message,400) }
    await read(env,'config?on_conflict=owner_key,key',{method:'POST',
      headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify([{owner_key:owner,key:KEY,value:JSON.stringify(profiles),updated_at:new Date().toISOString()}])})
    return json({success:true,canEdit,profiles})
  } catch {
    return fail('Persona settings are temporarily unavailable',503)
  }
}

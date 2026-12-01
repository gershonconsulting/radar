const PEOPLE_PATH = /^\/sales\/search\/people\/?$/
export const MAX_PERSONAS = 8

export function validatePersonaIcps(input) {
  if (!Array.isArray(input) || input.length > MAX_PERSONAS) throw new Error('Use up to eight persona searches.')
  const names = new Set()
  const queries = new Set()
  return input.map(entry => {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : ''
    const raw = typeof entry?.url === 'string' ? entry.url.trim() : ''
    if (!name || name.length > 80 || !raw || raw.length > 8000) throw new Error('Each persona needs a name and Sales Navigator search URL.')
    let url
    try { url = new URL(raw) } catch { throw new Error('Enter a valid Sales Navigator people-search URL.') }
    const query = url.searchParams.get('query')
    if (url.protocol !== 'https:' || !['www.linkedin.com','linkedin.com'].includes(url.hostname) ||
        url.username || url.password || url.port || !PEOPLE_PATH.test(url.pathname) ||
        !query || !/filters:List\(/.test(query)) throw new Error('Enter a LinkedIn Sales Navigator people-search URL with filters.')
    if (/\bCONNECTION_OF\b/i.test(query)) throw new Error('Remove “Connection of” from the search before adding it.')
    const key = name.toLowerCase()
    if (names.has(key)) throw new Error('Persona names must be unique.')
    if (queries.has(query)) throw new Error('This Sales Navigator search is already assigned to another persona.')
    names.add(key)
    queries.add(query)
    return { name, url: 'https://www.linkedin.com/sales/search/people?' + new URLSearchParams({query}) }
  })
}

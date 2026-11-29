(() => {
  const box = document.getElementById('personaIcpSettings')
  if (!box) return
  const field = box.querySelector('textarea')
  const save = box.querySelector('[data-save]')
  const status = box.querySelector('[role=status]')
  const run = async (opt) => {
    const r = await fetch('/api/persona-icps', {credentials:'same-origin',...opt})
    const j = await r.json()
    if (!r.ok || !j.success) throw new Error(j.error || 'Persona settings are unavailable.')
    return j
  }
  const show = (j) => {
    field.value = j.profiles.map(p => p.name + ' | ' + p.url).join('\n')
    field.readOnly = !j.canEdit
    save.disabled = !j.canEdit
    status.textContent = j.canEdit ? '' : 'Your access is read only.'
  }
  let loaded = false
  box.addEventListener('toggle', async () => {
    if (!box.open || loaded) return
    try { show(await run()); loaded = true }
    catch (e) { status.textContent = e.message }
  })
  save.addEventListener('click', async () => {
    save.disabled = true
    status.textContent = 'Saving…'
    try {
      const profiles = field.value.split(/\r?\n/).filter(l => l.trim()).map(l => {
        const sep=l.indexOf('|')
        if (sep < 0) throw new Error('Use one “Name | URL” per line.')
        return {name:l.slice(0,sep).trim(),url:l.slice(sep+1).trim()}
      })
      show(await run({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profiles})}))
      status.textContent = 'Persona searches saved. Collection still uses the current search above.'
    } catch (e) { status.textContent = e.message; save.disabled = false }
  })
})()

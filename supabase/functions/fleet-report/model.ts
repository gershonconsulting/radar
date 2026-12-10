import { nyDay, nyMidnight, reportWindow, shiftDay } from '../review-report/model.ts';
export { nyDay, nyMidnight, reportWindow, shiftDay };
export const ACCOUNTS = [
  ['oGSazFvHRu','Dmitri'], ['mrb4bdd3pi','Markus'], ['vlsBroneZp','Brone'], ['vlsMikhVgu','Mikhaela'],
  ['EWbwACtRbE','Charles'], ['rQMCgf1vcv','Amos'], ['HhrpkVfuao','Anne'], ['Z6uKqzGOmA','Vincent']
] as const;
export type Row = Record<string, any>;
export type Evidence = { owner: string; name: string; exists: boolean; status: string; sources: number; sourcesNew: number;
  bridges: number; bridgesNew: number; activeBridges: number; newProspects: number; previous: number; qualified: number;
  ungraded: number; listed: number; backlog: number; lastRun: string | null; lastCapture: string | null; version: string;
  latest: string; runs: number; completed: number; pages: number | null; holds: string[]; listConfigured: boolean;
  gate: string | null; safetySignal: boolean; stats: Row };
export type Issue = { level: 'red' | 'orange'; why: string; action: string };
export function workingHoursSince(value: string | null, now: Date) {
  if (!value || !Number.isFinite(Date.parse(value))) return Infinity;
  let hours = 0;
  for (let t = Date.parse(value); t < now.getTime(); t += 3600000) {
    const day = new Date(nyDay(new Date(t)) + 'T12:00Z').getUTCDay();
    if (day !== 0 && day !== 6) hours += Math.min(3600000, now.getTime()-t)/3600000;
  }
  return hours;
}
export function diagnose(a: Evidence, now: Date): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], why: string, action: string) => issues.push({level,why,action});
  if (!a.exists) { add('red','Compte introuvable','Faire vérifier le compte par l’administrateur.'); return issues; }
  if (a.status !== 'active') add('red','Compte Radar non actif','Faire confirmer le statut par l’administrateur ; ne pas relancer.');
  if (a.gate == null) add('orange','État de sécurité indisponible','Faire vérifier la connexion au contrôle de sécurité ; ne pas supposer le compte autorisé.');
  else if (a.gate !== 'open') add('red','Contrôle de sécurité : '+a.gate,'Conserver la pause. Vérifier LinkedIn manuellement et faire valider la reprise.');
  if (a.safetySignal) add('red','Signal de sécurité récent dans les journaux (à confirmer)','Ouvrir LinkedIn sur le poste du compte, vérifier les alertes et contacter l’administrateur avant toute reprise.');
  if (!a.sources || !a.bridges || !a.activeBridges) add('red','Configuration incomplète : sources ou bridges actifs manquants','Vérifier les sources et les bridges ; confirmer les connexions de premier niveau. Ne pas activer les bridges en masse.');
  if (!a.listConfigured) add('red','Liste de prospects Sales Navigator manquante','Enregistrer l’URL de la liste de prospects dans Radar, puis vérifier son accès sur le poste du compte.');
  if (workingHoursSince(a.lastRun,now) >= 48) add('red','Aucune activité du collecteur depuis 48 heures ouvrées, ou activité jamais observée','Ouvrir Chrome sur le poste du compte, vérifier la connexion LinkedIn, Sales Navigator et l’extension. Respecter toute pause.');
  if (!a.version) add('orange','Version de l’extension non confirmée','Ouvrir l’extension et vérifier sa version sur le poste du compte.');
  else if (a.latest && a.version !== a.latest) add('orange','Version observée '+a.version+' ; version publiée '+a.latest,'Vérifier et mettre à jour l’extension sur chaque poste concerné.');
  if (a.holds.length) add('orange','Collecte retenue : '+a.holds.join(', '),'Respecter le délai et vérifier la cause ; ne pas utiliser une relance forcée pour contourner la limite.');
  if (a.runs && a.pages === 0) add('orange','Collecteur lancé, aucune page lue sur la période','Vérifier la recherche Sales Navigator, les connexions des bridges et les filtres ICP.');
  if (a.runs > a.completed) add('orange',(a.runs-a.completed)+' lancement(s) sans fin observée','Vérifier le dernier journal et la disponibilité du poste avant de relancer.');
  if (!a.newProspects) add('orange','Aucun nouveau prospect sur la période','Vérifier le ciblage et les bridges productifs ; zéro résultat ne prouve pas qu’un bridge est inutile.');
  else if (!a.qualified) add('orange','Aucun nouveau prospect noté A/B sur la période','Faire vérifier le ciblage et les règles de qualification avant d’augmenter les volumes.');
  if (a.ungraded) add('orange',a.ungraded+' nouveau(x) prospect(s) sans note A–F','Faire vérifier les règles de qualification avant d’exploiter ces prospects.');
  if (a.backlog) add('orange',a.backlog+' prospect(s) sélectionné(s) non observé(s) dans la liste Sales Navigator','Vérifier la liste et le journal d’enregistrement ; ne pas confondre collecte et livraison.');
  return issues;
}
export const esc = (x: unknown) => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function render(mode: 'daily' | 'weekly', accounts: Evidence[], now: Date, period: {fromDay: string; throughDay: string}, unavailable: string[] = []) {
  const assessed = accounts.map(a=>({...a,issues:diagnose(a,now)}));
  const selected = mode === 'daily' ? assessed.filter(a=>a.issues.length) : assessed;
  const red = assessed.filter(a=>a.issues.some(i=>i.level==='red')).length;
  const orange = assessed.filter(a=>a.issues.length && !a.issues.some(i=>i.level==='red')).length;
  const green = accounts.length-red-orange;
  const total = (key: keyof Evidence) => accounts.reduce((s,a)=>s+Number(a[key]||0),0);
  const title = mode==='daily' ? 'Radar — actions du jour pour Juliana' : 'Radar — bilan hebdomadaire';
  const subject = 'Radar by Gershon.AI - All clients - '+(mode==='daily'?'Daily warnings '+nyDay(now):'Weekly report '+period.throughDay)+' - '+red+' red · '+orange+' orange · '+total('newProspects')+' new prospects';
  const status = (a: typeof assessed[number]) => a.issues.some(i=>i.level==='red') ? ['ROUGE','#b42318'] : a.issues.length ? ['ORANGE','#9a5700'] : ['VERT','#137547'];
  const cell = (s: unknown) => '<td style="padding:10px 8px;border-bottom:1px solid #ddd;vertical-align:top">'+esc(s)+'</td>';
  const header = ['Compte / état','Sources (ajouts)','Bridges actifs / total (ajouts)','Nouveaux / A–B / sans note','Livrés / en attente'].map(s=>'<th align="left" style="padding:8px">'+esc(s)+'</th>').join('');
  const table = mode==='weekly' ? '<div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr>'+header+'</tr></thead><tbody>'+assessed.map(a=>{
    const [label,color]=status(a); return '<tr><td style="padding:10px 8px;border-bottom:1px solid #ddd"><b>'+esc(a.name)+'</b><br><span style="color:'+color+';font-weight:bold">'+label+'</span></td>'+cell(a.sources+' (+'+a.sourcesNew+')')+cell(a.activeBridges+' / '+a.bridges+' (+'+a.bridgesNew+')')+cell(a.newProspects+' / '+a.qualified+' / '+a.ungraded)+cell(a.listed+' / '+a.backlog)+'</tr>';
  }).join('')+'</tbody></table></div>' : '';
  const details = selected.map(a=>{
    const [label,color]=status(a);
    return '<section style="margin:20px 0;padding:14px;border-left:5px solid '+color+';background:#fafafa"><h2 style="margin:0 0 8px;font-size:18px">'+esc(a.name)+' — <span style="color:'+color+'">'+label+'</span></h2>'+a.issues.map(i=>'<p style="margin:10px 0"><b>'+esc(i.why)+'</b><br>→ '+esc(i.action)+'</p>').join('')+(!a.issues.length?'<p>Aucun blocage détecté dans les données disponibles.</p>':'')+'<p style="font-size:12px;color:#555">Dernier lancement : '+esc(a.lastRun||'jamais observé')+' · dernière collecte : '+esc(a.lastCapture||'jamais observée')+'<br>Extension observée : '+esc(a.version||'inconnue')+' · sécurité : '+esc(a.gate||'inconnue')+'</p></section>';
  }).join('');
  const failures = unavailable.length ? '<p style="padding:12px;background:#fff0ec;color:#b42318"><b>Vérification incomplète :</b> '+unavailable.map(esc).join(' ; ')+'. Aucun état vert ne doit être déduit de données absentes.</p>' : '';
  const intro = mode==='daily' ? 'Bonjour Juliana,<br>Voici les comptes à traiter aujourd’hui. Pour chaque compte : le problème, puis l’action à effectuer. Les pauses de sécurité doivent rester en place jusqu’à validation.' : 'Décisions et résultats des huit comptes confiés à Juliana. Les comptes exclus précédemment, Alexandre et Stéphane ne sont pas inclus.';
  const html = '<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#fff;color:#202c29;font-family:Arial,sans-serif;line-height:1.5"><main style="max-width:850px;margin:auto;padding:20px"><h1 style="font-size:24px">'+title+'</h1><p>'+intro+'</p><p><b>'+green+' VERT · '+orange+' ORANGE · '+red+' ROUGE</b><br>Prospects : '+total('newProspects')+' nouveaux contre '+total('previous')+' sur la période précédente ; '+total('qualified')+' notés A/B, '+total('ungraded')+' sans note.</p><p>Période : '+esc(period.fromDay)+' au '+esc(period.throughDay)+' inclus (New York). Sécurité et configuration vérifiées au '+esc(now.toISOString())+'.</p>'+failures+table+details+'<p><a href="https://radar.gershon.ai">Ouvrir Radar</a></p><p style="font-size:12px;color:#555">Nouveaux = première apparition, pas mises à jour répétées. Sources et bridges = stock actuel ; ajouts = dates de création dans la période. A/B = note stockée actuelle, pas une validation humaine. Livrés = nouveaux prospects observés enregistrés dans la liste Sales Navigator ; en attente = tous les prospects sélectionnés sans enregistrement observé, toutes dates confondues. Activité du collecteur = journaux serveur, pas preuve que chaque poste est en ligne. Vert = aucun blocage détecté, pas une garantie de rendement. Les signaux de sécurité demandent une vérification humaine.</p></main></body></html>';
  const text = [title,period.fromDay+' au '+period.throughDay,green+' VERT / '+orange+' ORANGE / '+red+' ROUGE',...unavailable.map(s=>'VÉRIFICATION INCOMPLÈTE : '+s),...selected.map(a=>a.name+' : '+status(a)[0]+'\n'+a.issues.map(i=>'- '+i.why+' → '+i.action).join('\n'))].join('\n\n');
  return {subject,html,text,red,orange,green,warningCount:selected.length,quiet:mode==='daily' && !selected.length && !unavailable.length};
}

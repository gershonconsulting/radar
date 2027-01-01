// Prospects collected per account in one week, in the weekly board's format. Pure.
// rows = { users, sources, now, before }: now / before = the targets collected in the week / the week before.
import { CLIENT_NAMES, TEST_ACCOUNTS } from './admin-campaigns.js';

export function weekRows({ users, sources, now, before }) {
  const own = (list, k) => list.filter(x => x.owner_key === k);
  return users.filter(u => u.owner_key && !TEST_ACCOUNTS.has(u.owner_key) && u.status !== 'suspended' && u.status !== 'pending')
    // No source of its own yet: the campaign has not started, which is not "0 prospects".
    .filter(u => own(sources, u.owner_key).some(s => String(s.category || '').toLowerCase() !== 'suggested'))
    .map(u => {
      const week = own(now, u.owner_key);
      return { name: CLIENT_NAMES[u.owner_key] || u.display_name || u.email || 'Unnamed account', prospects: week.length, prev: own(before, u.owner_key).length, icp: week.filter(t => t.grade === 'A' || t.grade === 'B').length };
    });
}

export function boardWeek(rows, over) {
  const sum = k => rows.reduce((n, r) => n + r[k], 0), none = rows.filter(r => !r.prospects).length, quiet = over ? 'red' : 'amber';
  return {
    metrics: [
      { label: 'Prospects collected', value: sum('prospects'), tone: sum('prospects') >= sum('prev') ? 'green' : 'amber', hint: `${sum('prev')} the week before` },
      { label: 'Graded A or B', value: sum('icp'), tone: 'grey' },
      { label: 'Accounts with none', value: none, tone: none ? quiet : 'green' }
    ],
    table: { columns: ['Client', 'Prospects', 'Week before', 'Graded A or B'], rows: [...rows].sort((a, b) => b.prospects - a.prospects || a.name.localeCompare(b.name)).map(r => [r.name, { v: r.prospects, tone: r.prospects ? 'green' : quiet }, r.prev, r.icp]) },
    sourceNote: 'prospects by collection date'
  };
}

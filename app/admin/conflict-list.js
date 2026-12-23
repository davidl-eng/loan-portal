import { money, fdate } from '@/lib/fmt';
import { SHORT, stepDates, shortBank, byName } from '@/lib/instrtext.mjs';

const md = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const at = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// One instruction in a few words: "$125 · Dec 23 – Dec 28 · ••0411"
export const stepShort = (x, label = {}) => [x.kind === 'amount' ? money(Number(x.amount)) : SHORT[x.kind], stepDates(x), shortBank(label[x.bank_account_id] || '')].filter(Boolean).join(' · ');

// Conflicting instructions as short bullets: the dates, what each instruction says, which one is used.
export default function ConflictList({ k, label }) {
  return (<ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
    {k.map((x) => <li key={x.key} className="small" style={{ marginTop: 4 }}>
      <b>{md(x.from)}{x.to !== x.from ? ` – ${md(x.to)}` : ''}</b> · {x.dim === 'pay' ? 'amount' : 'account'} set {x.steps.length} ways:
      <ul style={{ margin: '2px 0 0 16px', padding: 0 }}>{x.steps.map((y) => <li key={y.id}>{stepShort(y, label)} <span className="sub">({at(y.created_at)}{y.requested_email ? `, ${byName(y.requested_email)}` : ''})</span>{y.id === x.wins.id && <b> ← used now</b>}</li>)}</ul>
    </li>)}
  </ul>);
}
export { fdate };

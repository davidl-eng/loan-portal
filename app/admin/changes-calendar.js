import Link from 'next/link';
import { compute } from '@/lib/engine.mjs';
import { bankOn } from '@/lib/ach.mjs';

// One calendar for every deal with active instructions: on each day, which deals are stopped, changed, debited extra,
// switched to another account or resumed. For underwriting and accounting to see all modifications at a glance.
const iso = (d) => d.toISOString().slice(0, 10);
const short = (n) => '$' + Math.round(n).toLocaleString('en-US');
const cents = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// whole dollars unless that would make two different amounts look the same
const pair = (a, b) => (Math.round(a) === Math.round(b) ? [cents(a), cents(b)] : [short(a), short(b)]);
const C = { stop: '#fde2e1', change: '#fff4d6', extra: '#dbeafe', resume: '#e3f4e8', account: '#ede9fe' };
const MAX = 5;

export default function ChangesCalendar({ list, banks, today, months = 2 }) {
  const sub = list.filter(({ a }) => (a.changes || []).length);
  const byDay = {};
  const add = (D, e) => (byDay[D] ||= []).push(e);
  for (const { a } of sub) {
    const sum = (c) => { const m = {}; for (const i of c.inst) m[i.date] = (m[i.date] || 0) + i.due; return m; };
    const d1 = sum(compute(a, today)), d0 = sum(compute({ ...a, changes: [] }, today));
    const ch = a.changes, seen = new Set();
    for (const D of new Set([...Object.keys(d1), ...Object.keys(d0)])) {
      const was = d0[D] || 0, now = d1[D] || 0;
      if (was > 0.004 && now <= 0.004) { add(D, { a, type: 'stop', text: 'Stopped', sub: short(was) }); seen.add(D); }
      else if (Math.abs(now - was) > 0.015) { // a cent of rounding after a reschedule isn't a change
        const [n, w] = pair(now, was), b = bankOn(a, D, banks);
        add(D, { a, type: 'change', text: n + (b && b.byInstr ? ' from ' + b.label.replace(/^.*(••\d+).*$/, '$1') : ''), sub: w }); seen.add(D);
      }
    }
    for (const x of ch) {
      if (x.kind === 'extra') add(x.start, { a, type: 'extra', text: '+' + short(x.amount) + ' one-time' });
      if (x.kind === 'resume') add(x.start, { a, type: 'resume', text: 'Resumes regular' });
    }
    for (const D of Object.keys(d1)) {
      if (seen.has(D) || d1[D] <= 0.004) continue;
      const b = bankOn(a, D, banks);
      if (b && b.byInstr) add(D, { a, type: 'account', text: 'From ' + b.label.replace(/^.*(••\d+).*$/, '$1') });
    }
  }
  const first = new Date(today.slice(0, 7) + '-01T12:00:00Z');
  const grids = [];
  for (let k = 0; k < months; k++) {
    const m0 = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + k, 1, 12));
    const n = new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() + 1, 0, 12)).getUTCDate();
    const cells = Array(m0.getUTCDay()).fill(null);
    for (let d = 1; d <= n; d++) cells.push(iso(new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth(), d, 12))));
    grids.push({ title: m0.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), cells });
  }
  const dealsShown = new Set(Object.values(byDay).flat().map((e) => e.a.id)).size;
  return (<div>
    <div className="row small" style={{ gap: 12, flexWrap: 'wrap', margin: '4px 0 8px' }}>
      {[['stop', 'Stopped'], ['change', 'Amount changed (was crossed out)'], ['extra', 'One-time debit'], ['account', 'Debited from another account'], ['resume', 'Resumes regular payment']].map(([k, l]) =>
        <span key={k} className="row" style={{ gap: 4 }}><span style={{ width: 14, height: 14, background: C[k], border: '1px solid #d0d5dd', display: 'inline-block' }} />{l}</span>)}
      <span className="sub">{dealsShown} deal{dealsShown === 1 ? '' : 's'} with changes · click a deal to open it</span></div>
    {!sub.length ? <div className="empty">No deals have active instructions.</div> :
      grids.map((m) => <div key={m.title} style={{ marginBottom: 14 }}><b>{m.title}</b>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2, marginTop: 4, fontSize: 11 }}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="sub" style={{ textAlign: 'center' }}>{d}</div>)}
          {m.cells.map((D, i) => { if (!D) return <div key={i} />;
            const wd = new Date(D + 'T12:00:00Z').getUTCDay(), es = (byDay[D] || []).sort((x, y) => x.a.dealId.localeCompare(y.a.dealId));
            return <div key={D} style={{ minHeight: 70, padding: 3, border: '1px solid #e4e7ec', borderRadius: 4, background: wd === 0 || wd === 6 ? '#f4f5f7' : '#fff', opacity: D < today ? 0.6 : 1, outline: D === today ? '2px solid #1f4e79' : 'none' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><span className="sub">{Number(D.slice(8))}</span>{es.length > 0 && <span className="sub">{es.length}</span>}</div>
              {es.slice(0, MAX).map((e, j) => <Link key={j} href={`/admin/accounts/${e.a.id}#instructions`} title={e.a.name}
                style={{ display: 'block', background: C[e.type], borderRadius: 3, padding: '1px 3px', marginTop: 2, color: 'inherit', textDecoration: 'none', lineHeight: 1.25 }}>
                <b>{e.a.dealId}</b> {e.text}{e.sub && <span className="sub" style={{ textDecoration: 'line-through' }}> {e.sub}</span>}</Link>)}
              {es.length > MAX && <div className="sub" style={{ marginTop: 2 }}>+{es.length - MAX} more</div>}
            </div>; })}
        </div></div>)}
  </div>);
}

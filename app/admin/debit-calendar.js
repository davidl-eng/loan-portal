import { compute } from '@/lib/engine.mjs';
import { bankOn } from '@/lib/ach.mjs';
import { money } from '@/lib/fmt';

// Month calendar of one deal's debits with instructions applied: what each payment day collects, which days are stopped,
// changed or extra, which account is debited, and where each instruction starts and ends.
const iso = (d) => d.toISOString().slice(0, 10);
const short = (n) => '$' + Math.round(n).toLocaleString('en-US');
const C = { stop: '#fde2e1', change: '#fff4d6', extra: '#dbeafe', normal: '#ffffff', off: '#f4f5f7' };
export default function DebitCalendar({ a, banks, today, months = 2 }) {
  const ch = a.changes || [];
  const c1 = compute(a, today), c0 = compute({ ...a, changes: [] }, today);
  const sum = (c) => { const m = {}; for (const i of c.inst) m[i.date] = (m[i.date] || 0) + i.due; return m; };
  const d1 = sum(c1), d0 = sum(c0);
  const first = new Date(today.slice(0, 7) + '-01T12:00:00Z');
  const out = [];
  for (let k = 0; k < months; k++) {
    const m0 = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + k, 1, 12));
    const days = new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() + 1, 0, 12)).getUTCDate();
    const cells = Array(m0.getUTCDay()).fill(null);
    for (let d = 1; d <= days; d++) cells.push(iso(new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth(), d, 12))));
    out.push({ title: m0.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), cells });
  }
  const cell = (D) => {
    const wd = new Date(D + 'T12:00:00Z').getUTCDay(), was = d0[D] || 0;
    // a change to a higher amount is debited as entered (the schedule itself only lowers), so show that amount
    const up = ch.filter((x) => x.kind === 'amount' && D >= x.start && (!x.end || D <= x.end)).at(-1);
    const now = up && (d1[D] || 0) > 0.004 && up.amount > (d1[D] || 0) ? up.amount : d1[D] || 0;
    const extra = ch.filter((x) => x.kind === 'extra' && x.start === D).reduce((t, x) => t + x.amount, 0);
    const b = (now + extra) > 0.004 ? bankOn(a, D, banks) : null;
    const marks = [];
    // only what is actually used on a day is marked: when instructions overlap, the one entered last
    const cov = (x, d) => d >= x.start && (!x.end || d <= x.end);
    const winAmt = (d) => ch.filter((x) => x.kind === 'amount' && cov(x, d)).at(-1), winAcct = (d) => ch.filter((x) => x.bankId && x.kind !== 'extra' && cov(x, d)).at(-1);
    const used = (x, d) => (x.kind === 'amount' ? winAmt(d) === x : x.kind === 'account' ? winAcct(d) === x : true);
    const acct = (x) => (banks[a.id]?.list?.[x.bankId]?.label || '').match(/••\w+/)?.[0] || 'other account';
    const nPay = ch.filter((x) => ['skip', 'amount'].includes(x.kind) && cov(x, D)).length, nAcct = ch.filter((x) => x.bankId && x.kind !== 'extra' && cov(x, D)).length;
    if ((was > 0.004 || now > 0.004) && (nPay > 1 || nAcct > 1)) marks.push('⚠ conflicting instructions');
    for (const x of ch) {
      if (!used(x, D)) continue;
      if (x.kind === 'resume' && x.start === D) marks.push('▶ Resume regular');
      if (['skip', 'amount', 'account'].includes(x.kind) && x.start === D && x.end === D) { marks.push(`● ${x.kind === 'skip' ? 'Stopped' : x.kind === 'amount' ? short(x.amount) : 'From ' + acct(x)} this day only`); continue; }
      if (['skip', 'amount', 'account'].includes(x.kind) && x.start === D) marks.push(x.kind === 'skip' ? `▶ Stop${x.openStop && !x.resumed ? ' (until resumed)' : ''}` : x.kind === 'amount' ? `▶ ${short(x.amount)} a payment from here` : `▶ From ${acct(x)}`);
      if (['skip', 'amount', 'account'].includes(x.kind) && x.end === D && !(x.kind === 'skip' && x.openStop && !x.resumed)) marks.push(`■ ${x.kind === 'skip' ? 'Stop' : x.kind === 'amount' ? short(x.amount) : acct(x)} ends`);
    }
    const type = was > 0.004 && now <= 0.004 && !extra ? 'stop' : extra > 0 && now <= 0.004 ? 'extra' : Math.abs(now - was) > 0.004 ? 'change' : now > 0.004 ? 'normal' : 'off';
    return { wd, was, now, extra, b, marks, type, past: D < today };
  };
  return (<div>
    <div className="row small" style={{ gap: 12, flexWrap: 'wrap', margin: '4px 0 8px' }}>
      {[['normal', 'Regular payment'], ['change', 'Amount changed'], ['stop', 'Stopped'], ['extra', 'One-time debit']].map(([k, l]) => <span key={k} className="row" style={{ gap: 4 }}><span style={{ width: 14, height: 14, background: C[k], border: '1px solid #d0d5dd', display: 'inline-block' }} />{l}</span>)}
      <span>▶ starts · ■ ends · <i>••1234</i> = account debited when not the primary</span></div>
    <div className="grid g2" style={{ gap: 14 }}>{out.map((m) => <div key={m.title}><b>{m.title}</b>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginTop: 4, fontSize: 11 }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="sub" style={{ textAlign: 'center' }}>{d}</div>)}
        {m.cells.map((D, i) => { if (!D) return <div key={i} />; const x = cell(D);
          return <div key={D} style={{ minHeight: 62, padding: 3, border: '1px solid #e4e7ec', borderRadius: 4, background: x.wd === 0 || x.wd === 6 ? C.off : C[x.type], opacity: x.past ? 0.55 : 1, outline: D === today ? '2px solid #1f4e79' : 'none' }}>
            <div className="sub">{Number(D.slice(8))}</div>
            {x.type === 'stop' && <div><b>Stopped</b><div className="sub" style={{ textDecoration: 'line-through' }}>{short(x.was)}</div></div>}
            {x.now > 0.004 && <div><b>{short(x.now)}</b>{x.type === 'change' && <span className="sub" style={{ textDecoration: 'line-through' }}> {short(x.was)}</span>}</div>}
            {x.extra > 0 && <div style={{ color: '#1d4ed8' }}><b>+{short(x.extra)}</b></div>}
            {x.b && x.b.byInstr && <div><i>{x.b.label.replace(/^.*(••\d+).*$/, '$1')}</i></div>}
            {x.marks.map((t, j) => <div key={j} style={{ fontSize: 10, fontWeight: 600 }}>{t}</div>)}
          </div>; })}
      </div></div>)}</div>
  </div>);
}

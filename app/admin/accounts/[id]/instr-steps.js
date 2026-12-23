'use client';
import { useState } from 'react';
import { Money } from '@/app/inputs';
import { afterText, REASONS } from '@/lib/instrtext.mjs';
import { isBiz, nextBiz, d2n, n2d } from '@/lib/engine.mjs';

// The debit instruction form. Everything is picked from lists (what, starting when, for how long, how much, which
// account, why), so every instruction is one the schedule can follow exactly. Several steps save together.
const ACTIONS = [['skip', 'Stop debits'], ['amount', 'Change the payment to…'], ['resume', 'Resume the regular payment'], ['extra', 'Add a one-time debit'], ['account', 'Debit from another account']];
const HOW = { skip: [['one', 'Just that one payment'], ['count', 'For a number of payments'], ['date', 'Through a date'], ['open', 'Until further notice (until resumed)']],
  amount: [['one', 'Just that one payment'], ['count', 'For a number of payments'], ['date', 'Through a date'], ['open', 'Until further notice']],
  account: [['one', 'Just that one payment'], ['count', 'For a number of payments'], ['date', 'Through a date'], ['open', 'Until further notice']] };
// Debits only go out on business days (no weekends or bank holidays).
const biz = (d) => (d && !isBiz(d2n(d)) ? n2d(nextBiz(d2n(d))) : d);
const fd = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');

export default function InstrSteps({ action, accountId, banks, returned, bounce, today, back, ctx = {}, recipients = [] }) {
  const daily = ctx.per === 'a day', D = ctx.dates || [];
  // the payment dates a step covers, and the first date after them (where the next step should start)
  const datesOf = (st) => {
    if (st.kind === 'extra') return [st.start];
    if (st.kind === 'resume' || !HOW[st.kind] || st.how === 'open') return [];
    const from = D.filter((d) => d >= st.start);
    if (st.how === 'one') return from.slice(0, 1);
    if (st.how === 'count') return from.slice(0, Number(st.count) || 1);
    return st.end ? from.filter((d) => d <= st.end) : [];
  };
  const after = (st) => { const ds = datesOf(st), last = ds[ds.length - 1] || (st.how === 'date' && st.end) || null; if (!last) return null; return D.find((d) => d > last) || n2d(nextBiz(d2n(last))); };
  const first = biz(today);
  const [steps, setSteps] = useState([{ kind: bounce ? 'extra' : '', how: 'one', start: first, count: '2' }]);
  const [moved, setMoved] = useState({});
  const [reason, setReason] = useState(bounce ? 'Bounce – re-debit' : '');
  const set = (i, k, v) => setSteps((s) => s.map((x, j) => {
    if (j !== i) return x;
    const y = { ...x, [k]: v };
    // a resume starts after the step before it, unless a later date was picked
    if (k === 'kind' && v === 'resume' && i > 0) { const n = after(s[i - 1]); if (n && y.start < n) y.start = n; }
    return y;
  }));
  // a picked date on a weekend or holiday moves to the next business day (one-time debits; every date on a daily deal)
  const setStart = (i, v) => { const st = steps[i], snap = st.kind === 'extra' || daily ? biz(v) : v; setMoved((m) => ({ ...m, [i]: snap !== v ? v : null })); set(i, 'start', snap); };
  const addStep = () => setSteps((s) => { const n = after(s[s.length - 1]); return [...s, { kind: 'amount', how: 'open', start: n && n > first ? n : first, count: '2' }]; });
  const others = banks.filter((b) => !/\(primary\)$/.test(b.label)), primary = banks.find((b) => /\(primary\)$/.test(b.label));
  const next = (st) => {
    if (st.kind === 'extra') return 'Regular payments are not changed.';
    if (st.kind === 'resume') return afterText({ kind: 'resume' }, ctx) + '.';
    if (st.how === 'count') return st.kind === 'skip' ? `Payments resume after the ${st.count} stopped payments at the regular ${ctx.normal ? '$' + ctx.normal.toFixed(2) + ' ' + ctx.per : 'payment'}; the stopped ones are added to the end.`
      : `After ${st.count} payments, ${st.kind === 'account' ? 'debits go back to the primary account' : `debits go back to the regular ${ctx.normal ? '$' + ctx.normal.toFixed(2) + ' ' + ctx.per : 'payment'}`}.`;
    const end = st.how === 'one' ? st.start : st.how === 'date' ? st.end : null;
    return afterText({ kind: st.kind, start_date: st.start, end_date: end, amount: Number(st.amount) || 0, bank_account_id: st.kind === 'account' || st.bank ? 'x' : null }, ctx) + '.';
  };
  return (<form action={action} style={{ marginTop: 10, maxWidth: 900 }}>
    <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="steps" value={steps.length} />{back && <input type="hidden" name="back" value={back} />}
    {steps.map((st, i) => (<div key={i} className="card" style={{ padding: 10, marginBottom: 8, background: 'var(--soft, #f8fafc)' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>Step {i + 1}</b>
        {steps.length > 1 && <button type="button" className="btn s" onClick={() => setSteps((s) => s.filter((_, j) => j !== i))}>Remove step</button>}</div>
      <div className="grid g2" style={{ marginTop: 6 }}>
        <div><label>What</label><select name={`kind_${i}`} value={st.kind} onChange={(e) => set(i, 'kind', e.target.value)}>
          <option value="" disabled>Pick what to do…</option>{ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label>{st.kind === 'extra' ? 'On' : 'Starting'}</label><input type="date" name={`start_${i}`} required value={st.start} min={today} onChange={(e) => setStart(i, e.target.value)} />
          {moved[i] && <div className="sub small">{fd(moved[i])} isn't a business day, so this starts {fd(st.start)}.</div>}</div>
        {HOW[st.kind] && <div><label>For how long</label><select name={`how_${i}`} value={st.how} onChange={(e) => set(i, 'how', e.target.value)}>
          {HOW[st.kind].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>}
        {HOW[st.kind] && st.how === 'count' && <div><label>Number of payments</label><select name={`count_${i}`} value={st.count} onChange={(e) => set(i, 'count', e.target.value)}>
          {Array.from({ length: 30 }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></div>}
        {HOW[st.kind] && st.how === 'date' && <div><label>Through</label><input type="date" name={`end_${i}`} required min={st.start} value={st.end || ''} onChange={(e) => set(i, 'end', e.target.value)} /></div>}
        {(st.kind === 'amount' || st.kind === 'extra') && <div onChange={(e) => set(i, 'amount', String(e.target.value).replace(/[$,]/g, ''))}><label>Amount</label><Money name={`amount_${i}`} required /></div>}
        {st.kind === 'account' && <div><label>Debit from</label><select name={`bank_${i}`} required value={st.bank || ''} onChange={(e) => set(i, 'bank', e.target.value)}>
          <option value="">Pick the account…</option>{others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>}
        {(st.kind === 'amount' || st.kind === 'extra') && others.length > 0 && <div><label>From account</label><select name={`bank_${i}`} value={st.bank || ''} onChange={(e) => set(i, 'bank', e.target.value)}>
          <option value={primary?.id || ''}>Primary account</option>{others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>}
      </div>
      {st.kind === 'account' && !others.length && <div className="sub small" style={{ color: 'var(--bad, #b42318)' }}>This deal has one bank account. Accounting adds another under Bank accounts on the deal, then you can switch to it.</div>}
      {datesOf(st).length > 0 && <div className="small" style={{ marginTop: 8 }}><b>Debit {datesOf(st).length === 1 ? 'date' : 'dates'}:</b> {datesOf(st).map(fd).join(', ')}</div>}
      {i > 0 && after(steps[i - 1]) && st.start < after(steps[i - 1]) && st.kind !== 'account' && <div className="small" style={{ marginTop: 4, color: 'var(--warn, #b54708)' }}>Step {i} still covers {fd(datesOf(steps[i - 1]).slice(-1)[0] || steps[i - 1].end)}; this step overlaps it. <button type="button" className="btn s" onClick={() => set(i, 'start', after(steps[i - 1]))}>Start {fd(after(steps[i - 1]))} instead</button></div>}
      {st.kind && <div className="note small" style={{ marginTop: 8 }}><b>What happens next:</b> {next(st)}</div>}
    </div>))}
    <button type="button" className="btn s" onClick={addStep}>+ Add another step</button>
    <div className="grid g2" style={{ marginTop: 10 }}>
      <div><label>Reason</label><select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Pick a reason…</option>{REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select></div>
      <div><label>About a bounce (optional)</label><select name="payment_id" defaultValue={bounce || ''}><option value="">—</option>{returned.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Details <span className="sub small">(optional, short: e.g. "spoke with owner", ticket #)</span></label><input name="details" maxLength={120} /></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Email it to</label><input type="hidden" name="pick_emails" value="1" />
        {recipients.length ? <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{recipients.map((e) => <label key={e} className="small" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 400, margin: 0 }}>
          <input type="checkbox" name="to_email" value={e} defaultChecked style={{ width: 'auto', margin: 0 }} /> {e}</label>)}</div>
          : <div className="sub small">No one is set up to get these emails yet.</div>}
        <div className="sub small">Add or remove people under Accounting → ACH settings → "Also email these addresses".</div></div>
      <div><button className="btn p">Save {steps.length === 1 ? 'instruction' : `all ${steps.length} steps`} and send the email</button></div>
    </div>
  </form>);
}

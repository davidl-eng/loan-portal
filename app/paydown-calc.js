'use client';
import { useMemo, useState } from 'react';
import { compute, T, r2, freqWord } from '@/lib/engine.mjs';
import { money } from '@/lib/fmt';
import { fmtMoney } from '@/app/inputs';

// "What if I pay extra?" Runs the same engine as the ledger with a pretend paydown today,
// and compares every way of applying it. Nothing is saved.
export default function PaydownCalc({ a, asOf, requestAction }) {
  const [txt, setTxt] = useState('$10,000');
  const amt = Number(txt.replace(/[^0-9.]/g, '')) || 0;
  const [effect, setEffect] = useState(a.pdEffect || 'reamortize');
  const t = (k) => T(a, k);
  const base = useMemo(() => compute(a, asOf), [a, asOf]);
  const label = (id) => 'Draw #' + (a.draws.findIndex((d) => d.id === id) + 1);
  const options = [
    ...a.draws.filter((d) => base.perDraw[d.id].remaining > 0.004).map((d) => ({ t: d.id, l: `Only ${label(d.id)} (${money(base.perDraw[d.id].remaining)} owed)` })),
    { t: 'prorata', l: 'Pro rata across all draws' }, { t: 'oldest', l: 'Oldest draw first' }, { t: 'newest', l: 'Newest draw first' },
  ];
  const sim = (target) => {
    const c = compute({ ...a, payments: [...a.payments, { id: '~sim', kind: 'paydown', date: asOf, amount: amt, status: 'cleared', target, effect }] }, asOf);
    return { weekly: c.weeklyNow, avail: c.available, rtr: c.payoff, prin: r2(c.prinPaid - base.prinPaid), fin: r2(c.intPaid - base.intPaid) };
  };
  const max = base.payoff, M = a.product === 'mca';
  return (
    <div>
      <div className="sub small">See what an extra payment does before you make it. It lowers what you owe by exactly the amount paid{M ? '.' : <>,
        and the {t('principal').toLowerCase()} part of it is added back to your {t('available').toLowerCase()} right away.</>}</div>
      <div className="f2" style={{ maxWidth: 560 }}>
        <div><label>Extra payment amount</label>
          <input inputMode="decimal" value={txt} onChange={(e) => setTxt(fmtMoney(e.target.value))} /></div>
        <div><label>I want to</label><select value={effect} onChange={(e) => setEffect(e.target.value)}>
          <option value="reamortize">Lower my {freqWord(a)} {t('payment').toLowerCase()}</option><option value="shorten">Keep my {t('payment').toLowerCase()}, finish sooner</option></select></div>
      </div>
      {amt > max + 0.004 && <div className="err">That is more than the full payoff of {money(max)}.</div>}
      {amt > 0 && amt <= max + 0.004 && <div style={{ overflowX: 'auto', marginTop: 12 }}><table className="tight"><thead><tr>
        <th>Apply {money(amt)} to</th><th className="num">New {freqWord(a)} {t('payment').toLowerCase()}</th>
        {!M && <><th className="num">Goes to {t('principal').toLowerCase()} / {t('finance').toLowerCase()}</th>
        <th className="num">{t('available')} after</th></>}<th className="num">Still owed after</th>{requestAction && <th />}
      </tr></thead><tbody>
        {options.map((o) => { const r = sim(o.t); return (
          <tr key={o.t}><td>{o.l}</td>
            <td className="num">{money(r.weekly)}<div className="sub small">{r.weekly < base.weeklyNow - 0.005 ? '−' + money(base.weeklyNow - r.weekly) + ' a week' : 'same; ends sooner'}</div></td>
            {!M && <><td className="num">{money(r.prin)}<div className="sub small">{money(r.fin)}</div></td>
            <td className="num">{money(r.avail)}<div className="sub small">+{money(r.avail - base.available)}</div></td></>}
            <td className="num">{money(r.rtr)}</td>
            {requestAction && <td><form action={requestAction}><input type="hidden" name="amount" value={amt} /><input type="hidden" name="target" value={o.t} />
              <input type="hidden" name="effect" value={effect} /><button className="btn s p">Request</button></form></td>}
          </tr>); })}
      </tbody></table>
      <div className="sub small" style={{ marginTop: 8 }}>Today: {freqWord(a)} {t('payment').toLowerCase()} {money(base.weeklyNow)}, {t('available').toLowerCase()} {money(base.available)}, still owed {money(base.payoff)}. Estimates only; the actual result depends on the date the payment clears.</div>
      </div>}
    </div>
  );
}

'use client';
import { useState } from 'react';
import { factorFromRate, rateFromFactor } from '@/lib/rates';

const clean = (s) => String(s ?? '').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
const withCommas = (s) => { const [i, d] = clean(s).split('.'); const int = (i || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ','); return d !== undefined ? `${int || '0'}.${d.slice(0, 2)}` : int; };
export const fmtMoney = (v) => { const s = withCommas(v); return s ? '$' + s : ''; };
const fmtPct = (v, dp) => { const s = clean(v); return s ? (dp != null ? Number(s).toFixed(dp) : s) + '%' : ''; };

// $1,234.56 as you type.
export function Money({ name, defaultValue, required, placeholder, onValue }) {
  const [v, setV] = useState(defaultValue != null && defaultValue !== '' ? fmtMoney(Number(defaultValue).toFixed(2)) : '');
  return <input name={name} inputMode="decimal" required={required} placeholder={placeholder} value={v}
    onChange={(e) => { const f = fmtMoney(e.target.value); setV(f); onValue?.(Number(String(f).replace(/[$,\s]/g, '')) || 0); }} />;
}

// 6.00% — the % is added when you leave the box.
export function Pct({ name, defaultValue, required, placeholder }) {
  const [v, setV] = useState(defaultValue != null && defaultValue !== '' ? fmtPct(String(defaultValue)) : '');
  return <input name={name} inputMode="decimal" required={required} placeholder={placeholder} value={v}
    onChange={(e) => setV(clean(e.target.value))} onBlur={() => setV(fmtPct(v))} onFocus={() => setV(clean(v))} />;
}

// Annual rate, weeks and factor rate kept in step: change any one and the others follow.
export function RateTermFactor({ rate, term, rateName = 'rate', termName = 'term', labels = {}, per = 52 }) {
  const [r, setR] = useState(rate != null ? (rate * 100).toFixed(4) : '');
  const [n, setN] = useState(term != null ? String(term) : '');
  const f0 = factorFromRate(rate, term, per);
  const [f, setF] = useState(Number.isFinite(f0) ? f0.toFixed(4) : '');
  const fromRate = (rv, nv) => { const x = factorFromRate(Number(clean(rv)) / 100, Number(nv), per); setF(Number.isFinite(x) ? x.toFixed(4) : ''); };
  return (<>
    <div><label>{labels.rate || 'Annual interest rate %'}</label>
      <input name={rateName} inputMode="decimal" required value={r} onChange={(e) => { const v = clean(e.target.value); setR(v); fromRate(v, n); }} /></div>
    <div><label>{labels.term || (per === 260 ? 'Term (daily payments)' : 'Term (weeks)')}</label>
      <input name={termName} inputMode="numeric" required value={n} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setN(v); fromRate(r, v); }} /></div>
    <div><label>{labels.factor || 'Factor rate'}</label>
      <input name="factor" inputMode="decimal" value={f} onChange={(e) => { const v = clean(e.target.value); setF(v);
        const x = rateFromFactor(Number(v), Number(n), per); if (Number.isFinite(x)) setR((x * 100).toFixed(4)); }} />
      <div className="sub small">Total repaid per $1 drawn</div></div>
  </>);
}

export function Evergreen({ evergreen, expires }) {
  const [on, setOn] = useState(!!evergreen);
  return (<div>
    <label>Line term</label>
    <select name="evergreen" value={on ? 'yes' : 'no'} onChange={(e) => setOn(e.target.value === 'yes')}>
      <option value="no">Expires on a date</option><option value="yes">Evergreen (no expiration)</option></select>
    {!on && <><label>Expiration date</label><input name="expires" type="date" defaultValue={expires || ''} /></>}
  </div>);
}

export function ConfirmButton({ children, message, className = 'btn d', ...rest }) {
  return <button className={className} {...rest} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}

// Payment frequency, payment weekday (weekly only) and the default rate / term / factor, kept in step.
export function FreqTerms({ freq = 'weekly', payDay = 1, rate, term, locked, days }) {
  const [f, setF] = useState(freq);
  const per = f === 'daily' ? 260 : 52;
  return (<>
    <div><label>Payment frequency</label>
      {locked ? <><input type="hidden" name="pay_freq" value={f} /><input value={f === 'daily' ? 'Daily (business days)' : 'Weekly'} readOnly /><div className="sub small">Fixed once the account has draws.</div></>
        : <select name="pay_freq" value={f} onChange={(e) => setF(e.target.value)}><option value="weekly">Weekly</option><option value="daily">Daily (business days, skips bank holidays)</option></select>}</div>
    {f === 'weekly' ? <div><label>Payment day</label><select name="pay_day" defaultValue={String(payDay)}>{days.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
      : <input type="hidden" name="pay_day" value={payDay} />}
    <RateTermFactor key={per} per={per} rate={rate} term={term} labels={{ rate: 'Annual interest rate %', factor: 'Factor rate (MCA)' }} />
  </>);
}

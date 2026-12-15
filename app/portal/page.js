import { redirect } from 'next/navigation';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import { loadOne } from '@/lib/data';
import { T } from '@/lib/engine.mjs';
import { money, fdate } from '@/lib/fmt';
import { Kpi, DrawTable, PaymentTable } from '@/app/components';
import { requestDraw, requestPaydown } from './actions';
import PaydownCalc from '@/app/paydown-calc';
import { todayNY } from '@/lib/fmt';

export const dynamic = 'force-dynamic';

export default async function Portal({ searchParams }) {
  const q = await searchParams;
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const r = await loadOne(sb, profile.account_id);
  if (!r) redirect('/no-access');
  const { a, c, requests } = r;
  const paid = c.prinPaid + c.intPaid + c.feesPaid;
  const open = requests.filter((x) => x.status === 'pending');
  return (<>
    <Header who={user.email} />
    <main>
      <h1>{a.name}</h1><div className="sub">Account {a.dealId}</div>
      {q.err && <div className="err">{q.err}</div>}{q.ok && <div className="note" style={{ marginTop: 12 }}>{q.ok}</div>}
      <div className="grid g6" style={{ marginTop: 16 }}>
        <Kpi hero l={T(a, 'available')} v={money(c.available)} s={`of ${money(a.limit)} ${T(a, 'limit').toLowerCase()}`} />
        <Kpi l={'Total ' + T(a, 'payoff')} v={money(c.payoff)} s={T(a, 'rtr')} />
        <Kpi l={T(a, 'next')} v={c.nextDate ? money(c.nextAmt) : '—'} s={c.nextDate ? fdate(c.nextDate) : ''} />
        <Kpi l={T(a, 'paidToDate')} v={money(paid)} />
      </div>
      {c.pastDue > 0.004 && <div className="err card" style={{ marginTop: 12 }}>{T(a, 'pastDue')}: {money(c.pastDue)}. Please contact us.</div>}
      <div className="card" style={{ marginTop: 16 }}><h2>My draws</h2><DrawTable a={a} c={c} /></div>
      <div className="card" style={{ marginTop: 16 }}><h2>My {T(a, 'payments').toLowerCase()}</h2><PaymentTable a={a} c={c} /></div>
      {c.payoff > 0.004 && <div className="card" style={{ marginTop: 16 }}><h2>Paydown calculator</h2>
        <PaydownCalc a={a} asOf={todayNY()} requestAction={a.status !== 'closed' ? requestPaydown : null} /></div>}
      <form action={requestDraw} className="card" style={{ marginTop: 16, maxWidth: 520 }}>
        <h2>{T(a, 'reqDraw')}</h2>
        <div className="sub small">Up to {money(c.available)} available. Each draw needs our approval and a signed confirmation.</div>
        <label>Amount</label><input name="amount" inputMode="decimal" required />
        <label>Note (optional)</label><input name="note" maxLength={500} />
        <button className="btn p" style={{ marginTop: 12 }} disabled={a.status !== 'active'}>Send request</button>
        {open.length > 0 && <div className="sub small" style={{ marginTop: 10 }}>Pending: {open.map((x) => money(x.amount)).join(', ')}</div>}
      </form>
      <div className="disc">{T(a, 'disclosure')}</div>
    </main>
  </>);
}

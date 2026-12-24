import PaydownFields from './paydown-fields';
import Link from 'next/link';
import FillEntity from './fill-entity';
import { drawTerms } from '@/lib/drawconfirm.mjs';
const drawTermsFor = (a) => 'x' + drawTerms(a, 1000, '2026-01-05').factor.toFixed(2);
import { notFound } from 'next/navigation';
import { staffOnly } from '../../guard';
import { loadOne, loadBrands } from '@/lib/data';
import { T, DAYS, PER, freqOf, r2 } from '@/lib/engine.mjs';
import { money, fdate, pct, todayNY } from '@/lib/fmt';
import { factorFromRate } from '@/lib/rates';
import PaydownCalc from '@/app/paydown-calc';
import { Kpi, DrawTable, PaymentTable, DrawLedger } from '@/app/components';
import { addDraw, addPayment, addFee, setPaymentStatus, markDisbursed, setStatus, decideRequest, deleteFee, createOffer, cancelOffer, applyOffer, undoOffer, undoRequest, fillEntity, sendNewMoney } from '../../actions';
import { Money, Pct, RateTermFactor, ConfirmButton } from '@/app/inputs';
import BankCard from './bank';
import SyndicationCard from './syndication';
import Instructions from './instructions';
import DealInfoDocs from './docs';
import BankData from './bankdata';
import { isDemoDeal } from '@/lib/plaidsample.mjs';
import DealLetters from '../../letters/deal-letters';
import Contracts from './contracts';
import Returns from './returns';
import Renewal from './renewal';
import OpenHash from '@/app/open-hash';

export const dynamic = 'force-dynamic';

// A folded section: one line until you open it.
const Fold = ({ title, sub, id, children, open }) => <details className="card fold" id={id} open={open} style={{ marginTop: 12 }}><summary><b>{title}</b>{sub && <span className="sub small"> · {sub}</span>}</summary><div className="unbox" style={{ marginTop: 10 }}>{children}</div></details>;

export default async function Account({ params, searchParams }) {
  const { id } = await params; const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const [r, brands, mrules, srcDocs] = await Promise.all([loadOne(sb, id), loadBrands(sb), sb.from('monitor_rules').select('rules').eq('id', 1).maybeSingle(),
    sb.from('account_docs').select('id,kind,file_path').eq('account_id', id).in('kind', ['application', 'agreement']).order('created_at')]);
  if (!r) notFound();
  const { a, c, requests, offers, renewals } = r; const today = todayNY();
  // a new deal: nothing funded or collected yet. Its contract is made here; a funded deal already has its agreement.
  // ...unless its contract was signed elsewhere ("already signed" at intake): then it's just set up, with no contract step
  const isNewDeal = a.contractSource !== 'signed' && !a.draws.some((d) => d.disbursed) && !a.payments.some((p) => p.status !== 'pending');
  const Hidden = () => <input type="hidden" name="account_id" value={a.id} />;
  const edit = (href) => <Link className="btn s" href={href}>Edit</Link>;
  const payActions = (p) => p.status === 'reversed' ? <Link className="btn s" href={`/admin/accounts/${a.id}/payments/${p.id}`}>View</Link> : <span className="row" style={{ gap: 4 }}>{edit(`/admin/accounts/${a.id}/payments/${p.id}`)}{payStatus(p)}{p.status === 'returned' && <Link className="btn s" href={`/admin/accounts/${a.id}?bounce=${p.id}#instructions`}>Instructions</Link>}</span>;
  const payStatus = (p) => p.status === 'pending' ? (
    <span className="row" style={{ gap: 4 }}>
      <form action={setPaymentStatus}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="cleared" /><button className="btn s">Cleared</button></form>
      <form action={setPaymentStatus} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="returned" />
        <input name="code" placeholder="R01" maxLength={3} style={{ width: 52, padding: '3px 6px' }} /><button className="btn s d">Returned</button></form>
    </span>) : (
    <form action={setPaymentStatus}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="pending" /><button className="btn s">Undo</button></form>);
  const drawActions = (d) => <span className="row" style={{ gap: 4 }}>{edit(`/admin/accounts/${a.id}/draws/${d.id}`)}{d.disbursed ? <span className="tag ok">Funded</span> : fundForm(d)}</span>;
  const fundForm = (d) => (
    <form action={markDisbursed} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="draw_id" value={d.id} />
      <input name="ref" placeholder="Wire/ACH ref" style={{ width: 100, padding: '3px 6px' }} /><button className="btn s">Mark funded</button></form>);
  const pend = requests.filter((x) => x.status === 'pending');
  const handled = requests.filter((x) => x.status !== 'pending' && x.decided_at && Date.now() - new Date(x.decided_at).getTime() < 30 * 86400000).slice(0, 10);

  return (<>
    <Link className="back" href={a.product === 'mca' ? '/admin?p=mca' : '/admin'}>{a.product === 'mca' ? '← MCA portfolio' : '← Portfolio'}</Link>
    <div className="row"><div>
      <h1>{a.name} <span className="mono sub small">{a.dealId}</span> <span className="tag b" style={{ verticalAlign: 'middle' }}>{brands.find((b) => b.code === a.brand)?.name || a.brand}</span></h1>
      <div className="sub">{a.mode === 'mca' ? 'MCA documents' : 'Loan documents'} · {[a.contact, a.email, a.phone && 'Business ' + a.phone, a.cell && 'Cell ' + a.cell].filter(Boolean).join(' · ') || 'No contact details'}</div>
      {(() => { const missing = [!a.legalName && 'legal_name', !a.entityType && 'entity_type', !a.ein && 'ein', !a.address && 'address', !a.city && 'city', !a.state && 'state', !a.zip && 'zip', !(a.owners || []).length && 'owners'].filter(Boolean);
        const docs = [...(srcDocs.data || []).filter((d) => d.kind === 'application'), ...(srcDocs.data || []).filter((d) => d.kind === 'agreement')];
        return missing.length > 0 && docs.length > 0 ? <FillEntity accountId={a.id} docs={docs} missing={missing} action={fillEntity} /> : null; })()}
      <div className="sub small">{freqOf(a) === 'daily' ? 'Payments every business day' : 'Payments every ' + DAYS[a.payDay]} · {a.evergreen ? 'Evergreen line' : a.expires ? 'Line expires ' + fdate(a.expires) : 'No expiration set'}</div>
    </div><span className="sp" />
      <Link className="btn" href={`/admin/accounts/${a.id}/edit`}>Edit account &amp; terms</Link>
      {['owner', 'accounting'].includes(profile.role) && <a className="btn" href="#bank">Bank account &amp; voided check</a>}
      {profile.role === 'owner' && <Link className="btn" href={`/admin/view?id=${a.id}`}>View as customer</Link>}
      <form action={setStatus} className="row" style={{ gap: 6 }}><Hidden />
        <span className={'tag ' + (a.status === 'active' ? 'ok' : 'warn')}>{a.status}</span>
        <select name="status" defaultValue={a.status} style={{ width: 'auto' }}><option value="active">Active</option><option value="frozen">Frozen (no draws)</option><option value="closed">Closed</option></select>
        <button className="btn s">Change</button></form>
    </div>
    <OpenHash />
    {q.err && <div className="err card" style={{ marginTop: 12 }}>{q.err}</div>}
    {q.ok && <div className="note" style={{ marginTop: 12 }}>{q.ok}</div>}

    {isNewDeal && <div className="card" id="contracts" style={{ marginTop: 14, borderColor: '#9db4f0' }}>
      <div className="sub small" style={{ marginBottom: 6 }}><b>New deal: next step is the contract.</b> It's filled in from the application and deal details (check and change anything below), then sent for the merchant to sign in their portal. Once the deal is funded, this moves into a Contracts section with the signed copies.</div>
      <Contracts sb={sb} a={a} role={profile.role} /></div>}
    <div className="grid g6" style={{ marginTop: 16 }}>
      {a.product === 'mca' ? <><Kpi l="Purchase price" v={money(c.drawn)} s={a.draws[0]?.factor ? `factor ${a.draws[0].factor.toFixed(3)}` : ''} />
        <Kpi l="Purchased amount (RTR)" v={money(r2(a.draws.reduce((t, d) => t + d.amount * (d.factor || 1), 0)))} /></>
      : <><Kpi l={T(a, 'limit')} v={money(a.limit)} s={`${pct(c.util, 0)} used`} />
      <Kpi l={T(a, 'available')} v={money(c.available)} /></>}
      {a.product === 'mca' ? <Kpi l="Collected" v={money(r2(c.prinPaid + c.intPaid))} /> : <Kpi l={T(a, 'outstanding')} v={money(c.outstanding)} />}
      <Kpi l={T(a, 'payoff') + ' (RTR)'} v={money(c.payoff)} />
      <Kpi l={T(a, 'next')} v={c.nextDate ? money(c.nextAmt) : '—'} s={c.nextDate ? fdate(c.nextDate) : ''} />
      <Kpi l={T(a, 'pastDue')} v={money(c.pastDue)} s={c.dpd ? `${c.dpd} days` : ''} />
    </div>

    {(pend.length > 0 || handled.length > 0) && <div className="card" style={{ marginTop: 16 }}><h2>Customer requests</h2>
      <table className="tight"><tbody>{pend.map((x) => <tr key={x.id}><td>{fdate(x.req_date)}</td>
        <td>{x.kind === 'payment' ? <><b>{{ wire: 'Wire coming', ach_push: 'ACH coming from client', ach_debit: 'Debit me by ACH' }[x.method]}</b><div className="sub small">{{ scheduled: 'Scheduled payment', pastdue: 'Past-due amount', paydown: 'Extra paydown', payoff: 'Full payoff' }[x.purpose] || ''}{x.pay_date ? ` · ${fdate(x.pay_date)}` : ''}{x.target && x.target !== 'prorata' ? ` · Draw #${a.draws.findIndex((d) => d.id === x.target) + 1} only` : ''}</div></> : x.kind}</td>
        <td className="num">{money(x.amount)}</td><td>{x.note}{x.confirmation?.offer && !x.confirmation?.signed && <div className="small"><span className="tag">Sent by {x.confirmation.offer.by}: waiting on the merchant to confirm</span></div>}{x.confirmation?.signed && <div className="small"><Link href={`/admin/accounts/${a.id}/requests/${x.id}`}>{x.confirmation.kind === 'mca' ? 'Draw' : 'Loan'} confirmation {x.confirmation.number}</Link> · accepted by {x.confirmation.signed?.name}</div>}</td>
        <td className="nw"><form action={decideRequest} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="request_id" value={x.id} />
          {x.kind === 'payment' && x.method === 'ach_debit' ? <button name="decision" value="approved" className="btn s p">Approve &amp; queue the debit</button>
            : <button name="decision" value="approved" className="btn s">{x.kind === 'payment' ? 'Acknowledge' : 'Approve'}</button>}
          <button name="decision" value="declined" className="btn s d">Decline</button></form></td></tr>)}</tbody></table>
      {pend.some((x) => x.kind === 'payment' && x.method !== 'ach_debit') && <div className="sub small">For a wire or client-sent ACH, record the payment under Record payment once the money arrives.</div>}
      {handled.length > 0 && <details className="fold" style={{ marginTop: 8 }}><summary className="small">Recently handled ({handled.length})</summary><table className="tight"><tbody>
        {handled.map((x) => <tr key={x.id}><td>{fdate(x.req_date)}</td><td>{x.kind === 'payment' ? { wire: 'Wire coming', ach_push: 'ACH from client', ach_debit: 'Debit by ACH' }[x.method] : x.kind}</td><td className="num">{money(x.amount)}</td>
          <td>{x.confirmation && <Link className="small" href={`/admin/accounts/${a.id}/requests/${x.id}`}>Confirmation {x.confirmation.number}</Link>}</td><td><span className={'tag' + (x.status === 'approved' ? ' ok' : '')}>{x.status === 'approved' ? (x.payment_id ? 'Approved, debit queued' : 'Approved') : 'Declined'}</span> <span className="sub small">{fdate(String(x.decided_at).slice(0, 10))}</span></td>
          <td><form action={undoRequest}><Hidden /><input type="hidden" name="request_id" value={x.id} /><ConfirmButton className="btn s" message={'Undo this? The request goes back to waiting' + (x.payment_id ? ' and the queued debit is removed.' : '.')}>Undo</ConfirmButton></form></td></tr>)}</tbody></table></details>}</div>}

    {a.product !== 'mca' && <div className="card" style={{ marginTop: 16 }}><h2>{T(a, 'draw')}s</h2><DrawTable a={a} c={c} staff actions={drawActions} /></div>}
    <div className="card" style={{ marginTop: 16 }}><h2>{T(a, 'payments')}</h2><PaymentTable a={a} c={c} staff actions={payActions} feeActions={(f) => <form action={deleteFee}><Hidden /><input type="hidden" name="fee_id" value={f.id} /><ConfirmButton className="btn s d" message="Delete this fee?">Delete</ConfirmButton></form>} />
      {c.payoff > 0.004 && a.product !== 'mca' && <details className="fold" style={{ marginTop: 10 }}><summary className="small"><b>Paydown calculator</b> <span className="sub">· what an extra {T(a, 'payment').toLowerCase()} would do (what the customer sees)</span></summary>
        <div style={{ marginTop: 10 }}><PaydownCalc a={a} asOf={today} /></div></details>}</div>
    <Fold title="Bank data (Plaid)" id="bank-data" sub={isDemoDeal(a) ? 'sample data for the demo' : 'not connected'}><BankData a={a} c={c} today={today} demo={isDemoDeal(a)} rules={mrules.data?.rules} /></Fold>
    <details className="card fold" id="instructions" open={!!q.bounce || (a.changes || []).length > 0} style={{ marginTop: 12 }}><summary><b>Debit instructions</b><span className="sub small"> · {(a.changes || []).length ? `${a.changes.length} active` : 'skip, change or add a debit'}</span></summary>
      <div className="unbox" style={{ marginTop: 10 }}><Instructions sb={sb} a={a} c={c} bounce={q.bounce} today={today} canAdd={['owner', 'accounting', 'underwriting', 'servicing'].includes(profile.role)} /></div></details>
    <Fold title="More funding (renewal offer)" id="renewal" sub={(() => { const o = renewals.filter((x) => ['sent', 'interested'].includes(x.status)); return o.length ? `${o.filter((x) => x.status === 'interested').length} interested, ${o.filter((x) => x.status === 'sent').length} waiting` : 'tell the client they qualify, or offer terms'; })()}>
      <Renewal sb={sb} a={a} c={c} renewals={renewals} today={today} canEdit={['owner', 'accounting', 'underwriting', 'servicing'].includes(profile.role)} /></Fold>
    <Fold title="Paydown offers" id="offers" sub={(() => { const o = offers.filter((x) => ['offered', 'accepted'].includes(x.status)); return o.length ? `${o.filter((x) => x.status === 'offered').length} waiting on the client, ${o.filter((x) => x.status === 'accepted').length} confirmed` : 'write up a discount agreed with the client'; })()}>
      <div className="sub small">{a.product === 'mca' ? 'After you agree an early payoff with the client (by phone or email), write it here. They see it in their portal and confirm it, choosing how they\'ll pay. When the money arrives, record it on the remittance and click Apply to credit the discount.' : 'After you agree a paydown with the client (by phone or email), write it here. They see it in their portal and confirm it, choosing how they\'ll pay. When the money arrives, record it as a paydown on the same draw and click Apply to credit the discount.'}</div>
      {offers.length > 0 && <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Written</th>{a.product !== 'mca' && <th>Applies to</th>}<th className="num">Client pays</th><th className="num">Discount</th>{a.product !== 'mca' && <th>Effect</th>}<th>Pay by</th><th>Status</th><th /></tr></thead><tbody>
        {offers.map((o) => { const i = a.draws.findIndex((d) => d.id === o.target); return <tr key={o.id}><td>{fdate(o.created_at.slice(0, 10))}</td>{a.product !== 'mca' && <td>{i >= 0 ? `Draw #${i + 1}` : 'Whole line, pro rata'}</td>}
          <td className="num">{money(o.cash_amount)}</td><td className="num">{money(o.discount)}</td>{a.product !== 'mca' && <td>{o.effect === 'shorten' ? 'Same payment, finish sooner' : 'Lower payment'}</td>}<td>{o.pay_by ? fdate(o.pay_by) : ''}</td>
          <td>{o.status === 'offered' ? <span className="tag">Waiting on client</span> : o.status === 'accepted' ? <><span className="tag ok">Confirmed</span><div className="sub small">{fdate(String(o.accepted_at).slice(0, 10))} · {{ wire: 'wire', ach_push: 'ACH from client', ach_debit: 'debit them' }[o.accept_method]}</div></> : o.status === 'cancelled' ? <span className="tag">Withdrawn</span> : <span className="tag">Applied {fdate(String(o.applied_at).slice(0, 10))}</span>}</td>
          <td className="nw">{['offered', 'accepted'].includes(o.status) && <span className="row" style={{ gap: 4 }}>
            <form action={applyOffer}><Hidden /><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton className="btn s p" message="Apply this offer? The discount is credited now (no cash). Record the client's payment as a paydown on the same draw if you haven't.">Apply</ConfirmButton></form>
            <form action={cancelOffer}><Hidden /><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton className="btn s d" message="Withdraw this offer? The client will no longer see it.">Withdraw</ConfirmButton></form>
            {o.status === 'accepted' && <form action={undoOffer}><Hidden /><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton className="btn s" message="Undo the client's confirmation? The offer goes back to waiting for them to confirm.">Undo confirm</ConfirmButton></form>}</span>}
            {['applied', 'cancelled'].includes(o.status) && <form action={undoOffer}><Hidden /><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton className="btn s" message={o.status === 'applied' ? 'Undo applying this offer? The discount credit is removed and balances go back.' : 'Bring this offer back? The client will see it again.'}>Undo</ConfirmButton></form>}</td></tr>; })}</tbody></table>}
      {c.payoff > 0.004 && <form action={createOffer} className="f2" style={{ marginTop: 10 }}><Hidden />
        {a.product === 'mca' ? <><input type="hidden" name="target" value={a.draws[0]?.id || 'prorata'} /><input type="hidden" name="effect" value="shorten" />
          <div className="sub small" style={{ gridColumn: '1 / -1' }}>Payoff of the advance: {money(c.payoff)} still owed.</div></> : <><div><label>Applies to</label><select name="target">{a.draws.filter((d) => c.perDraw[d.id].remaining > 0.004).map((d) => { const i = a.draws.indexOf(d); return <option key={d.id} value={d.id}>Draw #{i + 1}: {money(c.perDraw[d.id].remaining)} owed, {money(c.perDraw[d.id].finDue)} {T(a, 'finance').toLowerCase()} unpaid</option>; })}
          <option value="prorata">Whole line, pro rata ({money(c.remaining)} owed)</option></select></div></>}
        <div><label>Client pays</label><Money name="cash" required /></div>
        <div><label>Discount</label><Money name="discount" defaultValue={0} /><div className="sub small">Comes off the unpaid {T(a, 'finance').toLowerCase()} only. Use the planner above to size it.</div></div>
        {a.product !== 'mca' && <div><label>Effect on payments</label><select name="effect"><option value="reamortize">Lower the payment, same end date</option><option value="shorten">Same payment, finish sooner</option></select></div>}
        <div><label>Pay by</label><input type="date" name="pay_by" min={today} /></div>
        <div><label>Note to the client (optional)</label><input name="note" maxLength={500} /></div>
        <div><button className="btn p">Send offer to the client</button></div></form>}
    </Fold>
    {a.payments.length > 0 && a.product !== 'mca' && <Fold title={`Ledger by ${T(a, 'draw').toLowerCase()}`} sub={a.product === 'mca' ? `what each ${T(a, 'payment').toLowerCase()} collected and the RTR left` : `${T(a, 'principal').toLowerCase()} and ${T(a, 'finance').toLowerCase()} applied from each ${T(a, 'payment').toLowerCase()} to each ${T(a, 'draw').toLowerCase()}`}><DrawLedger a={a} c={c} /></Fold>}

    {c.payoff > 0.004 && ['owner', 'accounting', 'underwriting'].includes(profile.role) && <details className="card" style={{ marginTop: 16 }}><summary><b>Discount &amp; return planner</b> <span className="sub small">{a.product === 'mca' ? '(lender only: payoff at a revised factor, and our return)' : '(lender only: early payoff discounts, bulk paydowns, broker commission and our return)'}</span></summary>
      <div style={{ marginTop: 10 }}><Returns sb={sb} r={r} today={today} canSave={profile.role === 'owner'} /></div></details>}
    <div>
      {a.product !== 'mca' && a.status === 'active' && ['owner', 'accounting', 'underwriting'].includes(profile.role) && <Fold title="Send new money to the merchant to confirm" sub="the draw confirmation is filled in for them"><form action={sendNewMoney} className="card"><Hidden />
        <h2>Send new money to confirm</h2>
        <div className="sub small">The merchant gets the {a.mode === 'mca' ? 'Draw Confirmation' : 'Loan Confirmation'} filled in from this deal, on their screen and by email. Once they confirm, it shows under Customer requests to approve; then record the {T(a, 'draw').toLowerCase()} as usual. Leave a box blank to use the deal's terms.</div>
        <div className="f2" style={{ marginTop: 8 }}>
          <div><label>Amount (up to {money(c.available)})</label><Money name="amount" required /></div>
          <div><label>Factor rate (deal default {(() => { try { return drawTermsFor(a); } catch { return '—'; } })()})</label><input name="factor" inputMode="decimal" placeholder="e.g. 1.35" /></div>
          <div><label>Number of {freqOf(a) === 'daily' ? 'daily' : 'weekly'} payments (deal default {a.defTerm || '—'})</label><input name="payments" inputMode="numeric" placeholder={String(a.defTerm || '')} /></div>
          <div><label>Draw fee % (deal default {((a.drawFeePct || 0) * 100).toFixed(2)}%)</label><input name="fee" inputMode="decimal" placeholder={((a.drawFeePct || 0) * 100).toFixed(2)} /></div>
        </div>
        <label>Note to the merchant (optional)</label><input name="note" maxLength={500} />
        <button className="btn p" style={{ marginTop: 10 }}>Send to the merchant</button></form></Fold>}
      {a.product !== 'mca' && <Fold title={'New ' + T(a, 'draw').toLowerCase()} sub={`${money(c.available)} available`}><form action={addDraw} className="card"><Hidden /><h2>New draw</h2>
        <div className="sub small">Available now: {money(c.available)}. Rate, term and fee start at the account's terms; change them for this draw if needed.</div>
        <div className="f2">
          <div><label>Amount</label><Money name="amount" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
          <RateTermFactor rate={a.defRate} term={a.defTerm} per={PER[freqOf(a)]} />
          <div><label>Draw fee %</label><Pct name="fee" required defaultValue={(a.drawFeePct * 100).toFixed(2)} /></div>
          <div><label>Note</label><input name="note" /></div>
        </div>
        <button className="btn p" style={{ marginTop: 14 }} disabled={a.status !== 'active'}>Add draw</button>
      </form></Fold>}

      {a.product !== 'mca' && <Fold title="Record payment"><form action={addPayment} className="card"><Hidden /><h2>Record payment</h2>
        <div className="f2">
          <div><label>Amount</label><Money name="amount" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
          <div><label>Status</label><select name="status"><option value="pending">Pending (sent to bank)</option><option value="cleared">Cleared</option></select></div>
          <div><label>Method</label><select name="method"><option>ACH</option><option>Wire</option><option>Check</option><option>Other</option></select></div>
          <div><label>Type</label><select name="kind"><option value="regular">Scheduled {a.product === 'mca' ? 'remittance' : 'payment'}</option><option value="paydown">Paydown (extra)</option></select></div>
          <div><label>Reference</label><input name="ref" placeholder="Check #, trace #" /></div>
          <PaydownFields a={a} c={c} target={null} effect={null} />
        </div>
        <button className="btn p" style={{ marginTop: 14 }}>Record payment</button>
      </form></Fold>}

      {a.product === 'mca' ? null : <><Fold title="Fees" sub={a.fees.length ? `${a.fees.length} on the account · ${money(c.feesDue)} unpaid` : 'none yet'}><form action={addFee} className="card"><Hidden /><h2>Add fee</h2>
        <div className="f2">
          <div><label>Amount</label><Money name="amount" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
        </div>
        <label>Description</label><input name="desc" required />
        <button className="btn" style={{ marginTop: 14 }}>Add fee</button>
      </form>
      {a.fees.length > 0 && <div className="card"><h2>Fees</h2><table className="tight" style={{ marginTop: 12 }}><tbody>{a.fees.map((f) => <tr key={f.id}><td>{fdate(f.date)}</td><td>{f.desc}</td><td className="num">{money(f.amount)}</td>
          <td><form action={deleteFee}><Hidden /><input type="hidden" name="fee_id" value={f.id} /><ConfirmButton className="btn s d" message="Delete this fee?">Delete</ConfirmButton></form></td></tr>)}</tbody></table></div>}</Fold></>}

      {['owner', 'accounting'].includes(profile.role) && <Fold title="Bank account & voided check" id="bank-fold"><BankCard sb={sb} accountId={a.id} /></Fold>}
      <Fold title="Business & documents" id="docs-fold" open={q.undo_ids != null}><DealInfoDocs sb={sb} a={a} canDelete={['owner', 'accounting', 'underwriting'].includes(profile.role)} undo={q.undo_ids != null ? { ids: String(q.undo_ids).split(',').filter(Boolean), on: String(q.undo_on || '').split(',').filter(Boolean), msg: String(q.undo_msg || '').slice(0, 120) } : null} /></Fold>
      {!isNewDeal && <Fold title="Contracts" id="contracts-fold" sub="sent and signed copies"><Contracts sb={sb} a={a} role={profile.role} setup={false} /></Fold>}
      <Fold title="Letters" id="letters-fold" sub="zero balance, early payoff, payoff"><DealLetters sb={sb} a={a} c={c} /></Fold>
      <Fold title="Broker & syndication"><SyndicationCard sb={sb} r={r} canEdit={['owner', 'accounting', 'underwriting'].includes(profile.role)} /></Fold>

      <Fold title="Terms"><div className="card"><h2>Terms</h2>
        <div className="preview" style={{ marginTop: 0 }}>
          <div><span>{T(a, 'limit')}</span><b>{money(a.limit)}</b></div>
          <div><span>Default rate</span><b>{pct(a.defRate)}</b></div>
          <div><span>Default term</span><b>{a.defTerm} {freqOf(a) === 'daily' ? 'daily payments' : 'weeks'}</b></div>
          <div><span>Draw fee</span><b>{pct(a.drawFeePct)}</b></div>
          <div><span>Origination fee</span><b>{pct(a.origPct)}</b></div>
          <div><span>Returned payment fee</span><b>{money(a.nsfFee)}</b></div>
          <div><span>Early payoff discount</span><b>{pct(a.epd)}</b></div>
          <div><span>Line term</span><b>{a.evergreen ? 'Evergreen' : fdate(a.expires)}</b></div>
          <div><span>Default factor rate</span><b>{factorFromRate(a.defRate, a.defTerm, PER[freqOf(a)]).toFixed(4)}</b></div>
        </div>
      </div></Fold>
    </div>
  </>);
}

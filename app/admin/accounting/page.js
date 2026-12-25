import LetterForm from '../letters/letter-form';
import FundingQueue from './funding';
import Letterheads from './letterheads';
import ProductFilter, { productOf, onlyProduct } from '../product-filter';
import Link from 'next/link';
import { MorningReports } from './morning';
import { WeeklyPayouts } from './payouts';
import { Commissions } from './commissions';
import { BankAccountImport } from './banks';
import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';
import { loadAll, loadBrands } from '@/lib/data';
import { compute } from '@/lib/engine.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import DealChanges from '../deal-changes';
import { abaOk, bankMap, dailyData, journalRows, glLines, nextBizDay, settingsReady, RCODES, debitTypeOf } from '@/lib/ach.mjs';
import { syndicationRows, partnerGl } from '@/lib/syndication.mjs';
import { saveBounceSettings, setBooksClose, saveAchSettings, savePortalSettings, saveJobSettings, sendJobNow, saveOriginator, saveBrandBatch, initiateDebits, markBatchSent, voidBatch, clearNow } from './actions';
import { ExcelButton, AchBuilder, BatchDownload, BankImport, SheetToAch, AllDebitsButton, BrandTotals } from './client';
import { ConfirmButton } from '@/app/inputs';

export const dynamic = 'force-dynamic';
const TABS = [['sheet', 'Daily ACH file'], ['funding', 'Funding queue'], ['morning', 'Morning bank reports'], ['banks', 'Bank accounts'], ['daily', 'Daily cash report'], ['changes', 'Deal changes'], ['bank', 'Bank activity'], ['ach', 'ACH batches'], ['payouts', 'Syndication payouts'], ['commissions', 'Broker commissions'], ['journal', 'Journal'], ['letters', 'Letters'], ['settings', 'ACH settings']];
// One short "what is this screen" line per tab, naming the spreadsheet or bank report it replaces.
const HELP = {
  sheet: 'Today\'s debits for every deal, one row each, laid out like the first tab (daily debits) of the BU Master ACH File spreadsheet. Check the totals by brand, then export it to Excel or turn it straight into the NACHA file for the bank, like All_Accounts_Daily_Debit_Only.txt.',
  funding: 'Every deal or draw booked but not funded yet, grouped by how fast underwriting asked for it: rush wire, fund now, or the next scheduled funding run. ACH ones go into the NACHA file from ACH batches; wires are sent from the bank and marked funded here. It replaces the funding emails and tracking which deals still need money sent.',
  morning: 'Upload the bank\'s two morning text reports: the ACH Remittance Advice Detail report (debits sent) and the ACH Return Item report (bounces). It sorts each line to its deal, builds the bounce email that went to underwriting, and lets you review and post them to the deal ledgers. It replaces the Return ACH Report spreadsheet and the Debit Import CSV.',
  banks: 'Every deal\'s bank account and voided check, and which account is primary. It replaces the routing and account columns kept in the master ACH spreadsheet. A deal without an account can\'t be debited.',
  daily: 'The money in and money out report to run at the bank cut-off: what\'s being debited today, what cleared, what bounced and what goes out, by brand and by deal. It replaces putting the day\'s totals together by hand from the master ACH file.',
  changes: 'Every skip, change and account switch underwriting or accounting entered, deal by deal, with a calendar. These are applied to the daily ACH file automatically. It replaces the task page and emailed instructions kept off-platform.',
  bank: 'Post bank activity yourself: a spreadsheet with a Deal ID, date, amount and code (CLEARED, or a return code like R01 or R08) on each row. Use it for anything the morning reports don\'t cover, such as wires and checks.',
  ach: 'Pending debits and draws to fund, grouped into ACH files. Building a file assigns trace numbers; you upload it to the bank, then mark it sent. It replaces making NACHA files outside the portal.',
  payouts: 'This week\'s payout to each syndicator across all their deals, worked out from what was collected. It replaces the edited syndication report export from MCA Suite.',
  commissions: 'Broker commissions that are due now or from last week, ready to pay by NACHA file or mark paid. It replaces tracking commissions in a separate sheet.',
  journal: 'The accounting entries the portal records for every draw, payment, fee and payout, to export for the books. It replaces typing those entries into the ledger by hand.',
  letters: 'Zero balance letters, early payoff addendums and payoff letters on each brand\'s letterhead. It replaces filling in the Word letter templates.',
  settings: 'The bank details used to build NACHA files (company IDs, batch names, cut-off time), the bounce email list and month close. Set up once and change only when the bank does.',
};
const Kpi = ({ l, v, s }) => <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function banksFor(sb) {
  const { data } = await sb.from('bank_accounts').select('id,account_id,bank_name,routing,last4,is_primary,nickname').eq('active', true);
  return bankMap(data);
}

export default async function Accounting({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  if (!['owner', 'accounting'].includes(profile.role)) redirect('/admin');
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab : 'sheet';
  const { data: s } = await sb.from('ach_settings').select('*').eq('id', 1).single();
  const P = productOf(q), all = await loadAll(sb), list = onlyProduct(all, P);
  let body;
  if (tab === 'daily') body = await Daily({ sb, q, list, s });
  if (tab === 'bank') body = await Bank({ sb, q, list });
  if (tab === 'ach') body = await Ach({ sb, list, s });
  if (tab === 'journal') body = await Journal({ q, list, sb });
  if (tab === 'settings') body = await Settings({ sb, s, role: profile.role });
  if (tab === 'sheet') body = await Sheet({ sb, s });
  if (tab === 'morning') body = <MorningReports portalDeals={all.map(({ a }) => ({ id: a.id, dealId: a.dealId, name: a.name, nsfFee: a.nsfFee, payments: a.payments }))} />;
  if (tab === 'banks') body = await Banks({ sb, list });
  if (tab === 'funding') body = await FundingQueue({ sb, list, s, canEdit: true });
  if (tab === 'payouts') body = await WeeklyPayouts({ sb, list: all, q, today: todayNY() });
  if (tab === 'letters') body = <div className="card"><h2>Letters</h2><p className="sub">Zero balance letters, early payoff addendums and payoff letters on any brand's letterhead, including deals that aren't in the portal. Type the details, then Create letter. To file it under a portal deal (and let the merchant see it), pick the deal below; the deal page's Letters section also fills in the figures for you.</p><LetterForm brands={(await loadBrands(sb)).filter((b) => b.active !== false)}  deals={all.map(({ a }) => ({ id: a.id, label: `${a.dealId} · ${a.name}` }))} /></div>;
  if (tab === 'letters') body = <>{body}<Letterheads sb={sb} brands={(await loadBrands(sb)).filter((b) => b.active !== false)} role={profile.role} /></>;
  if (tab === 'changes') body = await DealChanges({ sb, list, userId: profile.id, mine: q.who === 'mine', base: `/admin/accounting?tab=changes${P ? `&p=${P}` : ''}`, q, canAdd: true });
  if (tab === 'commissions') body = await Commissions({ sb, list, q, today: todayNY(), canPay: true });
  return (<>
    <h1>Accounting</h1>
    <div className="sub">Post actual payments and returns, build ACH files, and export to Excel. Everything here feeds the same balances customers see.</div>
    <div style={{ marginTop: 10 }}><ProductFilter base="/admin/accounting" p={P} keep={{ tab }} /></div>
    <div className="tabs">{TABS.map(([k, l]) => <Link key={k} className={tab === k ? 'on' : ''} href={`/admin/accounting?${new URLSearchParams({ tab: k, ...(P ? { p: P } : {}) })}`}>{l}</Link>)}</div>
    {P && ['payouts', 'morning', 'sheet', 'settings'].includes(tab) && <div className="note small" style={{ marginBottom: 10 }}>{tab === 'payouts' ? 'Syndication payouts always cover both Line of credit and MCA: each syndicator gets one payout a week for all their deals.' : 'This tab covers both Line of credit and MCA.'}</div>}
    {HELP[tab] && <div className="sub small" style={{ margin: '0 0 10px', maxWidth: 900 }}>{HELP[tab]}</div>}
    {q.err && <div className="msg err" style={{ marginBottom: 12 }}>{q.err}</div>}
    {q.ok && <div className="msg ok" style={{ marginBottom: 12 }}>{q.ok}</div>}
    {body}
  </>);
}

export async function Daily({ sb, q, list, s }) {
  const D = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : todayNY(); const inc = q.inc !== '0';
  const R = dailyData(list, D, inc, await banksFor(sb), compute);
  const S = (k) => Math.round(R.deals.reduce((t, d) => t + d[k], 0) * 100) / 100;
  const shown = R.deals.filter((d) => d.any || q.all === '1');
  const debits = R.deals.filter((d) => d.debit > 0.004);
  const nRet = Object.keys(R.codes).filter((k) => k !== 'CLEARED').reduce((n, k) => n + R.codes[k].n, 0);
  const sheets = [
    { sheet: 'Summary', data: [['Daily cash report', D], ['Effective date for new items', R.E], [], ['Money in', ''], ['Cleared', S('cleared')], ['Bounced', -S('ret')], ['Still in process', S('inproc')], [],
      ['Money out / to initiate', ''], ['ACH debits to initiate', S('debit')], ['Draws to fund', -S('credit')], ['Net expected', Math.round((S('debit') - S('credit')) * 100) / 100]] },
    { sheet: 'By deal', data: [['Deal ID', 'Deal', 'Cleared', 'Bounced', 'Codes', 'In process', 'Debit to initiate', 'Draw to fund', 'Past due + fees', 'Bank'],
      ...R.deals.map((d) => [d.dealId, d.name, d.cleared, d.ret, d.retCodes, d.inproc, d.debit, d.credit, Math.round((d.past + d.fees) * 100) / 100, d.bank])] },
    { sheet: 'By code', data: [['Code', 'Meaning', 'Items', 'Amount'], ...Object.entries(R.codes).map(([k, v]) => [k, k === 'CLEARED' ? 'Cleared' : RCODES[k] || '', v.n, v.amt])] },
    { sheet: 'Detail', data: [['Section', 'Item', 'Deal ID', 'Deal', 'Code', 'Detail', 'Amount', 'Date', 'Reference / bank'], ...R.det] },
  ];
  return (<>
    <div className="card"><form className="row" style={{ alignItems: 'flex-end' }}>
      <input type="hidden" name="tab" value="daily" />
      <div><h2 style={{ margin: 0 }}>Daily cash report</h2><div className="sub small">Run it at the bank cut-off ({s?.cutoff || '14:30'}). <b>Money in</b>: what cleared and bounced on the report date. <b>To initiate</b>: ACH debits and draw credits for {fdate(R.E)}.</div></div>
      <div className="sp" />
      <div><label>Report date</label><input type="date" name="date" defaultValue={D} style={{ width: 'auto' }} /></div>
      <div><label>Debits include</label><select name="inc" defaultValue={inc ? '1' : '0'} style={{ width: 'auto' }}><option value="1">Scheduled + past due &amp; fees</option><option value="0">Scheduled only</option></select></div>
      <button className="btn">Run</button>
      <ExcelButton name={`Daily cash report ${D}`} sheets={sheets} />
    </form></div>
    <div className="grid g6" style={{ marginTop: 14 }}>
      <Kpi l="Cleared" v={money(S('cleared'))} s={plural(R.codes.CLEARED?.n || 0, 'payment')} />
      <Kpi l="Bounced" v={money(S('ret'))} s={plural(nRet, 'return')} />
      <Kpi l="Still in process" v={money(S('inproc'))} s="initiated, not settled" />
      <Kpi l="Debits to initiate" v={money(S('debit'))} s={'collect on ' + fdate(R.E)} />
      <Kpi l="Draws to fund" v={money(S('credit'))} s={'send on ' + fdate(R.E)} />
      <Kpi l="Net expected" v={money(Math.round((S('debit') - S('credit')) * 100) / 100)} s="debits less draw credits" />
    </div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(260px,1fr) 2fr', gap: 14, marginTop: 14 }}>
      <div className="card"><h3>Money in by code · {fdate(D)}</h3><table><thead><tr><th>Code</th><th>Meaning</th><th className="num">Items</th><th className="num">Amount</th></tr></thead><tbody>
        {Object.keys(R.codes).sort((x, y) => (x === 'CLEARED' ? -1 : y === 'CLEARED' ? 1 : x.localeCompare(y))).map((k) => <tr key={k}>
          <td><span className={'tag ' + (k === 'CLEARED' ? 'ok' : 'bad')}>{k}</span></td><td className="small">{k === 'CLEARED' ? 'Cleared' : RCODES[k] || ''}</td><td className="num">{R.codes[k].n}</td><td className="num">{money(R.codes[k].amt)}</td></tr>)}
        {!Object.keys(R.codes).length && <tr><td colSpan={4} className="empty">Nothing cleared or bounced on this date. Post the bank file under Bank activity.</td></tr>}
      </tbody></table></div>
      <div className="card"><h3>To initiate at the bank · effective {fdate(R.E)}</h3>
        <form action={initiateDebits}><input type="hidden" name="effective" value={R.E} />
          <table><thead><tr><th /><th>Deal ID</th><th>Deal</th><th>Type</th><th>Bank</th><th className="num">Amount</th></tr></thead><tbody>
            {debits.map((d) => <tr key={d.id}><td><input type="checkbox" name="ids" value={d.id} defaultChecked={d.okBank} style={{ width: 'auto' }} /><input type="hidden" name={'amt_' + d.id} value={d.debit} />{d.bankId && <input type="hidden" name={'bank_' + d.id} value={d.bankId} />}</td>
              <td className="mono">{d.dealId}</td><td>{d.name}</td>
              <td>Debit <span className="small sub">{d.sched > 0.004 ? money(d.sched) + ' scheduled' : ''}{inc && d.past + d.fees > 0.004 ? (d.sched > 0.004 ? ' + ' : '') + money(Math.round((d.past + d.fees) * 100) / 100) + ' past due/fees' : ''}{d.instr ? <div className="small" style={{ color: 'var(--accent, #2457c5)' }}>{d.instr}</div> : null}</span></td>
              <td>{d.okBank ? d.bank : <span className="tag bad">No valid bank account</span>}</td><td className="num">{money(d.debit)}</td></tr>)}
            {R.deals.flatMap((d) => d.credits.map((x) => <tr key={x.drawId}><td /><td className="mono">{d.dealId}</td><td>{d.name}</td><td>Credit · Draw {x.n}</td><td>{d.okBank ? d.bank : <span className="tag bad">No valid bank account</span>}</td><td className="num">−{money(x.net)}</td></tr>))}
            {!debits.length && !S('credit') && <tr><td colSpan={6} className="empty">Nothing to initiate for this date.</td></tr>}
          </tbody></table>
          {debits.length > 0 && <div className="row" style={{ marginTop: 10 }}><span className="sub small">Creates pending debits dated {fdate(R.E)} on each ticked deal (skips any already initiated). Draw credits are already queued in ACH batches. The All Debits sheet has the same columns as your master workbook (Debit Type such as "Daily Trueline-D"), and can be loaded on the Daily ACH file tab to build and check the NACHA file.</span><div className="sp" /><AllDebitsButton /><button className="btn p">Initiate checked debits</button></div>}
        </form>
      </div>
    </div>
    <BrandTotals rows={list.filter(({ a, c }) => a.status !== 'closed' && c.payoff > 0.004 && c.weeklyNow > 0.004).map(({ a, c }) => ({ debitType: debitTypeOf(a).label, amount: c.weeklyNow, active: true }))}
      title="All totals by brand" sub="every open deal's current payment (deal changes applied), like the workbook's All Totals tab" open={false} />
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
      <div className="row"><h3 style={{ margin: 0 }}>By deal</h3><div className="sp" />
        <Link className="small" href={`/admin/accounting?${new URLSearchParams({ tab: 'daily', date: D, inc: inc ? '1' : '0', all: q.all === '1' ? '0' : '1' })}`}>{q.all === '1' ? 'Hide deals with no activity' : 'Show deals with no activity'}</Link></div>
      <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Deal ID</th><th>Deal</th><th className="num">Cleared</th><th className="num">Bounced</th><th>Codes</th><th className="num">In process</th><th className="num">Debit to initiate</th><th className="num">Draw to fund</th><th className="num">Past due</th></tr></thead><tbody>
        {shown.map((d) => <tr key={d.id}><td className="mono"><Link href={`/admin/accounts/${d.id}`}>{d.dealId}</Link></td><td>{d.name}</td><td className="num">{d.cleared ? money(d.cleared) : '—'}</td><td className="num">{d.ret ? money(d.ret) : '—'}</td>
          <td>{d.retCodes && <span className="tag bad">{d.retCodes}</span>}</td><td className="num">{d.inproc ? money(d.inproc) : '—'}</td><td className="num">{d.debit > 0.004 ? money(d.debit) : '—'}</td><td className="num">{d.credit ? money(d.credit) : '—'}</td>
          <td className="num">{d.past + d.fees > 0.004 ? money(Math.round((d.past + d.fees) * 100) / 100) : '—'}</td></tr>)}
        {!shown.length && <tr><td colSpan={9} className="empty">No activity.</td></tr>}
        <tr style={{ fontWeight: 600 }}><td /><td>Total</td><td className="num">{money(S('cleared'))}</td><td className="num">{money(S('ret'))}</td><td /><td className="num">{money(S('inproc'))}</td><td className="num">{money(S('debit'))}</td><td className="num">{money(S('credit'))}</td><td className="num">{money(Math.round((S('past') + S('fees')) * 100) / 100)}</td></tr>
      </tbody></table>
    </div>
  </>);
}

export async function Bank({ sb, q, list }) {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  let hq = sb.from('bank_activity').select('*, bank_imports(file_name)').gte('act_date', from).order('act_date', { ascending: false }).limit(1000);
  if (q.deal) hq = hq.eq('account_id', q.deal);
  if (q.code === 'CLEARED') hq = hq.eq('code', 'CLEARED'); else if (q.code === 'RET') hq = hq.neq('code', 'CLEARED'); else if (q.code) hq = hq.eq('code', q.code);
  const { data: hist } = await hq;
  const accounts = list.map(({ a }) => ({ id: a.id, dealId: a.dealId, name: a.name, nsfFee: a.nsfFee, payments: a.payments }));
  const nm = Object.fromEntries(list.map(({ a }) => [a.id, a.name]));
  const H = hist || [];
  const pend = list.flatMap(({ a }) => a.payments.filter((p) => p.status === 'pending' && p.method === 'ACH').map((p) => ({ ...p, dealId: a.dealId })));
  return (<>
    <div className="card row" style={{ marginBottom: 14, alignItems: 'center' }}><div><b>{pend.length} ACH debit{pend.length === 1 ? '' : 's'} pending</b>
      <div className="sub small">Debits in a sent file clear by themselves once the return window passes with no return (Accounting → ACH settings). Returns posted here or from the morning reports reverse them, even after they've cleared.</div></div>
      <div className="sp" /><form action={clearNow}><button className="btn">Clear now</button></form></div>
    <BankImport accounts={accounts} />
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
      <form className="row"><input type="hidden" name="tab" value="bank" /><h3 style={{ margin: 0 }}>Bank activity history</h3><div className="sp" />
        <select name="deal" defaultValue={q.deal || ''} style={{ width: 'auto' }}><option value="">All deals</option>{list.map(({ a }) => <option key={a.id} value={a.id}>{a.dealId} {a.name}</option>)}</select>
        <select name="code" defaultValue={q.code || ''} style={{ width: 'auto' }}><option value="">Cleared + bounces</option><option value="CLEARED">Cleared only</option><option value="RET">Bounces only</option>{Object.keys(RCODES).map((k) => <option key={k}>{k}</option>)}</select>
        <input type="date" name="from" defaultValue={from} style={{ width: 'auto' }} /><button className="btn">Filter</button>
        <ExcelButton name="Bank activity" sheets={[{ sheet: 'Bank activity', data: [['Bank date', 'Deal ID', 'Deal', 'Amount', 'Code', 'Reason', 'Trace / reference', 'Applied to', 'File', 'Posted'],
          ...H.map((h) => [h.act_date, h.deal_id, nm[h.account_id] || '', Number(h.amount), h.code, h.code === 'CLEARED' ? '' : RCODES[h.code] || '', h.trace || '', h.applied || '', h.bank_imports?.file_name || '', h.created_at.slice(0, 10)])] }]} />
      </form>
      <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Bank date</th><th>Deal ID</th><th>Deal</th><th className="num">Amount</th><th>Code</th><th>Reason</th><th>Trace / ref</th><th>Applied to</th><th>File</th><th>Posted</th></tr></thead><tbody>
        {H.map((h) => <tr key={h.id}><td className="nw">{fdate(h.act_date)}</td><td className="mono">{h.deal_id}</td><td><Link href={`/admin/accounts/${h.account_id}`}>{nm[h.account_id] || '—'}</Link></td><td className="num">{money(Number(h.amount))}</td>
          <td><span className={'tag ' + (h.code === 'CLEARED' ? 'ok' : 'bad')}>{h.code}</span></td><td className="small">{h.code === 'CLEARED' ? '' : RCODES[h.code] || ''}</td><td>{h.trace}</td><td className="small">{h.applied}</td><td className="small">{h.bank_imports?.file_name}</td><td className="nw small">{fdate(h.created_at.slice(0, 10))}</td></tr>)}
        {!H.length && <tr><td colSpan={10} className="empty">No bank activity posted in this range.</td></tr>}
      </tbody></table>
    </div>
  </>);
}

export async function Ach({ sb, list, s }) {
  const banks = await banksFor(sb); const eff = nextBizDay(todayNY());
  const debits = [], credits = [];
  for (const { a, c } of list) {
    const b = banks[a.id] || { ok: false, label: '' };
    a.payments.filter((p) => p.status === 'pending' && (p.method || 'ACH') === 'ACH' && !p.batchId).forEach((p) => debits.push({ id: p.id, dealId: a.dealId, name: a.name, date: p.date, amount: p.amount, ok: b.ok, bank: b.label }));
    a.draws.filter((d) => !d.disbursed && !d.batchId).forEach((d) => credits.push({ id: d.id, dealId: a.dealId, name: a.name, date: d.date, amount: c.perDraw[d.id].net, n: a.draws.indexOf(d) + 1, ok: b.ok, bank: b.label }));
  }
  const { data: batches } = await sb.from('ach_batches').select('*').order('created_at', { ascending: false }).limit(100);
  return (<>
    <div className="card"><h2>New ACH file</h2>
      <p className="sub small">Pending ACH debits and draws waiting to be funded. Building a file assigns trace numbers and puts the items in a batch. Upload the file to the bank, then mark the batch sent.</p>
      <AchBuilder debits={debits} credits={credits} effective={eff} ready={settingsReady(s)} />
    </div>
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h3>Batches</h3>
      <table><thead><tr><th>Created</th><th>Effective</th><th className="num">Debits</th><th className="num">Credits</th><th>Status</th><th /></tr></thead><tbody>
        {(batches || []).map((b) => <tr key={b.id}><td className="nw">{fdate(b.created_at.slice(0, 10))}</td><td className="nw">{fdate(b.effective)}</td>
          <td className="num">{b.debit_count} · {money(Number(b.debit_total))}</td><td className="num">{b.credit_count} · {money(Number(b.credit_total))}</td>
          <td><span className={'tag ' + (b.status === 'sent' ? 'ok' : b.status === 'void' ? '' : 'warn')}>{b.status === 'created' ? 'Not sent yet' : b.status === 'sent' ? 'Sent' : 'Void'}</span></td>
          <td className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>{b.status !== 'void' && <BatchDownload id={b.id} />}
            {b.status === 'created' && <form action={markBatchSent}><input type="hidden" name="batch_id" value={b.id} /><button className="btn s p">Mark sent</button></form>}
            {b.status === 'created' && <form action={voidBatch}><input type="hidden" name="batch_id" value={b.id} /><ConfirmButton className="btn s d" message="Void this batch? Its items go back in the queue.">Void</ConfirmButton></form>}</td></tr>)}
        {!batches?.length && <tr><td colSpan={6} className="empty">No ACH batches yet.</td></tr>}
      </tbody></table>
    </div>
  </>);
}

export async function Journal({ q, list, sb }) {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : todayNY();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : new Date(Date.parse(to) - 30 * 864e5).toISOString().slice(0, 10);
  const rows = journalRows(list).filter((r) => r.date >= from && r.date <= to && (!q.deal || r.accountId === q.deal) && (!q.type || r.type === q.type));
  const S = (k) => Math.round(rows.reduce((t, r) => t + (r[k] || 0), 0) * 100) / 100;
  // Syndicator and broker activity: capital in/out, payouts (fees, float and management fees earned; their share of income), commissions paid.
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: payouts }, { data: contribs }, { data: bpays }, { data: funding }] = await Promise.all([
    sb.from('syndicators').select('*'), sb.from('brokers').select('*'), sb.from('participations').select('*'), sb.from('payouts').select('*'),
    sb.from('contribution_payments').select('*'), sb.from('broker_payments').select('*'), sb.from('funding_accounts').select('*')]);
  const sRows = syndicationRows(list, parts || [], synds || [], brokers || []).rows;
  const pAll = partnerGl({ payouts: payouts || [], contributions: contribs || [], brokerPayments: bpays || [], synds: synds || [], brokers: brokers || [], funding: funding || [],
    commissionShares: sRows.filter((r) => r.commShare > 0).map((r) => ({ date: r.drawDate, who: r.syndicator, ref: r.dealId, amount: r.commShare })) });
  const pGl = q.deal || (q.type && q.type !== 'Syndication') ? [] : pAll.filter((l) => l[0] >= from && l[0] <= to);
  const pBy = {}; for (const l of pGl) { const k = l[4] + ' ' + l[5].replace(/ \(.*\)$/, ''); const t = (pBy[k] ||= [0, 0]); t[0] += l[6]; t[1] += l[7]; }
  const gl = [...(q.type === 'Syndication' ? [] : glLines(rows)), ...pGl.map((l) => [l[0], '', l[1], l[2], l[3], l[4], l[5], l[6], l[7]])].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  const sumOf = (f, k) => Math.round(rows.filter(f).reduce((t, r) => t + (r[k] || 0), 0) * 100) / 100;
  const P = (k) => sumOf((r) => r.type === 'Payment' || r.type === 'Paydown', k), D = (k) => sumOf((r) => r.type === 'Draw' && r.status === 'Funded', k);
  return (<>
    <div className="card"><form className="row" style={{ alignItems: 'flex-end' }}><input type="hidden" name="tab" value="journal" />
      <div><label>From</label><input type="date" name="from" defaultValue={from} style={{ width: 'auto' }} /></div>
      <div><label>To</label><input type="date" name="to" defaultValue={to} style={{ width: 'auto' }} /></div>
      <div><label>Deal</label><select name="deal" defaultValue={q.deal || ''} style={{ width: 'auto' }}><option value="">All deals</option>{list.map(({ a }) => <option key={a.id} value={a.id}>{a.dealId} {a.name}</option>)}</select></div>
      <div><label>Type</label><select name="type" defaultValue={q.type || ''} style={{ width: 'auto' }}><option value="">All</option>{['Draw', 'Payment', 'Paydown', 'Return', 'Reversal', 'Discount credit', 'Fee billed', 'Syndication'].map((t) => <option key={t}>{t}</option>)}</select></div>
      <button className="btn">Filter</button><div className="sp" />
      <ExcelButton name={`Journal ${from} to ${to}`} sheets={[{ sheet: 'Journal', data: [['Date', 'Deal ID', 'Deal', 'Type', 'Memo', 'Reference', 'Amount', 'Cash in', 'Cash out', 'Principal / purchase price', 'Interest / discount', 'Fees', 'Status'],
        ...rows.map((r) => [r.date, r.dealId, r.name, r.type, r.memo, r.ref, r.amount, r.cashIn, r.cashOut, r.prin, r.fin, r.fee, r.status])] }]} />
      <ExcelButton name={`GL entries ${from} to ${to}`} label="Export GL entries" sheets={[{ sheet: 'GL', data: [['Date', 'Deal ID', 'Deal', 'Type', 'Reference', 'Account', 'Account name', 'Debit', 'Credit'], ...gl] }]} />
    </form></div>
    <div className="grid g6" style={{ marginTop: 14 }}>
      <Kpi l="Cash in" v={money(S('cashIn'))} /><Kpi l="Cash out (draws funded)" v={money(S('cashOut'))} />
      <Kpi l="Principal / purchase price" v={money(-P('prin'))} s="collected" /><Kpi l="Interest / discount" v={money(P('fin'))} s="collected" />
      <Kpi l="Fees collected" v={money(P('fee'))} s="from payments" /><Kpi l="Draw fees withheld" v={money(D('fee'))} s="at funding" />
    </div>
    {pGl.length > 0 && <div className="card" style={{ marginTop: 14 }}><h3>Syndicators and brokers in this period</h3>
      <table className="tight"><thead><tr><th>GL account</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead><tbody>
        {Object.entries(pBy).sort().map(([k, [dr, cr]]) => <tr key={k}><td>{k}</td><td className="num">{dr ? money(dr) : '—'}</td><td className="num">{cr ? money(cr) : '—'}</td></tr>)}</tbody></table>
      <div className="sub small" style={{ marginTop: 6 }}>Income: 4300 servicing fees, 4310 float fees, 4320 management fees. Expense: 5100 syndicators' share of finance income, 5200 broker commission (net of what syndicators fund), 5300 fixed-rate investor interest. 2400 is syndicator capital; 2410 is due to / from syndicators. Account numbers are placeholders; map them to your chart of accounts. These lines are included in Export GL entries.</div></div>}
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
      <table className="tight"><thead><tr><th>Date</th><th>Deal ID</th><th>Deal</th><th>Type</th><th>Memo</th><th className="num">Amount</th><th className="num">Cash in</th><th className="num">Cash out</th><th className="num">Principal</th><th className="num">Interest</th><th className="num">Fees</th><th>Status</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td className="nw">{fdate(r.date)}</td><td className="mono">{r.dealId}</td><td>{r.name}</td><td>{r.type}</td><td className="small">{r.memo}</td><td className="num">{money(r.amount)}</td>
          <td className="num">{r.cashIn ? money(r.cashIn) : '—'}</td><td className="num">{r.cashOut ? money(r.cashOut) : '—'}</td><td className="num">{r.prin ? money(r.prin) : '—'}</td><td className="num">{r.fin ? money(r.fin) : '—'}</td><td className="num">{r.fee ? money(r.fee) : '—'}</td><td className="small">{r.status}</td></tr>)}
        {!rows.length && <tr><td colSpan={12} className="empty">No entries in this range.</td></tr>}
      </tbody></table>
    </div>
  </>);
}

export async function Sheet({ sb, s }) {
  const [{ data: originators }, { data: files }] = await Promise.all([sb.from('ach_originators').select('*').order('code'), sb.from('ach_files').select('*').order('created_at', { ascending: false }).limit(30)]);
  return (<>
    <SheetToAch settings={s || {}} originators={originators || []} />
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h3>Files built here</h3>
      <table className="tight"><thead><tr><th>Built</th><th>Effective</th><th>Source</th><th>Batches</th><th className="num">Debits</th><th className="num">Total</th><th>Traces</th></tr></thead><tbody>
        {(files || []).map((f) => <tr key={f.id}><td className="nw">{new Date(f.created_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })}</td><td className="nw">{fdate(f.effective)}</td>
          <td className="small">{f.source}</td><td className="small">{(f.batches || []).map((b) => `${b.desc} ${b.count} · ${money(b.total)}`).join(' | ')}</td><td className="num">{f.entries}</td><td className="num">{money(Number(f.debit_total))}</td><td className="mono small">{f.first_trace}–{f.last_trace}</td></tr>)}
        {!files?.length && <tr><td colSpan={7} className="empty">No files built here yet.</td></tr>}
      </tbody></table></div>
  </>);
}

export async function Banks({ sb, list }) {
  const { data: banks } = await sb.from('bank_accounts').select('account_id, holder, bank_name, routing, last4, acct_type, voided_check_path').eq('active', true).eq('is_primary', true);
  const by = Object.fromEntries((banks || []).map((b) => [b.account_id, b]));
  const missing = list.filter(({ a }) => !by[a.id]?.routing || !by[a.id]?.last4).length;
  return (<div className="grid">
    <div className="card" style={{ overflowX: 'auto' }}><h3>Bank accounts on file</h3>
      <p className="sub small">{missing ? `${missing} deal${missing === 1 ? '' : 's'} can't be debited yet.` : 'Every deal has a bank account.'} Click a deal to add or change its account and upload the voided check.</p>
      <table className="tight"><thead><tr><th>Deal ID</th><th>Business</th><th>Holder</th><th>Bank</th><th>Routing</th><th>Account</th><th>Type</th><th>Voided check</th></tr></thead><tbody>
        {list.map(({ a }) => { const b = by[a.id]; return <tr key={a.id}><td className="mono"><Link href={`/admin/accounts/${a.id}#bank`}>{a.dealId}</Link></td><td><Link href={`/admin/accounts/${a.id}#bank`}>{a.name}</Link></td>
          {b?.routing ? <><td>{b.holder}</td><td>{b.bank_name}</td><td className="mono">{b.routing}</td><td className="mono">••{b.last4}</td><td>{b.acct_type}</td></> : <td colSpan={5}><span className="tag bad">No bank account</span></td>}
          <td>{b?.voided_check_path ? <span className="tag ok">On file</span> : <span className="tag warn">Missing</span>}</td></tr>; })}
      </tbody></table></div>
    <BankAccountImport />
  </div>);
}

export async function Settings({ sb, s, role }) {
  const [{ data: originators }, { data: brands }, { data: ps }] = await Promise.all([sb.from('ach_originators').select('*').order('code'), sb.from('brands').select('*').order('sort'), sb.from('portal_settings').select('*').eq('id', 1).maybeSingle()]);
  const { data: runs } = await sb.from('job_runs').select('*').order('ran_at', { ascending: false }).limit(6);
  const { data: closes } = await sb.from('book_closes').select('*').order('id', { ascending: false }).limit(8);
  const { data: bounces } = await sb.from('bounce_reports').select('*').order('id', { ascending: false }).limit(8);
  const closedThrough = closes?.[0]?.closed_through || null;
  const ids = [...new Set((closes || []).map((x) => x.created_by).filter(Boolean))];
  const { data: who } = ids.length ? await sb.from('profiles').select('id,email,full_name').in('id', ids) : { data: [] };
  const nameOf = Object.fromEntries((who || []).map((p) => [p.id, p.full_name || p.email]));
  const monthEnds = (() => { const out = [], t = todayNY(); let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1;   // ends of past months, newest first
    for (let i = 0; i < 18; i++) { if (m === 0) { y--; m = 12; } const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); out.push(last); m--; } return out; })();
  const canClose = monthEnds.filter((d) => !closedThrough || d > closedThrough), canReopen = monthEnds.filter((d) => closedThrough && d < closedThrough);
  const mName = (d) => new Date(d + 'T12:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const F = ({ n, l, hint, ...p }) => <div><label>{l}</label><input name={n} defaultValue={s?.[n] || ''} {...p} />{hint && <div className="sub small">{hint}</div>}</div>;
  return (<><div className="card" style={{ maxWidth: 820, marginBottom: 16 }}><h2>Month close</h2>
    <p><b>{closedThrough ? `Books are closed through ${fdate(closedThrough)}.` : 'No month is closed yet.'}</b></p>
    <p className="sub small">Once a month is closed, nothing dated in it can be added, changed or deleted: draws, payments and fees. Fix a mistake with a correction in the open month instead. The bank can still clear or bounce debits that were in process at month end; a late bounce posts on its return date. Only an owner can reopen a month.</p>
    {canClose.length > 0 && <form action={setBooksClose} className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
      <div><label>Close books through the end of</label><select name="through" defaultValue={canClose[0]}>{canClose.map((d) => <option key={d} value={d}>{mName(d)}</option>)}</select></div>
      <div style={{ flex: 1, minWidth: 200 }}><label>Note (optional)</label><input name="note" placeholder="e.g. Reconciled to bank statement" /></div>
      <ConfirmButton className="btn p" message="Close the books through this month? Records dated in it can't be changed afterwards unless an owner reopens it.">Close month</ConfirmButton></form>}
    {role === 'owner' && closedThrough && <form action={setBooksClose} className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap', marginTop: 12 }}>
      <div><label>Reopen (owner only): closed through</label><select name="through" defaultValue={canReopen[0] || 'none'}>{canReopen.map((d) => <option key={d} value={d}>{mName(d)}</option>)}<option value="none">Nothing closed (reopen all)</option></select></div>
      <div style={{ flex: 1, minWidth: 200 }}><label>Reason</label><input name="note" required placeholder="Why it's being reopened" /></div>
      <ConfirmButton message="Reopen these months? Records dated in them can be changed again until you close them again.">Reopen</ConfirmButton></form>}
    {closes?.length > 0 && <table className="tight" style={{ marginTop: 12 }}><thead><tr><th>When</th><th>Closed through</th><th>By</th><th>Note</th></tr></thead><tbody>
      {closes.map((x) => <tr key={x.id}><td className="small">{new Date(x.created_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })}</td>
        <td>{x.closed_through ? fdate(x.closed_through) : 'Nothing (reopened)'}</td><td className="small">{nameOf[x.created_by] || ''}</td><td className="small">{x.note || ''}</td></tr>)}</tbody></table>}
  </div>
  <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}><h2>Bounce report</h2>
    <p className="sub small">Load the bank's ACH Return Item report on Morning bank reports, and the bounce emails go out at the time below on business days (straight away if it's later than that), once per report. The full list goes to the addresses below; leave them blank to send to every Underwriting and Accounting login. Each underwriter also gets one email with only their deals: from the deal's underwriter email (Edit account) for portal deals, and from the routes below for the other brands' deals.</p>
    <form action={saveBounceSettings} className="grid g2" style={{ alignItems: 'end' }}>
      <div><label>Send bounce emails at</label><input name="bounce_run" type="time" defaultValue={s?.bounce_run || '08:30'} /></div><div />
      <div style={{ gridColumn: '1 / -1' }}><label>Send the full bounce report to (comma separated)</label><input name="bounce_emails" defaultValue={s?.bounce_emails || ''} placeholder="underwriting@trueline.capital, accounting@…" /></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Underwriter for each funder or brand (one per line: Funder: email, email)</label>
        <textarea name="bounce_routes" rows={5} defaultValue={s?.bounce_routes || ''} placeholder={'Epic: jordan@…\nOrange: underwriting@…\nFundova: …'} style={{ width: '100%' }} />
        <div className="sub small">Matched to the Funder column of the bounce report (Orange, Epic, Fundova, Swift, CapAsst, FantFnd, Mont…) or the company name.</div></div>
      <div><button className="btn">Save</button></div></form>
    {bounces?.length > 0 && <table className="tight" style={{ marginTop: 10 }}><thead><tr><th>Sent</th><th>Report</th><th className="num">Returns</th><th className="num">Total</th><th>To</th></tr></thead><tbody>
      {bounces.map((b) => <tr key={b.id}><td className="small">{new Date(b.created_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })}{b.manual ? ' (resent)' : ''}</td><td>{b.report_date ? fdate(b.report_date) : ''}</td><td className="num">{b.items}</td><td className="num">{money(Number(b.total))}</td><td className="small">{(b.sent_to || []).join(', ')}</td></tr>)}</tbody></table>}
  </div>
  <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}><h2>Customer payments</h2>
    <p className="sub small">When a customer says they'll wire or send an ACH, the portal shows them these instructions. Accounting and underwriting staff are emailed about every customer request; add any other addresses below.</p>
    <form action={savePortalSettings}>
      <label>Wire and ACH instructions shown to customers</label><textarea name="pay_instructions" rows={6} defaultValue={ps?.pay_instructions || ''} placeholder={'Bank: …\nABA routing: …\nAccount: …\nBeneficiary: Trueline Capital LLC\nReference: your account ID'} style={{ width: '100%' }} />
      <label>Also email these addresses (comma separated)</label><input name="notify_emails" defaultValue={s?.notify_emails || ''} placeholder="ops@trueline.capital" />
      <button className="btn" style={{ marginTop: 10 }}>Save</button></form></div>
    <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}><h2>Scheduled emails</h2>
    <p className="sub small">Sent to Accounting and Underwriting logins (and the extra addresses above), on business days, New York time. Bank holidays are skipped.</p>
    <form action={saveJobSettings} className="grid g2">
      <div><label>Scheduled emails</label><select name="jobs_on" defaultValue={s?.jobs_on === false ? 'no' : 'yes'}><option value="yes">On</option><option value="no">Off</option></select></div><div />
      <div><label>Same-day ACH reminder at</label><input name="sameday_run" type="time" defaultValue={s?.sameday_run || '10:30'} /><div className="sub small">What's due today and not yet in a file, plus the steps for the other brands' sheet</div></div>
      <div><label>Bank's same-day cut-off</label><input name="sameday_cutoff" type="time" defaultValue={s?.sameday_cutoff || '11:30'} /><div className="sub small">No reminder goes out after this</div></div>
      <div><label>Daily cash report at</label><input name="daily_run" type="time" defaultValue={s?.daily_run || '14:00'} /><div className="sub small">Before the regular cut-off ({s?.cutoff || '14:30'})</div></div>
      <div style={{ alignSelf: 'flex-end' }}><button className="btn p">Save</button></div>
    </form>
    <div className="row" style={{ gap: 8, marginTop: 10 }}>
      <form action={sendJobNow}><input type="hidden" name="job" value="sameday" /><button className="btn s">Send the same-day reminder now</button></form>
      <form action={sendJobNow}><input type="hidden" name="job" value="daily" /><button className="btn s">Send the daily cash report now</button></form></div>
    {runs?.length > 0 && <table className="tight" style={{ marginTop: 10 }}><thead><tr><th>Sent</th><th>Email</th><th>Result</th></tr></thead><tbody>
      {runs.map((r) => <tr key={r.job + r.run_date}><td>{new Date(r.ran_at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
        <td>{r.job === 'sameday' ? 'Same-day reminder' : r.job === 'bounces' ? 'Bounce emails' : 'Daily cash report'}</td><td className="small">{r.result}</td></tr>)}</tbody></table>}
    </div>
    <div className="card" style={{ maxWidth: 820 }}><h2>ACH settings</h2>
    <p className="sub small">From your bank's ACH (Treasury) agreement. Only Owner and Accounting can see or change these. Every change is in the audit log.</p>
    <form action={saveAchSettings} className="grid g2">
      <F n="odfi_name" l="Bank name (ODFI)" required maxLength={23} />
      <F n="odfi_routing" l="Bank routing number" required inputMode="numeric" maxLength={9} hint="9 digits; checked automatically" />
      <F n="origin_name" l="Company name (as the bank has it)" required maxLength={16} hint="16 characters max. Goes in the file header; each deal's debits and draws go in its brand's batch (Funder batches below)" />
      <F n="company_id" l="Company ID" required maxLength={10} hint="Usually 10 characters, often 1 + your EIN" />
      <F n="imm_origin" l="Immediate origin" maxLength={10} hint="Only if the bank gave one; otherwise the Company ID is used" />
      <div><label>Entry class (SEC code)</label><select name="sec" defaultValue={s?.sec || 'CCD'}><option value="CCD">CCD (business accounts)</option><option value="PPD">PPD (consumer accounts)</option><option value="WEB">WEB</option></select></div>
      <F n="debit_desc" l="Debit description" maxLength={10} hint="Shows on the customer's statement, 10 characters" />
      <F n="credit_desc" l="Draw credit description" maxLength={10} />
      <F n="cutoff" l="Bank cut-off time" type="time" />
      <F n="file_ref" l="File reference code" maxLength={8} hint="Last 8 characters of the file header; your bank's file uses 00000000" />
      <F n="next_trace" l="Next trace number" inputMode="numeric" hint="Trace numbers keep counting from file to file" />
      <div><label>Clear debits automatically</label><select name="auto_clear" defaultValue={s?.auto_clear === false ? 'no' : 'yes'}><option value="yes">Yes, when no return arrives</option><option value="no">No, only from bank activity</option></select></div>
      <div><label>Return window (business days)</label><input name="return_days" type="number" min="1" max="10" defaultValue={s?.return_days ?? 2} /><div className="sub small">Checked weekdays at 7:30 AM and 1:30 PM. A later return still reverses it.</div></div>
      <div><label>Addenda record on each debit</label><select name="addenda" defaultValue={s?.addenda === false ? 'no' : 'yes'}><option value="yes">Yes (as in your bank file)</option><option value="no">No</option></select></div>
      <div style={{ alignSelf: 'flex-end' }}><button className="btn p">Save ACH settings</button></div>
    </form>
    <h3 style={{ marginTop: 24 }}>Funder batches</h3>
    <p className="sub small">One batch per batch description in the daily debit sheet. Company name and ID go in that batch's header.</p>
    <table className="tight"><thead><tr><th>Batch description</th><th>Company name</th><th>Company ID</th><th>SEC</th><th /></tr></thead><tbody>
      {(originators || []).map((o) => <tr key={o.code}><td colSpan={5}><form action={saveOriginator} className="row" style={{ gap: 6 }}>
        <input name="code" defaultValue={o.code} readOnly style={{ width: 110 }} className="mono" /><input name="company_name" defaultValue={o.company_name} maxLength={16} style={{ width: 170 }} />
        <input name="company_id" defaultValue={o.company_id} maxLength={10} style={{ width: 130 }} className="mono" />
        <select name="sec" defaultValue={o.sec} style={{ width: 'auto' }}><option>CCD</option><option>PPD</option><option>WEB</option></select>
        <button className="btn s">Save</button><button className="btn s d" name="delete" value="1">Remove</button></form></td></tr>)}
      <tr><td colSpan={5}><form action={saveOriginator} className="row" style={{ gap: 6 }}>
        <input name="code" placeholder="e.g. TrlnPmt" maxLength={10} style={{ width: 110 }} /><input name="company_name" placeholder="Company name" maxLength={16} style={{ width: 170 }} />
        <input name="company_id" placeholder="Company ID" maxLength={10} style={{ width: 130 }} />
        <select name="sec" defaultValue="CCD" style={{ width: 'auto' }}><option>CCD</option><option>PPD</option><option>WEB</option></select><button className="btn s p">Add</button></form></td></tr>
    </tbody></table>
    <h3 style={{ marginTop: 24 }}>Brands</h3>
    <p className="sub small">Which funder batch each brand's debits go out under. A brand with no batch can't be debited until its company ID is added above. Owners only.</p>
    <table className="tight"><tbody>
      {(brands || []).map((b) => <tr key={b.code}><td colSpan={2}><form action={saveBrandBatch} className="row" style={{ gap: 6 }}>
        <input type="hidden" name="brand" value={b.code} /><span style={{ width: 170 }}>{b.name}</span>
        <select name="originator" defaultValue={b.originator || ''} style={{ width: 'auto' }}><option value="">No batch yet</option>
          {(originators || []).map((o) => <option key={o.code} value={o.code}>{o.code} · {o.company_name}</option>)}</select>
        <button className="btn s">Save</button></form></td></tr>)}
    </tbody></table>
  </div></>);
}

import Link from 'next/link';
import { bankAlerts, mergeRules, RULE_TEXT, DEFAULT_RULES } from '@/lib/bankalerts.mjs';
import { saveMonitorRules, reviewAlert } from './actions';

const DOT = { high: 'var(--bad)', medium: 'var(--warn)' };
const LABEL = { high: 'High', medium: 'Medium' };
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

// Latest review per deal + alert
export function reviewState(reviews) {
  const last = {};
  for (const r of reviews) { const k = `${r.account_id}|${r.alert_key}`; if (!last[k] || r.created_at > last[k].created_at) last[k] = r; }
  return last;
}

export function allAlerts(deals, banks, rules) {
  const out = [];
  for (const d of deals) { const b = banks[d.id]; if (b) for (const x of bankAlerts(b, rules)) out.push({ ...x, deal: d }); }
  return out;
}

const FIELD = { days: 'days', min: 'at least $', pct: '%', amount: '$', count: 'items' };
const fieldLabel = (k, f) => ({ newLender: { days: 'first seen in the last (days)' }, newFunding: { days: 'in the last (days)', min: 'deposit of at least ($)' },
  revenueDrop: { pct: 'down at least (%)' }, lowBalance: { amount: '7-day average below ($)' }, balanceDrop: { pct: 'down at least (%)' },
  negDays: { days: 'days below zero in 30, at least' }, returns: { count: 'returned items in 30 days, at least' }, share: { pct: 'share of deposits at least (%)' } }[k]?.[f] || FIELD[f]);

export default function BankAlerts({ deals, banks, saved, reviews, q, href, canEdit, savedBy }) {
  const rules = mergeRules(saved);
  const last = reviewState(reviews);
  const list = allAlerts(deals, banks, rules).map((x) => ({ ...x, rev: last[`${x.deal.id}|${x.key}`] }));
  const open = list.filter((x) => x.rev?.action !== 'reviewed'), done = list.filter((x) => x.rev?.action === 'reviewed');
  const t = q.t && RULE_TEXT[q.t] ? q.t : '';
  const shown = (q.rv ? done : open).filter((x) => !t || x.rule === t);
  const counts = Object.fromEntries(Object.keys(RULE_TEXT).map((k) => [k, open.filter((x) => x.rule === k).length]));
  const back = href({ ...(t ? { t } : {}), ...(q.rv ? { rv: '1' } : {}) }) + '#alerts';
  return (<div className="card" id="alerts" style={{ marginTop: 12 }}>
    <h2 style={{ marginBottom: 4 }}>Bank alerts</h2>
    <p className="sub small" style={{ marginTop: 0 }}>Drastic changes in a merchant's bank account: a new MCA or loan, a drop in deposits, low or negative balances, returned items. Checked each time the bank data refreshes. {Object.keys(banks).length ? 'Demo deals use sample data.' : ''}</p>
    <div className="grid g6" style={{ marginTop: 8 }}>
      <div className="card kpi"><div className="l">High</div><div className="v" style={{ color: 'var(--bad)' }}>{open.filter((x) => x.level === 'high').length}</div><div className="s">new lender, new funding, below zero</div></div>
      <div className="card kpi"><div className="l">Medium</div><div className="v" style={{ color: 'var(--warn)' }}>{open.filter((x) => x.level === 'medium').length}</div><div className="s">drops, low balance, returns</div></div>
      <div className="card kpi"><div className="l">Deals with alerts</div><div className="v">{new Set(open.map((x) => x.deal.id)).size}</div><div className="s">of {deals.length} open deals</div></div>
      <Link href={href({ rv: '1' }) + '#alerts'} style={{ textDecoration: 'none' }}><div className="card kpi"><div className="l">Reviewed</div><div className="v">{done.length}</div><div className="s">still true, already looked at</div></div></Link>
    </div>
    <div className="tabs small" style={{ marginTop: 10, flexWrap: 'wrap' }}>
      <Link className={!t && !q.rv ? 'on' : ''} href={href({}) + '#alerts'}>All open ({open.length})</Link>
      {Object.entries(RULE_TEXT).filter(([k]) => counts[k]).map(([k, v]) => <Link key={k} className={t === k && !q.rv ? 'on' : ''} href={href({ t: k }) + '#alerts'}>{v} ({counts[k]})</Link>)}
      <Link className={q.rv ? 'on' : ''} href={href({ rv: '1' }) + '#alerts'}>Reviewed ({done.length})</Link>
    </div>
    {!shown.length ? <p className="sub" style={{ marginTop: 10 }}>{q.rv ? 'Nothing reviewed yet.' : 'No open alerts.'}</p> :
    <table className="tight" style={{ marginTop: 8 }}><thead><tr><th></th><th>Deal</th><th>Alert</th><th>{q.rv ? 'Reviewed' : ''}</th></tr></thead>
      <tbody>{shown.map((x) => <tr key={x.deal.id + x.key}>
        <td><span title={LABEL[x.level]} style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: DOT[x.level] }} /></td>
        <td style={{ whiteSpace: 'nowrap' }}><Link href={`/admin/accounts/${x.deal.id}#bank-data`}><b>{x.deal.dealId}</b></Link> {x.deal.name}</td>
        <td><b>{x.title}</b><div className="sub small">{x.detail}</div>{x.rev?.action === 'reopened' && <div className="sub small">Put back by {x.rev.created_by_email} {when(x.rev.created_at)}</div>}</td>
        <td className="small" style={{ minWidth: 230 }}>{q.rv
          ? <>{x.rev.created_by_email} · {when(x.rev.created_at)}{x.rev.note && <div className="sub">“{x.rev.note}”</div>}
              <form action={reviewAlert} style={{ marginTop: 4 }}><input type="hidden" name="back" value={back} /><input type="hidden" name="account_id" value={x.deal.id} /><input type="hidden" name="alert_key" value={x.key} /><input type="hidden" name="action" value="reopened" /><button className="btn ghost small">Put back</button></form></>
          : <form action={reviewAlert} style={{ display: 'flex', gap: 6 }}><input type="hidden" name="back" value={back} /><input type="hidden" name="account_id" value={x.deal.id} /><input type="hidden" name="alert_key" value={x.key} /><input type="hidden" name="action" value="reviewed" />
              <input name="note" placeholder="Note (optional)" style={{ flex: 1, minWidth: 0 }} /><button className="btn small">Reviewed</button></form>}</td>
      </tr>)}</tbody></table>}
    <details className="fold" style={{ marginTop: 12 }} id="monitor-options"><summary><b>Monitoring options</b> <span className="sub small">· turn each alert on or off and set its threshold{savedBy ? ` · last changed by ${savedBy}` : ''}</span></summary>
      <form action={saveMonitorRules} style={{ marginTop: 10 }}><input type="hidden" name="back" value={href({}) + '#monitor-options'} />
        <table className="tight"><thead><tr><th>On</th><th>Alert</th><th>Threshold</th></tr></thead>
          <tbody>{Object.entries(DEFAULT_RULES).map(([k, d]) => <tr key={k}>
            <td><input type="checkbox" name={`${k}.on`} defaultChecked={rules[k].on} disabled={!canEdit} /></td>
            <td>{RULE_TEXT[k]}</td>
            <td className="small">{Object.keys(d).filter((f) => f !== 'on').map((f) => <label key={f} style={{ marginRight: 12, whiteSpace: 'nowrap' }}>{fieldLabel(k, f)} <input name={`${k}.${f}`} defaultValue={rules[k][f]} inputMode="decimal" style={{ width: 80 }} disabled={!canEdit} /></label>)}</td>
          </tr>)}</tbody></table>
        {canEdit ? <button className="btn" style={{ marginTop: 8 }}>Save monitoring options</button> : <p className="sub small">Only owner, accounting or underwriting can change these.</p>}
      </form></details>
  </div>);
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../../guard';
import { loadOne } from '@/lib/data';
import { updateDraw, deleteDraw } from '../../../../actions';
import { Money, Pct, RateTermFactor, ConfirmButton } from '@/app/inputs';
import { PER, freqOf } from '@/lib/engine.mjs';
import { money } from '@/lib/fmt';

export const dynamic = 'force-dynamic';

export default async function EditDraw({ params, searchParams }) {
  const { id, drawId } = await params; const q = await searchParams;
  const { sb } = await staffOnly();
  const r = await loadOne(sb, id);
  const i = r ? r.a.draws.findIndex((d) => d.id === drawId) : -1;
  if (i < 0) notFound();
  const d = r.a.draws[i], p = r.c.perDraw[d.id];
  return (<>
    <Link className="back" href={`/admin/accounts/${id}`}>← {r.a.name}</Link>
    <h1>Edit draw #{i + 1}</h1>
    <div className="sub">Payments already recorded are re-applied automatically after you save. {p.prinPaid > 0 && `${money(p.prinPaid)} of principal has been paid on this draw.`}</div>
    {q.err && <div className="err">{q.err}</div>}
    <form action={updateDraw} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <input type="hidden" name="account_id" value={id} /><input type="hidden" name="draw_id" value={d.id} />
      <div className="f2">
        <div><label>Amount</label><Money name="amount" required defaultValue={d.amount} /></div>
        <div><label>Draw date</label><input name="date" type="date" required defaultValue={d.date} /></div>
        <RateTermFactor rate={d.rate} term={d.term} per={PER[freqOf(r.a)]} />
        <div><label>Draw fee %</label><Pct name="fee" required defaultValue={(d.feePct * 100).toFixed(2)} /></div>
        <div><label>Note</label><input name="note" defaultValue={d.note || ''} /></div>
        <div><label>Funded</label><select name="disbursed" defaultValue={d.disbursed ? 'yes' : 'no'}><option value="no">Not yet</option><option value="yes">Yes</option></select></div>
        <div><label>Wire/ACH reference</label><input name="ref" defaultValue={d.disbursedRef || ''} /></div>
      </div>
      <button className="btn p" style={{ marginTop: 16 }}>Save draw</button>
    </form>
    <form action={deleteDraw} style={{ marginTop: 16 }}>
      <input type="hidden" name="account_id" value={id} /><input type="hidden" name="draw_id" value={d.id} />
      <ConfirmButton message="Delete this draw? Its payments will be re-applied to the other draws. The change is kept in the audit log.">Delete draw</ConfirmButton>
    </form>
  </>);
}

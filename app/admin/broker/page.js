import { ownerOnly } from '../owner';
import { loadPartner, BrokerView } from '@/app/partner-views';

export const dynamic = 'force-dynamic';

// Shows exactly what one broker sees. Read-only.
export default async function ViewBroker({ searchParams }) {
  const q = await searchParams;
  const { sb } = await ownerOnly();
  const { data: all } = await sb.from('brokers').select('id,name').order('name');
  const id = q.id || all?.[0]?.id;
  const data = id ? await loadPartner(sb, 'broker', id) : null;
  return (<>
    <form className="preview-bar row" method="get">
      <b>Broker portal</b><span>— what this broker sees:</span>
      <select name="id" defaultValue={id || ''} style={{ width: 'auto' }}>{(all || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <button className="btn s">Show</button>
    </form>
    {data ? <BrokerView data={data} broker={data.brokers.find((b) => b.id === id)} /> : <div className="card empty">No brokers yet. Add them under Syndication.</div>}
  </>);
}

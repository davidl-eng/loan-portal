import { ownerOnly } from '../owner';
import { loadPartner, SyndicatorView } from '@/app/partner-views';

export const dynamic = 'force-dynamic';

// Shows exactly what one syndicator sees. Read-only.
export default async function ViewSyndicator({ searchParams }) {
  const q = await searchParams;
  const { sb } = await ownerOnly();
  const { data: all } = await sb.from('syndicators').select('id,name').order('name');
  const id = q.id || all?.[0]?.id;
  const data = id ? await loadPartner(sb, 'syndicator', id) : null;
  return (<>
    <form className="preview-bar row" method="get">
      <b>Syndicator portal</b><span>— what this syndicator sees:</span>
      <select name="id" defaultValue={id || ''} style={{ width: 'auto' }}>{(all || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <button className="btn s">Show</button>
    </form>
    {data ? <SyndicatorView data={data} /> : <div className="card empty">No syndicators yet. Add them under Syndication.</div>}
  </>);
}

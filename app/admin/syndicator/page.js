import { ownerOnly } from '../owner';

export default async function Page() {
  await ownerOnly();
  return (<div className="card" style={{ maxWidth: 720 }}>
    <h1>Syndicator portal</h1>
    <p className="sub">Syndicators will see their share of each line or draw, contributions owed, weekly payouts and their portfolio, deal by deal and in total.</p>
    <p className="sub">This part is being moved over from the demo next. Once it's live, this tab will show the portal exactly as they see it, for any one of them you pick.</p>
  </div>);
}

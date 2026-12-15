import { ownerOnly } from '../owner';

export default async function Page() {
  await ownerOnly();
  return (<div className="card" style={{ maxWidth: 720 }}>
    <h1>Broker portal</h1>
    <p className="sub">Brokers will see their deals, upfront and trailing commissions with paid/pending status, and a form to submit new deals.</p>
    <p className="sub">This part is being moved over from the demo next. Once it's live, this tab will show the portal exactly as they see it, for any one of them you pick.</p>
  </div>);
}

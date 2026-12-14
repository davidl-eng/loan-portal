import Link from 'next/link';
import { createAccount } from '../../actions';
import AccountFields from '../../account-fields';

export default async function NewAccount({ searchParams }) {
  const q = await searchParams;
  return (<>
    <Link className="back" href="/admin">← Portfolio</Link>
    <h1>New account</h1>
    <div className="sub">A Deal ID (LOC-…) is assigned automatically.</div>
    {q.err && <div className="err">{q.err}</div>}
    <form action={createAccount} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <AccountFields />
      <button className="btn p" style={{ marginTop: 16 }}>Create account</button>
    </form>
  </>);
}

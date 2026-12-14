import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';

export default async function NoAccess() {
  const { user } = await whoami();
  return (<>
    <Header who={user?.email} />
    <main><div className="card login">
      <h1>Your login is set up</h1>
      <p className="sub">An administrator still needs to give your login access to an account. You'll be able to see it here once that's done.</p>
    </div></main>
  </>);
}

import Header from '@/app/header';
import { staffOnly } from './guard';
import Switcher from './switcher';

export default async function AdminLayout({ children }) {
  const { user, profile } = await staffOnly();
  const owner = profile.role === 'owner';
  return (<>
    <Header links={[['/admin', 'Portfolio'], ['/admin/accounts/new', 'New account'], ['/admin/syndication', 'Syndication'], ['/admin/instructions', 'Deal changes'], ['/admin/bank-monitor', 'Bank monitor'], ...(profile.role === 'accounting' ? [['/admin/accounting', 'Accounting']] : []), ...(owner ? [['/admin/people', 'People']] : [])]} who={`${user.email} · ${profile.role}`} />
    <main>
      {owner && <div style={{ marginBottom: 18 }}><Switcher /></div>}
      {children}
    </main>
  </>);
}

import Header from '@/app/header';
import { staffOnly } from './guard';

export default async function AdminLayout({ children }) {
  const { user, profile } = await staffOnly();
  return (<>
    <Header links={[['/admin', 'Portfolio'], ['/admin/accounts/new', 'New account']]} who={`${user.email} · ${profile.role}`} />
    <main>{children}</main>
  </>);
}

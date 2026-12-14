import Header from '@/app/header';
import { staffOnly } from './guard';

export default async function AdminLayout({ children }) {
  const { user, profile } = await staffOnly();
  return (<>
    <Header links={[['/admin', 'Portfolio'], ['/admin/accounts/new', 'New account'], ...(profile.role === 'owner' ? [['/admin/people', 'People']] : [])]} who={`${user.email} · ${profile.role}`} />
    <main>{children}</main>
  </>);
}

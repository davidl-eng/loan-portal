'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Owner-only: jump between the staff side and what customers, syndicators and brokers see.
export default function Switcher() {
  const p = usePathname();
  const tabs = [['/admin', 'Admin'], ['/admin/accounting', 'Accounting'], ['/admin/instructions', 'Deal changes'], ['/admin/view', 'Customer view'], ['/admin/syndicator', 'Syndicator portal'], ['/admin/broker', 'Broker portal']];
  const on = (href) => href === '/admin' ? !tabs.slice(1).some(([h]) => p.startsWith(h)) : p.startsWith(href);
  return <div className="seg" style={{ marginLeft: 0 }}>{tabs.map(([href, label]) =>
    <Link key={href} href={href} className={on(href) ? 'on' : ''}>{label}</Link>)}</div>;
}

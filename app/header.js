import Link from 'next/link';
import { COMPANY } from '@/lib/config';

export default function Header({ links = [], who, brand }) {
  return (
    <header><div className="hwrap">
      <div className="logo"><i />{brand || COMPANY}</div>
      <nav className="hlinks">
        {links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
        {who && <span className="sub small">{who}</span>}
        <form action="/signout" method="post" className="inline"><button className="btn s">Sign out</button></form>
      </nav>
    </div></header>
  );
}

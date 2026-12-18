import Link from 'next/link';

// All · Line of credit · MCA, for pages that cover both products (Syndication, Accounting).
export const productOf = (q) => (q.p === 'loc' || q.p === 'mca' ? q.p : null);
export const onlyProduct = (list, p) => (p ? list.filter((r) => (r.a.product || 'loc') === p) : list);
export default function ProductFilter({ base, p, keep = {} }) {
  const href = (v) => `${base}?${new URLSearchParams({ ...keep, ...(v ? { p: v } : {}) })}`;
  return <div className="seg" style={{ marginLeft: 0 }}>{[[null, 'All'], ['loc', 'Line of credit'], ['mca', 'MCA']].map(([v, l]) =>
    <Link key={l} href={href(v)} className={p === v ? 'on' : ''}>{l}</Link>)}</div>;
}

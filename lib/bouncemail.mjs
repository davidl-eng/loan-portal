// Who gets which bounces. Pure, so it can be tested: the full list gets every row; each portal deal's underwriter
// gets their deals; each funder/brand route ("Epic: a@x.com") gets the rows of that funder or company.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const emailsIn = (s) => [...new Set(String(s || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)))];
export function parseRoutes(text) {
  const out = [];
  for (const line of String(text || '').split(/\n/)) {
    const m = line.match(/^\s*([^:]+?)\s*:\s*(.+)$/); if (!m) continue;
    const to = emailsIn(m[2]); if (to.length) out.push({ name: m[1].trim().toLowerCase(), to });
  }
  return out;
}
// accts: [{deal_id, underwriter_email}] · full: emails getting everything · routes: parseRoutes(...)
export function splitBounces(rows, { full = [], accts = [], routes = [] }) {
  const byDeal = {}; for (const a of accts) for (const e of emailsIn(a.underwriter_email)) (byDeal[String(a.deal_id).toUpperCase()] ||= []).push(e);
  const per = {};
  for (const r of rows) {
    const who = new Set(byDeal[String(r.id || '').toUpperCase()] || []);
    const keys = [r.funder, r.company].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
    for (const rt of routes) if (keys.some((k) => k === rt.name || k.startsWith(rt.name))) rt.to.forEach((e) => who.add(e));
    for (const e of who) if (!full.includes(e)) (per[e] ||= []).push(r);
  }
  return { full, per };
}

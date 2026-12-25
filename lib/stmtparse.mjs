// Reads a business bank statement's summary: the month it covers and its total deposits (credits).
// Only the summary line is used, never the transactions, and nothing else from the statement is kept.

const MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monIdx = (s) => MON.findIndex((m) => m.startsWith(String(s).toLowerCase().slice(0, 3)));
const cents = /\$?\s?(\d{1,3}(?:,\d{3})+|\d+)?\.\d{2}\b/g;
const amt = (s) => Number(String(s).replace(/[$,\s]/g, ''));

// A bank statement: has a beginning/previous balance and an ending balance (or a deposits line), and isn't an application.
export function isStatement(text) {
  const t = String(text);
  return /(beginning|previous|opening|starting|prior)\s+balance/i.test(t) && /(ending|closing|new|current)\s+balance|deposits|credits|additions/i.test(t)
    && !/merchant\s+(cash\s+)?advance\s+application|application\s+for\s+funding|business\s+information\s+legal/i.test(t);
}

// Summary labels for the month's total credits, most specific first. The total is the first cents amount after the label.
const LABELS = [
  /total\s+deposits\s+(?:and|&)\s+(?:other\s+)?(?:credits|additions)/i, /deposits\s+(?:and|&)\s+other\s+(?:credits|additions)/i,
  /deposits\s*(?:\/|and|&)\s*(?:credits|additions)/i, /total\s+(?:deposits|credits|additions)/i, /(?:^|\s)credits\s*\(\+\)/i,
  /(?:^|\s{2,})(?:\d+\s+)?deposits(?:\s+posted)?(?=\s{2,}|\s+\d)/i, /(?:^|\s{2,})(?:\d+\s+)?credits(?=\s{2,}|\s+\d)/i,
];

export function statementDeposits(lines) {
  const top = lines.slice(0, 160);
  for (const re of LABELS) for (const line of top) {
    const m = line.match(re); if (!m) continue;
    const after = line.slice(m.index + m[0].length);
    // skip a count ("14 Deposits/Credits 95,653.25" or "Deposits and Additions  11  6,522.24"): cents amounts only
    const hit = [...after.matchAll(cents)][0];
    if (hit && /\d/.test(hit[0]) && amt(hit[0]) > 0) return { total: amt(hit[0]), label: m[0].trim().replace(/^\d+\s+/, '') };
  }
  return tableDeposits(top);
}

// A summary table: headings on one line ("BEGINNING BALANCE | NUMBER OF DEPOSITS | DEPOSIT AMOUNT | ..."), figures on a line
// below. The deposits figure is the one in the deposit column (not the "number of" column).
function tableDeposits(top) {
  const cols = (l) => l.trim().split(/\s{2,}/);
  for (let i = 0; i < top.length; i++) {
    const h = cols(top[i]); if (h.length < 3) continue;
    const idx = h.findIndex((c) => /^(total\s+)?(deposits?|credits?|additions)(\s*(\/|and|&)\s*(other\s+)?(credits?|additions))?(\s+amount)?$/i.test(c.trim()));
    if (idx < 0 || /number|count|#/i.test(h[idx])) continue;
    for (let j = i + 1; j < Math.min(top.length, i + 8); j++) {
      const v = cols(top[j]);
      if (v.length >= h.length - 1 && v.filter((x) => /\.\d{2}$/.test(x)).length >= 2 && v[idx] && /^\$?[\d,]+\.\d{2}$/.test(v[idx].trim()))
        return { total: amt(v[idx]), label: h[idx].trim() + ' (summary table)' };
    }
  }
  return null;
}

// The month the statement covers: the end of its period, else the ending/beginning balance date, else the file name.
export function statementMonth(lines, fileName = '') {
  const t = lines.slice(0, 80).join('\n');
  const yr = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y));
  const iso = (y, m) => `${yr(y)}-${String(m + 1).padStart(2, '0')}`;
  // a period "October 01 thru November 01" or "October 31 through November 30": the month holding its middle
  const mid = (y1, m1, d1, y2, m2, d2) => { const a = Date.UTC(yr(y1), m1, d1), b = Date.UTC(yr(y2), m2, d2); const c = new Date((a + b) / 2); return iso(c.getUTCFullYear(), c.getUTCMonth()); };
  let m = t.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\s*(?:through|thru|to|-|–)\s*([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m && monIdx(m[1]) >= 0 && monIdx(m[4]) >= 0) return mid(m[3], monIdx(m[1]), +m[2], m[6], monIdx(m[4]), +m[5]);
  m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*(?:through|thru|to|-|–)\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
  if (m) return mid(m[3], m[1] - 1, +m[2], m[6], m[4] - 1, +m[5]);
  m = t.match(/this\s+statement[:\s]+([A-Za-z]{3,9})\.?\s+\d{1,2},?\s+(\d{4})/i);
  if (m && monIdx(m[1]) >= 0) return iso(m[2], monIdx(m[1]));
  m = t.match(/(?:ending|closing)\s+balance\s+(?:on|as\s+of)\s+([A-Za-z]{3,9})\.?\s+\d{1,2},?\s+(\d{4})/i) || t.match(/statement\s+(?:period\s+)?(?:ending|end date|date)[:\s]+([A-Za-z]{3,9})\.?\s+\d{1,2},?\s+(\d{4})/i);
  if (m && monIdx(m[1]) >= 0) return iso(m[2], monIdx(m[1]));
  m = t.match(/(?:ending|closing)\s+balance\s+(?:on|as\s+of)\s+(\d{1,2})\/\d{1,2}\/(\d{2,4})/i) || t.match(/statement\s+(?:period\s+)?(?:ending|end date|date)[:\s]+(\d{1,2})\/\d{1,2}\/(\d{2,4})/i);
  if (m) return iso(m[2], Number(m[1]) - 1);
  m = t.match(/(?:beginning|previous|opening)\s+balance\s+(?:on|as\s+of)\s+([A-Za-z]{3,9})\.?\s+\d{1,2},?\s+(\d{4})/i);
  if (m && monIdx(m[1]) >= 0) return iso(m[2], monIdx(m[1]));
  const f = String(fileName).match(/(?:^|[^a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?[\s_-]*(20\d{2}(?!\d)|2\d(?!\d))?/i);
  if (f) { const y = f[2] ? yr(f[2]) : null; return y ? iso(y, monIdx(f[1])) : `?-${String(monIdx(f[1]) + 1).padStart(2, '0')}`; }
  return null;
}

export function readStatement(lines, fileName = '') {
  const dep = statementDeposits(lines);
  return dep ? { month: statementMonth(lines, fileName), deposits: dep.total, label: dep.label } : null;
}

// Average monthly revenue from several statements: statements for the same month (two accounts) are added together,
// then the months are averaged. Month-to-date statements are left out.
export function averageRevenue(stmts) {
  const full = stmts.filter((s) => s && s.deposits > 0 && !s.mtd);
  if (!full.length) return null;
  const byMonth = {};
  for (const s of full) { const k = s.month || s.file; byMonth[k] = (byMonth[k] || 0) + s.deposits; }
  const vals = Object.values(byMonth);
  return { average: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 100) / 100, months: vals.length };
}

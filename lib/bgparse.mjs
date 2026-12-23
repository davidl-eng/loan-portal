// Finds business entities (LLCs, corporations, partnerships, trusts…) named in a background report, as suggestions
// for a deal's cross-collateral / entity guarantor list. Reads only entity names and a status word on the same line:
// no SSNs, dates of birth or other personal details are kept.
const SUFFIX = String.raw`(?:L\.?\s?L\.?\s?C\.?|INC(?:ORPORATED)?\.?|CORP(?:ORATION)?\.?|COMPANY|CO\.|L\.?P\.?|L\.?L\.?P\.?|P\.?L\.?L\.?C\.?|LTD\.?|LIMITED|HOLDINGS|TRUST|PARTNERSHIP|ENTERPRISES)`;
const WORD = String.raw`[A-Z0-9][A-Za-z0-9&'’.\-]*`;
const RX = new RegExp(String.raw`((?:${WORD}\s+){0,7}?${WORD},?\s+${SUFFIX}(?:,?\s+${SUFFIX})?)(?![A-Za-z])`, 'g');
const NOT_ENTITY = /^(LEXISNEXIS|LEXIS NEXIS|THOMSON REUTERS|TRANSUNION|TRANS UNION|EXPERIAN|EQUIFAX|TLO|IDI|ACCURINT|MICROBILT|CLEAR|DATAFACTZ|FICO|INTERNAL REVENUE)\b/;
const LABEL = /^(?:(?:BUSINESS|COMPANY|ENTITY|EMPLOYER|CORPORATE|REGISTERED|AGENT|FILING|OWNER|NAME|DEBTOR|SECURED PARTY|CREDITOR|PLAINTIFF|DEFENDANT|ASSOCIATED|AFFILIATION|AFFILIATIONS|LEGAL|DBA|AKA|OF|AND|THE|SUBJECT|POSSIBLE|ASSOCIATES?|OFFICER|DIRECTOR|MANAGER|MEMBER|PRESIDENT|PRINCIPAL)\s*[:#-]?\s+)+/i;
const STATUS = /\b(ACTIVE|INACTIVE|DISSOLVED|REVOKED|FORFEITED|SUSPENDED|CANCELLED|CANCELED|WITHDRAWN|IN GOOD STANDING|DELINQUENT)\b/i;

export const normEntity = (s) => String(s || '').toUpperCase().replace(/[’']/g, '').replace(/\bL\.?\s?L\.?\s?C\.?(?![A-Z])/g, 'LLC').replace(/\bINCORPORATED\b/g, 'INC').replace(/\bCORPORATION\b/g, 'CORP')
  .replace(/\bP\.?L\.?L\.?C\.?(?![A-Z])/g, 'PLLC').replace(/\bL\.?L\.?P\.?(?![A-Z])/g, 'LLP').replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/^[\s,;:#-]+|[\s,;:]+$/g, '').trim();

export function findEntities(lines, exclude = []) {
  if (isClear(lines)) return findClearEntities(lines, exclude);
  const skip = new Set(exclude.filter(Boolean).map(normEntity));
  const found = new Map();
  for (const line of lines || []) {
    const segs = String(line).split(/\s{3,}|\t|\|/), lineStatus = (String(line).match(STATUS) || [])[1];
    for (const seg of segs) {
      const status = (seg.match(STATUS) || [])[1] || (segs.length <= 4 ? lineStatus : '');
      for (const m of seg.matchAll(RX)) {
        let name = tidy(m[1].replace(LABEL, ''));
        if (!name || name.length < 4 || name.length > 90 || !/[A-Za-z]{2}/.test(name.replace(new RegExp(SUFFIX + '$', 'i'), ''))) continue;
        if (/\d{3}-\d{2}-\d{4}|\d{9}/.test(name)) continue; // never keep anything that looks like an SSN
        const key = normEntity(name);
        if (NOT_ENTITY.test(key) || skip.has(key) || /^(LLC|INC|CORP|CO|LP|LLP|PLLC|LTD|TRUST|COMPANY|HOLDINGS)$/.test(key)) continue;
        const prev = found.get(key);
        if (prev) { prev.count++; if (!prev.status && status) prev.status = status.toUpperCase(); }
        else found.set(key, { name: key, count: 1, status: status ? status.toUpperCase() : '' });
      }
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 60);
}

// ---- Thomson Reuters CLEAR reports (person or business) ----
// CLEAR lists every business the subject touches: their own companies, but also lenders on their mortgages, UCC secured
// parties, businesses at the same address and so on. For guarantors only the sections tying a business to the subject
// are read: Work Affiliations, Executive Affiliations and Corporate Filings (with state, status and entity type).
export const isClear = (lines) => (lines || []).some((l) => /^Report Section Summary$/.test(String(l).trim())) && (lines || []).some((l) => /^Quick Analysis Flags/.test(String(l).trim()));
const KEEP = new Set(['Subject', 'Work Affiliations', 'Executive Affiliations', 'Corporate Filings']);
const NOISE = /^(Page \d+ of \d+|The data provided to you|or for any other purpose|Individual Report \||Business Report \||com$)/;
const ADDRESSY = /\b[A-Z]{2},?\s+\d{5}(-\d+)?$|^\d+\s+\S+/;
export function findClearEntities(lines, exclude = []) {
  const L = (lines || []).map((l) => String(l).trim());
  // section names: from the table of contents and the section summary ("Corporate Filings (2)")
  const heads = new Set(['Subject', 'Work Affiliations', 'Executive Affiliations', 'Corporate Filings', 'UCC Filings', 'Business Overview', 'Report Section Summary']);
  const toc = L.findIndex((l) => l === 'Table of Contents');
  for (let i = toc + 1; toc >= 0 && i < L.length && !/^Page \d+ of/.test(L[i]); i++) if (/^[A-Z][\w &'/,()-]+$/.test(L[i])) heads.add(L[i]);
  for (const l of L) { const m = l.match(/^([A-Z][\w &'/,-]+?) \(\d+\)$/); if (m) heads.add(m[1]); }
  const skip = new Set(exclude.filter(Boolean).map(normEntity)), out = new Map();
  const put = (raw, meta = {}) => {
    const name = tidy(String(raw).split(/\s{3,}/)[0]); const key = normEntity(name);
    if (!key || key.length < 4 || /\d{3}-\d{2}-\d{4}|\d{9}/.test(key) || NOT_ENTITY.test(key) || skip.has(key) || !/[A-Z]{2}/.test(key) || ADDRESSY.test(key)) return;
    if (!new RegExp('[A-Z]{2}').test(key.replace(new RegExp('\\b' + SUFFIX + '|\\bLIMITED LIABILITY\\b|\\bDOMESTIC\\b|\\bFOREIGN\\b', 'gi'), ''))) return;   // a wrapped "COMPANY" or "LIMITED LIABILITY CO" is not a name
    const p = out.get(key) || { name: key, count: 0, status: '', state: '', type: '' };
    p.count++; for (const k of ['status', 'state', 'type']) if (!p[k] && meta[k]) p[k] = meta[k];
    out.set(key, p);
  };
  const val = (from, to, k) => { for (let j = from; j < to; j++) { const m = L[j].match(new RegExp('(?:^|\\s)' + k + ':\\s+(.+?)(?=\\s{2,}|\\s+[A-Z][a-z]+(?: [A-Z]?[a-z]+)*:(?:\\s|$)|$)')); if (m) return m[1].trim(); } return ''; };
  let sec = '', inWork = false;
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; if (!l || NOISE.test(l)) continue;
    if (heads.has(l)) { sec = l; inWork = false; continue; }
    if (!KEEP.has(sec)) continue;
    if (sec === 'Corporate Filings') {   // one entity per filing: its name sits just above (or as "Business Name:")
      if (!/^Filing Date:/.test(l)) continue;
      let name = '';
      for (let k = i - 1; k >= Math.max(0, i - 7) && !name; k--) {
        const m = L[k].match(/^Business Name:\s*(.+)$/); if (m) { name = m[1]; break; }
        if (/^Corporation Address:/.test(L[k]) && k > 0) { name = L[k - 1]; break; }
      }
      if (!name) { const prev = L.slice(Math.max(0, i - 3), i).reverse().find((x) => x && !NOISE.test(x) && !/:/.test(x) && !/^Corporate Record$/.test(x)); name = prev || ''; }
      let end = L.findIndex((x, j) => j > i && /^Filing Date:/.test(x)); if (end < 0) end = Math.min(L.length, i + 30);
      if (name) put(name.replace(/^Business Name:\s*/, ''), { state: val(i, end, 'State of Incorporation'), status: val(i, end, 'Status'), type: val(i, end, 'Business Type') });
      continue;
    }
    if (sec === 'Subject') { if (/^WORK AFFILIATIONS$/.test(l)) { inWork = true; continue; } if (!inWork || /^Business\s+Title/.test(l)) continue; }
    const next = L.slice(i + 1, i + 4).find((x) => x && !NOISE.test(x)) || '';
    if (sec === 'Executive Affiliations' && /^Business Address/.test(next)) { put(l); continue; }
    if (/:/.test(l)) continue;   // a "Label: value" line is a detail, not a business
    if (new RegExp(SUFFIX + '\\s*$', 'i').test(l.split(/\s{3,}/)[0])) put(l);
  }
  // "GDC CONSTRUCTION" next to "GDC CONSTRUCTION INC" is the same business: keep the full legal name
  const bare = (k) => k.replace(new RegExp('[ ,]+' + SUFFIX + '$', 'i'), '').trim();
  for (const k of [...out.keys()]) if (bare(k) === k && [...out.keys()].some((o) => o !== k && bare(o) === k)) out.delete(k);
  return [...out.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 40);
}

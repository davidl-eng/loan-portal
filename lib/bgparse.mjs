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

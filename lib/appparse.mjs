// Reads a business application into account fields. Input: label/value pairs found in the PDF (from form
// fields, or "Label: value" text), each with an owner section number (0 = business, 1 = first owner, 2 = second).
// Never returns SSNs, dates of birth or ID numbers: those labels are skipped and SSN-shaped values dropped.

const SKIP = /\b(ssn|s\.s\.n|social\s*security|soc\.?\s*sec|date\s*of\s*birth|birth\s*date|d\.?o\.?b|driver'?s?\s*lic|license\s*(no|number|#)|credit\s*score|fico|signature|sign\s*here|routing|account\s*(no|number|#))/i;
const SSN = /\b\d{3}-?\d{2}-?\d{4}\b/;
const B = [ // business fields: [key, label pattern]
  ['dba', /\bd\.?\s*b\.?\s*a\b|doing\s*business\s*as|trade\s*name/i],
  ['legal_name', /legal\s*(business\s*|company\s*|entity\s*)?name|business\s*legal\s*name|(company|corporate|business)\s*name|merchant\s*name|applicant\s*name/i],
  ['ein', /federal\s*tax\s*id|tax\s*id|\bf?ein\b|\btin\b|employer\s*id/i],
  ['entity_type', /entity\s*type|type\s*of\s*entity|legal\s*(entity|structure)|business\s*(structure|entity)|incorporat(ed|ion)\s*type/i],
  ['industry', /industry|type\s*of\s*business|nature\s*of\s*business|business\s*type|description\s*of\s*business|products?\s*\/?\s*services?/i],
  ['start_date', /(date\s*)?(business\s*)?(start(ed)?|established|incorporat(ed|ion)|inception|opened)(\s*date)?|years?\s*in\s*business|time\s*in\s*business/i],
  ['monthly_revenue', /monthly\s*(gross\s*)?(revenue|sales|deposits|income)|average\s*monthly|gross\s*monthly/i],
  ['annual_revenue', /annual\s*(gross\s*)?(revenue|sales)|yearly\s*(revenue|sales)|gross\s*annual/i],
  ['requested', /amount\s*requested|requested\s*amount|funding\s*(amount\s*)?requested|amount\s*of\s*(funding|credit|line)|requested\s*(line|funding)|loan\s*amount|desired\s*amount/i],
  ['website', /web\s*site|website|\burl\b/i],
  ['email', /e-?\s*mail/i],
  ['cell', /cell|mobile/i],
  ['phone', /phone|telephone|tel\b/i],
  ['zip', /\bzip(\s*code)?\b|postal/i],
  ['state', /^\s*state\b|\bstate\s*(of\s*incorporation)?\s*$/i],
  ['city', /^\s*city\b/i],
  ['address', /(business|street|physical|mailing|company)?\s*address/i],
];
const BIZ_ONLY = ['dba', 'legal_name', 'ein', 'entity_type', 'industry', 'start_date', 'monthly_revenue', 'annual_revenue', 'requested', 'website'];
const O = [ // owner fields
  ['ownership', /ownership|%\s*own|percent(age)?\s*(of\s*)?own|owned\s*%|own\s*%/i],
  ['title', /\btitle\b|position/i],
  ['email', /e-?\s*mail/i],
  ['cell', /cell|mobile|phone/i],
  ['name', /(owner|principal|guarantor|officer)?'?s?\s*(full\s*|legal\s*)?name|first\s*(and|&)\s*last|^\s*name\b/i],
  ['address', /home\s*address|residential\s*address|(^|\s)address/i],
];
const ENT = [['LLC', /\bl\.?l\.?c\b|limited\s*liability/i], ['S Corp', /\bs[\s-]*corp/i], ['C Corp', /\bc[\s-]*corp/i], ['Corporation', /\bcorp(oration)?\b|\binc\b/i],
  ['Partnership', /partnership|\bllp\b|\blp\b/i], ['Sole proprietor', /sole\s*prop/i], ['Non-profit', /non[\s-]*profit/i]];

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').replace(/^[\s:_.#-]+|[\s_]+$/g, '').trim();
export const moneyOf = (v) => { const m = String(v).replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*(k|m|mm)?\b/i); if (!m) return null;
  let n = Number(m[1]); const u = (m[2] || '').toLowerCase(); if (u === 'k') n *= 1e3; if (u === 'm' || u === 'mm') n *= 1e6; return n > 0 ? Math.round(n * 100) / 100 : null; };
const pctOf = (v) => { const m = String(v).match(/(\d{1,3}(?:\.\d+)?)\s*%?/); return m && +m[1] <= 100 ? +m[1] : null; };
const phoneOf = (v) => { const d = String(v).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null; };
const dateOf = (v) => { const s = String(v).trim(); let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? (Number(m[3]) > 50 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[/-](\d{4})$/); if (m) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return s; m = s.match(/^(19|20)\d{2}$/); if (m) return `${s}-01-01`; return null; };

function fit(key, v) {
  if (SSN.test(v) && key !== 'ein') v = v.replace(SSN, '').trim();
  switch (key) {
    case 'ein': { const d = v.replace(/\D/g, ''); return d.length === 9 ? d.slice(0, 2) + '-' + d.slice(2) : null; }
    case 'email': { const m = v.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/); return m ? m[0].toLowerCase() : null; }
    case 'phone': case 'cell': return phoneOf(v);
    case 'monthly_revenue': case 'annual_revenue': case 'requested': return moneyOf(v);
    case 'ownership': return pctOf(v);
    case 'start_date': return dateOf(v) || (/^\d{1,2}(\.\d)?\s*(yrs?|years?)?$/i.test(v) ? { years: parseFloat(v) } : null);
    case 'zip': { const m = v.match(/\b\d{5}(-\d{4})?\b/); return m ? m[0] : null; }
    case 'state': { const m = v.match(/^[A-Za-z]{2}$/) || v.match(/^[A-Za-z][A-Za-z ]{2,}$/); return m ? v.toUpperCase().length === 2 ? v.toUpperCase() : v : null; }
    case 'website': return /\.[a-z]{2,}/i.test(v) && !v.includes('@') ? v.replace(/^https?:\/\//i, '') : null;
    case 'entity_type': { const e = ENT.find(([, r]) => r.test(v)); return e ? e[0] : v.length < 30 ? v : null; }
    case 'address': { const a = v.replace(/^\s*\d{1,2}\/\d{2,4}\s*-\s*(\d{1,2}\/\d{2,4}|present)\s*/i, ''); return a.length > 3 ? a : null; }
    default: return v.length > 1 && v.length < 120 ? v : null;
  }
}

/* pairs: [{ label, value, owner: 0|1|2, checked?: bool }] -> { fields, owners, found: [{key, label, value}] } */
export function mapApplication(pairs) {
  const fields = {}, owners = [{}, {}], found = [];
  for (const p of pairs) {
    const label = clean(p.label); let value = clean(p.value);
    if (!label || SKIP.test(label)) continue;
    if (p.checked) { const e = ENT.find(([, r]) => r.test(label)); if (e && !fields.entity_type) { fields.entity_type = e[0]; found.push({ key: 'entity_type', label, value: e[0] }); } continue; }
    if (/:\s*$/.test(value)) value = '';
    // apartment / suite goes onto the address
    if (/\b(apt|suite|unit|floor|ste)\b/i.test(label)) { if (value) { const t = p.owner > 0 ? owners[Math.min(p.owner, 2) - 1] : fields; if (t.address) t.address += ' ' + value; } continue; }
    if (!value || /^(n\/?a|none|-+)$/i.test(value)) continue;
    let ow = p.owner > 0 ? owners[Math.min(p.owner, 2) - 1] : null;
    // business-only items (tax ID, entity type, revenue …) belong to the business even inside an owner section
    if (ow && !O.some(([, re]) => re.test(label)) && BIZ_ONLY.some((k) => B.find(([kk]) => kk === k)[1].test(label))) ow = null;
    const table = ow ? O : B;
    for (const [key, re] of table) {
      if (!re.test(label)) continue;
      const target = ow || fields; if (target[key] != null) break;
      const v = fit(key, value); if (v == null) continue;
      target[key] = v; found.push({ key: (ow ? `owner${p.owner}_` : '') + key, label, value: typeof v === 'object' ? v.years + ' years' : v }); break;
    }
  }
  // "City, ST 12345" in one value
  if (fields.address && !fields.zip) { const m = String(fields.address).match(/^(.*?),\s*([^,]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/); if (m) { Object.assign(fields, { address: m[1], city: m[2], state: m[3], zip: m[4] });
    const fa = found.find((x) => x.key === 'address'); if (fa) fa.value = m[1]; found.push({ key: 'city', label: 'address', value: m[2] }, { key: 'state', label: 'address', value: m[3] }, { key: 'zip', label: 'address', value: m[4] }); } }
  if (fields.start_date?.years) { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - Math.floor(fields.start_date.years)); fields.start_date = d.toISOString().slice(0, 10); }
  if (!fields.legal_name && fields.dba) fields.legal_name = fields.dba;
  return { fields, owners: owners.filter((o) => Object.keys(o).length), found };
}

// Splits text lines into "Label: value" pairs (several per line), tracking owner sections by headings.
export function pairsFromLines(lines) {
  const out = []; let owner = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(owner|principal|guarantor|officer)\b[^:]{0,30}(information|info|#?\s*1|one)?\s*$/i.test(line) || /\b(owner|principal|guarantor)\s*(#\s*)?1\b(?!\s*:)/i.test(line) && !/:/.test(line)) owner = Math.max(owner, 1);
    if (/\b(second|co-?|additional)\s*(owner|principal|guarantor)|\b(owner|principal|guarantor)\s*(#\s*)?2\b/i.test(line) && !/:\s*\S/.test(line)) owner = 2;
    if (/^\s*(business|company)\s*(information|info|profile)\s*$/i.test(line)) owner = 0;
    const parts = [...line.matchAll(/([A-Za-z][A-Za-z0-9 ./'&()%#-]{1,45}?)\s*: ?(.*?)(?=\s{2,}[A-Za-z][A-Za-z0-9 ./'&()%#-]{1,45}?\s*:|\s*$)/g)];
    if (parts.length) { for (const m of parts) { let v = m[2];
      // label on its own line with the value underneath (only when it's the line's only label, and the next line isn't a heading)
      if (!clean(v) && parts.length === 1 && lines[i + 1] && !/:/.test(lines[i + 1]) && !/\b(information|info|section|signature)\b/i.test(lines[i + 1])) v = lines[i + 1];
      out.push({ label: m[1], value: v, owner }); } continue; }
  }
  return out;
}

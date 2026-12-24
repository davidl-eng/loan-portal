// Reads a business application into account fields. Input: label/value pairs found in the PDF (from form
// fields, or "Label: value" text), each with an owner section number (0 = business, 1 = first owner, 2 = second).
// Owners' SSNs are read into the owner (saved apart from the deal); dates of birth and ID numbers are never returned.

const SKIP = /\b(date\s*of\s*birth|birth\s*date|d\.?o\.?b|driver'?s?\s*lic|license\s*(no|number|#)|credit\s*score|fico|signature|sign\s*here|routing|account\s*(no|number|#))/i;
const SSN = /\b\d{3}-?\d{2}-?\d{4}\b/;
const B = [ // business fields: [key, label pattern]
  ['dba', /\bd\.?\s*b\.?\s*a\b|doing\s*business\s*as|trade\s*name/i],
  ['legal_name', /legal\s*(business\s*|company\s*|entity\s*)?name|business\s*legal\s*name|(company|corporate|business)\s*name|merchant\s*name|applicant\s*name/i],
  ['ein', /federal\s*tax\s*id|federal\s*id|tax[\s-]*id|\bf?ein\b|\btin\b|employer\s*id/i],
  ['entity_type', /^\s*entity\s*$|legal\s*business\s*type|entity\s*type|type\s*of\s*entity|legal\s*(entity|structure)|business\s*(structure|entity)|incorporat(ed|ion)\s*type/i],
  ['industry', /industry|type\s*of\s*business|nature\s*of\s*business|business\s*type|description\s*of\s*business|products?\s*\/?\s*services?/i],
  ['start_date', /(date\s*)?(business\s*)?(start(ed)?|establish(ed|ment)?|incorporat(ed|ion)|inception|opened|founded)|in\s*business\s*since|business\s*since(\s*date)?|years?\s*in\s*business|time\s*in\s*business/i],
  ['monthly_revenue', /monthly\s*(gross\s*)?(revenue|rev\b|sales|deposits|income)|average\s*monthly|gross\s*monthly/i],
  ['annual_revenue', /annual\s*(gross\s*)?(revenue|sales)|yearly\s*(revenue|sales)|gross\s*annual/i],
  ['requested', /amount\s*requested|requested\s*amount|funding\s*(amount\s*)?requested|amount\s*of\s*(funding|credit|line)|requested\s*(line|funding)|requested\s*(funding\s*)?amount|capital\s*needed|funding\s*needed|amount\s*needed|loan\s*amount|desired\s*amount/i],
  ['website', /web\s*site|website|\burl\b/i],
  ['product', /loan\s*type|funding\s*type|product(\s*type)?|type\s*of\s*(funding|financing|loan)/i],
  ['email', /e-?\s*mail/i],
  ['cell', /cell|mobile/i],
  ['phone', /phone|telephone|tel\b/i],
  ['zip', /\bzip(\s*code)?\b|postal/i],
  ['org_state', /state\s*(formed|of\s*(incorporation|organization|formation|inc\.?))|incorporated\s*in|formation\s*state/i],
  ['state', /\bstate\b/i],
  ['city', /\bcity\b/i],
  ['address', /(business|street|physical|mailing|company)?\s*address/i],
];
const BIZ_ONLY = ['dba', 'legal_name', 'ein', 'entity_type', 'industry', 'start_date', 'monthly_revenue', 'annual_revenue', 'requested', 'website'];
const O = [ // owner fields
  ['ssn', /\bssn\b|s\.s\.n|social\s*security|soc\.?\s*sec/i],
  ['ownership', /ownership|owner\s*%|%\s*own|percent(age)?\s*(of\s*)?own|owned\s*%|own\s*%/i],
  ['title', /\btitle\b|position/i],
  ['email', /e-?\s*mail/i],
  ['cell', /cell|mobile|phone/i],
  ['first', /first\s*name/i],
  ['last', /last\s*name|surname/i],
  ['zip', /\bzip\b|postal/i],
  ['state', /\bstate\b/i],
  ['city', /\bcity\b/i],
  ['name', /(owner|principal|guarantor|officer)?'?s?\s*(full\s*|legal\s*)?name|first\s*(and|&)\s*last|^\s*name\b/i],
  ['address', /home\s*address|residential\s*address|(^|\s)address/i],
];
const ENT = [['LLC', /\bl\.?l\.?c\b|limited\s*liability/i], ['S Corp', /\bs[\s-]*corp/i], ['C Corp', /\bc[\s-]*corp/i], ['Corporation', /\bcorp(oration)?\b|\binc\b/i],
  ['Partnership', /partnership|\bllp\b|\blp\b/i], ['Sole proprietor', /sole\s*prop/i], ['Non-profit', /non[\s-]*profit/i]];

const clean = (v) => String(v ?? '').replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/^[\s:_.#-]+|[\s_]+$/g, '').trim();
export const moneyOf = (v) => { const m = String(v).replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*(k|m|mm)?\b/i); if (!m) return null;
  let n = Number(m[1]); const u = (m[2] || '').toLowerCase(); if (u === 'k') n *= 1e3; if (u === 'm' || u === 'mm') n *= 1e6; return n > 0 ? Math.round(n * 100) / 100 : null; };
const pctOf = (v) => { const m = String(v).match(/(\d{1,3}(?:\.\d+)?)\s*%?/); return m && +m[1] <= 100 ? +m[1] : null; };
const phoneOf = (v) => { const d = String(v).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null; };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const STATES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR' };
export const stateOf = (v) => { const t = String(v).trim().replace(/\.$/, ''); if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase(); return STATES[t.toLowerCase().replace(/\s+/g, ' ')] || null; };
const dateOf = (v) => { const s = String(v).trim(); let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? (Number(m[3]) > 50 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/); if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; if (mo) return `${m[3]}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[/-](\d{4})$/); if (m) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{4})$/); if (m) { const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1; if (mo) return `${m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }   // 12-Oct-2015
  m = s.match(/^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/); if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; if (mo) return `${m[2]}-${String(mo).padStart(2, '0')}-01`; }   // May 2016
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return s; m = s.match(/^(19|20)\d{2}$/); if (m) return `${s}-01-01`; return null; };

function fit(key, v) {
  if (SSN.test(v) && key !== 'ein' && key !== 'ssn') v = v.replace(SSN, '').trim();
  switch (key) {
    case 'ssn': { const d = v.replace(/\D/g, ''); return d.length === 9 && !/^(\d)\1+$/.test(d) ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : null; }
    case 'ein': { const d = v.replace(/\D/g, ''); return d.length === 9 ? d.slice(0, 2) + '-' + d.slice(2) : null; }
    case 'email': { const m = v.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/); return m ? m[0].toLowerCase() : null; }
    case 'phone': case 'cell': return phoneOf(v);
    case 'monthly_revenue': case 'annual_revenue': case 'requested': return moneyOf(v);
    case 'product': return /cash\s*advance|\bmca\b|revenue\s*(based|purchase)|receivables/i.test(v) ? 'mca' : /line\s*of\s*credit|\bloc\b/i.test(v) ? 'loc' : null;
    case 'ownership': return pctOf(v);
    case 'start_date': return dateOf(v) || (/^\d{1,2}(\.\d)?\s*(yrs?|years?)?$/i.test(v) ? { years: parseFloat(v) } : null);
    case 'zip': { const m = v.match(/\b\d{5}(-\d{4})?\b/); return m ? m[0] : null; }
    case 'state': case 'org_state': return stateOf(v);
    case 'city': return /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(v) ? v : null;
    case 'first': case 'last': return /^[A-Za-z][A-Za-z .'-]{0,40}$/.test(v) ? v : null;
    case 'website': return /\.[a-z]{2,}/i.test(v) && !v.includes('@') ? v.replace(/^https?:\/\//i, '') : null;
    case 'entity_type': { const e = ENT.find(([, r]) => r.test(v)); return e ? e[0] : v.length < 30 ? v : null; }
    case 'address': { v = v.split('\n').map((l) => [...new Set(l.split(/,\s*/))].join(', ')).join('\n'); const a = v.replace(/^\s*\d{1,2}\/\d{2,4}\s*-\s*(\d{1,2}\/\d{2,4}|present)\s*/i, ''); return a.length > 3 ? a : null; }
    default: v = v.replace(/\n/g, ' '); return v.length > 1 && v.length < 120 ? v : null;
  }
}

/* pairs: [{ label, value, owner: 0|1|2, checked?: bool }] -> { fields, owners, found: [{key, label, value}] } */
export function mapApplication(pairs) {
  const fields = {}, owners = [{}, {}], found = [];
  // "700   % Of Ownership: 100": a second label and value run into the first value
  pairs = pairs.flatMap((p) => { const m = typeof p.value === 'string' && p.value.match(/^(.*?)\s{2,}([A-Za-z%][^:]{1,30}):\s*(.*)$/);
    if (!m && /^\s*state\s*[\/&,]\s*zip/i.test(p.label || '') && typeof p.value === 'string') { const z = p.value.match(/(\d{5}(-\d{4})?)\s*$/);   // "State / Zip: GA 31093"
      if (z) return [{ ...p, label: 'State', value: p.value.slice(0, z.index).replace(/[,\s]+$/, '') }, { ...p, label: 'Zip', value: z[1] }]; }
    return m ? [{ ...p, value: m[1] }, { ...p, label: m[2], value: m[3] }] : [p]; });
  for (let p of pairs) {
    const label = clean(p.label); let value = clean(String(p.value ?? '').replace(/\s*\b(dd|mm)[-/](mmm|mm|dd)[-/]yy(yy)?\b\s*/gi, ' '));   // drop date-format hints
    if (!label || SKIP.test(label)) continue;
    if (p.checked) { const e = ENT.find(([, r]) => r.test(label)); if (e && !fields.entity_type) { fields.entity_type = e[0]; found.push({ key: 'entity_type', label, value: e[0] }); } continue; }
    if (/^[A-Za-z][\w ,.()#%/-]{1,40}:\s/.test(value) && !/^https?:/i.test(value) || /:\s*$/.test(value) || /^(?:[A-Z &/-]*\s)?(INFORMATION|AUTHORIZATION|SIGNATURE)S?\b/.test(value) || /^[A-Z &]+ (CAPITAL|FUNDING|FINANCIAL)( GROUP| LLC)?$/.test(value)) value = '';
    // apartment / suite goes onto the address
    if (/\b(apt|suite|unit|floor|ste)\b/i.test(label)) { if (value) { const t = p.owner > 0 ? owners[Math.min(p.owner, 2) - 1] : fields; if (t.address) t.address += ' ' + value; } continue; }
    if (!value || /^(n\/?a|none|-+)$/i.test(value)) continue;
    // owner-only items listed in a business section ("Full Name", "Merchant/Owner %", "Owner Home Address") are the first owner's
    if (!(p.owner > 0) && /^(merchant\/)?(owner|principal|guarantor|applicant)?'?s?\s*(full\s*name|ownership|%|home\s*address|cell|mobile|ssn|social\s*security)|^(merchant\/)?owner\s*(name|%)|^full\s*name/i.test(label)) p = { ...p, owner: 1 };
    let ow = p.owner > 0 ? owners[Math.min(p.owner, 2) - 1] : null;
    // business-only items (tax ID, entity type, revenue …) belong to the business even inside an owner section
    if (ow && !O.some(([, re]) => re.test(label)) && BIZ_ONLY.some((k) => B.find(([kk]) => kk === k)[1].test(label))) ow = null;
    const table = ow ? O : B;
    for (const [key, re] of table) {
      if (!re.test(label)) continue;
      const target = ow || fields; if (target[key] != null) break;
      const v = fit(key, value); if (v == null) continue;
      target[key] = v; found.push({ key: (ow ? `owner${p.owner}_` : '') + key, label, value: key === 'ssn' ? '•••-••-' + v.slice(-4) : typeof v === 'object' ? v.years + ' years' : v }); break;
    }
  }
  // "Street / City, State 12345" in one value (state as XX or spelled out; line break or comma before the city)
  if (fields.address) { const a = String(fields.address).replace(/\s+-\s+(?=[A-Za-z])/g, ', ').replace(/[,\n\s]+(United States( of America)?|USA|U\.S\.A?\.?)\s*$/i, ''), cut = a.includes('\n') ? a.split('\n') : null;
    const tail = (cut ? cut.slice(1).join(', ') : a).match(cut ? /^\s*([^,]+),\s*([A-Za-z .]+?),?\s+(\d{5}(?:-\d{4})?)\s*$/ : /,\s*([^,]+),\s*([A-Za-z .]+?),?\s+(\d{5}(?:-\d{4})?)\s*$/);
    const st = tail && stateOf(tail[2]);
    if (st && !fields.zip) { const street = cut ? cut[0] : a.slice(0, tail.index); Object.assign(fields, { address: street, city: fields.city || tail[1].trim(), state: fields.state || st, zip: tail[3] });
      const fa = found.find((x) => x.key === 'address'); if (fa) fa.value = street;
      found.push({ key: 'city', label: 'address', value: fields.city }, { key: 'state', label: 'address', value: fields.state }, { key: 'zip', label: 'address', value: tail[3] }); }
    else { const m = a.replace(/\n/g, ' ').match(/^(.*?\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Ct|Court|Pkwy|Parkway|Hwy|Highway|Pl|Place|Cir|Circle|Ter|Terrace|Trl|Trail|Loop|Sq)\.?(?:\s+(?:Suite|Ste|Unit|Apt|#)\.?\s*\w+)?)\s+([A-Za-z .]+?)\s*,\s*([A-Za-z .]+?),?\s+(\d{5}(?:-\d{4})?)\s*$/i);
      const st2 = m && stateOf(m[3]);   // "12 Oak Blvd Warner Robins , GA 31093": no comma between street and city
      if (st2 && !fields.zip) { Object.assign(fields, { address: m[1], city: fields.city || m[2].trim(), state: fields.state || st2, zip: m[4] }); const fa = found.find((x) => x.key === 'address'); if (fa) fa.value = m[1];
        found.push({ key: 'city', label: 'address', value: fields.city }, { key: 'state', label: 'address', value: fields.state }, { key: 'zip', label: 'address', value: m[4] }); }
      else fields.address = a.replace(/\n/g, ', '); } }
  for (const o of owners) {
    if ((!o.name || o.first && o.last && !/\s/.test(o.name)) && (o.first || o.last)) o.name = [o.first, o.last].filter(Boolean).join(' ');   // a one-word "Name" beside First/Last
    if (o.address || o.city) o.address = [String(o.address || '').replace(/\n/g, ', '), o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    delete o.first; delete o.last; delete o.city; delete o.state; delete o.zip;
  }
  for (const x of found) { if (/^owner\d_(first|last)$/.test(x.key)) x.key = x.key.replace(/(first|last)$/, 'name'); if (typeof x.value === 'string') x.value = x.value.replace(/\n/g, ', '); }
  for (let k = owners.length - 1; k >= 0; k--) if (!owners[k].name) { owners.splice(k, 1); }
  if (fields.start_date?.years) { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - Math.floor(fields.start_date.years)); fields.start_date = d.toISOString().slice(0, 10); }
  if (!fields.legal_name && fields.dba) fields.legal_name = fields.dba;
  return { fields, owners, found };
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

// ---- Applications without "Label:" colons ----
// Rows of text segments with their x position: [{ segs: [{ x, s }] }]. Handles
//   "Label      value" on one line, a row of labels with their values on the row underneath (matched by column),
//   and values that wrap onto the next line. Rows with "Label: value" text go through pairsFromLines' rules.
const VOCAB = new Set(('name names legal business company corporate dba d b a doing as trade address street home city state zip code postal phone telephone tel '
  + 'cell mobile number no email e mail website web site url tax id ein fein tin federal employer ssn social security date of birth dob industry type entity '
  + 'structure revenue rev sales deposits monthly average avg gross annual yearly ownership owner owners percent percentage own title position amount requested request '
  + 'funding desired loan start started established incorporation incorporated inception years year in time credit score approximate approx signature signed '
  + 'first last full apt suite floor unit mailing physical primary contact partner principal guarantor officer the and or if any your applicant merchant use '
  + 'proceeds with which balance current fax account routing bank driver drivers license s i d legal '
  + 'formed since founded establish establishment applicable optional capital loans purpose funds stated existing advances advance nature reason style province region country county '
  + 'needed estimated est preferred personal residence ein# ssn# o open outstanding lenders lender date# today todays').split(' '));
// "L E G A L B U S I N E S S N A M E": letter-spaced labels. Join the letters, then split back into label words.
const SPLIT_WORDS = [...VOCAB, 'information', 'applicant', 'requested', 'use', 'funds', 'guarantor', 'established', 'incorporated', 'state', 'existing', 'advances', 'advance', 'balance', 'annual', 'revenue', 'trade', 'name', 'date', 'birth', 'ssn', 'home', 'industry', 'entity', 'type', 'federal', 'tax', 'id', 'ein', 'dba', 'zip', 'city', 'confidential', 'funding', 'application', 'business', 'amount', 'certification', 'signature'].filter((w) => w.length > 1 || w === 'a');
export function unspaceLetters(s) {
  const toks = s.trim().split(/\s+/); if (toks.length < 3 || toks.filter((t) => t.length === 1).length < toks.length * 0.6 || toks.some((t) => t.length > 3)) return s;
  const joined = s.trim().split(/\s{2,}/).map((g) => g.replace(/\s/g, '')).join(' ');   // "B U S I N E S S" -> "BUSINESS"; wide gaps stay"
  let ok = true;
  const out = joined.split(' ').map((chunk) => { const w = chunk.toLowerCase(), n = w.length, best = Array(n + 1).fill(null); best[0] = [];
    for (let i = 0; i < n; i++) if (best[i]) for (let k = i + 1; k <= n; k++) { const piece = w.slice(i, k);
      if ((VOCAB.has(piece) || SPLIT_WORDS.includes(piece)) && (!best[k] || best[k].length > best[i].length + 1)) best[k] = [...best[i], piece]; else if (!/[a-z]/.test(piece) && k === i + 1 && !best[k]) best[k] = [...best[i], piece]; }
    if (!best[n]) ok = false;
    return best[n] ? best[n].join(' ').toUpperCase().replace(/ ([^A-Z0-9 ]) /g, ' $1 ').replace(/\( /g, '(').replace(/ \)/g, ')') : chunk; }).join(' ');
  return ok ? out : s;   // only when every piece splits into label words
}
const isHead = (t) => /\b(information|info|verification)\b/i.test(t) && t.split(/\s+/).length <= 5;
export const isLabelSeg = (t) => { t = String(t).trim(); if (!t || t.length > 50 || /@|\d{2}/.test(t) || isHead(t)) return false; if (/\?$/.test(t)) return true;
  const w = t.toLowerCase().split(/[^a-z]+/).filter(Boolean); return w.length > 0 && w.length <= 7 && w.every((x) => VOCAB.has(x)); };
function section(text, owner) {
  if (/\b(second|co-?|additional)\s*-?\s*(owner|principal|guarantor|applicant)|\b(owner|principal|guarantor)\s*(#\s*)?2\b|^\s*(business\s*)?partner\s*(information|info)/i.test(text) && !/:\s*\S/.test(text)) return 2;
  if (/^\s*(business\s*|primary\s*|main\s*)?(owner|principal|guarantor|officer)s?\b[^:]{0,30}(information|info|#?\s*1|one)?\s*$/i.test(text) || /^\s*(personal|applicant)\s*(information|info)\b/i.test(text)) return Math.max(owner, 1);
  if (/^\s*(business|company)\s*(information|info|profile)\s*$/i.test(text)) return 0;
  return owner;
}
const ownerFor = (label, owner) => (/first\s*name|last\s*name|ownership|owner\s*%|home\b/i.test(label) ? Math.max(owner, 1) : owner);
// Applications with no colons ("Legal Name ST Electric LLC", "Address106 Main St", "First NameJohn"): a known label at the
// start of a piece of text, glued to its value. Longest labels first so "Street Address" beats "Address".
const GLUE = ['Business Legal Name', 'Legal Business Name', 'Legal Company Name', 'Legal Name', 'Company Name', 'Corporate Name', 'Business Name', 'Merchant Name', 'DBA', 'Doing Business As',
  'Federal Tax ID', 'Federal Tax ID #', 'Tax ID', 'EIN', 'Business Start Date', 'Date Business Started', 'Start Date', 'Industry', 'Type of Business', 'Business Address', 'Street Address', 'Home Address', 'Address',
  'City', 'State', 'Zip Code', 'Zip', 'Business Phone', 'Cell Phone', 'Mobile Phone', 'Phone', 'Email Address', 'Email', 'Website', 'Amount Requested', 'Requested Amount', 'Annual Business Revenue',
  'Annual Revenue', 'Monthly Revenue', 'Monthly Sales', 'First Name', 'Last Name', '% Ownership', 'Ownership %', 'Ownership', 'Title']
  .sort((a, b) => b.length - a.length);
const GLUE_RX = new RegExp('^(' + GLUE.map((l) => l.replace(/[.*+?^${}()|[\]\\%#]/g, '\\$&').replace(/ /g, '\\s*')).join('|') + ')(.*)$', 'i');
const EMPTY = /^(n\/?a|none|-+|\$)$/i;
export function glued(seg) {
  if (isLabelSeg(seg) || /^[^:]*\b(number|name|percentage|#)\s*%?$/i.test(String(seg).trim()) && !/\d/.test(seg)) return null;   // a longer label ("Phone Number", "DBA Name")
  const m = String(seg).trim().match(GLUE_RX); if (!m || /^[a-z]/.test(m[2]) || /^\s*\((if\s*applicable|optional|if\s*any)/i.test(m[2])) return null;   // "Industryx" is not "Industry"; "DBA (if applicable)" is a label
  const value = m[2].replace(/^\s*\$?\s*/, '').trim();
  if (!value || EMPTY.test(value) || GLUE_RX.test(value) && !/\d/.test(value.slice(0, 3))) return { label: m[1], value: '' };
  return { label: m[1], value };
}
// The label a value sits under: the right-most label starting at or left of the value (forms are left-aligned).
// Nearest label, preferring one that starts at or left of the value (forms are mostly left-aligned).
const colOf = (segs, x) => [...segs].sort((a, b) => (Math.abs(a.x - x) + (a.x > x + 6 ? 25 : 0)) - (Math.abs(b.x - x) + (b.x > x + 6 ? 25 : 0)))[0];
// values under a row of labels: one each, in order, when the counts match; else by column
const byCol = (labels, values) => values.map((v, k) => (values.length === labels.length ? labels[k] : colOf(labels, v.x)));
const SUBLAB = /^(street\s*address|address\s*line\s*2|city|state(\s*\/\s*(region\s*\/\s*)?province)?|postal\s*\/\s*zip\s*code|zip\s*code|country|first\s*name|last\s*name)$/i;
export function pairsFromRows(rows) {
  const out = []; let owner = 0, col2 = null;
  let R = rows.map((r) => r.segs.map((g) => ({ x: g.x, s: String(g.s).trim() })).filter((g) => g.s));
  // a broker's or ISO's header (their email, phone, rep) sits above the applicant's section: start at that section
  const startAt = R.findIndex((r) => /^\s*([A-Z0-9]\.\s*)?(business|merchant|company|applicant)\s*(information|info|details)\s*$/i.test(r.map((g) => g.s).join(' ')));
  if (startAt > 0 && R.slice(0, startAt).some((r) => r.some((g) => /account\s*executive|correspondent|\biso\b|broker|\brep\b|sales\s*(rep|agent)/i.test(g.s)))) R = R.slice(startAt);
  const text = (i) => (R[i] || []).map((g) => g.s).join('   ');
  const colonRow = (segs) => segs.some((g) => /:\s*$/.test(g.s) || (/:\s*\S/.test(g.s) && !isLabelSeg(g.s.split(':').slice(1).join(':'))));
  const valueRow = (segs) => segs && segs.length && !segs.some((g) => isLabelSeg(g.s) || g.s.includes(':') || g.s.length > 80 || isHead(g.s) || glued(g.s)?.value);
  // a value that wraps onto the next line, lined up under it
  const wrap = (i, made) => { for (let n = 0; n < 2; n++) { const nx = R[i + 1]; if (!valueRow(nx) || nx.some((g) => g.s.length > 60)) return i;
    const hits = nx.map((g) => made.find((m) => Math.abs(m.x - g.x) < 20)); if (hits.some((h) => !h)) return i;
    nx.forEach((g, k) => { hits[k].value += '\n' + g.s; }); i++; } return i; };
  const subBelow = R.some((r) => r.some((g) => /state\s*\/\s*region\s*\/\s*province|postal\s*\/\s*zip\s*code|address\s*line\s*2/i.test(g.s)));
  for (let i = 0; i < R.length; i++) {
    const segs = R[i], t = text(i); if (!segs.length) continue;
    if (/^\s*audit\s*trail\b/i.test(t)) break;
    // "Title   Owner": a job title can itself look like a label or a heading
    if (segs.length === 2 && /^\s*(job\s*)?(title|position)\s*[*:]?\s*$/i.test(segs[0].s) && segs[1].s.length <= 40) { out.push({ label: 'Title', value: segs[1].s.trim(), owner: Math.max(owner, 1), x: segs[1].x }); continue; }
    if (/^\s*please\b/i.test(t) && segs.length === 1) continue;
    if (/^\s*(dd|mm)[-/](mmm|mm|dd)[-/]yy(yy)?\s*$/i.test(t)) continue;   // a date format hint under a box
    // web-form builders print sub-labels UNDER their boxes ("Chicago   IL" then "City   State/Region/Province"): pair with the row above
    if (subBelow && segs.every((g) => SUBLAB.test(g.s.replace(/[*:]\s*$/, '').trim()))) {
      const prev = R[i - 1];
      if (prev && valueRow(prev) && !prev.every((g) => SUBLAB.test(g.s))) { const cols = byCol(segs, prev); out.push(...prev.map((v, n) => ({ label: cols[n].s.replace(/[*:]\s*$/, '').trim(), value: v.s, owner, x: v.x }))); }
      continue;
    }   // an instruction line ("Please fill out all boxes below:")
    owner = section(t, owner);
    // "PRIMARY OWNER   SECONDARY OWNER" side by side: the right-hand column is the second owner
    const o2 = segs.find((g) => /^(secondary|second|co-?)\s*(owner|principal|guarantor)|^(owner|principal|guarantor)\s*#?\s*2$/i.test(g.s));
    if (o2 && segs.some((g) => /^(primary|first)?\s*(owner|principal|guarantor)\s*(#?\s*1)?$/i.test(g.s) && g !== o2)) { col2 = o2.x - 10; owner = 1; continue; }
    if (owner === 0 && col2 != null) col2 = null;
    { const names = segs.map((g) => g.s.replace(/:\s*$/, '').trim().toLowerCase()); const k = names.findIndex((n, j) => n && names.indexOf(n) < j && /name|address|ownership|city|phone|cell|e-?mail|title/.test(n));
      if (k > 0 && col2 == null) { col2 = segs[k].x - 10; owner = Math.max(owner, 1); } }
    const gl = segs.map((g) => glued(g.s));
    if (!colonRow(segs) && gl.some((x) => x && x.value)) {   // glued labels, maybe mixed with "Label   value" pieces
      const made = [];
      for (let k = 0; k < segs.length; k++) {
        const own = col2 != null ? (segs[k].x >= col2 ? 2 : 1) : null;
        if (gl[k]?.value) { made.push({ label: gl[k].label, value: gl[k].value, owner: own ?? ownerFor(gl[k].label, owner) }); continue; }
        const lb = gl[k] ? gl[k].label : isLabelSeg(segs[k].s) ? segs[k].s : null;
        if (lb && segs[k + 1] && !glued(segs[k + 1].s) && !isLabelSeg(segs[k + 1].s) && !EMPTY.test(segs[k + 1].s)) { made.push({ label: lb, value: segs[k + 1].s, owner: own ?? ownerFor(lb, owner) }); k++; }
      }
      out.push(...made); continue;
    }
    // "Label:   Label:   Label:" with the values on the next row, matched by column
    if (segs.length && segs.every((g) => /:\s*$/.test(g.s) && !/\d/.test(g.s) && g.s.split(/\s+/).length <= 6) && R[i + 1] && R[i + 1].length && !R[i + 1].some((g) => /:\s*$/.test(g.s) || isHead(g.s) || /^[A-Za-z][^:]{0,40}:\s*\S/.test(g.s) && !/^https?:/i.test(g.s))) {
      const cols = byCol(segs, R[i + 1]); const made = R[i + 1].map((v, n) => { const l = cols[n];
        return { label: l.s.replace(/:\s*$/, ''), value: v.s, owner: col2 != null ? (v.x >= col2 ? 2 : 1) : ownerFor(l.s, owner), x: v.x }; });
      i = wrap(i + 1, made); out.push(...made); continue;
    }
    if (colonRow(segs)) { out.push(...pairsFromLines([t, text(i + 1)]).filter((p, k, a) => k < a.length).map((p) => ({ ...p, owner: p.owner ? Math.max(owner, p.owner) : owner }))); continue; }
    const lab = segs.map((g, k) => isLabelSeg(g.s) || k > 0 && /\((if applicable|optional)\)\s*$/i.test(g.s) && !/\d/.test(g.s));   // a trailing "(if applicable)" label doesn't spoil the row
    if (lab.every(Boolean)) {              // a row of labels: values on the next row (or the one after a heading), matched by column
      let j = i + 1; if (R[j] && R[j].length === 1 && isHead(R[j][0].s)) j++;
      if (!valueRow(R[j])) continue;
      const cols = byCol(segs, R[j]); const made = R[j].map((v, n) => { const l = cols[n];
        return { label: l.s, value: v.s, owner: ownerFor(l.s, owner), x: v.x }; });
      if (j > i + 1) owner = section(text(i + 1), owner);
      i = wrap(j, made); out.push(...made); continue;
    }
    if (lab[0]) {                          // "Label   value   Label   value"
      const made = []; for (let k = 0; k < segs.length - 1; k++) if (lab[k] && !lab[k + 1]) { made.push({ label: segs[k].s, value: segs[k + 1].s, owner: ownerFor(segs[k].s, owner), x: segs[k + 1].x }); k++; }
      i = wrap(i, made); out.push(...made);
    }
  }
  return out.map(({ x, ...p }) => p);
}

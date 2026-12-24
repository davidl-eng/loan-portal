// Document making for the brand papers (Orange, Epic, Montium, Fantastic), ported from the contracts team's
// reference code ("CRM doc package"). Pure: deal facts in, form choice + math + every box's value + notes out.
// Values come from the deal record, not from emails. Keep the math, form choice and box mapping identical to the
// reference code: test/docpack.test.mjs checks them against the package's 10 sample deals.

export const EPIC_PAPERS = ['epic', 'montium'];
export const CT_OVER = 250000;
export const FF_DEFAULT_REVENUE = 75000;
export const EPIC_CALC_REVENUE = [150000, 75000, 75000, 75000];
export const EPIC_DISCLOSURE_STATES = ['CA', 'CT', 'FL', 'GA', 'NY', 'UT', 'VA'];
export const STATE_NAMES = { CA: 'California', FL: 'Florida', NY: 'New York', GA: 'Georgia', VA: 'Virginia', MO: 'Missouri', LA: 'Louisiana', UT: 'Utah', CT: 'Connecticut' };
const PCT_MIN = 10, PCT_MAX = 30;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

const r2 = (x) => Math.round((x + Number.EPSILON * Math.sign(x)) * 100) / 100;
export const money = (x) => Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct2 = (x) => x.toFixed(2);
const g = (x) => String(Number(x.toPrecision(6)));   // Python's {:g}
const up = (s) => String(s || '').toUpperCase();

// ---- dates (documents date is a plain YYYY-MM-DD; no time zones) ----
export const parseDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const isoOf = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (dt, n) => new Date(dt.getTime() + n * 86400000);
const weekdayIdx = (dt) => (dt.getUTCDay() + 6) % 7;   // Monday = 0
export const nextBusinessDay = (dt) => { let d = addDays(dt, 1); while (weekdayIdx(d) >= 5) d = addDays(d, 1); return d; };
export const longDate = (dt) => `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
export const mdy = (dt) => `${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${String(dt.getUTCDate()).padStart(2, '0')}/${dt.getUTCFullYear()}`;

// ---- names and addresses ----
const SUFFIXES = new Set(['JR', 'SR', 'II', 'III', 'IV']);
// Orange: first name, middle initial(s), last name; keeps JR/SR/III and hyphenated surnames.
export function initials(name) {
  let parts = up(name).replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  const suffix = parts.filter((p) => SUFFIXES.has(p.replace(/\.$/, '')));
  parts = parts.filter((p) => !SUFFIXES.has(p.replace(/\.$/, '')));
  if (parts.length > 2) parts = [parts[0], ...parts.slice(1, -1).map((p) => p[0]), parts[parts.length - 1]];
  return [...parts, ...suffix.slice(0, 1).map((s) => s.replace(/\.$/, ''))].join(' ');
}
const STREET_TYPES = { STREET: 'ST', AVENUE: 'AVE', ROAD: 'RD', DRIVE: 'DR', BOULEVARD: 'BLVD', LANE: 'LN', COURT: 'CT', COVE: 'CV', PLACE: 'PL', TERRACE: 'TER', CIRCLE: 'CIR',
  HIGHWAY: 'HWY', PARKWAY: 'PKWY', TRAIL: 'TRL', SQUARE: 'SQ', EXPRESSWAY: 'EXPY' };
for (const v of Object.values({ ...STREET_TYPES })) STREET_TYPES[v] = v;
const DIRECTIONS = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW' };
const UNITS = { SUITE: 'STE', APARTMENT: 'APT', FLOOR: 'FL', STE: 'STE', APT: 'APT', FL: 'FL', UNIT: 'UNIT' };
// Postal style: capitals, ST/AVE/STE/APT, N/S/E/W.
export function usps(street, unit = 'STE') {
  let s = up(street).replace(/\./g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*#\s*(\w+)/g, ` ${unit} $1`).trim();
  const w = s.split(' ');
  let unitAt = w.findIndex((x, i) => UNITS[x] && i > 1); if (unitAt < 0) unitAt = w.length;
  let typeAt = null; w.slice(0, unitAt).forEach((x, i) => { if (STREET_TYPES[x] && i > 1) typeAt = i; });
  return w.map((x, i) => (i === typeAt ? STREET_TYPES[x] : DIRECTIONS[x] && (i === 1 || (typeAt != null && i === typeAt + 1)) && w.length > 2 ? DIRECTIONS[x]
    : UNITS[x] && i >= unitAt ? UNITS[x] : x)).join(' ');
}
const ENTITY_ENDING = /[,\s]+(LLC|L\.L\.C\.|PLLC|LLP|INC\.?|INCORPORATED|CORP\.?|CORPORATION|CO\.?|LTD\.?)\s*$/;
export const dbaOf = (legal) => up(legal).replace(ENTITY_ENDING, '').replace(/^[\s,]+|[\s,]+$/g, '');
const dummyPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); return new Set(d).size <= 1 || d === '1234567890' || d === '0123456789'; };
export const dashedPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : String(p || ''); };
// A home address as street / city / state / zip, from parts or from one line ("10 HOME RD TAMPA, FL 33602").
export function splitAddress(a) {
  if (!a) return { street: '', city: '', state: '', zip: '' };
  if (typeof a === 'object') return { street: a.street || '', city: a.city || '', state: a.state || '', zip: a.zip || '' };
  const s = String(a).replace(/\s+/g, ' ').trim();
  let m = s.match(/^(.*?),\s*([^,]+?),\s*([A-Za-z]{2})\.?\s*(\d{5})(?:-\d{4})?$/);   // street, city, ST 12345
  if (m) return { street: m[1], city: m[2], state: m[3], zip: m[4] };
  m = s.match(/^(.*\b(?:ST|STREET|AVE|AVENUE|RD|ROAD|DR|DRIVE|BLVD|LN|LANE|CT|COURT|PL|PLACE|WAY|CIR|CIRCLE|HWY|PKWY|TER|TRL)\.?(?:\s+(?:STE|SUITE|APT|UNIT|#)\s*\S+)?)\s+([A-Za-z .'-]+?),\s*([A-Za-z]{2})\.?\s*(\d{5})(?:-\d{4})?$/i);
  if (m) return { street: m[1], city: m[2], state: m[3], zip: m[4] };
  return { street: s, city: '', state: '', zip: '' };
}
const homeLine = (a) => { const { street, city, state, zip } = a; return [street, city ? `${city}, ${state}` : state, zip].filter(Boolean).join(' ').toUpperCase(); };
// ABA checksum: digits x 3,7,1 repeating must total a multiple of 10.
export const abaValid = (r) => /^\d{9}$/.test(r || '') && [...r].reduce((s, d, i) => s + Number(d) * [3, 7, 1][i % 3], 0) % 10 === 0;

// ---- which paper ----
// brand: the deal's brand; state: the merchant's business state. Returns { form, notes }.
export function chooseForm(brand, state, notes = []) {
  let form = brand;
  if (state === 'TX' && form !== 'fantastic') { notes.push(`Texas business: made on Fantastic Funding paper (not ${cap(form)}), as the contracts team does for every Texas deal.`); form = 'fantastic'; }
  if (form === 'orange' && state === 'CA') { form = 'california'; notes.push('Merchant is in California, so Orange\'s California agreement was used.'); }
  if (form === 'fantastic') form = state === 'TX' ? 'fantastic_loan' : 'fantastic_rpa';
  return { form, notes };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const paperOf = (form) => (form === 'california' ? 'orange' : form.startsWith('fantastic') ? 'fantastic' : form);

/**
 * Everything for one deal. input = {
 *   brand, date (YYYY-MM-DD, documents date), price, factor, n, payment (stated, optional), freq ('daily'|'weekly'|'biweekly'),
 *   weekday, feePct, feeAmount, prior, statedNet, avgRevenue, specifiedPct, roundUp (Epic staff rounding), ownStaff (Fantastic staff),
 *   brokerComp ($), epo: [{ days, factor } | { days, discountPct }],
 *   business: { legal, dba, ein, entityType, orgState, street, city, state, zip, phone, email, and },
 *   owners: [{ name, address, ssn, phone, email }], banks: [{ bank, routing, account }], entities: [{ name, address, ein }] }
 */
export function makeDeal(input) {
  const notes = [];
  const today = parseDate(input.date);
  const biz = input.business || {};
  const state = up(biz.state).trim();
  const { form } = chooseForm(input.brand, state, notes);
  const paper = paperOf(form);
  const epicPaper = EPIC_PAPERS.includes(paper);

  // defaults (section 5)
  let factor = input.factor || null, n = input.n || null, feePct = input.feePct ?? null;
  if (epicPaper && !factor) { factor = 1.5; notes.push(`No factor given; used 1.5, as the contracts team does on ${paper === 'epic' ? 'Epic deals' : 'Epic deals (used for Montium too - check)'}.`); }
  if (paper === 'fantastic' && input.ownStaff && !factor) { factor = 1.5; notes.push('No factor given; used 1.5, as the contracts team does on Fantastic Funding\'s own deals.'); }
  const defaultFee = epicPaper || (paper === 'fantastic' && input.ownStaff) ? 10 : 6;
  let avgRevenue = input.avgRevenue || null, specified = input.specifiedPct ?? null, calcRevenue = null;
  let roundUp = !!input.roundUp;
  const freq = input.freq || 'weekly';
  if (form === 'fantastic_rpa' && !avgRevenue && specified == null) {
    avgRevenue = FF_DEFAULT_REVENUE;
    notes.push(`No revenue given; used monthly revenue of $${money(FF_DEFAULT_REVENUE)} for the purchase % and the disclosure calculator, as the contracts team does on Fantastic deals outside Texas - change it if the revenue is known.`);
  }
  if (epicPaper && !avgRevenue && specified == null) {
    if (EPIC_DISCLOSURE_STATES.includes(state)) {
      calcRevenue = [...EPIC_CALC_REVENUE]; roundUp = false;
      notes.push('No revenue given; disclosure calculator filled with monthly revenue of $150,000 / $75,000 / $75,000 / $75,000 and the contract % taken from it, as the contracts team does on Epic deals with a disclosure - change it if the revenue is known.');
    } else { specified = 25; notes.push('No revenue given; specified % set to 25%, as the contracts team does on Epic deals - change it if the revenue is known.'); }
  }

  const price = Number(input.price) || 0;
  const stated = input.payment ? Number(input.payment) : null;
  if (price && factor && !n && stated) {
    const exact = (price * factor) / stated; n = Math.ceil(exact - 1e-9);
    notes.push(`No number of payments given; $${money(price * factor)} payback / $${money(stated)} payment = ${g(exact)} -> used ${n}.` + (exact === n ? '' : ' Not a whole number: check the term and the last payment.'));
  }
  if (!(price && factor && n)) throw new Error(`The purchase price, factor and number of payments are all needed (got ${price || 'none'}, ${factor || 'none'}, ${n || 'none'}).`);
  const payback = r2(price * factor);
  if (feePct == null && !input.feeAmount) { feePct = defaultFee; notes.push(`No fee given; used ${g(feePct)}%.`); }
  const fees = input.feeAmount ? Number(input.feeAmount) : r2((price * feePct) / 100);
  const prior = Number(input.prior) || 0;
  let net = r2(price - fees - prior);
  if (input.statedNet != null && input.statedNet !== '' && Math.abs(input.statedNet - net) >= 0.005) {
    notes.push(`Stated net $${money(input.statedNet)} doesn't add up: price $${money(price)} - fee $${money(fees)} - balance $${money(prior)} = $${money(net)}. Printed the stated net and left the price and fee as they are - check.`);
    net = Number(input.statedNet);
  }
  let payment = r2(payback / n);
  if (roundUp && stated == null && payment !== Math.trunc(payment)) {
    const exact = payment; payment = Math.ceil(payback / n);
    notes.push(`Payment rounded up from $${money(exact)} to $${money(payment)}, as the contracts team does on Epic deals (${n} x $${money(payment)} = $${money(payment * n)}, $${money(payment * n - payback)} over the $${money(payback)} payback).`);
  }
  if (stated != null && Math.abs(stated - payment) >= 0.005) { notes.push(`Stated payment $${money(stated)}; payback / payments gives $${money(payment)}. Used the stated figure.`); payment = stated; }

  const daily = freq === 'daily', biweekly = freq === 'biweekly';
  let weekday;
  if (daily) weekday = 'Monday-Friday';
  else if (input.weekday) weekday = cap(String(input.weekday).toLowerCase());
  else { weekday = weekdayIdx(today) < 5 ? WEEKDAYS[weekdayIdx(today)] : 'Monday'; notes.push(`No payment day given; used ${weekday} (the day the documents are made).`); }
  if (biweekly) notes.push('Bi-weekly payments: the contract prints WEEKLY and the disclosure uses the weekly sheet. Underwriting must check this deal before it goes out.');
  const perMonth = daily ? 21.5 : biweekly ? 2.15 : 4.3;
  if (specified == null && calcRevenue) {
    const avg = calcRevenue.reduce((s, x) => s + x, 0) / calcRevenue.length;
    specified = r2((payment * perMonth / avg) * 100);
    if (!(specified >= PCT_MIN && specified <= PCT_MAX)) {
      const usual = specified, exact = (payment * perMonth) / 0.25, step = exact >= 100000 ? 50000 : 5000;
      let revenue = Math.ceil(exact / step) * step;
      if (!((payment * perMonth / revenue) * 100 >= PCT_MIN && (payment * perMonth / revenue) * 100 <= PCT_MAX)) revenue = r2(exact);
      calcRevenue = [revenue, revenue, revenue, revenue];
      specified = r2((payment * perMonth / revenue) * 100);
      notes.push(`Purchase %: the usual $150,000 / $75,000 revenue gives ${usual.toFixed(2)}%, outside 10%-30%; used monthly revenue of $${money(revenue)} in the calculator and contract -> ${specified.toFixed(2)}%.`);
    }
  } else if (specified == null && avgRevenue) {
    specified = r2((payment * perMonth / avgRevenue) * 100);
    if (epicPaper && !(specified >= PCT_MIN && specified <= PCT_MAX)) notes.push(`${specified.toFixed(2)}% is outside the 10%-30% range (from the revenue given) - check.`);
  } else if (specified == null) notes.push('No specified percentage or average revenue - left blank.');
  if (!avgRevenue && !calcRevenue && specified == null) notes.push('No average revenue - left blank.');

  // business (section 6)
  const legal = up(biz.legal).replace(/\s+/g, ' ').trim();
  if (!legal) notes.push('Business legal name missing.');
  const dba = biz.dba ? up(biz.dba).trim() : dbaOf(legal);
  const sole = /SOLE/i.test(biz.entityType || '');
  const owners = (input.owners || []).filter((o) => o && o.name).map((o) => {
    const a = splitAddress(o.address); const addr = { street: usps(a.street, 'APT'), city: up(a.city), state: up(a.state), zip: String(a.zip || '').slice(0, 5) };
    return { name: paper === 'orange' ? initials(o.name) : up(o.name).replace(/,/g, ' ').replace(/\s+/g, ' ').trim(), addr, home: homeLine(addr), ssn: o.ssn || '', phone: o.phone || '', email: o.email || '' };
  });
  if (!owners.length) notes.push('No owner on the deal.');
  if (owners.length > 2) notes.push(`${owners.length} owners; the contract has room for 2 - check who signs.`);
  for (let i = 0; i < owners.length; i++) for (let j = i + 1; j < owners.length; j++) {
    const a = owners[i].ssn.replace(/\D/g, ''), b = owners[j].ssn.replace(/\D/g, '');
    if (a && a === b) { owners[i].ssn = owners[j].ssn = ''; notes.push('Two owners have the same SSN - both left blank; check.'); }
  }
  if (owners.slice(0, 2).some((o) => !o.ssn) && !input.noSsnNote) notes.push(`SSN ${owners.length > 1 ? 'boxes' : 'box'} left blank: no SSN on file for ${owners.filter((o, i) => i < 2 && !o.ssn).map((o) => o.name).join(' and ')}. Add it on the deal's Edit page and remake, or have the signer write it in.`);

  // bank (section 6): one routing number; several accounts there are joined; a second bank goes on an extra ACH page
  const banks = (input.banks || []).filter((b) => b && (b.routing || b.account));
  const main = banks[0] || {};
  const same = banks.filter((b) => b.routing === main.routing);
  const otherBanks = banks.filter((b) => b.routing !== main.routing);
  let routing = String(main.routing || '').replace(/\D/g, '');
  if (routing && !abaValid(routing)) { notes.push(`Routing number ${routing} fails the bank checksum - left blank; check the voided check.`); routing = ''; }
  const account = same.map((b) => String(b.account || '').replace(/\D/g, '')).filter(Boolean).join(' / ');
  const bankName = up(main.bank);
  if (/AMERICA/.test(bankName) && account && !account.includes('/') && account.length !== 12) notes.push(`Bank of America account numbers have 12 digits; this one has ${account.length} - check it against the check.`);
  for (const [k, v] of [['Bank name', bankName], ['Routing number', routing], ['Account number', account]]) if (!v) notes.push(`${k} missing - fill in by hand.`);
  if (otherBanks.length) notes.push(`${otherBanks.length === 1 ? 'A second bank account' : `${otherBanks.length} more bank accounts`} at another bank: listed on an extra ACH page at the end of the contract.`);
  if (!biz.ein) notes.push('EIN missing.');

  const f = {
    'COMPANY NAME': sole && owners[0] ? owners[0].name : legal, DBA: dba, AND: up(biz.and), 'STATE OF INCORPORATION': up(biz.orgState || biz.state),
    EIN: biz.ein || '', 'BUSINESS ADDRESS': usps(biz.street), 'BUSINESS CITY': up(biz.city), 'BUSINESS STATE': state, 'BUSINESS ZIP': String(biz.zip || '').slice(0, 5),
    'MERCHANTS EMAIL': biz.email || owners[0]?.email || '', 'MERCHANTS PHONE NUMBER': [biz.phone, owners[0]?.phone].find((p) => p && !dummyPhone(p)) || '',
    'PURCHASED PRICE': money(price), FEES: money(fees), RENEWAL: prior ? money(prior) : '', 'NET AMOUNT': money(net), 'PAYBACK AMOUNT': money(payback),
    'SPECIFIED PERCENTAGE': specified != null ? pct2(specified) : '', 'DAILY OR WEEKLY AMOUNT': money(payment), Dropdown12: daily ? 'DAILY' : 'WEEKLY', 'payment frequency': weekday,
    "MERCHANT'S MONTHLY DEPOSITS": avgRevenue ? money(avgRevenue) : '', 'Bank Name': bankName, 'BANK ROUTING': routing, 'BANK ACCOUNT': account,
  };
  if (sole && owners[0]) notes.push(`Sole proprietorship: the seller is the owner (${f['COMPANY NAME']}), DBA ${f.DBA}.`);
  if (owners[0]) Object.assign(f, { 'Contact Name': owners[0].name, 'Home Address': owners[0].home, SS: owners[0].ssn, 'Cellphone Number': owners[0].phone, 'Contact Notice Email': owners[0].email });
  if (owners[1]) Object.assign(f, { 'Contact Name_2': owners[1].name, 'Home Address 1': owners[1].home, 'Home Address 2': owners[1].ssn, 'Cellphone Number_2': owners[1].phone, 'Contact Notice Email_2': owners[1].email });
  const ents = (input.entities || []).filter((e) => e && e.name).map((e) => ({ name: up(e.name), address: up(e.address), ein: e.ein || '' }));
  const EXB = [['Entity Performance Guarantor 4', 'Notice address for Entity Performance Guarantor 4'], ['Entity Performance Guarantor 5', 'Notice address for Entity Performance Guarantor_2'],
    ['Entity Performance Guarantor 6', 'Notice address for Entity Performance Guarantor_3'], ['Entity Performance Guarantor 7', 'Notice address for Entity Performance Guarantor_4'], ['Entity Performance Guarantor 8', 'Notice address for Entity Performance Guarantor_5']];
  ents.slice(0, 5).forEach((e, i) => { f[EXB[i][0]] = e.name; f[EXB[i][1]] = e.address; });
  for (const k of ['Title', ...Array.from({ length: 16 }, (_, i) => `Title_${i + 2}`)]) f[k] = 'OWNER';
  const brokerComp = Number(input.brokerComp) || 0;
  const deal = { form, paper, price, factor, fees, feePct, prior, net, payback, payment, n, daily, biweekly, weekday, specified,
    avgRevenue, calcRevenue, owners, entities: ents, otherBanks, brokerComp, entityType: biz.entityType || '', today, state, legal: f['COMPANY NAME'] };
  return { f, deal, notes };
}

// ---- the contract boxes, per form (section 7) ----
export function orangeBoxes(f, deal, notes) {
  if (deal.entities.length > 5) notes.push(`${deal.entities.length} Exhibit B entities; the page holds 5 - the rest need an extra Exhibit B page.`);
  deal.entities.forEach((e) => { if (!e.address) notes.push(`${e.name}: no address on file for Exhibit B - add it before sending.`); });
  return { ...f };   // the agreement date is left blank
}

export function entityTypeOf(name) {
  const n = up(name);
  if (/\bL\.?\s?L\.?\s?C\b/.test(n)) return 'LLC';
  if (/\b(INC|INCORPORATED|CORP|CORPORATION|CO)\b\.?$/.test(n.replace(/[\s.,]+$/, ''))) return 'INC';
  return '';
}

export function californiaBoxes(f, deal, notes) {
  const legal = f['COMPANY NAME'], sp = (f['SPECIFIED PERCENTAGE'] || '').replace(/[%\s]+$/, '');
  const v = { DATE: mdy(deal.today), 'PURCHASED AMOUNT': f['PAYBACK AMOUNT'], 'PURCHASE PRICE': f['PURCHASED PRICE'], REFI: f.RENEWAL || '0.00', 'TOTAL FUNDS': f['NET AMOUNT'],
    'SPECIFIED PERCENTAGE': sp, 'ESTIMATED PAYMENT': f['DAILY OR WEEKLY AMOUNT'], [deal.daily ? 'DAILY' : 'WEEKLY']: 'X', FEE: f.FEES,
    'FEE PERCENT': g(deal.price ? (deal.fees / deal.price) * 100 : 0), 'MONTHLY SALES': f["MERCHANT'S MONTHLY DEPOSITS"],
    'SELLER 1 LEGAL NAME': legal, 'SELLER 1 DBA': f.DBA, 'SELLER 1 ENTITY': entityTypeOf(legal), 'SELLER 1 STATE OF INCORPORATION': f['STATE OF INCORPORATION'], 'SELLER 1 EIN': f.EIN,
    'SELLER 1 ADDRESS': f['BUSINESS ADDRESS'], 'SELLER 1 CITY': f['BUSINESS CITY'], 'SELLER 1 STATE': f['BUSINESS STATE'], 'SELLER 1 ZIP': f['BUSINESS ZIP'],
    'SELLER 1 PHONE': f['MERCHANTS PHONE NUMBER'], 'SELLER 1 EMAIL': f['MERCHANTS EMAIL'] };
  notes.push(`Made on Orange's California agreement. Seller #2 and the signature names are left blank; page 9 prints "per day/week" after the payment (this deal is ${deal.daily ? 'daily' : 'weekly'}).`);
  if (deal.biweekly) notes.push('Bi-weekly payments: the California agreement only has Monthly / Daily / Weekly boxes and Weekly is marked - fix it by hand.');
  if (!v['SELLER 1 ENTITY']) notes.push('Entity type (LLC / INC / Sole Prop) not clear from the name - fill it in on page 2.');
  if (!sp) notes.push('No specified percentage - the % blanks are empty.');
  if (!f["MERCHANT'S MONTHLY DEPOSITS"]) notes.push('No average monthly sales - that blank on the % addendum is empty.');
  if (deal.entities.length) notes.push(`${deal.entities.length} other entit${deal.entities.length === 1 ? 'y' : 'ies'} on the deal; the California agreement has no Addendum A page - add them by hand if needed.`);
  return v;
}

const EPIC_ENTITIES = { LLC: 'LLC', PLLC: 'PLLC', LLP: 'LLP', CORPORATION: 'CORP', 'S CORPORATION': 'CORP', 'SOLE PROPRIETORSHIP': 'SOLE PROP', INC: 'INC', CORP: 'CORP' };
export function epicBoxes(f, deal, notes) {
  const half = deal.feePct != null ? `${(deal.feePct / 2).toFixed(2)}%` : `$${money(deal.fees / 2)}`;
  const legal = f['COMPANY NAME'];
  const entity = ['PLLC', 'LLC', 'LLP', 'INC', 'CORP'].find((e) => new RegExp(`\\b${e}\\b`).test(legal)) || EPIC_ENTITIES[up(deal.entityType)] || '';
  if (!entity) notes.push('Entity type (LLC / INC / CORP) not found - pick it in the dropdown.');
  const e = { 'Merchants Legal Name': legal, 'Merchants Legal Name + Other': legal, DBA: f.DBA, Entity: entity, 'Tax ID': f.EIN, DATE: longDate(deal.today),
    'Physical Address': f['BUSINESS ADDRESS'], City: f['BUSINESS CITY'], State: f['BUSINESS STATE'], Zip: f['BUSINESS ZIP'], 'Email Address': f['MERCHANTS EMAIL'],
    'Cellphone Number': dashedPhone(f['MERCHANTS PHONE NUMBER']), 'Purchase Price': money(deal.price), 'Purchased Amount': money(deal.payback),
    'Purchased Percent': deal.specified != null ? deal.specified.toFixed(2) : '', 'Payment Frequency': deal.daily ? 'DAILY ' : 'WEEKLY ', Daily: money(deal.payment),
    'A Underwriting Fee': half, 'B Origination Fee': half, 'Bank Name': f['Bank Name'], 'ABA Routing': f['BANK ROUTING'], 'DDA Account': f['BANK ACCOUNT'], Title: 'Owner' };
  deal.owners.slice(0, 2).forEach((o, i) => { e[`FOR THE MERCHANT ${i + 1}`] = o.name; e[`SSN ${i + 1}`] = o.ssn; });
  if (deal.entities.length) {
    e.Other = deal.entities.map((x) => x.name + (x.ein ? ` EIN: ${x.ein}` : '')).join(' AND ');
    if (e.Other.length > 90) notes.push(`${deal.entities.length} other businesses on page 6's 'Other' line - too long for the line; check it prints, or list them on an extra page.`);
  }
  if (deal.prior && deal.paper !== 'fantastic') notes.push('Renewal balance: the contracts team sends a separate \'BALANCE EDIT\' version for Epic - not built yet.');
  return e;
}

export function fantasticLoanBoxes(f, deal, notes) {
  const maturity = addDays(deal.today, deal.daily ? deal.n : 7 * deal.n);
  if (deal.daily) notes.push('Daily Fantastic loan: every sample was weekly, so the daily box and maturity date are untested - check them.');
  const half = r2(deal.fees / 2);
  const ff = { 'Borrower - Entity': f['COMPANY NAME'], 'Tax ID EIN of Borrower': f.EIN, 'Street Address': f['BUSINESS ADDRESS'],
    'City State': [f['BUSINESS CITY'], f['BUSINESS STATE']].filter(Boolean).join(' '), 'Zip Code': f['BUSINESS ZIP'], 'Cell Phone': f['MERCHANTS PHONE NUMBER'], 'Email Address': f['MERCHANTS EMAIL'],
    undefined: money(deal.price), undefined_2: `$${money(half)}`, undefined_3: `$${money(half)}`, undefined_4: deal.prior ? money(deal.prior) : '', undefined_5: money(deal.net),
    undefined_6: longDate(maturity), [deal.daily ? 'undefined_7' : 'daily or']: '/On', '1 Each Business Day immediately following the date of disbursement of the': String(deal.n),
    'payments of': money(deal.payment), undefined_8: money(deal.payback - deal.price), undefined_9: money(deal.payback), 'Bank Name': f['Bank Name'], 'Legal Title of Account': f['COMPANY NAME'],
    'Bank ABA': f['BANK ROUTING'], 'Account Number': f['BANK ACCOUNT'], 'Type of Account': 'BUSINESS', Title: 'Owner', Date: longDate(deal.today) };
  notes.push('Fantastic \'Bank City and State\' isn\'t on the deal record - fill it in from the check or statement.');
  deal.owners.slice(0, 2).forEach((o, k) => { const i = k + 1, sfx = i === 1 ? '_2' : '_3';
    Object.assign(ff, { [`Guarantor ${i}`]: o.name, [`Street Address${sfx}`]: o.addr.street, [`City State${sfx}`]: [o.addr.city, o.addr.state].filter(Boolean).join(' '), [`Zip Code${sfx}`]: o.addr.zip }); });
  deal.entities.slice(0, 4).forEach((e, i) => { ff[`Additional Guarantors ${i + 1}`] = `${e.name} ${e.address}`.trim(); });
  if (deal.entities.length > 4) notes.push(`${deal.entities.length} additional guarantors; the page holds 4.`);
  return ff;
}

// ---- early payoff (section 8) ----
// tiers: [{ days, factor } | { days, discountPct }]. Returns { kind: 'letter'|'form'|null, values, tiers }.
export function epoPlan(deal, f, tiers, notes, { override = false } = {}) {
  tiers = (tiers || []).filter((t) => t && +t.days > 0 && (+t.factor > 0 || +t.discountPct > 0)).map((t) => ({ ...t, days: +t.days }));
  for (const t of tiers) if (!(+t.factor > 0) && +t.discountPct > 0) {
    t.factor = (deal.payback / deal.price) * (1 - t.discountPct / 100);
    notes.push(`Early payoff ${g(+t.discountPct)}% off within ${t.days} days: $${money(deal.payback)} less ${g(+t.discountPct)}% = $${money(deal.price * t.factor)}.`);
  }
  if (!tiers.length) return null;
  tiers.sort((a, b) => a.days - b.days);
  const amount = (t) => money(deal.price * t.factor);
  if (deal.paper === 'orange') return { kind: 'letter', tiers: tiers.map((t) => ({ days: t.days, amount: amount(t) })) };
  if (deal.paper === 'montium') { notes.push('Early payoff asked for, but there\'s no Montium early payoff form yet - none was made; do it by hand.'); return null; }
  const fantastic = deal.paper === 'fantastic';
  const fits = fantastic ? tiers.length <= 2 && JSON.stringify(tiers.map((t) => t.days)) === JSON.stringify([30, 60].slice(0, tiers.length))
    : tiers.length <= 3 && JSON.stringify(tiers.map((t) => t.days)) === JSON.stringify([30, 60, 90].slice(0, tiers.length));
  if (!fits && !override) {
    notes.push(`${fantastic ? 'Fantastic\'s early payoff form prints 30 and 60 days' : 'Epic\'s early payoff form prints 30, 60 and 90 days'}; these tiers are ${tiers.map((t) => t.days).join(', ')} days, so no early payoff was made. Change the tiers, or tick "Use the form anyway" to put them on the form's lines in order.`);
    return { kind: 'blocked', tiers };
  }
  if (!fits) notes.push(`Early payoff tiers (${tiers.map((t) => t.days).join(', ')} days) put on the form's ${fantastic ? '30/60' : '30/60/90'}-day lines in order, as you chose - the printed days don't match; check.`);
  const values = { 'Merchants Legal Name': f['COMPANY NAME'], 'Purchase Price': money(deal.price), Payback: money(deal.payback), DATE: longDate(deal.today),
    'FOR THE MERCHANT 1': fantastic ? deal.owners[0]?.name || '' : deal.owners.map((o) => o.name).filter(Boolean).join(' AND ') };
  ['10%', '20%', '30%'].slice(0, fantastic ? 2 : 3).forEach((k, i) => { if (tiers[i]) values[k] = amount(tiers[i]); });
  return { kind: 'form', template: fantastic ? 'fantastic_epo_blank.pdf' : 'epic_epo_blank.pdf', values, tiers };
}

// ---- APR (section 9): XIRR on the funder's outlay and the payments, then a daily-compounded yearly rate ----
export function estimatedApr(amountFinanced, payment, n, daily, funded) {
  const dates = []; let d = nextBusinessDay(funded);
  while (dates.length < n) { if (daily && weekdayIdx(d) >= 5) { d = addDays(d, 1); continue; } dates.push(d); d = addDays(d, daily ? 1 : 7); }
  const flows = [[funded, -amountFinanced], ...dates.map((x) => [x, payment])];
  const npv = (r) => flows.reduce((s, [t, a]) => s + a / (1 + r) ** ((t - funded) / 86400000 / 365), 0);
  let lo = -0.99, hi = 1e7;
  for (let i = 0; i < 300; i++) { const mid = (lo + hi) / 2; if (npv(mid) > 0) lo = mid; else hi = mid; }
  return ((1 + lo) ** (1 / 365) - 1) * 365 * 100;
}

// ---- the whole set: which documents, with their boxes ----
// opts: { epoOverride, funder: { name, address, phone, email } } -> { form, deal, docs: [{ name, kind, template, values }], notes }
export function documentSet(input, opts = {}) {
  const { f, deal, notes } = makeDeal(input);
  const stem = f['COMPANY NAME'].replace(/[<>:"/\\|?*]/g, '').trim() || 'CONTRACT';
  const docs = [];
  const T = { orange: 'orange_frsapa_blank.pdf', california: 'orange_california_2026.pdf', fantastic_loan: 'fantastic_loan_blank.pdf', fantastic_rpa: 'fantastic_rpa_blank.pdf', epic: 'epic_rpa_blank.pdf', montium: 'montium_rpa_blank.pdf' };
  let boxes;
  if (deal.form === 'california') boxes = californiaBoxes(f, deal, notes);
  else if (deal.form === 'fantastic_loan') boxes = fantasticLoanBoxes(f, deal, notes);
  else if (deal.form === 'fantastic_rpa') { boxes = epicBoxes(f, deal, notes); notes.push('Made on Fantastic\'s Revenue Purchase Agreement (the contracts team\'s Fantastic form for deals outside Texas).'); }
  else if (EPIC_PAPERS.includes(deal.form)) boxes = epicBoxes(f, deal, notes);
  else boxes = orangeBoxes(f, deal, notes);
  docs.push({ name: `${stem} EDIT.pdf`, kind: 'contract', template: T[deal.form], values: boxes });

  // Connecticut over $250,000: a second contract on Epic and Fantastic paper
  if (deal.state === 'CT') {
    if (deal.price <= CT_OVER) { if (deal.payback > CT_OVER) notes.push(`Connecticut: price $${money(deal.price)} is not over $250,000 (only the payback, $${money(deal.payback)}, is), so only the regular contract was made.`); }
    else if (deal.form === 'epic' || deal.form === 'fantastic_rpa') {
      const ctValues = deal.form === 'fantastic_rpa' ? { ...boxes, DATE: mdy(deal.today) } : boxes;
      docs.push({ name: `${stem} CT EDIT.pdf`, kind: 'contract', template: deal.form === 'epic' ? 'epic_ct_rpa_blank.pdf' : 'fantastic_ct_rpa_blank.pdf', values: ctValues });
      notes.push(`Connecticut deal over $250,000: TWO contracts were made with the same terms - the regular one (${stem} EDIT.pdf) and the Connecticut one (${stem} CT EDIT.pdf).`);
    } else notes.push(`Connecticut deal over $250,000 on ${cap(deal.paper)} paper: the second (Connecticut) contract exists only for Epic and Fantastic, so only the regular contract was made - check.`);
  }

  // state disclosure: the merchant's business state decides
  const st = deal.state;
  const brand = deal.paper;
  const needs = deal.form !== 'fantastic_loan' && STATE_NAMES[st] && (!EPIC_PAPERS.includes(brand) || EPIC_DISCLOSURE_STATES.includes(st));
  if (needs) {
    const apr = estimatedApr(deal.price - deal.fees, deal.payback / deal.n, deal.n, deal.daily, deal.today);
    docs.push({ name: `${stem} DISCLOSURE.xlsx`, kind: 'calculator', template: `${brand}_disclosure_calculator.xlsx`, values: calculatorCells(deal, f, brand, opts.funder) });
    const shown = { ...deal, avgRevenue: deal.avgRevenue || (deal.calcRevenue ? deal.calcRevenue.reduce((s, x) => s + x, 0) / deal.calcRevenue.length : null) };
    docs.push({ name: `${stem} ${STATE_NAMES[st].toUpperCase()} DISCLOSURE.docx`, kind: 'disclosure', template: `disclosures/${EPIC_PAPERS.includes(brand) ? 'epic/' : ''}${st}.docx`,
      values: { deal: shown, f: pick(f, ['COMPANY NAME', 'BUSINESS ADDRESS', 'BUSINESS CITY', 'BUSINESS STATE', 'BUSINESS ZIP']), apr, brand, state: st } });
    if (!deal.avgRevenue && !deal.calcRevenue) notes.push('No average monthly revenue on the deal, so the disclosure shows revenue of $.00 and leaves the payment % blank - add the revenue and remake.');
    if (st === 'VA' && !deal.brokerComp && !EPIC_PAPERS.includes(brand)) notes.push('Virginia disclosure shows the broker\'s compensation, and none is on the deal - the disclosure says $.00; add the broker compensation and remake.');
    if (st === 'VA' && brand === 'epic') notes.push('Epic\'s Virginia disclosure prints \'Must be disclosed in "days"\' where the number of payments belongs on weekly deals (as Epic\'s form does) - check that line.');
    if (deal.biweekly) notes.push('Bi-weekly: disclosure filled on the weekly sheet with the bi-weekly payments - underwriting must check it.');
    notes.push(`APR assumes funding ${mdy(deal.today)} and the first debit ${mdy(nextBusinessDay(deal.today))}; if funding moves, remake the documents. Disclosures follow past practice for which states need them: confirm with counsel.`);
  }

  // early payoff
  const epo = epoPlan(deal, f, input.epo, notes, { override: !!opts.epoOverride });
  if (epo?.kind === 'letter') docs.push({ name: `${stem} EPO.pdf`, kind: 'epo_letter', values: { merchant: f['COMPANY NAME'], price: f['PURCHASED PRICE'], payback: f['PAYBACK AMOUNT'], specified: f['SPECIFIED PERCENTAGE'], payment: f['DAILY OR WEEKLY AMOUNT'], unit: deal.daily ? 'daily' : 'weekly', tiers: epo.tiers } });
  else if (epo?.kind === 'form') docs.push({ name: `${stem} EPO.pdf`, kind: 'epo_form', template: epo.template, values: epo.values });
  return { form: deal.form, deal, fields: f, contract: boxes, docs, notes };
}
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

// Disclosure calculator cells (sheet 'MCA Daily (M-F)' or 'MCA Weekly'). Funder details come from the portal's brand
// record, not the calculator's own copy (some still show Epic's address).
export function calculatorCells(deal, f, brand, funder) {
  const first = nextBusinessDay(deal.today), weeks = deal.daily ? deal.n / 5 : deal.n;
  const cells = { B6: deal.price, E5: Math.round((deal.payback / deal.price) * 10000) / 10000, B7: deal.prior, B8: deal.fees, D9: deal.brokerComp || 0, B11: weeks,
    B12: deal.today.getUTCMonth() + 1, B13: deal.today.getUTCDate(), B14: first.getUTCMonth() + 1, B15: first.getUTCDate(),
    Q3: `${deal.today.getUTCMonth() + 1}/${deal.today.getUTCDate()}/${deal.today.getUTCFullYear()}`, Q4: f['COMPANY NAME'],
    Q5: [f['BUSINESS ADDRESS'], f['BUSINESS CITY'], f['BUSINESS STATE'], f['BUSINESS ZIP']].filter(Boolean).join(' ') };
  const months = deal.calcRevenue || (deal.avgRevenue ? [deal.avgRevenue, deal.avgRevenue, deal.avgRevenue, deal.avgRevenue] : brand !== 'orange' ? EPIC_CALC_REVENUE : [0, 0, 0, 0]);
  ['B17', 'C17', 'D17', 'E17'].forEach((c, i) => { cells[c] = months[i]; });
  if (funder) { if (funder.name) cells.Q7 = funder.name; if (funder.address) cells.Q8 = funder.address; if (funder.phone) cells.Q9 = funder.phone; if (funder.email) cells.Q10 = funder.email; }
  return { sheet: deal.daily ? 'MCA Daily (M-F)' : 'MCA Weekly', cells };
}

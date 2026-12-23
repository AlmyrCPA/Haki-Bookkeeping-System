/**
 * Haki -> Offline eBIRForms draft savefiles for several BIR returns.
 * Field layouts: ebir-layouts.json, read from eBIRForms package v7.9.6.2.1.
 * The 1601-C has its own module: ebir1601c.js. ebirLayouts.json holds the forms in use, without their label text.
 *
 * The files are NOT standard XML. Keep the ids and the closing line as they are.
 * Amounts are integer centavos. This module formats and writes; it does not compute tax.
 */
const up = (s) => String(s ?? '').trim().toUpperCase();
const esc = (s) => String(s).replace(/[^A-Za-z0-9@*_+\-./]/g, (c) => {
  const n = c.charCodeAt(0), h = n.toString(16).toUpperCase();
  return n < 256 ? '%' + h.padStart(2, '0') : '%u' + h.padStart(4, '0');
});
// Real saves keep & and letters such as Ñ as they are (one byte each) in the page 2 name.
const entity = (s) => s.replace(/[<>]|[^\x20-\x7e\xa0-\xff]/g, (c) => `&#${c.charCodeAt(0)};`);
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Formats centavos the way the field expects: 1,234.56 or whole pesos (50 centavos rounds up). */
export function formatAmount(centavos, field, parens = false) {
  const a = Math.abs(centavos);
  const whole = field.default === '0';
  const text = whole ? group(Math.floor((a + 50) / 100)) : `${group(Math.floor(a / 100))}.${String(a % 100).padStart(2, '0')}`;
  if (centavos >= 0 || /^[0.,]+$/.test(text)) return text;
  return parens ? `(${text})` : `-${text}`;
}

export const isAmountField = (f) => f.type === 'text' && (f.default === '0.00' || f.default === '0') &&
  !/(sheets|FinalFlag|CtrModal)/i.test(f.id);

/**
 * @param {object} layouts parsed ebir-layouts.json
 * @param {string} form    key in layouts, e.g. '2550Qv2024'
 * @param {object} r
 *   taxpayer  { tin, branchCode, rdoCode, name, name2 (page 2 of the 2550Q), address, zip, phone, email, lineOfBusiness }
 *   period    { year, month, quarter } - month is the year-end month on income tax, VAT and percentage tax returns
 *   amended   boolean;  amendmentNo number
 *   amounts   { fieldId: centavos }
 *   values    { fieldId: text | option value | true }  - text, dropdowns, radio buttons, checkboxes
 *   atcRows   1601EQ: [{ atc, base, withheld }] with category 'P' or 'G'; 2551Q: [{ atc, rate, base, due }]
 *   rows      repeated rows, one group per schedule: [{ 'txtDatePurchase1': ['..', '..'], .. }]
 * Field ids may omit the form prefix.
 */
export function buildDraft(layouts, form, r) {
  const L = layouts[form];
  if (!L) throw new Error(`Unknown form: ${form}`);
  const errors = [], need = (ok, m) => { if (!ok) errors.push(m); };
  const H = L.header, T = r.taxpayer ?? {}, p = r.period ?? {};
  const byId = new Map(L.fields.map((f) => [f.id, f]));
  const out = new Map(L.fields.map((f) => [f.id, f.default]));
  const full = (id) => (byId.has(L.prefix + id) ? L.prefix + id : byId.has(id) ? id : null);

  need(/^\d{9}$/.test(T.tin ?? ''), 'TIN must be 9 digits, without the branch code.');
  need(/^\d{5}$/.test(T.branchCode ?? ''), 'Branch code must be 5 digits, for example 00000.');
  need(/^[0-9A-Z]{3}$/.test(T.rdoCode ?? '') && T.rdoCode !== '000', 'RDO code is missing or invalid.');
  for (const [k, label] of [['name', 'Registered name'], ['address', 'Registered address'], ['zip', 'ZIP code'], ['phone', 'Contact number']])
    need(up(T[k]), `${label} is missing.`);
  need(Number.isInteger(p.year) && p.year >= 2018, 'Year must be 2018 or later.');
  if (H.month && H.file !== '12Y') need(Number.isInteger(p.month) && p.month >= 1 && p.month <= 12, 'Month is missing.');
  if (H.quarter) need(p.quarter >= 1 && p.quarter <= H.quarter.length, `Quarter must be 1 to ${H.quarter?.length}.`);

  // Header
  const tin = [0, 3, 6].map((i) => String(T.tin ?? '').slice(i, i + 3));
  const month = H.file === '12Y' ? 12 : p.month;
  const mm = String(month ?? '').padStart(2, '0');
  H.tin.forEach((id, i) => out.set(id, tin[i]));
  const set = (key, v) => { if (H[key]) out.set(H[key], v); };
  set('branch', T.branchCode); set('rdo', T.rdoCode); set('rdo2', T.rdoCode); set('name', up(T.name));
  set('zip', up(T.zip)); set('phone', up(T.phone)); set('email', T.email ?? ''); set('lob', up(T.lineOfBusiness));
  set('year', String(p.year)); set('year2', String(p.year).slice(2)); set('month', mm);
  out.set(H.address[0], up(T.address));
  out.set(H.amended[0], !!r.amended); out.set(H.amended[1], !r.amended);
  H.quarter?.forEach((id, i) => out.set(id, i + 1 === p.quarter));
  const copy = { tin1: tin[0], tin2: tin[1], tin3: tin[2], branch: T.branchCode, name: up(T.name), name2: up(T.name2 ?? T.name) };
  for (const [id, k] of Object.entries(H.copies)) out.set(id, copy[k]);

  // Amounts and other values
  for (const [k, v] of Object.entries(r.amounts ?? {})) {
    const id = full(k), f = byId.get(id);
    if (!f) { errors.push(`Unknown field: ${k}`); continue; }
    if (!isAmountField(f)) { errors.push(`Not an amount field: ${k}`); continue; }
    if (!Number.isSafeInteger(v)) { errors.push(`${k} must be whole centavos.`); continue; }
    out.set(id, formatAmount(v, f, L.parens));
  }
  for (const [k, v] of Object.entries(r.values ?? {})) {
    const id = full(k), f = byId.get(id);
    if (!f) { errors.push(`Unknown field: ${k}`); continue; }
    if (f.type === 'radio') {
      if (typeof v !== 'boolean') { errors.push(`${k} must be true or false.`); continue; }
      if (v && f.group) for (const g of L.fields) if (g.type === 'radio' && g.group === f.group) out.set(g.id, false);
      out.set(id, v);
    } else if (f.type === 'checkbox') {
      need(typeof v === 'boolean', `${k} must be true or false.`); out.set(id, v);
    } else if (f.type === 'select') {
      need(!(f.options?.length > 1) || f.options.some((o) => o[0] === String(v)), `${k}: "${v}" is not one of the choices.`);
      out.set(id, String(v));
    } else {
      need(!f.max || up(v).length <= f.max, `${k} is over ${f.max} characters.`);
      out.set(id, up(v));
    }
  }

  // 1702-RT: the name and address continue in the next field, as in real saves.
  if (form === '1702RTv2018C') {
    const n = up(T.name), a = up(T.address);
    [0, 65, 130].forEach((at, i) => out.set(full(`txtPg1Pt1I8Name${i + 1}`), n.slice(at, at + 65)));
    [[0, 100], [100, 162], [162, 224]].forEach(([from, to], i) => out.set(full(`txtPg1Pt1I9Address${i + 1}`), a.slice(from, to)));
  }

  // Alphanumeric tax code rows
  const atcBlock = [], atcTicks = [];
  if (form === '1601EQ') {
    const list = L.atc[r.category] ?? [];
    need(list.length, "Category must be 'P' (private) or 'G' (government).");
    for (const c of ['P', 'G']) out.set(`${L.prefix}optCategory:${c}`, r.category === c);
    const rows = (r.atcRows ?? []).map((x) => ({ ...x, n: list.findIndex((a) => a[0] === x.atc) + 1 })).sort((a, b) => a.n - b.n);
    rows.forEach((x) => need(x.n > 0, `ATC ${x.atc} is not in the 1601EQ list.`));
    need(new Set(rows.map((x) => x.n)).size === rows.length, 'Combine rows that have the same ATC.');
    list.forEach((a, i) => atcTicks.push([`AtcCode${i + 1}`, rows.some((x) => x.n === i + 1)]));
    for (let i = 0; i < Math.max(6, rows.length); i++) {
      const x = rows[i], c = (v) => formatAmount(v, { default: '0.00' });
      if (x) need([x.base, x.withheld].every(Number.isSafeInteger), `ATC ${x.atc}: amounts must be whole centavos.`);
      atcBlock.push([`${L.prefix}txtAtcCd${i + 1}`, x?.atc ?? ''], [`${L.prefix}txtTaxBase${i + 1}`, x ? c(x.base) : ''],
        [`${L.prefix}txtTaxRate${i + 1}`, x ? list[x.n - 1]?.[1] ?? '' : ''], [`${L.prefix}txtTaxbeWithHeld${i + 1}`, x ? c(x.withheld) : '0.00']);
    }
    const more = rows.slice(6).reduce((s, x) => s + x.withheld, 0);
    // As in real eBIRForms saves: 0.00 once any ATC is chosen, and the table size counts the total row.
    if (rows.length) out.set(`${L.prefix}txtTotalOtherTax`, formatAmount(more, { default: '0.00' }));
    out.set('hPartIITableSize', String(Math.max(6, rows.length) + 1));
  }
  if (form === '2551Qv2018') {
    need((r.atcRows ?? []).length <= 6, 'The 2551Q has room for 6 ATC rows.');
    (r.atcRows ?? []).slice(0, 6).forEach((x, i) => {
      const n = L.atc.findIndex((a) => a[0] === x.atc && Number(a[1]) === Number(x.rate)) + 1;
      need(n > 0, `ATC ${x.atc} at ${x.rate}% is not in the 2551Q list.`);
      const id = (s) => full(s + (i + 1));
      out.set(id('drpATC'), String(n)); out.set(id('txtATCRate'), L.atc[n - 1]?.[1] ?? '');
      out.set(id('txtATCAmt'), formatAmount(x.base, { default: '0.00' })); out.set(id('txtATCDue'), formatAmount(x.due, { default: '0.00' }));
    });
  }
  // Repeated schedule rows fill the two blank ones in the layout. Later rows follow in the same field order.
  const after = new Map();
  for (const g of r.rows ?? []) {
    const bases = Object.keys(g), n = g[bases[0]].length;
    need(bases.every((b) => byId.has(`${b}0`)), 'Unknown repeated field.');
    need(bases.every((b) => g[b].length === n), 'Repeated rows must have the same length.');
    const more = [];
    for (let i = 0; i < n; i++) for (const b of bases) {
      if (byId.has(b + i)) out.set(b + i, up(g[b][i])); else more.push([b + i, up(g[b][i])]);
    }
    after.set(bases[bases.length - 1] + '1', more);
  }

  // Write
  const warnings = [...L.notes];
  const nameIds = new Set(Object.entries(H.copies).filter(([, k]) => k === 'name' || k === 'name2').map(([id]) => id));
  let body = '';
  const put = (id, v) => { body += `<div>${id}=${v}${id}=</div>\r\n`; };
  // Same field order as a real eBIRForms save: ATC rows before their total, ATC ticks after the payment details.
  const ordered = [];
  for (const e of out) {
    if (e[0] === `${L.prefix}txtTotalOtherTax`) ordered.push(...atcBlock);
    if (e[0] === 'hPartIITableSize') ordered.push(...atcTicks);
    ordered.push(e);
    if (after.has(e[0])) ordered.push(...after.get(e[0]));
  }
  for (const [id, v] of ordered) {
    if (H.address[1] === id) continue; // the second address line is stored with the first
    if (byId.get(id)?.esc || id === H.address[0]) {
      const e = esc(v);
      if (id === H.address[0] && L.addressSplit && /%(u[0-9A-F]{0,3}|[0-9A-F]?)$/.test(e.slice(0, L.addressSplit)) && e.length > L.addressSplit)
        warnings.push('The address may look wrong at the line break in eBIRForms. Check it before submitting.');
      put(id, e);
    } else if (nameIds.has(id)) put(id, entity(String(v)));
    else {
      need(!/[<>&=]|[^\x20-\x7e]/.test(String(v)), `${id.replace(L.prefix, '')} has characters eBIRForms cannot store.`);
      put(id, v);
    }
  }
  if (errors.length) throw Object.assign(new Error(`Cannot create the ${form} file.`), { errors });

  const q = `Q${p.quarter}`;
  const period = { MY: mm + p.year, YQ: p.year + q, MYQ: mm + p.year + q, '12Y': `12${p.year}`, Y: String(p.year) }[H.file];
  const version = r.amended ? `V${r.amendmentNo ?? 1}` : '';
  return {
    filename: `${T.tin}${T.branchCode}-${form}-${period}${version}.xml`,
    content: `<?xml version='1.0'?>\r\n${body}\r\n${L.trailer}`, // one byte per character (Latin-1), no BOM
    warnings,
  };
}

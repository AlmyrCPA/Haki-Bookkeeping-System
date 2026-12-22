/**
 * Haki -> Offline eBIRForms draft savefile for BIR Form 1601-C, January 2018 (ENCS).
 * Layout follows BIR-Form1601Cv2018.hta, eBIRForms package v7.9.6.2.1.
 *
 * The file is NOT standard XML: the field ids, their order and the closing line matter.
 * Pure functions: no DOM, no network. Amounts are integer centavos.
 */
const P = 'frm1601c:';
// Ending this line with "0" marks the return as a locked final copy. Never add it.
const CLOSE = 'All Rights Reserved BIR 2012.';
const TREATY = { none: '0', special: '1', treaty: '2', both: '3' };

const up = (s) => String(s ?? '').trim().toUpperCase();

// Same output as the legacy escape() that eBIRForms uses (%20, %D1, %u2019).
function esc(s) {
  return String(s).replace(/[^A-Za-z0-9@*_+\-./]/g, (c) => {
    const n = c.charCodeAt(0);
    const hex = n.toString(16).toUpperCase();
    return n < 256 ? '%' + hex.padStart(2, '0') : '%u' + hex.padStart(4, '0');
  });
}

// HTML entities, for the one name field that eBIRForms does not escape.
const entity = (s) => s.replace(/[&<>]|[^\x20-\x7e]/g, (c) => `&#${c.charCodeAt(0)};`);

function money(c) {
  const a = Math.abs(c);
  const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (c < 0 ? '-' : '') + whole + '.' + String(a % 100).padStart(2, '0');
}

/** Computed lines. Use this one function for the page, PDF and export. */
export function compute1601C(amounts, schedule = []) {
  const t = {};
  for (const n of [14, 15, 16, 17, 18, 19, 20, 23, 25, 28, 29, 32, 33, 34]) t[n] = amounts[n] ?? 0;
  t[21] = t[15] + t[16] + t[17] + t[18] + t[19] + t[20];
  t[22] = t[14] - t[21];
  t[24] = t[22] - t[23];
  t[26] = schedule.reduce((sum, r) => sum + (r.shouldBeDue - r.taxPaid), 0);
  t[27] = t[25] + t[26];
  t[30] = t[28] + t[29];
  t[31] = t[27] - t[30];
  t[35] = t[32] + t[33] + t[34];
  t[36] = t[31] + t[35];
  return t;
}

/** Returns a list of problems. An empty list means the file can be created. */
export function validate1601C(r, today = new Date()) {
  const e = [];
  const need = (ok, msg) => { if (!ok) e.push(msg); };
  const a = r.amounts ?? {};
  need(Number.isInteger(r.month) && r.month >= 1 && r.month <= 12, 'Month is invalid.');
  need(Number.isInteger(r.year) && r.year >= 2018, 'Year must be 2018 or later for this form version.');
  need(r.year * 12 + r.month <= today.getFullYear() * 12 + today.getMonth() + 1, 'Return period cannot be in the future.');
  need(/^\d{9}$/.test(r.tin ?? ''), 'TIN must be 9 digits, without the branch code.');
  need(/^\d{5}$/.test(r.branchCode ?? ''), 'Branch code must be 5 digits, for example 00000.');
  need(/^[0-9A-Z]{3}$/.test(r.rdoCode ?? '') && r.rdoCode !== '000', 'RDO code is missing or invalid.');
  need(up(r.name), 'Withholding agent name is missing.');
  need(up(r.address), 'Registered address is missing.');
  need(up(r.address).length <= 150, 'Registered address is over 150 characters.');
  need(['private', 'government'].includes(r.category), 'Category of withholding agent is missing.');
  need(Object.hasOwn(TREATY, r.treaty ?? 'none'), 'Item 13A is invalid.');
  need(Number.isInteger(r.sheets ?? 0) && (r.sheets ?? 0) >= 0 && (r.sheets ?? 0) <= 99, 'Number of sheets is invalid.');
  for (const [k, v] of Object.entries(a)) need(Number.isSafeInteger(v) && v >= 0, `Item ${k} must be zero or more, in whole centavos.`);
  need(!a[28] || r.amended, 'Item 28 is for amended returns only.');
  if (r.taxWithheld) {
    need(a[14] > 0, 'Item 14 must be above zero when Item 3 is Yes.');
    need(a[25] > 0, 'Item 25 must be above zero when Item 3 is Yes.');
  } else {
    need(!a[25], 'Item 25 has an amount but Item 3 is No.');
  }
  // eBIRForms does not escape these fields, so allow safe characters only.
  for (const [label, v, max, required] of [
    ['ZIP code', r.zip, 12, true], ['Contact number', r.contactNumber, 20, true],
    ['Item 20 description', r.other20, 25], ['Item 29 description', r.other29, 25],
  ]) {
    need(!required || up(v), `${label} is missing.`);
    need(/^[A-Z0-9 .,()/+-]*$/.test(up(v)) && up(v).length <= max, `${label} has unsupported characters or is over ${max} characters.`);
  }
  need(/^[^\s<>&="']*$/.test(r.email ?? ''), 'Email address is invalid.');
  (r.schedule ?? []).forEach((s, i) => {
    const row = `Schedule 1 row ${i + 1}`;
    need(/^(0[1-9]|1[0-2])\/\d{4}$/.test(s.month ?? ''), `${row}: month must be MM/YYYY.`);
    need(/^((0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])\/\d{4})?$/.test(s.datePaid ?? ''), `${row}: date paid must be MM/DD/YYYY.`);
    for (const v of [s.bankCode, s.number]) need(/^[A-Z0-9]{0,20}$/.test(up(v)), `${row}: bank and number allow up to 20 letters and digits.`);
    for (const v of [s.taxPaid, s.shouldBeDue]) need(Number.isSafeInteger(v) && v >= 0, `${row}: amount is invalid.`);
  });
  return e;
}

/** Returns { filename, content, totals, warnings }. Throws with .errors if the data is invalid. */
export function build1601CDraft(r, today = new Date()) {
  const errors = validate1601C(r, today);
  if (errors.length) throw Object.assign(new Error('Cannot create the eBIRForms file.'), { errors });

  const sched = r.schedule ?? [];
  const t = compute1601C(r.amounts, sched);
  const mm = String(r.month).padStart(2, '0');
  const tin = [r.tin.slice(0, 3), r.tin.slice(3, 6), r.tin.slice(6, 9)];
  const treaty = TREATY[r.treaty ?? 'none'];
  const address = esc(up(r.address));
  const warnings = [];
  // eBIRForms splits the escaped address at 100 characters, which can cut a %XX code in half.
  if (address.length > 100 && /%(u[0-9A-F]{0,3}|[0-9A-F]?)$/.test(address.slice(0, 100))) {
    warnings.push('The address may look wrong at the line break in eBIRForms. Check Item 9 before submitting.');
  }

  const NL = '\r\n';
  // Same layout as an eBIRForms save: 12-space indent, tab before each line break.
  const IND = ' '.repeat(12);
  let out = `<?xml version='1.0'?>\t${NL}`;
  const raw = (id, v) => { out += `${IND}<div>${id}=${v}${id}=</div>\t${NL}`; };
  const f = (id, v) => raw(P + id, v);
  const amt = (from, to) => { for (let n = from; n <= to; n++) f('txtTax' + n, money(t[n])); };

  f('txtMonth', mm);
  f('txtYear', r.year);
  f('AmendedRtn_1', !!r.amended);
  f('AmendedRtn_2', !r.amended);
  f('TaxWithheld_1', !!r.taxWithheld);
  f('TaxWithheld_2', !r.taxWithheld);
  f('txtSheets', r.sheets ?? 0);
  f('txtATC', 'WW010');
  tin.forEach((v, i) => f('txtTIN' + (i + 1), v));
  f('txtBranchCode', r.branchCode);
  f('txtRDOCode', r.rdoCode);
  f('txtTaxpayerName', esc(up(r.name)));
  f('txtAddress', address); // both address lines share this one record
  f('txtZipCode', up(r.zip));
  f('txtTelNum', up(r.contactNumber));
  f('CatAgent_P', r.category === 'private');
  f('CatAgent_G', r.category === 'government');
  raw('txtEmail', String(r.email ?? '').trim()); // as typed: real eBIRForms saves keep its case
  f('SpecialTax_1', treaty !== '0');
  f('SpecialTax_2', treaty === '0');
  f('selTreaty', treaty);
  amt(14, 19);
  f('txt20Other', up(r.other20));
  amt(20, 28);
  f('txt29Other', up(r.other29));
  amt(29, 36);
  // Tax agent and payment details are left blank, as in a new eBIRForms return.
  for (const id of ['txtTaxAgentNo', 'txtDateIssue', 'txtDateExpiry']) raw(id, '');
  for (const id of ['Agency37', 'Number37', 'Date37', 'Amount37', 'Agency38', 'Number38', 'Date38', 'Amount38',
    'Number39', 'Date39', 'Amount39', 'Particular40', 'Agency40', 'Number40', 'Date40', 'Amount40']) f('txt' + id, '');
  tin.forEach((v, i) => f('txtPg2TIN' + (i + 1), v));
  f('txtPg2BranchCode', r.branchCode);
  f('txtPg2TaxpayerName', entity(up(r.name)));
  const rows = [...sched];
  while (rows.length < 3) rows.push({ taxPaid: 0, shouldBeDue: 0 });
  rows.forEach((s, i) => {
    raw('chkScheduleDelete' + i, false);
    f('sched1:txtMonthYear' + i, s.month ?? '');
    f('sched1:txtDatePaid' + i, s.datePaid ?? '');
    f('sched1:txtBankCode' + i, up(s.bankCode));
    f('sched1:txtNumber' + i, up(s.number));
    f('sched1:txtTaxPaid' + i, money(s.taxPaid));
  });
  rows.forEach((s, i) => {
    f('sched1:txtShouldTaxDue' + i, money(s.shouldBeDue));
    f('sched1:txtAdjustments' + i, money(s.shouldBeDue - s.taxPaid));
  });
  f('sched1:txtTotal1', money(t[26]));
  f('txtCurrentPage', 1);
  f('txtMaxPage', 2);
  f('txtLineBus', esc(up(r.lineOfBusiness)));
  out += `${IND}\t${NL}${IND}${CLOSE}`;

  const version = r.amended ? `V${r.amendmentNo ?? 1}` : '';
  return {
    filename: `${r.tin}${r.branchCode}-1601Cv2018-${mm}${r.year}${version}.xml`,
    content: out, // ASCII only. Save as plain text without a BOM.
    totals: t,
    warnings,
  };
}

// Monthly salary Excel: the download template, reading an upload, and comparing it with what is saved.
// Uploads may be Haki's own template or a payroll workbook with one sheet per month (sheet name MMYYYY).
import * as XLSX from "xlsx";
import { num, round2, MONTHS, normalizeTin, toMDY, applyTemplateDropdowns, addTemplateListsSheet } from "../BookkeepingApp";
import { newWorkbook, downloadWorkbook, safeFilename, colLetter } from "../reportExport";
import { employeeDisplayName, formatEmployeeTin, employedDuring, isMweRecord } from "./EmployeesRecord";
import { PAY_FIELDS, PAY_KEYS, PAY_LABEL, payOf, payTotals, payDiff, cleanPay, deriveColumns } from "./salary";

export const monthLabel = (key) => `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

/* ------------------------------ download ------------------------------ */

// [header, key, width, kind]
const COLS = [
  ["Month (MM/YYYY)", "month", 16, "text"], ["TIN", "tin", 20, "text"], ["Last Name", "lastName", 18], ["First Name", "firstName", 18], ["Middle Name", "middleName", 16],
  ["No. of Days Worked", "days", 12, "num"], ["Basic Salary", "basic", 15, "num"], ["Overtime", "overtime", 13, "num"], ["Holiday", "holiday", 13, "num"], ["Night Differential / Hazard", "nightDiff", 16, "num"],
  ["De Minimis Allowance", "deMinimis", 15, "num"], ["13th Month Pay", "benefits", 15, "num"], ["Other Non-Taxable Compensation", "otherNonTax", 18, "num"], ["Other Non-Taxable: Description", "otherDesc", 22],
  ["SSS/ECC (Employee Share)", "sssEe", 15, "num"], ["PhilHealth (Employee Share)", "phicEe", 15, "num"], ["Pag-IBIG (Employee Share)", "hdmfEe", 15, "num"],
  ["SSS/ECC (Employer Share)", "sssEr", 15, "num"], ["PhilHealth (Employer Share)", "phicEr", 15, "num"], ["Pag-IBIG (Employer Share)", "hdmfEr", 15, "num"],
  ["MWE (Yes/No)", "mwe", 10, "yn"], ["Below 250K for the Year (Yes/No)", "below250k", 14, "yn"], ["Tax Withheld", "tax", 14, "num"],
  ["Gross Salary", "fGross", 15, "calc"], ["Total EE", "fEe", 13, "calc"], ["Total ER", "fEr", 13, "calc"], ["Total Compensation", "fComp", 16, "calc"], ["Haki ID", "hid", 12],
];
const COL_AT = Object.fromEntries(COLS.map(([, k], i) => [k, colLetter(i + 1)]));
const yesNo = (v) => (v === "Y" ? "Yes" : v === "N" ? "No" : "");

// One row per employee per month: everyone employed at any time in the month, plus anyone already saved in it.
export function salaryTemplateRows(data, year, months) {
  const recs = [...(data.employeeRecords || [])].sort((a, b) => employeeDisplayName(a).localeCompare(employeeDisplayName(b)));
  const forms = data.form1601c || {};
  const rows = [];
  months.forEach((m) => {
    const key = `${year}-${String(m + 1).padStart(2, "0")}`;
    const lines = new Map(((forms[key] || {}).lines || []).map((l) => [l.employeeId, l]));
    recs.forEach((e) => {
      const line = lines.get(e.id);
      if (!line && !((e.active !== "No" || e.dateSeparated) && employedDuring(e, new Date(year, m, 1), new Date(year, m + 1, 0)))) return;
      rows.push({ key, rec: e, pay: payOf(line, e) });
    });
  });
  return rows;
}

export async function buildSalaryTemplate(data, year, months) {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet("Monthly Salaries", { views: [{ state: "frozen", ySplit: 1, xSplit: 4 }] });
  ws.columns = COLS.map(([header, key, width]) => ({ header, key, width }));
  const head = ws.getRow(1);
  head.font = { bold: true }; head.height = 45; head.alignment = { wrapText: true, vertical: "middle" };
  const rows = salaryTemplateRows(data, year, months);
  const last = Math.max(rows.length + 1, 60);
  COLS.forEach(([, , , kind], i) => { for (let r = 2; r <= last; r++) { const c = ws.getCell(r, i + 1); if (kind === "text") c.numFmt = "@"; else if (kind === "num" || kind === "calc") c.numFmt = "#,##0.00"; } });
  rows.forEach(({ key, rec, pay }, i) => {
    const r = i + 2, p = pay || {};
    const put = (k, v) => { if (v !== undefined && v !== "") ws.getCell(`${COL_AT[k]}${r}`).value = v; };
    put("month", `${key.slice(5)}/${key.slice(0, 4)}`); put("tin", formatEmployeeTin(rec.tin)); put("hid", rec.id);
    put("lastName", rec.lastName); put("firstName", rec.firstName); put("middleName", rec.middleName);
    COLS.forEach(([, k, , kind]) => { if (kind === "num" && num(p[k])) put(k, num(p[k])); });
    put("otherDesc", p.otherDesc); put("mwe", yesNo(p.mwe || (isMweRecord(rec) ? "Y" : "N"))); put("below250k", yesNo(p.below250k));
    const sum = (a, b) => `SUM(${COL_AT[a]}${r}:${COL_AT[b]}${r})`;
    const t = payTotals(p), un = num(p.eeOther);
    const f = (k, formula, result) => { ws.getCell(`${COL_AT[k]}${r}`).value = { formula, result }; };
    f("fGross", sum("basic", "otherNonTax"), t.comp); f("fEe", sum("sssEe", "hdmfEe") + (un ? `+${un}` : ""), t.ee); f("fEr", sum("sssEr", "hdmfEr"), t.er); f("fComp", `${COL_AT.fGross}${r}`, t.comp);
    if (un) ws.getCell(`${COL_AT.fEe}${r}`).note = `Includes ${un.toFixed(2)} saved without an SSS / PhilHealth / Pag-IBIG split. Filling in the three columns replaces it.`;
  });
  ws.getColumn("hid").hidden = true;
  const ranges = addTemplateListsSheet(wb, ["No / Yes"]);
  applyTemplateDropdowns(ws, { mwe: COLS.findIndex((c) => c[1] === "mwe") + 1, below250k: COLS.findIndex((c) => c[1] === "below250k") + 1 }, { mwe: { list: "No / Yes" }, below250k: { list: "No / Yes" } }, {}, ranges, last);
  const info = wb.addWorksheet("Instructions");
  info.getColumn(1).width = 110;
  [
    "Monthly Salaries — how to use this file", "",
    "One row per employee per month. Keep the header row.",
    "A blank amount leaves the saved amount unchanged. Type 0 to set it to zero.",
    "Uploading replaces each employee's amounts for that month. It never adds to them.",
    "Basic Salary is gross, before the employee's contributions. For a minimum wage earner it is the statutory minimum wage.",
    "13th Month Pay: enter the full amount. Haki splits it at the yearly ceiling.",
    "Below 250K = Yes puts the employee's taxable compensation in item 23 of the 1601-C.",
    "The employer share is for checking against the books. It is not on the 1601-C.",
    "Gross Salary, Total EE, Total ER and Total Compensation are for checking only.",
  ].forEach((t) => info.addRow([t]));
  return wb;
}
export async function downloadSalaryTemplate(data, year, months) {
  const wb = await buildSalaryTemplate(data, year, months);
  const c = data.company || {};
  const per = months.length === 12 ? `${year}` : `${String(months[0] + 1).padStart(2, "0")}${year}`;
  await downloadWorkbook(wb, safeFilename(`${c.name || c.registeredName || "Client"} - Monthly Salaries - ${per}.xlsx`));
}

/* ------------------------------ reading a file ------------------------------ */

const norm = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const HEADERS = [
  [/^MONTH(MMYYYY)?$/, "month"], [/^TIN$/, "tin"], [/^LASTNAME$/, "lastName"], [/^FIRSTNAME$/, "firstName"], [/^MIDDLENAME$/, "middleName"], [/^HAKIID$/, "hid"],
  [/^ADDRESS$/, "address"], [/^(BDAY|BIRTHDAY|DATEOFBIRTH)$/, "dob"], [/^DATEHIRED$/, "dateHired"],
  [/^NOOFDAYSWORK(ED)?$/, "days"], [/^BASICSALARY$/, "basic"], [/^OVERTIME$/, "overtime"], [/^HOLIDAY$/, "holiday"], [/^NIGHTDIFF/, "nightDiff"], [/^DEMINIMIS/, "deMinimis"],
  [/^13THMONTH/, "benefits"], [/^OTHERNONTAXABLE(COMPENSATION)?$/, "otherNonTax"], [/^OTHERNONTAXABLE.*DESCRIPTION$/, "otherDesc"],
  [/^SSS(ECC)?(EMPLOYEESHARE|EMPLOYERSHARE)?$/, "sss"], [/^(PHIC|PHILHEALTH)(EMPLOYEESHARE|EMPLOYERSHARE)?$/, "phic"], [/^(PAGIBIG|HDMF)(EMPLOYEESHARE|EMPLOYERSHARE)?$/, "hdmf"],
  [/^MWE(YESNO)?$/, "mwe"], [/^BELOW250K/, "below250k"], [/^TAXWITHHELD$/, "tax"], [/^TOTALER$/, "fileEr"], [/^TOTALCOMPENSATION$/, "fileComp"],
];
const CALC_HEADERS = [[/^MWE$/, "calcMwe"], [/^COMP(ENSATION)?BELOW250K$/, "calcBelow"], [/^TAXABLECOMPENSATION$/, "calcTaxable"], [/^TAXREQUIREDTOBEWITHHELD$/, "calcTax"]];
// Columns that hold totals or details, so leaving them out needs no warning.
const KNOWN_EXTRA = /^(STATUS|NICKNAME|POSITION|RATE|STANDARDNOOFDAYSWORK|GROSSSALARY|TOTALEE|NO)$/;
const AMOUNT_KEYS = PAY_FIELDS.map(([k]) => k).filter((k) => k !== "eeOther");

const monthFromSheet = (name) => { const m = String(name).trim().match(/^(0[1-9]|1[0-2])[-_ ]?(20\d{2})$/); return m ? `${m[2]}-${m[1]}` : null; };
function monthFromCell(c) {
  if (!c || c.v === undefined || c.v === "") return null;
  if (c.t === "n") { const d = XLSX.SSF.parse_date_code(c.v); return d && d.y >= 2018 && d.y < 2100 ? `${d.y}-${String(d.m).padStart(2, "0")}` : null; }
  const m = String(c.v).trim().match(/^(0?[1-9]|1[0-2])\/(20\d{2})$/);
  return m ? `${m[2]}-${m[1].padStart(2, "0")}` : null;
}
// A TIN typed as a number loses its leading zeros.
function tinFromCell(c) {
  if (!c || c.v === undefined) return "";
  const d = String(c.v).replace(/\D/g, "");
  if (c.t !== "n" || !d) return d;
  return d.padStart(d.length <= 9 ? 9 : d.length <= 12 ? 12 : 14, "0");
}
function amountFrom(cells) {
  let sum = 0, any = false;
  for (const c of cells) {
    if (!c || ((c.v === undefined || (c.t !== "e" && String(c.v).trim() === "")) && !c.f)) continue;
    if (c.t === "e") return { error: "has an Excel error" };
    if (c.v === undefined) return { error: "has a formula with no saved result. Open the file in Excel and save it" };
    const v = c.t === "n" ? c.v : /^-?[\d,]+(\.\d+)?$/.test(String(c.v).trim()) ? Number(String(c.v).replace(/,/g, "")) : NaN;
    if (!Number.isFinite(v)) return { error: `has text: "${String(c.v).slice(0, 20)}"` };
    if (v < 0) return { error: "is negative" };
    sum += v; any = true;
  }
  return any ? { value: round2(sum) } : {};
}

function readSheet(ws, name) {
  if (!ws["!ref"]) return null;
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const cell = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
  const lastCol = Math.min(range.e.c, 120);
  let hr = -1;
  for (let r = 0; r <= Math.min(range.e.r, 14) && hr < 0; r++) {
    const heads = new Set();
    for (let c = 0; c <= lastCol; c++) { const x = cell(r, c); if (x) heads.add(norm(x.v)); }
    if (heads.has("TIN") && heads.has("LASTNAME")) hr = r;
  }
  if (hr < 0) return null;
  const heads = Array.from({ length: lastCol + 1 }, (_, c) => norm((cell(hr, c) || {}).v));
  const template = heads.some((h) => /^MONTH(MMYYYY)?$/.test(h));
  // In a payroll workbook the columns from Total Compensation onward are workings, not entries.
  const stop = template ? heads.length : (heads.indexOf("TOTALCOMPENSATION") + 1 || heads.length);
  const map = {}, unread = [];
  heads.forEach((h, c) => {
    if (!h) return;
    if (c >= stop) { const k = CALC_HEADERS.find(([re]) => re.test(h)); if (k) map[k[1]] = [c]; return; }
    const hit = HEADERS.find(([re]) => re.test(h));
    if (!hit) { if (!KNOWN_EXTRA.test(h)) unread.push([c, String(cell(hr, c).v).trim()]); return; }
    let k = hit[1];
    if (["sss", "phic", "hdmf"].includes(k)) {
      let above = "";
      for (let x = c; x >= 0 && !above && hr > 0; x--) above = norm((cell(hr - 1, x) || {}).v);
      k += /EMPLOYER/.test(h) || (!/EMPLOYEE/.test(h) && /EMPLOYER/.test(above)) ? "Er" : "Ee";
    }
    (map[k] ??= []).push(c);
  });
  if (!map.basic) return { name, error: `Sheet "${name}": no Basic Salary column found. Use Haki's template or a sheet with the columns of the sample payroll workbook.` };
  const sheetMonth = monthFromSheet(name);
  if (!template && !sheetMonth) return { name, skipped: true };
  const at = (r, k) => (map[k] || []).map((c) => cell(r, c));
  const text = (r, k) => { const c = at(r, k)[0]; return c && c.v !== undefined ? String(c.v).trim() : ""; };
  const date = (r, k) => { const c = at(r, k)[0]; if (!c || c.v === undefined) return ""; if (c.t === "n") { const d = XLSX.SSF.parse_date_code(c.v); return d ? toMDY(`${d.m}/${d.d}/${d.y}`) : ""; } return toMDY(String(c.v)); };
  const rows = [];
  let blanks = 0;
  for (let r = hr + 1; r <= range.e.r && blanks < 40; r++) {
    if ([0, 1, 2].some((c) => /^(GRAND)?TOTALS?$/.test(norm((cell(r, c) || {}).v)))) break;
    const tin = tinFromCell(at(r, "tin")[0]), lastName = text(r, "lastName"), firstName = text(r, "firstName");
    if (!tin && !lastName && !firstName) {
      blanks++;
      // A nameless row with pay in it must not disappear silently.
      if (!at(r, "basic").some((c) => c && c.t === "n" && c.v)) continue;
    }
    blanks = 0;
    const cells = {}, errors = [];
    AMOUNT_KEYS.forEach((k) => { const a = amountFrom(at(r, k)); if (a.error) errors.push(`${PAY_LABEL[k]} ${a.error}`); else if (a.value !== undefined) cells[k] = a.value; });
    if (text(r, "otherDesc")) cells.otherDesc = text(r, "otherDesc");
    ["mwe", "below250k"].forEach((k) => {
      const v = text(r, k).toUpperCase();
      if (!v) return;
      if (/^(Y|YES)$/.test(v)) cells[k] = "Y"; else if (/^(N|NO)$/.test(v)) cells[k] = "N"; else errors.push(`${PAY_LABEL[k]} must be Yes or No`);
    });
    const calc = (k) => { const a = amountFrom(at(r, k)); return a.value || 0; };
    const notes = unread.filter(([c]) => { const x = cell(r, c); return x && x.t === "n" && x.v; }).map(([c, h]) => `"${h}" (${cell(r, c).v}) is not a column Haki reads`);
    const month = template ? monthFromCell(at(r, "month")[0]) : sheetMonth;
    if (!month) errors.push(`Month is missing or invalid${template && text(r, "month") ? `: "${text(r, "month")}"` : ""}. Use MM/YYYY`);
    rows.push({
      id: `${name}!${r + 1}`, sheet: name, rowNo: r + 1, month, tin, lastName, firstName, middleName: text(r, "middleName"), hid: text(r, "hid"),
      details: { addr1: text(r, "address"), dob: date(r, "dob"), dateHired: date(r, "dateHired") }, cells, errors, notes,
      file: template ? null : { comp: map.fileComp ? calc("fileComp") : null, er: map.fileEr ? calc("fileEr") : null, mwe: calc("calcMwe"), below: calc("calcBelow"), taxable: calc("calcTaxable"), tax: calc("calcTax") },
    });
  }
  return { name, month: sheetMonth, template, rows };
}

// → { rows, months: ["2025-05", ...], problems: [text] }
export function readSalaryFile(buffer) {
  const wb = XLSX.read(buffer, { type: "array", cellFormula: true });
  const sheets = wb.SheetNames.filter((n) => !/^(Lists|Instructions)$/.test(n)).map((n) => readSheet(wb.Sheets[n], n)).filter(Boolean);
  const problems = sheets.filter((s) => s.error).map((s) => s.error);
  const rows = sheets.flatMap((s) => s.rows || []);
  if (!rows.length && !problems.length) problems.push("No salary rows found. Use Haki's template, or a payroll workbook with the month as the sheet name (for example 052025) and TIN and Last Name headers.");
  return { rows, months: [...new Set(rows.map((r) => r.month).filter(Boolean))].sort(), problems };
}

/* ------------------------------ comparing with what is saved ------------------------------ */

const sameName = (a, b) => norm(a.lastName) === norm(b.lastName) && norm(a.firstName) === norm(b.firstName);

// opts: { choices: { rowId: employeeId }, below: { rowId: "Y" | "N" }, useFileTax }
// status: new | changed | unchanged | blank | error
export function planSalaryUpload(data, rows, opts = {}) {
  const recs = data.employeeRecords || [];
  const byTin = new Map();
  recs.forEach((e) => { const t = normalizeTin(e.tin); if (t) byTin.set(t, [...(byTin.get(t) || []), e]); });
  const items = rows.map((row) => {
    const errors = [...row.errors], warnings = [...row.notes];
    const tin = normalizeTin(row.tin);
    const hits = (tin && byTin.get(tin)) || [];
    let rec = null, pick = false, unknown = false;
    const chosen = (opts.choices || {})[row.id];
    if (hits.length === 1) rec = hits[0];
    else {
      const byId = recs.find((e) => e.id === row.hid && sameName(e, row) && normalizeTin(e.tin) === tin);
      rec = (chosen && recs.find((e) => e.id === chosen)) || byId || null;
      pick = !byId;
      if (!rec) {
        if (!tin) errors.push("TIN is missing. Choose the employee");
        else if (tin.length < 9) errors.push("TIN must have at least 9 digits. Choose the employee");
        else if (hits.length > 1) errors.push("More than one employee has this TIN. Choose the employee");
        else { unknown = true; errors.push("This TIN is not in Employees Record"); }
      }
    }
    if (rec && !sameName(rec, row) && (row.lastName || row.firstName) && !chosen) warnings.push(`The TIN belongs to ${employeeDisplayName(rec)}`);
    return { row, rec, pick, unknown, errors, warnings };
  });
  const seen = new Map();
  items.forEach((it) => { if (it.rec && it.row.month) { const k = it.row.month + it.rec.id; seen.set(k, [...(seen.get(k) || []), it]); } });
  seen.forEach((list) => { if (list.length > 1) list.forEach((it) => it.errors.push(`Same employee and month as row ${list.filter((x) => x !== it).map((x) => x.row.rowNo).join(", ")}`)); });

  return items.map((it) => {
    const { row, rec, errors, warnings } = it;
    const out = { ...it, id: row.id, monthKey: row.month, name: rec ? employeeDisplayName(rec) : [row.lastName, row.firstName].filter(Boolean).join(", ") || "(no name)" };
    const given = { ...row.cells };
    const f = row.file;
    if (f) {
      if (opts.useFileTax && given.tax === undefined) given.tax = f.tax;
      else if (f.tax && given.tax === undefined) warnings.push(`The file shows ${f.tax.toFixed(2)} as tax required to be withheld. It is not saved unless you tick the box above`);
      if (given.mwe === undefined && f.mwe > 0) given.mwe = "Y";
      const own = payTotals(given);
      if (f.comp !== null && Math.abs(f.comp - own.comp) >= 0.005) warnings.push(`The file's Total Compensation is ${f.comp.toFixed(2)}, but its pay columns add up to ${own.comp.toFixed(2)}`);
      if (f.er !== null && Math.abs(f.er - own.er) >= 0.005) warnings.push(`The file's Total ER is ${f.er.toFixed(2)}. Haki used the three columns: ${own.er.toFixed(2)}`);
    }
    if (!rec || !row.month) return { ...out, given, status: "error", pay: cleanPay(given), changes: [] };

    const form = (data.form1601c || {})[row.month] || {};
    const line = (form.lines || []).find((l) => l.employeeId === rec.id);
    const saved = payOf(line, rec);
    const base = saved || {};
    const hasAmount = AMOUNT_KEYS.some((k) => given[k] !== undefined);
    if (!saved && !AMOUNT_KEYS.some((k) => given[k])) return { ...out, given, status: errors.length ? "error" : "blank", pay: {}, changes: [] };

    const pay = { ...base, ...given };
    if (["sssEe", "phicEe", "hdmfEe"].some((k) => given[k] !== undefined)) pay.eeOther = 0; // the split replaces the unsplit total
    if (!pay.mwe) pay.mwe = isMweRecord(rec) ? "Y" : "N";
    const probe = deriveColumns({ ...pay, below250k: "Y" }, 0, Infinity);
    const picked = (opts.below || {})[row.id];
    if (picked) pay.below250k = picked;
    // The payroll workbook has no Yes/No column, but its own workings show which side each employee is on.
    else if (!pay.below250k && f && f.below > 0 && !f.taxable) { pay.below250k = "Y"; out.belowFromFile = true; }
    else if (!pay.below250k && f && f.taxable > 0) { pay.below250k = "N"; out.belowFromFile = true; }
    const next = cleanPay(pay);
    const diff = payDiff(base, next).filter((k) => saved || next[k] !== undefined);
    const changed = !saved || diff.length > 0;
    out.asksBelow = changed && pay.mwe !== "Y" && probe.notSubjectToWht > 0;
    if (out.asksBelow && !pay.below250k) errors.push("Choose Yes or No for Below 250K");
    if (changed) {
      const t = payTotals(next);
      if (next.mwe === "Y" && next.tax) warnings.push("Minimum wage earner with tax withheld");
      if (next.mwe === "Y" && num(rec.smwPerMonth) && num(next.basic) > num(rec.smwPerMonth) + 0.004) warnings.push(`MWE basic salary is above the minimum wage on record (${num(rec.smwPerMonth).toFixed(2)} a month)`);
      if ((next.mwe === "Y") !== isMweRecord(rec)) warnings.push(`MWE is ${yesNo(next.mwe)} here but ${isMweRecord(rec) ? "Yes" : "No"} in Employees Record`);
      if (t.ee > t.comp + 0.004) warnings.push("Employee contributions are more than total compensation");
      const y = Number(row.month.slice(0, 4)), m = Number(row.month.slice(5)) - 1;
      if (!employedDuring(rec, new Date(y, m, 1), new Date(y, m + 1, 0))) warnings.push("Not employed in this month according to the hire and separation dates");
    }
    return {
      ...out, given, saved, pay: next, filed: !!form.filed, hasAmount,
      status: errors.length ? "error" : !saved ? "new" : changed ? "changed" : "unchanged",
      changes: diff.map((k) => ({ k, label: PAY_LABEL[k], from: base[k], to: next[k] })),
    };
  });
}

// Employees Record entries for the file's unknown employees (one per TIN).
export function recordsFromUnknown(items) {
  const byTin = new Map();
  items.filter((i) => i.unknown && i.row.lastName && i.row.firstName).forEach((i) => {
    const t = normalizeTin(i.row.tin);
    if (!byTin.has(t)) byTin.set(t, { tin: formatEmployeeTin(i.row.tin), lastName: i.row.lastName, firstName: i.row.firstName, middleName: i.row.middleName, ...i.row.details, isMWE: i.given.mwe === "Y" ? "Y" : "N" });
  });
  return [...byTin.values()];
}

export { PAY_KEYS };

// Maps Haki's 1604-C and 1604-E to the supplied eBIRForms builder (ebirExport.js), as approved in the
// mapping table, and lists what must be fixed first. Every amount is the page's own figure.
import { round2, toMDY, MONTHS } from "../BookkeepingApp";
import { cents, common, finish, oneLine, peso } from "./ebirEwt";

export const FIRST_YEAR = 2020; // earlier years use the 1604-CF and the older 1604-E

const dateParts = (v) => {
  const typed = String(v ?? "").trim(), m = (/^\d{2}\/\d{2}\/\d{4}$/.test(typed) ? typed : String(toMDY(typed) || "")).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = new Date(+m[3], m[1] - 1, +m[2]);
  return d.getMonth() === m[1] - 1 && d.getDate() === +m[2] ? m.slice(1) : null;
};
const list = (rows) => rows.map((r) => r.label).join(", ");

function start(data, calc, year, form, older, nameMax, today) {
  const x = common(data, calc), errors = [], warnings = [];
  if (year < FIRST_YEAR) errors.push({ text: `Haki creates the ${form} for ${FIRST_YEAR} onwards. For ${year}, use the older ${older} in eBIRForms.`, place: null });
  if (year > today.getFullYear()) errors.push({ text: "The year can't be in the future.", place: null });
  if (year === today.getFullYear()) warnings.push(`${year} isn't over yet. Check that the return is complete.`);
  if (oneLine(x.i.name).length > nameMax) errors.push({ text: `The withholding agent's name is over ${nameMax} characters.`, place: "company" });
  if (oneLine(x.i.contact).length > 20) errors.push({ text: "Contact number is over 20 characters.", place: "company" });
  if (x.category === "P" && !["Yes", "No"].includes(x.i.c.topWithholdingAgent)) errors.push({ text: "Top Withholding Agent is blank.", place: "company" });
  const n = Number(calc.t("sheetsAttached", 0)) || 0, sheets = n > 99 ? "" : String(n);
  if (n > 99) errors.push({ text: "Number of sheets must be 0 to 99.", place: "a16-header" });
  const top = x.category === "P" && x.i.topWA === "Yes";
  return { ...x, errors, warnings, top, sheets };
}

// Rows of a remittance schedule → field values. f = field names without the row number.
function remittances(rows, f, refMax, place, name, { errors, warnings }) {
  const values = {}, amounts = {}, noDetails = [];
  rows.forEach((r, n) => {
    const at = `${name}${r.label}`, bank = oneLine(r.bank), ref = oneLine(r.ref), before = errors.length;
    const d = r.date ? dateParts(r.date) : null;
    if (r.date && !d) errors.push({ text: `${at}: the date of remittance isn't a valid date.`, place });
    if (/[<>&=]|[^\x20-\x7e]/.test(bank + ref)) errors.push({ text: `${at}: the bank or number has a character eBIRForms can't store, such as & or Ñ.`, place });
    if (bank.length > 50) errors.push({ text: `${at}: the bank or agency is over 50 characters.`, place });
    if (ref.length > refMax) errors.push({ text: `${at}: the TRA / eROR / eAR number is over ${refMax} characters. Type a shorter one.`, place });
    if (r.taxes < 0 || r.penalties < 0) errors.push({ text: `${at}: taxes withheld and penalties can't be negative.`, place });
    if (r.total < 0) warnings.push(`${at}: the total amount remitted is negative.`);
    if (r.total > 0 && !(d && bank && ref)) noDetails.push(r);
    Object.assign(values, { [f.date + (n + 1)]: d ? d.join("/") : "", [f.bank + (n + 1)]: errors.length > before ? "" : bank, [f.ref + (n + 1)]: errors.length > before ? "" : ref });
    for (const k of ["taxes", "adj", "penalties", "total"]) if (f[k]) amounts[f[k] + (n + 1)] = cents(r[k]);
  });
  for (const [k, id] of Object.entries(f.totals)) amounts[id] = cents(round2(rows.reduce((s, r) => s + r[k], 0)));
  if (noDetails.length) warnings.push(`${name}${list(noDetails)}: the date, bank or number is blank. eBIRForms may ask for it.`);
  return { values, amounts };
}
const sourceWarnings = (rows, form, warnings) => {
  const missing = rows.filter((r) => r.missing && !r.typed), draft = rows.filter((r) => !r.missing && !r.filed);
  if (missing.length) warnings.push(`No ${form} is saved in Haki for ${list(missing)}, so ${missing.length === 1 ? "its row is" : "their rows are"} zero.`);
  if (draft.length) warnings.push(`The ${form} isn't marked as filed for ${list(draft)}. Check the figures.`);
};

export function ebir1604c({ data, calc, year }, today = new Date()) {
  const s = start(data, calc, year, "1604-C", "1604-CF", 70, today), { errors, warnings, i, head, category, top, sheets } = s, rows = calc.rows;
  const refunds = calc.t("refunds", "No") === "Yes", refund = refunds ? dateParts(calc.t("refundDate")) : null;
  const month = calc.v.i12 > 0 ? MONTHS.findIndex((m) => calc.t("i13Month").startsWith(m)) + 1 : 0;
  if (refunds && !refund) errors.push({ text: "Item 11 is Yes. Enter a valid date of refund in item 11A.", place: "a16-part1" });
  if (calc.v.i12 < 0) errors.push({ text: "Item 12 can't be negative.", place: "a16-part1" });
  if (calc.v.i12 > 0 && !month) errors.push({ text: "Item 12 has an amount. Choose the month of first crediting in item 13.", place: "a16-part1" });
  sourceWarnings(rows, "1601-C", warnings);
  const part2 = remittances(rows, {
    date: "txtSched1Date", bank: "txtSched1BankVal", ref: "txtTra", taxes: "txtSched1TaxWheld", adj: "txtSched1Adj", penalties: "txtSched1Pen", total: "txtSched1TotalAmt",
    totals: { taxes: "txtSched1TaxWheldTotal", adj: "txtSched1AdjTotal", penalties: "txtSched1PenTotal", total: "txtSched1Total" },
  }, 10, "a16-part2", "", s);
  rows.filter((r) => r.recorded != null && round2(r.recorded - r.total)).forEach((r) => warnings.push(`${r.label}: the payment recorded in the 1601-C is ${peso(r.recorded)}, but this row's total is ${peso(r.total)}.`));
  const net = round2(calc.v.p2_taxes + calc.v.p2_adj);
  if (round2(net - calc.v.p3_adjusted)) warnings.push(`Taxes withheld and adjustments in Part II are ${peso(net)}, but the alphalist's tax withheld as adjusted is ${peso(calc.v.p3_adjusted)}.`);
  return finish("1604C", {
    ...head, period: { year },
    values: { txtSheets: sheets, categoryAgent_1: category === "P", categoryAgent_2: category === "G", topAgent_1: top, topAgent_2: !top,
      releasedOfFunds_1: refunds, releasedOfFunds_2: !refunds, txtRefMonth: refund ? refund[0] : "00", txtRefDate: refund ? refund[1] : "", txtRefYear: refund ? refund[2] : "",
      select13: String(month).padStart(2, "0"), ...part2.values },
    amounts: { txt12: cents(calc.v.i12), ...part2.amounts },
  }, errors, warnings, i, [["12", "Overremittance on tax withheld", calc.v.i12], ["Part II", "Total taxes withheld", calc.v.p2_taxes], ["", "Total adjustment", calc.v.p2_adj], ["", "Total penalties", calc.v.p2_pen], ["", "Total amount remitted", calc.v.p2_total]]);
}

export function ebir1604e({ data, calc, year, alphaTax, oldAdj = [] }, today = new Date()) {
  const s = start(data, calc, year, "1604-E", "1604-E", 50, today), { errors, warnings, i, head, category, top, sheets } = s;
  const sum = (rows, k) => round2(rows.reduce((t, r) => t + r[k], 0));
  const fields = (n) => ({
    date: `txtSched${n}RemDate`, bank: `txtSched${n}BankCode`, ref: `txtSched${n}TRANo`, taxes: `txtSched${n}TaxWithheld`, penalties: `txtSched${n}Penalties`, total: `txtSched${n}TotRemAmt`,
    totals: { taxes: `txtSched${n}TaxWithheldTtl`, penalties: `txtSched${n}PenaltiesTtl`, total: `txtSched${n}TotRemAmtTtl` },
  });
  sourceWarnings(calc.rows, "1601-EQ", warnings);
  const s1 = remittances(calc.rows, fields(1), 50, "a16-s1", "", s), s2 = remittances(calc.rows2, fields(2), 50, "a16-s2", "Schedule 2, ", s);
  if (oldAdj.length) warnings.push("An adjustment typed before in Schedule 1 isn't in the file. See the note on the page.");
  if (alphaTax != null && round2(sum(calc.rows, "taxes") - alphaTax)) warnings.push(`Schedule 1 taxes withheld are ${peso(sum(calc.rows, "taxes"))}, but the alphalist has ${peso(alphaTax)}.`);
  return finish("1604Ev2018", {
    ...head, period: { year },
    values: { txtSheets: sheets, WthldngAgntCtgry_1: category === "P", WthldngAgntCtgry_2: category === "G", TpWthldngAgnt_1: top, TpWthldngAgnt_2: category === "P" && !top, ...s1.values, ...s2.values },
    amounts: { ...s1.amounts, ...s2.amounts },
  }, errors, warnings, i, [["Sch. 1", "Total taxes withheld", sum(calc.rows, "taxes")], ["", "Total penalties", sum(calc.rows, "penalties")], ["", "Total amount remitted", sum(calc.rows, "total")], ["Sch. 2", "Total amount remitted (1606)", sum(calc.rows2, "total")]]);
}

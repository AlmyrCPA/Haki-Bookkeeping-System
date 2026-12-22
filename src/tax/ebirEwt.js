// Maps Haki's 0619-E and 1601-EQ to the supplied eBIRForms builder (ebirExport.js), as approved in the
// mapping table, and lists what must be fixed first. Every amount is the page's own figure.
import { num, round2, toMDY } from "../BookkeepingApp";
import { companyInfo } from "./shared";
import { buildDraft } from "./ebirExport";
import { rdoOf } from "./ebirMap";
import layouts from "./ebirLayouts.json";

export const cents = (v) => Math.round(num(v) * 100);
export const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const digits = (s) => String(s ?? "").replace(/\D/g, "");
export const peso = (v) => num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function common(data, calc) {
  const i = companyInfo(data);
  return {
    i, category: String(i.category).toLowerCase() === "government" ? "G" : "P",
    head: {
      taxpayer: { tin: i.tin9, branchCode: digits(i.branch).padStart(5, "0"), rdoCode: rdoOf(i.rdo), name: oneLine(i.name), address: oneLine(i.address), zip: oneLine(i.zip), phone: oneLine(i.contact), email: String(i.email).trim(), lineOfBusiness: oneLine(i.c.lineOfBusiness) },
      amended: calc.t("amended") === "Yes", amendmentNo: Number(calc.t("amendNo", 1)) || 1,
    },
  };
}

// errors: [{ text, place }]. The builder's own checks are added; most of those are about Company Details.
export function finish(form, input, errors, warnings, i, rows, atcPlace = "ewt-atc") {
  if (i.email && /[\s<>&=]|[^\x20-\x7e]/.test(String(i.email).trim())) errors.push({ text: "Email address is invalid.", place: "company" });
  if (oneLine(i.address).length > 150) errors.push({ text: "Registered address is over 150 characters.", place: "company" });
  let draft = null;
  try { draft = buildDraft(layouts, form, input); } catch (e) {
    if (!e.errors) throw e;
    const seen = errors.some((x) => /^Email/.test(x.text));
    e.errors.filter((t) => !(seen && /mail/i.test(t))).forEach((t) => errors.push({ text: t, place: /TIN|Branch|RDO|name|address|ZIP|Contact|txt(ZipCode|TelNum|Email)|telNo/i.test(t) ? "company" : /ATC/.test(t) ? atcPlace : null }));
  }
  if (errors.length) return { errors, warnings: [], draft: null };
  if (!i.email) warnings.push("There is no email address in Company Details. eBIRForms needs one in the client's profile.");
  return { errors: [], warnings: [...new Set([...draft.warnings.filter((w) => !/^ATC rows are created/.test(w)), ...warnings])], draft: { ...draft, rows } };
}
export const future = (year, month, today) => year * 12 + month > today.getFullYear() * 12 + today.getMonth() + 1;
export const mustBePositive = (calc, items, place) => items.filter(([k]) => num(calc.v[k]) < 0).map(([, no]) => ({ text: `Item ${no} can't be negative.`, place }));

export function ebir0619e({ data, form, calc, year, monthIdx, anyTax, due }, today = new Date()) {
  const { i, category, head } = common(data, calc), errors = [], warnings = [];
  if (monthIdx % 3 === 2) errors.push({ text: "The third month of a quarter is paid with the 1601-EQ. It has no 0619-E.", place: null });
  if (future(year, monthIdx + 1, today)) errors.push({ text: "The month can't be in the future.", place: null });
  const d = String(toMDY(form.dueDate || due) || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!d) errors.push({ text: "Due date isn't a valid date.", place: null });
  if (anyTax === "Yes" && !(calc.v.i14 > 0)) errors.push({ text: "Any Taxes Withheld is Yes, but item 14 is zero.", place: "ewt-header" });
  if (anyTax === "No" && calc.v.i14 !== 0) errors.push({ text: "Any Taxes Withheld is No, but item 14 has an amount.", place: "ewt-header" });
  errors.push(...mustBePositive(calc, [["i14", "14"], ["i15", "15"], ["i17a", "17A"], ["i17b", "17B"], ["i17c", "17C"]], "ewt-part2"));
  if (calc.t("amended") !== "Yes" && calc.m("i15")) warnings.push("Item 15 has a typed amount that isn't used, because the form isn't amended.");
  if (calc.v.i16 < 0) warnings.push("Item 16 is negative: more was remitted before than is due now.");
  if (calc.overridden("i14") && calc.v.i14 !== calc.auto.i14) warnings.push(`Item 14 was typed. The EWT Schedule has ${peso(calc.auto.i14)}.`);
  return finish("0619E", {
    ...head, period: { year, month: monthIdx + 1 },
    values: { txtDueMonth: d ? d[1] : "", txtDueDay: d ? d[2] : "", txtDueYear: d ? d[3] : "", "optWithheld:Y": anyTax === "Yes", "optWithheld:N": anyTax !== "Yes", [`optCategory:${category}`]: true },
    amounts: Object.fromEntries([["14", "i14"], ["15", "i15"], ["16", "i16"], ["17A", "i17a"], ["17B", "i17b"], ["17C", "i17c"], ["17D", "i17d"], ["18", "i18"]].map(([no, k]) => [`txtTax${no}`, cents(calc.v[k])])),
  }, errors, warnings, i, [["14", "Amount of remittance", calc.v.i14], ["16", "Net amount of remittance", calc.v.i16], ["17D", "Total penalties", calc.v.i17d], ["18", "Total amount of remittance", calc.v.i18]]);
}

// eBIRForms item → the page's stored key. Haki's keys keep the older numbering, so saved returns still open.
export const EQ_ITEMS = { 19: "i19", 20: "i20", 21: "i21", 22: "i22", 23: "i23", 24: "i25", 25: "i26", 26: "i27", 27: "i28", 28: "i29", 29: "i30", 30: "i31" };
const OVERPAY = [[/refunded/i, "ifRefund"], [/certificate/i, "ifIssueCert"], [/carried/i, "ifCarriedOver"]];

export function ebir1601eq({ data, calc, year, q, atcRows, anyTax, missing = [], gl }, today = new Date()) {
  const { i, category, head } = common(data, calc), errors = [], warnings = [];
  const list = new Map(layouts["1601EQ"].atc[category]);
  if (future(year, q * 3 - 2, today)) errors.push({ text: "The quarter can't be in the future.", place: null });
  if (calc.v.i24) errors.push({ text: "Other Payments Made (0605) has an amount, and the eBIRForms 1601-EQ has no line for it. Encode this return in eBIRForms yourself, or clear the amount.", place: "ewt-part2" });
  if (anyTax === "Yes" && !(calc.v.i19 > 0)) errors.push({ text: "Any Taxes Withheld is Yes, but item 19 is zero.", place: "ewt-header" });
  if (anyTax === "No" && round2(atcRows.reduce((s, r) => s + num(r.tax), 0)) !== 0) errors.push({ text: "Any Taxes Withheld is No, but the EWT Schedule has tax for this quarter.", place: "ewt-header" });
  const sheets = Number(calc.t("sheetsAttached", 0));
  if (!Number.isInteger(sheets) || sheets < 0 || sheets > 99) errors.push({ text: "Number of sheets must be 0 to 99.", place: "ewt-header" });
  const rows = anyTax === "No" ? [] : atcRows.map((r) => ({ atc: r.atc, rate: num(r.rate) * 100, base: calc.v[`base_${r.atc}`], tax: calc.v[`tax_${r.atc}`] })).filter((r) => r.base || r.tax);
  const loose = [];
  rows.forEach((r) => {
    if (r.base < 0 || r.tax < 0) errors.push({ text: `ATC ${r.atc} has a negative amount.`, place: "ewt-atc" });
    if (!list.has(r.atc)) return; // the builder reports it
    const rate = Number(list.get(r.atc));
    if (Math.abs(rate - r.rate) > 0.0001) errors.push({ text: `ATC ${r.atc} is ${rate}% in eBIRForms but ${round2(r.rate)}% in Haki. Check the ATC Reference.`, place: "atc" });
    else if (Math.abs(cents(r.tax) - cents(r.base * rate / 100)) > 1) loose.push(`${r.atc} (${peso(r.tax)}, computed ${peso(r.base * rate / 100)})`);
  });
  errors.push(...mustBePositive(calc, [["i20", "20"], ["i21", "21"], ["i22", "22"], ["i23", "23"], ["i27", "26"], ["i28", "27"], ["i29", "28"]], "ewt-part2"));
  const over = calc.v.i31 < 0, choice = over ? (OVERPAY.find(([re]) => re.test(calc.t("overpayChoice"))) || [])[1] : null;
  if (over && !choice) errors.push({ text: "Item 30 is an over-remittance. Choose what to do with it.", place: "ewt-part2" });
  if (choice === "ifCarriedOver" && q === 4) warnings.push("Item 23 only takes an over-remittance from the same year, so one from the 4th quarter can't be carried over.");
  if (loose.length) warnings.push(`Tax withheld differs from base x rate for ${loose.join(", ")}.`);
  missing.forEach((m) => warnings.push(`No 0619-E is saved in Haki for ${m.month}, so item ${m.no} is ${peso(m.amount)}. Check it against what was remitted.`));
  if (gl != null && round2(calc.v.i19 - gl) !== 0) warnings.push(`Item 19 doesn't match the GL credits to 2300 for the quarter. Difference: ${peso(calc.v.i19 - gl)}.`);
  if (calc.t("amended") !== "Yes" && calc.m("i22")) warnings.push("Item 22 has a typed amount that isn't used, because the return isn't amended.");
  if (rows.length > 6) warnings.push("This return has more than 6 ATCs. Check in eBIRForms that every ATC and item 19 are there.");
  return finish("1601EQ", {
    ...head, period: { year, quarter: q }, category, atcRows: rows.map((r) => ({ atc: r.atc, base: cents(r.base), withheld: cents(r.tax) })),
    values: { "optWithheld:Y": anyTax === "Yes", "optWithheld:N": anyTax !== "Yes", txtNoSheets: String(sheets), ...(choice ? { [choice]: true } : {}) },
    amounts: Object.fromEntries(Object.entries(EQ_ITEMS).map(([no, k]) => [`txtTax${no}`, cents(calc.v[k])])),
  }, errors, warnings, i, [["19", "Total taxes withheld for the quarter", calc.v.i19], ["24", "Total remittances made", calc.v.i25], ["25", "Tax still due/(over-remittance)", calc.v.i26], ["29", "Total penalties", calc.v.i30], ["30", "Total amount still due/(over-remittance)", calc.v.i31]]);
}

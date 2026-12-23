// Maps Haki's 1701-Q and 1702-Q to the supplied eBIRForms builder (ebirExport.js), as approved in the mapping
// table, and lists what must be fixed first. Every amount is the page's own figure, in whole pesos.
import { num, round2, toMDY } from "../BookkeepingApp";
import { quarterKey, EIGHT_PCT_LIMIT } from "./shared";
import { corpRate } from "./incomeData";
import { cents, common, finish, future, oneLine, peso } from "./ebirEwt";
import { describe, badText } from "./ebirVat";
import layouts from "./ebirLayouts.json";

export const fiscal = (i) => (Number(i.c.fiscalYearEndMonth) || 12) !== 12;
export const FISCAL = "This client's fiscal year doesn't end in December. Haki creates this file for calendar-year clients only, so encode the return in eBIRForms yourself.";

/* ------------------------------ ATCs ------------------------------ */

// [code, Filer Kind, tax rate, label], in the order of the form's choices.
export const IND_ATC = [
  ["II012", "Business", "Graduated", "Business income, graduated rates"], ["II014", "Professional", "Graduated", "Income from profession, graduated rates"], ["II013", "Mixed income", "Graduated", "Mixed income, graduated rates"],
  ["II015", "Business", "8%", "Business income, 8% rate"], ["II017", "Professional", "8%", "Income from profession, 8% rate"], ["II016", "Mixed income", "8%", "Mixed income, 8% rate"]];
export const kindOf = (c) => (["Professional", "Mixed income"].includes(c.filerKind) ? c.filerKind : "Business");
export const atc1701q = (c, el) => IND_ATC.find(([, kind, rate]) => kind === kindOf(c) && rate === (el.rate === "8%" ? "8%" : "Graduated"))[0];

// The eBIRForms list sets the ATC and the rate together. The old 30% choices are left out.
export const CORP_ATC = layouts["1702Qv2018C"].fields.find((f) => f.id.endsWith("cbATC_2")).options.filter(([v]) => v && !/_30%/.test(v)).map(([value, label]) => ({ value, label: label.replace(/\s+/g, " ").trim() }));
export function corpAtc(form, company) {
  const m = form.m || {}, old = form.rate === undefined || form.rate === null || form.rate === "" ? corpRate(company) : num(form.rate);
  // Returns saved before had a typed ATC and a separate rate.
  const value = m.atcRate || `${String(m.atc || "IC010").replace(/\s+/g, "").toUpperCase()}_${round2(old * 100)}%`;
  const pct = value.match(/_(\d+(?:\.\d+)?)%/);
  return { value, valid: CORP_ATC.some((o) => o.value === value), rate: pct ? Number(pct[1]) / 100 : /_Exempt/.test(value) ? 0 : old };
}

/* ------------------------------ Shared checks ------------------------------ */

function start({ data, b, year, q }, form, nameMax, sheetsPlace, today) {
  const x = common(data, b.calc), errors = [], warnings = [], store = form === "1701-Q" ? "form1701q" : "form1702q";
  const err = (text, place = null) => errors.push({ text, place });
  if (future(year, q * 3 - 2, today)) err("The quarter can't be in the future.");
  else if (year * 12 + q * 3 > today.getFullYear() * 12 + today.getMonth()) warnings.push("The quarter isn't over yet. Check that the return is complete.");
  if (fiscal(x.i)) err(FISCAL, "company");
  if (oneLine(x.i.name).length > nameMax) err(`The taxpayer's name is over ${nameMax} characters.`, "company");
  if (oneLine(x.i.contact).length > 20) err("Contact number is over 20 characters.", "company");
  const n = Number(b.calc.t("sheetsAttached", 0)) || 0;
  if (n > 99) err(`Number of ${form === "1701-Q" ? "sheets" : "attachments"} must be 0 to 99.`, sheetsPlace);
  if (!b.prevSaved) warnings.push("The previous quarter isn't saved in Haki, so its figures come from the books. Compare them with the return that was filed.");
  const drafts = b.notFiled.filter((_, k) => (data[store] || {})[quarterKey(year, k + 1)] || b.prevSaved);
  if (drafts.length) warnings.push(`Not marked as filed: ${drafts.join(", ")}. Haki doesn't count tax payments for ${drafts.length === 1 ? "that quarter" : "those quarters"}.`);
  if (b.prevPenalties > 0) warnings.push(`An earlier quarter has penalties of ${peso(b.prevPenalties)}. Penalties aren't a tax credit, so check that the previous payments leave them out.`);
  return { ...x, errors, warnings, err, sheets: n > 99 ? "" : String(n),
    negative: (place, list) => list.forEach(([k, name]) => { if (num(b.calc.v[k]) < 0) err(`${name} can't be negative.`, place); }) };
}
export function typed(calc, list, warnings) {
  const t = list.filter(([k]) => calc.overridden(k) && calc.auto[k] !== undefined && calc.v[k] !== calc.auto[k]);
  if (t.length) warnings.push(`Typed over: ${t.map(([k, name]) => `${name} (Haki has ${peso(calc.auto[k])})`).join(", ")}.`);
}

/* ------------------------------ 1701-Q ------------------------------ */

// eBIRForms item → the page's stored key.
export const Q1701_ITEMS = { 26: "i26", 27: "i27", 28: "i28", 29: "i29", 30: "i30", 36: "i36", 37: "i37", 38: "i38", 39: "i42", 40: "i43", 41: "i44", 42: "i45", 43: "i39", 44: "i40", 45: "i46", 46: "taxDueG",
  ...Object.fromEntries(Array.from({ length: 20 }, (_, n) => [47 + n, `i${47 + n}`])), 67: "i68", 68: "i69" };

export function ebir1701q({ data, b, year, q, atc, spouse }, today = new Date()) {
  const s = start({ data, b, year, q }, "1701-Q", 50, "iq-header", today), { errors, warnings, err, negative, i, head, sheets } = s, c = i.c, calc = b.calc, v = calc.v;
  if (year < 2019) err(`Haki creates the 1701-Q for 2019 onwards. Encode ${year} in eBIRForms yourself.`);
  const kind = kindOf(c), n = IND_ATC.findIndex(([code]) => code === atc) + 1;
  if (!n) err(`ATC ${atc} isn't in the 1701-Q list. Choose one in item 8.`, "ii-election");
  else if ((IND_ATC[n - 1][2] === "8%") !== b.eight) err(`ATC ${atc} doesn't match the tax rate in item 16. Change one of them.`, "ii-election");
  else if (IND_ATC[n - 1][1] !== kind) warnings.push(`ATC ${atc} is for ${IND_ATC[n - 1][3].split(",")[0].toLowerCase()}, but Filer Kind in Company Details is ${kind}.`);
  const birth = String(toMDY(c.dateOfBirth) || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!birth) err("Date of birth is missing or isn't a valid date.", "company");
  const text = (value, max, name) => { const t = oneLine(value); if (t.length > max || badText(t)) { err(`${name} must be ${max} characters or fewer, without letters such as Ñ or the signs & < > =.`, "company"); return ""; } return t; };
  const citizenship = text(c.citizenship, 20, "Citizenship"), foreignNo = text(c.foreignTaxNumber, 20, "Foreign tax number"), foreign = c.claimsForeignTaxCredit === "Yes";
  if (!citizenship && !String(c.citizenship || "").trim()) err("Citizenship is missing.", "company");
  if (v.i60 && !foreign) err("Item 60 has an amount, but Claiming Foreign Tax Credits is No in Company Details.", "company");
  if (b.eight) negative("ii-s2", [["i47", "Item 47"], ["i52", "Item 52"]]); else negative("ii-s1", [["i36", "Item 36"], ["i37", "Item 37"], ["i42", "Item 39"]]);
  negative("ii-s3", [55, 56, 57, 58, 59, 60, 61].map((x) => [`i${x}`, `Item ${x}`])); negative("ii-s4", [64, 65, 66].map((x) => [`i${x}`, `Item ${x}`]));
  const other = b.eight ? ["i48", "48", "ii-s2"] : ["i39", "43", "ii-s1"], otherText = describe(errors, v[other[0]], calc.t(`i${other[1]}Specify`, "Other income"), other[1], other[2], 25);
  const d61 = describe(errors, v.i61, calc.t("i61Specify"), 61, "ii-s3", 25);
  if (v[other[0]] < 0) warnings.push(`Item ${other[1]} is negative. eBIRForms may not accept it.`);
  if (spouse) warnings.push("The spouse has income. The file leaves Part II and column B blank, and item 31 is the taxpayer's amount only. Complete them in eBIRForms.");
  if (b.eight && b.grossTest > EIGHT_PCT_LIMIT) warnings.push("Gross receipts are over P3,000,000, so the 8% rate no longer applies.");
  if (calc.t("amended") !== "Yes" && calc.m("i59")) warnings.push("Item 59 has a typed amount that isn't used, because the return isn't amended.");
  typed(calc, b.eight ? [["i47", "item 47"], ["i48", "item 48"], ["i50", "item 50"], ["i52", "item 52"], ["i56", "item 56"], ["i57", "item 57"], ["i58", "item 58"]]
    : [["i36", "item 36"], ["i37", "item 37"], ["i42", "item 39"], ["i45", "item 42"], ["i39", "item 43"], ["i56", "item 56"], ["i57", "item 57"], ["i58", "item 58"]], warnings);
  if (v.i30 < 0) warnings.push("Item 30 is negative: this is an overpayment.");
  return finish("1701Qv2018", {
    ...head, period: { year, quarter: q },
    values: {
      txtSheets: sheets, [kind === "Professional" ? "optType_2" : "optType_1"]: true, ...(n ? { [`optATC_${n}`]: true } : {}),
      txtBirthMonth: birth ? birth[1] : "", txtBirthDay: birth ? birth[2] : "", txtBirthYear: birth ? birth[3] : "", txtCitizenship: citizenship, txtForeignTaxNumber: foreignNo,
      [foreign ? "optForeignTaxCredits_1" : "optForeignTaxCredits_2"]: true, [b.eight ? "optTaxRate_2" : "optTaxRate_1"]: true, ...(b.eight ? {} : { [b.osd ? "optMethodOfDeduction:_2" : "optMethodOfDeduction:_1"]: true }),
      txtPg2TaxpayerName: (oneLine(c.surname) || oneLine(i.name)).slice(0, 50), txt43Desc: b.eight ? "" : otherText, txt48Desc: b.eight ? otherText : "", txt61Desc: d61, txtCurrentPage: "1",
    },
    amounts: { ...Object.fromEntries(Object.entries(Q1701_ITEMS).map(([no, k]) => [`txt${no}A`, cents(v[k])])), txt31: cents(v.i30) },
  }, errors, warnings, i, [b.eight ? ["51", "Cumulative taxable income", v.i51] : ["45", "Total taxable income/(loss) to date", v.i46], ["26", "Tax due", v.i26], ["27", "Tax credits/payments", v.i27], ["29", "Total penalties", v.i29], ["30", "Total amount payable/(overpayment)", v.i30]]);
}

/* ------------------------------ 1702-Q ------------------------------ */

export const Q1702_PART2 = { 14: "i15", 15: "i15x", 16: "i16x", 17: "i16", 18: "i17", 19: "i18", 20: "i19", 21: "i20", 22: "i21", 23: "i22", 24: "i23", 25: "i24" };
export const Q1702_S2 = { 1: "s2_1", 2: "s2_2", 3: "s2_3", 4: "s2_4", 5: "s2_5", 7: "s2_8", 8: "s2_9", 9: "s2_10", 11: "s2_12", 12: "s3_5", 13: "s2_13" };
export const Q1702_S3 = { 1: "s3_q1", 2: "s3_q2", 3: "s3_q3", 4: "s3_3", 6: "s3_5" };
export const Q1702_S4 = { 1: "s4_1", 2: "s4_2", 3: "s4_mcit", 4: "s4_3", 5: "s4_4", 6: "s4_5", 7: "s4_7" };
const S1_LINES = [..."123456789"].flatMap((n) => [[`${n}A`, `s1_${n}a`], [`${n}B`, `s1_${n}b`]]).concat([["10B", "s1_10b"], ["11B", "s1_11b"], ["12B", "s1_12b"], ["13B", "s1_13b"]]);

export function ebir1702q({ data, b, year, q, special }, today = new Date()) {
  const s = start({ data, b, year, q }, "1702-Q", 100, "iq-part2", today), { errors, warnings, err, negative, i, head, sheets } = s, calc = b.calc, v = calc.v;
  if (year * 4 + q < 2026 * 4 + 2) err("This quarter needs the older 1702-Q. Haki creates the current version only, for the 2nd quarter of 2026 onwards.");
  if (!b.atc.valid) err(`ATC ${b.atc.value.replace("_", " at ")} isn't in the 1702-Q list. Choose one in item 5.`, "iq-header");
  if (b.mc.regular && !b.mc.known) err("Year Business Started is missing. Haki needs it to know if MCIT applies.", "company");
  const relief = calc.t("taxRelief", i.c.taxRelief || "No") === "Yes", reliefText = oneLine(calc.t("taxReliefSpecify", i.c.taxReliefSpecify || "")), reliefBad = relief && (!reliefText || reliefText.length > 100 || badText(reliefText));
  if (reliefBad) err("Item 13A must say which tax relief, in 100 characters or fewer, without letters such as Ñ or the signs & < > =.", "iq-part1");
  negative("iq-s2", [["s2_1", "Schedule 2, item 1"], ["s2_2", "Schedule 2, item 2"], ["s2_6", "Schedule 2, item 6"]]);
  negative("iq-s4", [["s4_1", "1"], ["s4_2", "2"], ["s4_mcit", "3"], ["s4_3", "4"], ["s4_4", "5"], ["s4_5", "6"], ["s4_6", "6a"], ["s4_6a", "6b"]].map(([k, no]) => [k, `Schedule 4, item ${no}`]));
  negative("iq-part2", [["i15x", "Item 15"], ["i20", "Item 21"], ["i21", "Item 22"], ["i22", "Item 23"]]);
  if (v.i15x > v.i15) err("Item 15 can't be more than item 14.", "iq-part2");
  if (!b.regularWins && calc.m("i15x")) warnings.push("Item 15 has a typed amount that isn't used, because the regular tax isn't higher than MCIT.");
  if (special) {
    negative("iq-s1", ["1a", "1b", "2a", "2b", "6a", "6b", "12b"].map((k) => [`s1_${k}`, `Schedule 1, item ${k.toUpperCase()}`]));
    if (v.s1_10b < 0 || v.s1_10b > 100) err("Schedule 1, item 10B must be 0 to 100.", "iq-s1");
    if (v.s1_12b > v.s1_11b) err("Schedule 1, item 12B can't be more than item 11B.", "iq-s1");
  }
  const others = [[v.s4_6, describe(errors, v.s4_6, calc.t("s4_6Specify", "Foreign tax credits"), "6a", "iq-s4", 25)], [v.s4_6a, describe(errors, v.s4_6a, calc.t("s4_6aSpecify"), "6b", "iq-s4", 25)]].filter(([a]) => a);
  if (v.s2_4 < 0) warnings.push("Schedule 2, item 4 is negative. eBIRForms may not accept it.");
  if (b.doublePaid) warnings.push("Schedule 4, item 2 was typed, and item 3 has MCIT payments from earlier quarters. Check that the same payment isn't in both.");
  if (calc.t("amended") !== "Yes" && calc.m("s4_5")) warnings.push("Schedule 4, item 6 has a typed amount that isn't used, because the return isn't amended.");
  typed(calc, [["s2_1", "Schedule 2 item 1"], ["s2_2", "item 2"], ["s2_4", "item 4"], ["s2_6", "item 6"], ["s2_9", "item 8"], ["s3_q1", "Schedule 3 item 1"], ["s3_q2", "Schedule 3 item 2"], ["s3_q3", "Schedule 3 item 3"], ["s4_2", "Schedule 4 item 2"], ["s4_mcit", "Schedule 4 item 3"], ["s4_3", "Schedule 4 item 4"], ["s4_4", "Schedule 4 item 5"]], warnings);
  if (v.i24 < 0) warnings.push("Item 25 is negative: this is an overpayment.");
  const amounts = (prefix, map) => Object.fromEntries(Object.entries(map).map(([no, k]) => [`${prefix}txtTax${no}`, cents(v[k])]));
  return finish("1702Qv2018C", {
    ...head, period: { year, month: 12, quarter: q },
    values: {
      rbForClndrFscl_1: true, rbATC_1: b.mc.applies, ...(b.atc.valid ? { cbATC_2: b.atc.value } : {}), rbATC_2: true, [b.osd ? "rbMthdOfDdctns_2" : "rbMthdOfDdctns_1"]: true,
      [relief ? "rbTxRlf_1" : "rbTxRlf_2"]: true, txtTxRlfSpcfy: relief && !reliefBad ? reliefText : "", txtSheets: sheets, "Sched2:txtTax10": (b.atc.rate * 100).toFixed(2), "Sched3:txtTax5": b.mc.applies ? "2.00" : "0.0000", txtCurrentPage: "1",
      ...Object.fromEntries(others.flatMap(([, t], n) => [[`Sched4:chkOthrTxCrdts${n}`, true], [`Sched4:txtOthrTxCrdts${n}`, t.length > 25 || badText(t) ? "" : t]])),
    },
    amounts: {
      ...amounts("", Q1702_PART2), ...amounts("Sched2:", Q1702_S2), "Sched2:txtTax6": cents(b.osd ? v.s2_7 : v.s2_6), ...amounts("Sched3:", Q1702_S3), ...amounts("Sched4:", Q1702_S4),
      ...(special ? amounts("Sched1:", Object.fromEntries(S1_LINES)) : {}), ...Object.fromEntries(others.map(([a], n) => [`Sched4:txtOthrTxCrdtAmnt${n}`, cents(a)])),
    },
  }, errors, warnings, i, [["Sch. 2, 9", "Total taxable income/(loss) to date", v.s2_10], ["18", "Aggregate income tax due", v.i17], ["19", "Total tax credits/payments", v.i18], ["24", "Total penalties", v.i23], ["25", "Total amount payable/(overpayment)", v.i24]]);
}

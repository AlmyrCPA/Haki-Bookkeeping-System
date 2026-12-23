// Maps Haki's 1701 and 1702-RT to the supplied eBIRForms builder (ebirExport.js), as approved in the mapping
// table, and lists what must be fixed first. Every amount is the page's own figure, in whole pesos.
import { num, toMDY } from "../BookkeepingApp";
import { EIGHT_PCT_LIMIT, roundPeso } from "./shared";
import { formatAmount } from "./ebirExport";
import { cents, common, finish, oneLine, peso } from "./ebirEwt";
import { describe, badText } from "./ebirVat";
import { IND_ATC, FISCAL, fiscal, kindOf, typed } from "./ebirIncome";
import { nolcoE, mcitC, mcitG, nolcoRows, mcitRows, otherExpenseRows } from "./IncomeAnnual";
import layouts from "./ebirLayouts.json";

// [value, label] of the 1702-RT's own ATC list.
export const RT_ATC = layouts["1702RTv2018C"].fields.find((f) => f.id.endsWith("drpPg1I5AtcOther")).options.map(([v, l]) => [v, l.replace(/ - JAN 1, 2009$/, "").replace(/\s+/g, " ").trim()]);
const EXEMPT = "This client has exempt or special-rate income in Company Details. Haki doesn't cover those parts of the form, so encode the return in eBIRForms yourself.";
const CHOICE = [/refunded/i, /certificate/i, /carried/i];
const mdy = (d) => { const t = toMDY(d); return /^\d{2}\/\d{2}\/\d{4}$/.test(t || "") ? t : ""; };
const listOf = (rows, f) => rows.map(f).join(", ");

function start({ data, b, year, attachments }, o, today) {
  const x = common(data, b.calc), errors = [], warnings = [], c = x.i.c, calc = b.calc, v = calc.v;
  const err = (text, place = null) => errors.push({ text, place });
  if (year < o.from) err(`Haki creates the ${o.form} for ${o.from} onwards. Encode ${year} in eBIRForms yourself.`);
  if (year > today.getFullYear()) err("The year can't be in the future.");
  else if (year === today.getFullYear()) warnings.push("The year isn't over yet. Check that the return is complete.");
  if (fiscal(x.i)) err(FISCAL, "company");
  if (calc.t("shortPeriod") === "Yes") err("Haki creates this file for full-year returns only. Encode a short period return in eBIRForms yourself.", o.header);
  if (c.incomeExempt === "Yes" || c.incomeSpecialRate === "Yes" || c.incomeTaxRegime === "Special rate") err(EXEMPT, "company");
  if (oneLine(x.i.contact).length > 20) err("Contact number is over 20 characters.", "company");
  const total = v[o.total], over = total < 0, choice = over ? CHOICE.findIndex((re) => re.test(calc.t("overpayChoice"))) : -1;
  if (over && choice < 0) err(`Item ${o.totalNo} is an overpayment. Choose what to do with it.`, o.part2);
  if (over) warnings.push(`Item ${o.totalNo} is negative: this is an overpayment.`);
  const n = Number(attachments) || 0;
  if (n > 99) err("Number of attachments must be 0 to 99.", o.part2);
  if (b.notFiled.length) warnings.push(`Not marked as filed: ${b.notFiled.join(", ")}. Haki doesn't count tax payments for ${b.notFiled.length === 1 ? "that quarter" : "those quarters"}.`);
  if (b.prevPenalties > 0) warnings.push(`The quarterly returns have penalties of ${peso(b.prevPenalties)}. Penalties aren't a tax credit, so check that the quarterly payments leave them out.`);
  if (calc.t("amended") !== "Yes" && calc.m(o.paidBefore)) warnings.push(`${o.paidBeforeName} has a typed amount that isn't used, because the return isn't amended.`);
  const negative = (place, list) => list.forEach(([k, name]) => { if (num(v[k]) < 0) err(`${name} can't be negative.`, place); });
  // Item 1 and 2 of the reconciliation, and so on: a line with an amount needs its description.
  const desc = (k, no, place, dflt = "", max = 100, amount = v[k]) => describe(errors, amount, calc.t(`${k}Specify`, dflt), no, place, max);
  const diff = v[o.recon] - v[o.taxable];
  if (diff) warnings.push(`${o.reconName} is ${peso(v[o.recon])}, but ${o.taxableName} is ${peso(v[o.taxable])}. Difference: ${peso(diff)}.`);
  return { ...x, c, errors, warnings, err, negative, desc, choice, n: String(n > 99 ? 0 : n), v, calc };
}

// Checks one carry-over table and warns about rows that have no room in the file.
function carry(s, all, picked, year, place, what, left, items) {
  const { err, warnings } = s, seen = new Set();
  (all || []).filter((r) => ["year", ...items].some((k) => num(r[k]))).forEach((r) => {
    const y = Number(r.year);
    if (!(y >= 1998 && y < year)) err(y === year && what === "NOLCO" ? `The NOLCO table has a row for ${year}. Haki adds this year's loss itself, so remove that row.` : `${what} table: each row needs an earlier year.`, place);
    else if (seen.has(y)) err(`${what} table: ${y} is listed twice.`, place);
    seen.add(y);
    if (items.some((k) => num(r[k]) < 0)) err(`${what} for ${r.year || "a row without a year"} has a negative amount.`, place);
    if (left(r) < 0) err(`${what} for ${r.year || "a row without a year"}: more is applied or expired than there is.`, place);
    const last = y + (what === "NOLCO" && (y === 2020 || y === 2021) ? 5 : 3);
    if (last < year && (num(r.appliedCurrent) || left(r) > 0)) warnings.push(`${what} from ${y} could be used until ${last} only. Check that row.`);
  });
  if (picked.more.length) warnings.push(`The form has room for three earlier years of ${what}. Add ${listOf(picked.more, (r) => r.year)} in eBIRForms. The totals in the file already include them.`);
}
const special = (s, rows, max, limits, place) => {
  const list = (rows || []).filter((r) => roundPeso(r.amount) || oneLine(r.desc));
  list.forEach((r, k) => {
    if (roundPeso(r.amount) < 0) s.err(`Special deduction ${k + 1} can't be negative.`, place);
    if (!oneLine(r.desc) || !oneLine(r.basis)) s.err(`Special deduction ${k + 1} needs a description and a legal basis.`, place);
    else if (k < max && [r.desc, r.basis].some((t, j) => oneLine(t).length > limits[k][j] || badText(oneLine(t)))) s.err(`Special deduction ${k + 1}: use up to ${limits[k][0]} characters for the description and ${limits[k][1]} for the legal basis, without letters such as Ñ or the signs & < > =.`, place);
  });
  if (list.length > max) s.warnings.push(`The file has room for ${max} special deductions. Add ${listOf(list.slice(max), (r) => oneLine(r.desc) || "the row without a description")} in eBIRForms. The total in the file already includes ${list.length - max === 1 ? "it" : "them"}.`);
  return list.slice(0, max);
};
const amountsOf = (v, map) => Object.fromEntries(Object.entries(map).map(([id, k]) => [id, cents(v[k])]));
const range = (a, b, f) => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, i) => f(a + i)));

/* ------------------------------ 1701 ------------------------------ */

const D_1701 = [...Array.from({ length: 16 }, (_, i) => String(i + 1)), "17a", "17b", "17c", "17d", "18"];
export const MAP_1701 = {
  txtPg1I22ATaxDue: "i22a", txtPg1I23A: "i23a", txtPg1I24ATaxPayable: "i24a", ...range(25, 30, (n) => [`txtPg1I${n}A`, `i${n}a`]), txtPg1I31ATotalAmtPyble: "i31a", txtPg1I32AggregateAmtPyble: "i31a",
  ...range(4, 7, (n) => [`txtPg2IShed2_${n}A`, `i${n}`]), ...range(8, 25, (n) => [`txtPg2IShed3_${n}A`, `i${n}`]), ...range(26, 32, (n) => [`txtPg3IShed3_${n}A`, `i${n}`]),
  ...Object.fromEntries(D_1701.map((n) => [`txtPg3IShed4_${n}A`, `d_${n}`])), txtPg3IShed5_3: "sp_total", txtPg3IShed6_1A: "n1", txtPg3IShed6_2A: "n2", txtPg3IShed6_3A: "n3", txtPg3IShed6_8D: "nolco_total",
  ...range(1, 5, (n) => [`txtPg4ISc6_${n}A`, `p6_${n}`]), ...range(1, 10, (n) => [`txtPg4IPart7_${n}A`, `p7_${n}`]),
  txtPg4IPart9_1A: "r1", txtPg4IPart9_2A: "r2", txtPg4IPart9_3A: "r3", txtPg4IPart9_4A: "r4x", txtPg4IPart9_5A: "r4", ...range(6, 11, (n) => [`txtPg4IPart9_${n}A`, `r${n}`]),
};

export function ebir1701({ data, b, year, atc, attachments }, today = new Date()) {
  const s = start({ data, b, year, attachments }, { form: "1701", from: 2019, header: "an-header", part2: "an-part2", total: "i31a", totalNo: 31, paidBefore: "p7_6", paidBeforeName: "Part VII item 6",
    recon: "r11", reconName: "Part IX item 11", taxable: b.eight ? "i30" : "i23", taxableName: `item ${b.eight ? 30 : 23}` }, today), { errors, warnings, err, negative, desc, v, calc, c, i, head } = s, form = b.form;
  const kind = kindOf(c), row = IND_ATC.find(([code]) => code === atc);
  if (!row) err(`ATC ${atc} isn't in the 1701 list for business income. Choose one in item 7.`, "an-election");
  else if ((row[2] === "8%") !== b.eight) err(`ATC ${atc} doesn't match the tax rate in item 21. Change one of them.`, "an-election");
  else if (row[1] !== kind) warnings.push(`ATC ${atc} is for ${row[3].split(",")[0].toLowerCase()}, but Filer Kind in Company Details is ${kind}.`);
  if (oneLine(i.name).length > 50) err("The taxpayer's name is over 50 characters.", "company");
  const birth = mdy(c.dateOfBirth);
  if (!birth) err("Date of birth is missing or isn't a valid date.", "company");
  const text = (value, name) => { const t = oneLine(value); if (t.length > 20 || badText(t)) { err(`${name} must be 20 characters or fewer, without letters such as Ñ or the signs & < > =.`, "company"); return ""; } return t; };
  const citizenship = text(c.citizenship, "Citizenship"), foreignNo = text(c.foreignTaxNumber, "Foreign tax number"), foreign = c.claimsForeignTaxCredit === "Yes";
  if (!oneLine(c.citizenship)) err("Citizenship is missing.", "company");
  if (v.p7_7 && !foreign) err("Part VII item 7 has an amount, but Claiming Foreign Tax Credits is No in Company Details.", "company");
  if (v.p6_2 || v.p6_3) err("Part VI items 2 and 3 are for special-rate income, which Haki doesn't cover. Clear them, or encode the return in eBIRForms yourself.", "an-part6");
  if (v.p7_8) err("Special Tax Credits need Part VIII, which Haki doesn't cover. Clear Part VII item 8, or encode the return in eBIRForms yourself.", "an-part7");
  negative("an-s2", [["i4", "Item 4"], ["i5", "Item 5"]]);
  if (b.mixed && v.i5 > v.i4) err("Item 5 can't be more than item 4.", "an-s2");
  negative("an-s3", b.eight ? [["i26", "Item 26"], ["i29", "Item 29"]] : [["i8", "Item 8"], ["i9", "Item 9"], ["i11", "Item 11"], ...D_1701.slice(0, -1).map((n) => [`d_${n}`, `Schedule 4 item ${n}`])]);
  negative("an-part7", Array.from({ length: 9 }, (_, n) => [`p7_${n + 1}`, `Part VII item ${n + 1}`]));
  negative("an-part2", [["i25a", "Item 25"], ["i27a", "Item 27"], ["i28a", "Item 28"], ["i29a", "Item 29"]]);
  if (b.inst && v.i22a <= 2000) err("Two installments are allowed only if the tax due is over P2,000.", "an-election");
  else if (b.inst && !v.i25a) warnings.push("Two installments is Yes, but item 25 is zero.");
  else if (b.inst && calc.m("i25a") > v.i25a) warnings.push(`Item 25 was typed as ${peso(calc.m("i25a"))}. The most allowed is ${peso(b.instMax)}, so the file has that.`);

  // Schedule 1: the taxpayer's employers
  const all = b.mixed ? (form.compRows || []).filter((r) => r.owner !== "Spouse" && (oneLine(r.employer) || num(r.comp) || num(r.taxWithheld))) : [];
  const jobs = all.slice(0, 2), jobValues = {}, jobAmounts = {};
  all.forEach((r, k) => {
    const name = oneLine(r.employer), tin = String(r.employerTin || "").replace(/\D/g, "");
    if (!name || name.length > 50 || badText(name)) err(`Employer ${k + 1} needs a name of 50 characters or fewer, without letters such as Ñ or the signs & < > =.`, "an-s1");
    if (tin.length < 9 || tin.length > 14) err(`Employer ${k + 1} needs a TIN of at least 9 digits.`, "an-s1");
    if (num(r.comp) < 0 || num(r.taxWithheld) < 0) err(`Employer ${k + 1} has a negative amount.`, "an-s1");
    if (k > 1) return;
    const p = `txtPg2IShed${k + 1}a_`;
    Object.assign(jobValues, { [`chkPg2IShed${k + 1}a_${k + 1}Taxpayer`]: true, [`${p}${k + 1}TPName`]: badText(name) || name.length > 50 ? "" : name, [`${p}TIN1`]: tin.slice(0, 3), [`${p}TIN2`]: tin.slice(3, 6), [`${p}TIN3`]: tin.slice(6, 9), [`${p}BranchCode`]: tin.length > 14 ? "" : tin.slice(9).padStart(5, "0") });
    Object.assign(jobAmounts, { [`txtPg2IShed1c_${k + 1}CI`]: cents(roundPeso(r.comp)), [`txtPg2IShed1c_${k + 1}TW`]: cents(roundPeso(r.taxWithheld)) });
  });
  const sum = (k) => cents(all.reduce((t, r) => t + roundPeso(r[k]), 0));
  if (b.mixed && !all.length) warnings.push("Filer Kind is Mixed income, but Schedule 1 has no employer.");
  if (all.length > jobs.length) warnings.push(`The form has room for two employers. Attach the details of ${listOf(all.slice(2), (r) => oneLine(r.employer) || "the employer without a name")}. Item 3A in the file already includes ${all.length === 3 ? "it" : "them"}.`);

  const itemized = !b.eight && !b.osd, deductions = itemized ? special(s, (form.special5 || []).filter((r) => r.owner !== "Spouse"), 2, [[100, 100], [100, 100]], "an-s5") : [];
  // Schedule 6: oldest year first, this year's loss on the last row. Without one, the rows start at the top, as in real saves.
  const losses = itemized ? nolcoRows(form, year) : { rows: [], more: [] }, L = {};
  if (itemized) {
    carry(s, form.nolco, losses, year, "an-s6", "NOLCO", nolcoE, ["nol", "appliedPrev", "expired", "appliedCurrent"]);
    if (v.nolco_total > Math.max(0, v.i12 - v.i13 - v.i14)) warnings.push("NOLCO applied is more than the income it can reduce.");
  }
  const old = [...losses.rows].reverse(), put = (n, r) => { L[`txtPg3IShed6_${n}Year`] = String(r.year); [["A", r.nol], ["B", r.appliedPrev], ["C", r.expired], ["D", r.appliedCurrent], ["E", nolcoE(r)]].forEach(([k, a]) => { jobAmounts[`txtPg3IShed6_${n}${k}`] = cents(roundPeso(a)); }); };
  old.forEach((r, k) => put((b.nol ? 7 - old.length : 4) + k, r));
  if (b.nol) put(7, { year, nol: b.nol });

  if (b.joint) warnings.push("The return is joint. The file leaves Part IV and column B blank, and item 32 is the taxpayer's amount only. Complete them in eBIRForms.");
  if (b.eight && v.i28 > EIGHT_PCT_LIMIT) warnings.push("Gross receipts are over P3,000,000, so the 8% rate no longer applies.");
  typed(calc, [["i4", "item 4"], ...(b.eight ? [26, 27, 29] : [8, 9, 11, 19]).map((n) => [`i${n}`, `item ${n}`]), ...(itemized ? D_1701.slice(0, -1).map((n) => [`d_${n}`, `Schedule 4 item ${n}`]) : []), ...[1, 2, 3, 4, 5].map((n) => [`p7_${n}`, `Part VII item ${n}`]),
    ["r1", "Part IX item 1"], ["r2", "Part IX item 2"], ["r4x", "Part IX item 4"], ["r7", "Part IX item 7"], ["r9", "Part IX item 9"]], warnings);
  [["i19", 19], ["i20", 20], ["i27", 27]].forEach(([k, no]) => { if (v[k] < 0) warnings.push(`Item ${no} is negative. eBIRForms may not accept it.`); });
  const married = c.civilStatus === "Married", civil = { Married: "M", "Legally Separated": "LS", "Widow(er)": "W" }[c.civilStatus] || "S", prof = kind === "Professional" || (b.mixed && calc.t("mixedType") === "Professional");
  const fixed = (k) => (v[k] ? b.desc[k] : "");
  return finish("1701v2018", {
    ...head, period: { year },
    values: {
      rdoPg1I3ShortPeriodNo: true, [prof ? "rdoPg1I6TaxpayerTypeP" : "rdoPg1I6TaxpayerTypeS"]: true, rdoPg1I6TaxpayerTypeC: b.mixed, ...(row ? { [`rdoPg1I7ATC_${atc}`]: true } : {}), txtPg1I10BirthDate: birth, txtPg1I12Citizenship: citizenship,
      [foreign ? "rdoPg1I13ForeignTaxCreditsYes" : "rdoPg1I13ForeignTaxCreditsNo"]: true, txtPg1I14ForeignTaxNumber: foreignNo, [`rdoPg1I16CivilStatus${civil}`]: true,
      ...(married ? { [b.spouse ? "rdoPg1I17SpouseIncomeYes" : "rdoPg1I17SpouseIncomeNo"]: true } : {}), ...(b.spouse ? { [b.joint ? "rdoPg1I18FilingStatusJ" : "rdoPg1I18FilingStatusS"]: true } : {}),
      rdoPg1I19IncomeExemptNo: true, rdoPg1I20IncomeSpecialNo: true, [b.eight ? "rdoPg1I21TaxRateP" : "rdoPg1I21TaxRateG"]: true, ...(b.eight ? {} : { [b.osd ? "rdoPg1I21AMethodDeductionO" : "rdoPg1I21AMethodDeductionI"]: true }),
      ...(s.choice >= 0 ? { [["rdoPg1OverpaymentRefund", "rdoPg1OverpaymentTCC", "rdoPg1OverpaymentCarryOver"][s.choice]]: true } : {}), txtPg1I33NumberOfAttachments: s.n.padStart(2, "0"),
      txtPg2IShed3_19Desc: desc("i19", 19, "an-s3", "Other income"), txtPg2IShed3_20Desc: desc("i20", 20, "an-s3"), txtPg3IShed3_27Desc: desc("i27", 27, "an-s3", "Other income"), txtPg3IShed4_17dDesc: v.d_17d ? "OTHERS" : "", txtPg4IPart7_9Specify: desc("p7_9", "9 in Part VII", "an-part7"),
      txtPg4IPart9_2Particulars: fixed("r2"), txtPg4IPart9_3Particulars: desc("r3", "3 in Part IX", "an-part9"), txtPg4IPart9_4Particulars: v.r4x ? b.desc.r4x || "Other adjustments" : "", txtPg4IPart9_6Particulars: desc("r6", "6 in Part IX", "an-part9"), txtPg4IPart9_7Particulars: fixed("r7"), txtPg4IPart9_8Particulars: fixed("r8"), txtPg4IPart9_9Particulars: fixed("r9"),
      ...Object.fromEntries(deductions.flatMap((r, k) => [[`txtPg3IShed5_${k + 1}Desc`, r.desc], [`txtPg3IShed5_${k + 1}Legal`, r.basis]].map(([id, t]) => [id, badText(oneLine(t)) ? "" : oneLine(t).slice(0, 100)]))),
      ...Object.fromEntries(["2", "3", "4", "1m", "2m", "3m", "4m"].map((n) => [`txtPg${n}TaxpayerName`, (oneLine(c.surname) || oneLine(i.name)).slice(0, 50)])), ...jobValues, ...L, txtCurrentPage: "1", txtIsTaxFilerDisabled: "FALSE",
    },
    amounts: { ...amountsOf(v, MAP_1701), txtPg2IShed1c_3ACI: sum("comp"), txtPg2IShed1c_3ATW: sum("taxWithheld"), ...jobAmounts, ...Object.fromEntries(deductions.map((r, k) => [`txtPg3IShed5_${k + 1}Amt`, cents(roundPeso(r.amount))])) },
  }, errors, warnings, i, [[b.eight ? "30" : "24", b.eight ? "Taxable income" : "Total taxable income/(loss)", b.eight ? v.i30 : v.i24], ["22", "Tax due", v.i22a], ["23", "Total tax credits/payments", v.i23a], ["30", "Total penalties", v.i30a], ["31", "Total amount payable/(overpayment)", v.i31a]], "an-election");
}

/* ------------------------------ 1702-RT ------------------------------ */

const I = (id) => `txtPg2Pt4I${id}`, S1 = (id) => `txtPg3Sc1I${id}`, S5 = (id) => `txtPg4Sc5I${id}`;
export const MAP_1702RT = {
  txtPg1Pt2I14IncomeTax: "i14", txtPg1Pt2I15TotalTaxCredits: "i15", txtPg1Pt2I16NetTax: "i16", txtPg1Pt2I17Surcharge: "i17", txtPg1Pt2I18Interest: "i18", txtPg1Pt2I19Compromise: "i19", txtPg1Pt2I20TotalPenalties: "i20", txtPg1Pt2I21TotalAmount: "i21",
  [I("27Sales")]: "i27", [I("28LessSales")]: "i28", [I("29NetSales")]: "i29", [I("30LessCost")]: "i30", [I("31GrossIncome")]: "i31", [I("32AddOtherTaxable")]: "i32", [I("33TotalGross")]: "i33", [I("34OrdinaryAllowable")]: "i34", [I("35SpecialAllowable")]: "i35", [I("36Nolco")]: "i36", [I("37TotalItemized")]: "i37", [I("38OptionalStandard")]: "i38", [I("39NetTaxable")]: "i39",
  [I("41IncomeTaxDue")]: "i41", [I("42MinimumCorporate")]: "i42", [I("43TotalIncomeTax")]: "i43", [I("44ExcessCredits")]: "i44", [I("45IncomeTaxPaymentUnderMCIT")]: "i45", [I("46IncomeTaxUnderRegular")]: "i46", [I("47ExcessMCIT")]: "i47", [I("48CreditableTaxWithheldFromPrevious")]: "i48", [I("49CreditableTaxWithheldFor4thQuarter")]: "i49",
  [I("50ForeignTaxCredits")]: "i50", [I("51TaxPaidInReturn")]: "i51", txtPg2Pt452SpecialTaxCredits: "i52", [I("53C2")]: "i53", [I("54C2")]: "i54", [I("55TotalTaxCredits")]: "i55", [I("56NetTax")]: "i56", txtPg2Pt5I57SpecialAllowable: "i57", txtPg2Pt5I58AddSpecialTax: "i58", txtPg2Pt5I59TotalTax: "i59",
  ...Object.fromEntries(["Amortization", "BadDebts", "CharitableContributions", "Depletion", "Depreciation", "Entertainment", "FringeBenefits", "Interest", "Losses", "PensionTrust", "Rental", "Research", "Salaries", "Contributions", "TaxesandLicenses", "TransportationandTravel"].map((n, k) => [S1(`${k + 1}${n}`), `d_${k + 1}`])),
  [S1("17aJanitorial")]: "d_17a", [S1("17bProfessionalFees")]: "d_17b", [S1("17cSecurityServices")]: "d_17c", [S1("18TotalOrdinaryAllowable")]: "d_18", txtPg3Sc2I5TotalSpecialAllowable: "sp_total", txtPg4Sc3I1GrossIncome: "s3_1", txtPg4Sc3I2TotalDeductions: "s3_2", txtPg4Sc3I3NetOperatingLoss: "s3_3", txtPg4Sc4I8TotalNOLCO: "nolco_total", txtPg4Sc4I4TotalExcessMCIT: "mcit_applied",
  [S5("2C2")]: "r2", [S5("3C2")]: "r3t", [S5("4Total")]: "r4", [S5("5C2")]: "r5", [S5("6C2")]: "r6", [S5("7C2")]: "r7", [S5("8C2")]: "r8", [S5("9Total")]: "r9", [S5("10NetTaxableIncome")]: "r10",
};

export function ebir1702rt({ data, b, year, attachments }, today = new Date()) {
  const s = start({ data, b, year, attachments }, { form: "1702-RT", from: 2020, header: "rt-header", part2: "rt-part2", total: "i21", totalNo: 21, paidBefore: "i51", paidBeforeName: "Item 51", recon: "r10", reconName: "Schedule V item 10", taxable: "i39", taxableName: "item 39" }, today),
    { errors, warnings, err, negative, desc, v, calc, c, i, head } = s, form = b.form;
  const atc = RT_ATC.some(([code]) => code === b.atc);
  if (!atc) err(`ATC ${b.atc} isn't in the 1702-RT list. Choose one in item 5.`, "rt-header");
  if (!b.mc.known) err("Year Business Started is missing. Haki needs it to know if MCIT applies.", "company");
  const inc = mdy(c.dateIncorporation);
  if (!inc) err("Date of incorporation is missing or isn't a valid date.", "company");
  if (oneLine(i.name).length > 195) err("The registered name is over 195 characters.", "company");
  const D = [...Array.from({ length: 16 }, (_, k) => String(k + 1)), "17a", "17b", "17c", "17d"];
  negative("rt-part4", [27, 28, 30, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54].map((n) => [`i${n}`, `Item ${n}`]).concat(b.osd ? [] : D.map((n) => [`d_${n}`, `Schedule I item ${n}`])));
  negative("rt-part2", [17, 18, 19].map((n) => [`i${n}`, `Item ${n}`]));
  if (v.i47 && !(v.i41 > v.i42)) err("Excess MCIT can be applied only if regular tax (item 41) is higher than MCIT (item 42).", "rt-s4");
  else if (v.i47 > v.i41) err("Excess MCIT applied can't be more than the regular tax in item 41.", "rt-s4");
  const deductions = b.osd ? [] : special(s, form.special2, 4, [[37, 14], [37, 14], [37, 14], [26, 14]], "rt-s2");
  const losses = b.osd ? { rows: [], more: [] } : nolcoRows(form, year), mcits = mcitRows(form, year), values = {}, amounts = {};
  if (!b.osd) {
    carry(s, form.nolco, losses, year, "rt-s3a", "NOLCO", nolcoE, ["nol", "appliedPrev", "expired", "appliedCurrent"]);
    if (v.nolco_total > Math.max(0, v.i33 - v.i34 - v.i35)) warnings.push("NOLCO applied is more than the income it can reduce.");
  }
  carry(s, form.mcitCarry, mcits, year, "rt-s4", "Excess MCIT", mcitG, ["normal", "mcit", "appliedPrev", "expired", "appliedCurrent"]);
  // This year's loss is the first row; earlier years follow, newest first.
  const table = (id, n, first, list) => { if (first) values[`${id}${n}C1`] = String(first); list.forEach((a, k) => { amounts[`${id}${n}C${k + 2}`] = cents(roundPeso(a)); }); };
  if (b.nol) table("txtPg4Sc3AI", 4, year, [b.nol, 0, 0, 0, b.nol]);
  losses.rows.forEach((r, k) => table("txtPg4Sc3AI", 5 + k, r.year, [r.nol, r.appliedPrev, r.expired, r.appliedCurrent, nolcoE(r)]));
  mcits.rows.forEach((r, k) => table("txtPg4Sc4I", 1 + k, r.year, [r.normal, r.mcit, mcitC(r), r.appliedPrev, r.expired, r.appliedCurrent, mcitG(r)]));
  deductions.forEach((r, k) => { [r.desc, r.basis].forEach((t, j) => { values[`txtPg3Sc2I${k + 1}C${j + 1}`] = badText(oneLine(t)) || oneLine(t).length > (j ? 14 : k === 3 ? 26 : 37) ? "" : oneLine(t); }); amounts[`txtPg3Sc2I${k + 1}C3`] = cents(roundPeso(r.amount)); });
  if (!b.osd) otherExpenseRows(b).forEach((r, k) => { const n = "defghi"[k]; values[S1(`17${n}C1`)] = r.name; amounts[S1(`17${n}C2`)] = cents(r.amount); if (r.amount < 0) err(`${r.name}, in Schedule I item 17${n}, can't be negative.`, "rt-part4"); });
  if (v.i32 < 0) warnings.push("Item 32 is negative. eBIRForms may not accept it.");
  typed(calc, [...[27, 28, 30, 32, 44, 45, 46, 48, 49].map((n) => [`i${n}`, `item ${n}`]), ...(b.osd ? [] : D.map((n) => [`d_${n}`, `Schedule I item ${n}`])), ["r1", "Schedule V item 1"], ["r2", "Schedule V item 2"], ["r6", "Schedule V item 6"], ["r8", "Schedule V item 8"]], warnings);
  const fixed = (k) => (v[k] ? b.desc[k] : "");
  return finish("1702RTv2018C", {
    ...head, period: { year, month: 12 },
    values: {
      rdoPg1I1Calendar: true, rdoPg1I4ShortPeriodNo: true, rdoPg1I5Atc: b.mc.applies, rdoPg1I5AtcOther: true, ...(atc ? { drpPg1I5AtcOther: b.atc } : {}), txtPg1Pt1I10: inc,
      [b.osd ? "rdoPg1Pt1I13OptionalStandard" : "rdoPg1Pt1I13ItemizedDeduction"]: true, ...(s.choice >= 0 ? { [["rdoPg1Pt2I21OverpaymentRefunded", "rdoPg1Pt2I21OverpaymentIssued", "rdoPg1Pt2I21OverpaymentCarried"][s.choice]]: true } : {}), txtPg1Pt2PagesFilled: s.n.padStart(3, "0"),
      Pg2Pt4I40IncomeTaxRate: String(Math.round(calc.rate * 1e6) / 1e4), [I("53C1")]: desc("i53", 53, "rt-part4", "", 50), [I("54C1")]: desc("i54", 54, "rt-part4", "", 50), [S5("1NetIncome")]: formatAmount(cents(v.r1), { default: "0" }),
      [S5("2C1")]: fixed("r2"), [S5("3C1")]: desc("r3", "3 in Schedule V", "rt-s5", b.desc.r3, 45, v.r3t), [S5("5C1")]: desc("r5", "5 in Schedule V", "rt-s5", "", 50), [S5("6C1")]: fixed("r6"), [S5("7C1")]: fixed("r7"), [S5("8C1")]: fixed("r8"), txtCurrentPage: "1", ...values,
    },
    amounts: { ...amountsOf(v, MAP_1702RT), ...amounts },
  }, errors, warnings, i, [["39", "Net taxable income/(loss)", v.i39], ["14", "Tax due", v.i14], ["15", "Total tax credits/payments", v.i15], ["20", "Total penalties", v.i20], ["21", "Total amount payable/(overpayment)", v.i21]], "rt-header");
}

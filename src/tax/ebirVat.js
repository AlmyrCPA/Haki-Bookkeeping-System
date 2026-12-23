// Maps Haki's 2550-Q and 2551-Q to the supplied eBIRForms builder (ebirExport.js), as approved in the mapping
// table, and lists what must be fixed first. Every amount is the page's own figure.
import { num, round2, toMDY, inRange } from "../BookkeepingApp";
import { quarterRange } from "./shared";
import { formatAmount } from "./ebirExport";
import { cents, oneLine, peso, common, finish, future, mustBePositive } from "./ebirEwt";
import layouts from "./ebirLayouts.json";

const amt = (v) => formatAmount(cents(v), { default: "0.00" });
export const badText = (s) => /[<>&=]|[^\x20-\x7e]/.test(s);
const fiscal = (i) => (Number(i.c.fiscalYearEndMonth) || 12) !== 12;
const FISCAL = "This client's fiscal year doesn't end in December. Haki works out this return by calendar quarter only, so encode it in eBIRForms yourself.";

// A description that goes with an amount.
export function describe(errors, amount, text, no, place, max = 60) {
  const t = oneLine(text);
  if (!amount) return "";
  if (!t) errors.push({ text: `Item ${no} has an amount but no description.`, place });
  else if (t.length > max || badText(t)) errors.push({ text: `Item ${no}: the description must be ${max} characters or fewer, without letters such as Ñ or the signs & < > =.`, place });
  return t;
}

/* ------------------------------ 2550-Q ------------------------------ */

// eBIRForms field → the page's stored key. The keys keep the January 2023 numbering.
export const VAT_FIELDS = {
  excessInputTax: "i15", creditableVat: "i16", advVatPayment: "i17", vatPaidReturn: "i18", otherCreditsNo19: "i19", totalTaxCredits: "i20", excessCredits: "i21", surcharge: "i22", interest: "i23", compromise: "i24", penalties: "i25", totalPayable: "i26",
  vatableSales: "s31a", outputVatSales: "i35b", zeroRatedSales: "i33a", exemptSales: "i34a", totalSales: "i35a", outputTaxDue: "i35b", lessOutputVat: "n35", addOutputVat: "n36", totalAdjOutput: "n37",
  inputTaxCarried: "i36b", inputTaxDeferred: "i37b", transitionalInputTax: "i38b", presumptiveInputTax: "i39b", otherSpecify42: "i40b", total43: "i41b",
  domesticPurchase: "i42a", domesticInputTax: "i42b", servicesPurchase: "i43a", serviceInputTax: "i43b", importPurchase: "i44a", importInputTax: "i44b", otherSpecify47: "i45a", otherSpecify47B: "i45b", domesticPurchaseNoTax: "i46a", vatExemptImports: "i47a",
  totalCurPurchase: "i48a", totalCurInputTax: "i48b", totalAvailInputTax: "i49b", importCapitalInputTax: "i50b", inputTaxAttr: "i51b", vatRefund: "i52b", inputVatUnpaid: "n55", otherSpecify56: "i53b", totalDeductions: "i54b", addInputVat: "n58", adjDeductions: "n59", totalAllowInputTax: "i55b", netVatPayable: "i56b",
  sched1TotalBalPrev: "i37b", sched1TotalBalNext: "i50b", sched3TotalTax: "i16", sched4AmountPaid: "i17",
  sched2InputTaxDirect: "s2direct", sched2TotalSales: "i35a", sched2TotalRatable: "s2ratable", sched2TotalAttr: "s2total",
};
const CLASSES = ["Micro", "Small", "Medium", "Large"];
const filled = (r) => Object.entries(r).some(([k, v]) => k !== "id" && String(v ?? "").trim() && !(typeof v === "number" && !v));

export function ebir2550q({ data, form, calc, year, q, schedNet }, today = new Date()) {
  const { i, head } = common(data, calc), errors = [], warnings = [], v = calc.v;
  const err = (text, place) => errors.push({ text, place });
  if (year * 4 + q < 2024 * 4 + 2) err("This quarter needs the older 2550-Q. Haki makes the April 2024 form only, for the 2nd quarter of 2024 onwards.", null);
  if (future(year, q * 3 - 2, today)) err("The quarter can't be in the future.", null);
  if (fiscal(i)) err(FISCAL, "company");
  if (calc.t("shortPeriod", "No") === "Yes") err("Short Period Return is Yes. Haki can't set the shorter dates, so encode this return in eBIRForms yourself.", "vat-header");
  const cls = CLASSES.indexOf(i.c.taxpayerClassification) + 1;
  if (!cls) err("Taxpayer Classification is missing in Company Details.", "company");
  const relief = calc.t("taxRelief", i.c.taxRelief || "No") === "Yes", reliefText = oneLine(calc.t("taxReliefSpecify", i.c.taxReliefSpecify || ""));
  if (relief && (!reliefText || reliefText.length > 60 || badText(reliefText))) err("Item 14A must say which tax relief, in 60 characters or fewer, without letters such as Ñ or the signs & < > =.", "vat-relief");
  errors.push(...mustBePositive(calc, [["s31a", "31A"], ["i35b", "31B"], ["i33a", "32"], ["i34a", "33"], ["n35", "35"], ["n36", "36"], ["i36b", "38"], ["i38b", "40"], ["i39b", "41"], ["i40b", "42"], ["i42a", "44A"], ["i42b", "44B"], ["i43a", "45A"], ["i43b", "45B"], ["i44a", "46A"], ["i44b", "46B"], ["i45a", "47A"], ["i45b", "47B"], ["i46a", "48"], ["i47a", "49"], ["i51b", "53"], ["i52b", "54"], ["n55", "55"], ["i53b", "56"], ["n58", "58"]], "vat-part4"));
  errors.push(...mustBePositive(calc, [["i18", "18"], ["i19", "19"], ["i22", "22"], ["i23", "23"], ["i24", "24"]], "vat-part2"));
  const m = form.m || {};
  const d19 = describe(errors, v.i19, m.i19Specify, 19, "vat-part2"), d42 = describe(errors, v.i40b, m.i40Specify, 42, "vat-part4"), d47 = describe(errors, v.i45a || v.i45b, m.i45Specify, 47, "vat-part4"), d56 = describe(errors, v.i53b, m.i53Specify, 56, "vat-part4");
  if (cents(v.i51b) !== cents(v.s2total)) err(`Item 53 was typed as ${peso(v.i51b)}, but Schedule 2 adds up to ${peso(v.s2total)}. Reset item 53, or change the direct amount in Schedule 2.`, "vat-part4");
  if (calc.m("s2direct") < 0) err("Schedule 2: the direct amount can't be negative.", "vat-s2");
  if (v.s2notDirect < 0) err("Schedule 2: the direct amount is more than the current input tax.", "vat-s2");

  // Schedules 1, 3 and 4
  const date = (x) => { const t = String(toMDY(x) || ""); return /^\d{2}\/\d{2}\/\d{4}$/.test(t) ? t : ""; };
  const day = (t) => Number(t.slice(6) + t.slice(0, 2) + t.slice(3, 5));
  const s1 = (form.sched1 || []).filter(filled), s3 = (form.sched3 || []).filter(filled), s4 = (form.sched4 || []).filter(filled);
  const need = (n, row, ok, what) => { if (!ok) err(`Schedule ${n}, row ${row + 1}: ${what}`, `vat-s${n}`); };
  const text = (n, row, t, label) => { const s = oneLine(t); need(n, row, s, `${label} is missing.`); need(n, row, !badText(s), `${label} can't have letters such as Ñ or the signs & < > =.`); return s; };
  const plus = (n, row, r, keys) => need(n, row, keys.every((k) => num(r[k]) >= 0), "amounts can't be negative.");
  const span = (n, row, r) => { const a = date(r.from), b = date(r.to); need(n, row, a && b, "enter both dates of the period covered."); need(n, row, !a || !b || day(a) <= day(b), "the period ends before it starts."); return [a, b]; };
  s1.forEach((r, x) => {
    need(1, x, date(r.date), "date is missing."); need(1, x, /^[DI]$/i.test(oneLine(r.source)), "source must be D or I."); text(1, x, r.desc, "description");
    plus(1, x, r, ["amount", "balPrev", "estLife", "recLife", "allowable", "balNext"]);
    if (cents(num(r.balPrev) - num(r.allowable)) !== cents(r.balNext)) warnings.push(`Schedule 1, row ${x + 1}: the balance to carry isn't the previous balance less the allowable tax.`);
  });
  s3.forEach((r, x) => { span(3, x, r); text(3, x, r.agent, "withholding agent"); plus(3, x, r, ["incomePayment", "taxWithheld"]); });
  s4.forEach((r, x) => { span(4, x, r); text(4, x, r.miller, "miller"); text(4, x, r.taxpayer, "taxpayer"); text(4, x, r.orNo, "official receipt number"); plus(4, x, r, ["amount"]); });
  const rows = [];
  const col = (list, f) => list.map(f);
  if (s1.length) rows.push({ txtDatePurchase1: col(s1, (r) => date(r.date)), txtSourceCode1: col(s1, (r) => oneLine(r.source)), txtDescription1: col(s1, (r) => oneLine(r.desc)), txtAmountPurchase1: col(s1, (r) => amt(r.amount)), txtInputTax1: col(s1, (r) => amt(r.balPrev)), txtEstimatedLife1: col(s1, (r) => amt(r.estLife)), txtRecognizedLife1: col(s1, (r) => amt(r.recLife)), txtAllowedInputTax1: col(s1, (r) => amt(r.allowable)), txtBalanceInputTax1: col(s1, (r) => amt(r.balNext)) });
  if (s3.length) rows.push({ txtDateCovered3: col(s3, (r) => date(r.from)), txtDateCovered3To: col(s3, (r) => date(r.to)), txtNameWithHoldingAgent3: col(s3, (r) => oneLine(r.agent)), txtIncomePayment3: col(s3, (r) => amt(r.incomePayment)), txtTotalTaxWithHeld3: col(s3, (r) => amt(r.taxWithheld)) });
  if (s4.length) rows.push({ txtDate4: col(s4, (r) => date(r.from)), txtDate4To: col(s4, (r) => date(r.to)), txtNameOfMiller4: col(s4, (r) => oneLine(r.miller)), txtNameOfTaxpayer4: col(s4, (r) => oneLine(r.taxpayer)), txtOfficialReceiptNumber4: col(s4, (r) => oneLine(r.orNo)), txtAmountPaid4: col(s4, (r) => amt(r.amount)) });
  // Rows are rounded one by one in the file, so their sum must still be the page's total.
  [[s1, "balPrev", "i37b", 1], [s1, "balNext", "i50b", 1], [s3, "taxWithheld", "i16", 3], [s4, "amount", "i17", 4]].forEach(([list, k, item, n]) => {
    if (list.reduce((s, r) => s + cents(r[k]), 0) !== cents(v[item])) err(`Schedule ${n}: the rows don't add up to the total. Use two decimals at most.`, `vat-s${n}`);
  });

  if (s3.length > 1 || s4.length > 1) warnings.push("Schedule 3 or 4 has more than one row. Check the dates from the second row on after opening. eBIRForms may misread them.");
  if (v.n35 || v.n36 || v.n55 || v.n58) warnings.push("Item 35, 36, 55 or 58 has an amount. The VAT Schedule doesn't have these lines, so check the next quarter's carry-over (item 38) by hand.");
  if (schedNet != null && cents(v.netPlain) !== cents(schedNet)) warnings.push(`Item 61 doesn't match the VAT Schedule. Difference: ${peso(round2(v.netPlain - schedNet))}. See the VAT Schedule check at the bottom of the page.`);
  if (calc.t("amended") !== "Yes" && calc.m("i18")) warnings.push("Item 18 has a typed amount that isn't used, because the return isn't amended.");
  if (v.i26 < 0) warnings.push("Item 26 is negative: this quarter has excess credits.");
  const { start, end } = quarterRange(year, q), dmy = (d) => `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
  head.taxpayer.name2 = i.indiv ? oneLine(i.c.surname) || head.taxpayer.name : head.taxpayer.name;
  return finish("2550Qv2024", {
    ...head, period: { year, month: 12, quarter: q }, rows,
    values: {
      calendarNo1: true, RtnPeriodFromNo4: dmy(start), RtnPeriodToNo4: dmy(end), ...(cls ? { [`taxPayerClassification${cls}`]: true } : {}), ...(relief ? { internationalTreatyYn: true, specifyInternationalTreaty: reliefText } : {}),
      addSpecifyNo19: d19, addSpecifyNo42: d42, addSpecifyNo47: d47, addSpecifyNo56: d56, txtCurrentPage: "1",
    },
    amounts: {
      ...Object.fromEntries(Object.entries(VAT_FIELDS).map(([f, k]) => [f, cents(k === "s2direct" ? calc.m(k) : v[k])])),
      // eBIRForms leaves the two working figures at zero when there are no exempt sales.
      sched2VatExemptSale: cents(v.i34a), sched2AmountInputTax: v.i34a ? cents(v.s2notDirect) : 0, sched3TotalIncome: s3.reduce((s, r) => s + cents(r.incomePayment), 0),
    },
  }, errors, warnings, i, [["34", "Total sales", v.i35a], ["37", "Total adjusted output tax due", v.n37], ["60", "Total allowable input tax", v.i55b], ["61", "Net VAT payable/(excess input tax)", v.i56b], ["20", "Total tax credits/payment", v.i20], ["25", "Total penalties", v.i25], ["26", "Total amount payable/(excess credits)", v.i26]]);
}

/* ------------------------------ 2551-Q ------------------------------ */

export const PT_ITEMS = { 14: "i14", 15: "i15", 16: "i16", 17: "i17", 18: "i18", 19: "i19", 20: "i20", 21: "i21", 22: "i22", 23: "i23", 24: "i24" };

export function ebir2551q({ data, form, calc, year, q, election }, today = new Date()) {
  const { i, head } = common(data, calc), errors = [], warnings = [], v = calc.v;
  const err = (text, place) => errors.push({ text, place });
  const list = layouts["2551Qv2018"].atc;
  if (future(year, q * 3 - 2, today)) err("The quarter can't be in the future.", null);
  if (fiscal(i)) err(FISCAL, "company");
  const sheets = Number(calc.t("sheetsAttached", 0));
  if (!Number.isInteger(sheets) || sheets < 0 || sheets > 99) err("Number of sheets must be 0 to 99.", "pt-header");
  const relief = calc.t("taxRelief", i.c.taxRelief || "No") === "Yes";
  const kind = relief ? ["Special Rate", "International Tax Treaty"].indexOf(calc.t("taxReliefSpecify", i.c.taxReliefSpecify || "")) + 1 : 0;
  if (relief && !kind) err("Item 12A: choose Special Rate or International Tax Treaty.", "pt-relief");
  const eight = i.indiv && String(election || "").startsWith("8%");

  const rows = [{ atc: "PT010", rate: calc.rate1, base: v.pt1amt, due: v.pt1due }, ...(form.ptRows || []).map((r) => ({ atc: String(r.atc || "").trim().toUpperCase(), rate: num(r.rate), base: round2(num(r.amount)), due: round2(num(r.amount) * num(r.rate)) }))]
    .map((r, x) => ({ ...r, row: x + 1, pct: round2(r.rate * 100) })).filter((r) => r.row === 1 || r.atc || r.base);
  const pt010 = year * 4 + q >= 2020 * 4 + 3 && year * 4 + q <= 2023 * 4 + 2 ? 1 : 3;
  rows.forEach((r) => {
    const rates = list.filter(([a]) => a === r.atc).map(([, p]) => Number(p));
    if (!r.atc) err(`Schedule 1, row ${r.row}: ATC is missing.`, "pt-s1");
    else if (!rates.length) err(`Schedule 1, row ${r.row}: ${r.atc} isn't in the eBIRForms list.`, "pt-s1");
    else if (r.atc === "PT010" ? r.pct !== pt010 : !rates.includes(r.pct)) err(`Schedule 1, row ${r.row}: ${r.atc} is ${r.atc === "PT010" ? pt010 : rates.join("% or ")}% in eBIRForms for this quarter, but ${r.pct}% here.`, "pt-s1");
    if (r.base < 0) err(`Schedule 1, row ${r.row}: the taxable amount can't be negative.`, "pt-s1");
  });
  errors.push(...mustBePositive(calc, [["i15", "15"], ["i16", "16"], ["i17", "17"], ["i20", "20"], ["i21", "21"], ["i22", "22"]], "pt-part2"));
  const d17 = describe(errors, v.i17, (form.m || {}).i17Specify, 17, "pt-part2");
  if (eight && rows.some((r) => r.base || r.due)) err("This client is on the 8% rate, but Schedule 1 has a taxable amount. Percentage tax isn't due with the 8% rate. Set the amount to zero, or correct item 13.", "pt-s1");
  else if (eight) warnings.push("This client is on the 8% rate, which already covers percentage tax. This is a zero return. Check that it's needed before you file it.");
  const over = v.i24 < 0, choice = !over ? null : /refunded/i.test(calc.t("overpayChoice")) ? "overPayment1" : /certificate/i.test(calc.t("overpayChoice")) ? "overPayment2" : null;
  if (over && !choice) err("Item 24 is an overpayment. Choose what to do with it.", "pt-part2");
  const { start, end } = quarterRange(year, q);
  const other = round2((data.sales || []).filter((r) => inRange(r.date, start, end)).reduce((s, r) => s + num(r.exempt) + num(r.zeroRated), 0));
  if (other && !eight) warnings.push(`This quarter's sales include ${peso(other)} recorded as exempt or zero-rated. ${calc.overridden("pt1amt") ? "Check whether the PT010 amount should include them." : "They are in the PT010 amount. Check that they're subject to percentage tax."}`);
  if (calc.overridden("pt1amt") && cents(v.pt1amt) !== cents(calc.auto.pt1amt)) warnings.push(`The PT010 amount was typed. The Sales Journal has ${peso(calc.auto.pt1amt)}.`);
  if (calc.t("amended") !== "Yes" && calc.m("i16")) warnings.push("Item 16 has a typed amount that isn't used, because the return isn't amended.");
  const send = eight ? [] : rows;
  return finish("2551Qv2018", {
    ...head, period: { year, month: 12, quarter: q },
    atcRows: send.map((r) => ({ atc: r.atc, rate: r.pct, base: cents(r.base), due: cents(r.due) })),
    values: { forThe_1: true, txtSheets: String(sheets), ...(relief ? { taxTreaty_1: true, txtTaxReliefSpecify: String(kind) } : {}), ...(i.indiv ? { [eight ? "taxRate2" : "taxRate1"]: true } : {}), txt17Specify: d17, ...(choice ? { [choice]: true } : {}) },
    amounts: { ...Object.fromEntries(Object.entries(PT_ITEMS).map(([no, k]) => [`txt${no}`, cents(v[k])])), txtTotalSched1: cents(v.i7) },
  }, errors, warnings, i, [["14", "Total tax due", v.i14], ["18", "Total tax credits/payments", v.i18], ["19", "Tax still payable/(overpayment)", v.i19], ["23", "Total penalties", v.i23], ["24", "Total amount payable/(overpayment)", v.i24]], "pt-s1");
}

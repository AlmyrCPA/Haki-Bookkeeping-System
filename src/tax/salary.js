// Monthly salary records. One employee-month is one line of that month's 1601-C
// (data.form1601c["YYYY-MM"].lines), so the return, the 1604-C and Employees Record read the same data.
//
// line.pay holds what was entered (see PAY_FIELDS). The line's 1601-C columns (totalComp, mweBasic, ...) are
// worked out from it. Lines saved before line.pay existed have only the 1601-C columns: they are left as they
// are until someone changes that employee-month.
import { num, round2, uid } from "../BookkeepingApp";
import { compute1601c } from "./Form1601C";

// [key, label, group] — group: comp (part of total compensation) | ee | er
export const PAY_FIELDS = [
  ["basic", "Basic salary", "comp"], ["overtime", "Overtime", "comp"], ["holiday", "Holiday", "comp"], ["nightDiff", "Night differential / hazard", "comp"],
  ["deMinimis", "De minimis allowance", "comp"], ["benefits", "13th month pay and other benefits", "comp"], ["otherNonTax", "Other non-taxable compensation", "comp"],
  ["sssEe", "SSS/ECC (employee share)", "ee"], ["phicEe", "PhilHealth (employee share)", "ee"], ["hdmfEe", "Pag-IBIG (employee share)", "ee"], ["eeOther", "Employee contributions not split, union dues", "ee"],
  ["sssEr", "SSS/ECC (employer share)", "er"], ["phicEr", "PhilHealth (employer share)", "er"], ["hdmfEr", "Pag-IBIG (employer share)", "er"],
  ["tax", "Tax withheld", "tax"], ["days", "No. of days worked", "info"],
];
const NUM_KEYS = PAY_FIELDS.map(([k]) => k);
const TEXT_KEYS = ["otherDesc", "mwe", "below250k"];
export const PAY_LABEL = { ...Object.fromEntries(PAY_FIELDS.map(([k, l]) => [k, l])), otherDesc: "Description of other non-taxable", mwe: "MWE", below250k: "Below 250K for the year" };
export const PAY_KEYS = [...NUM_KEYS, ...TEXT_KEYS];

const groupSum = (p, g) => round2(PAY_FIELDS.reduce((s, [k, , x]) => (x === g ? s + num(p[k]) : s), 0));
export const payTotals = (p) => ({ comp: groupSum(p, "comp"), ee: groupSum(p, "ee"), er: groupSum(p, "er"), tax: round2(num(p.tax)) });

export function cleanPay(p) {
  const out = {};
  NUM_KEYS.forEach((k) => { const v = round2(num(p[k])); if (v) out[k] = v; });
  TEXT_KEYS.forEach((k) => { const v = String(p[k] ?? "").trim(); if (v) out[k] = v; });
  return out;
}
const sameKey = (a, b, k) => (TEXT_KEYS.includes(k) ? String(a[k] ?? "").trim() === String(b[k] ?? "").trim() : Math.abs(num(a[k]) - num(b[k])) < 0.005);
export const payDiff = (a, b) => PAY_KEYS.filter((k) => !sameKey(a, b, k));

/* ------------------------------ limits by year ------------------------------ */

export const DEFAULT_COMP_LIMITS = [{ from: 2018, benefits: 90000, exempt: 250000 }];
export function compLimits(data, year) {
  const saved = (data && data.compLimits) || [];
  const all = [...DEFAULT_COMP_LIMITS.filter((d) => !saved.some((s) => Number(s.from) === d.from)), ...saved].sort((a, b) => b.from - a.from);
  return all.find((l) => Number(year) >= Number(l.from)) || DEFAULT_COMP_LIMITS[0];
}

/* ------------------------------ one line ------------------------------ */

export const lineIsMwe = (l, rec) => (l && l.pay ? l.pay.mwe === "Y" : String(rec && rec.isMWE).toUpperCase() === "Y");

// 1601-C columns from what was entered. `usedBefore` = benefits already exempted earlier in the year.
export function deriveColumns(p, usedBefore, ceiling) {
  const mwe = p.mwe === "Y";
  const t = payTotals(p);
  const exemptBenefits = round2(Math.max(0, Math.min(num(p.benefits), ceiling - usedBefore)));
  const otherPay = round2(num(p.overtime) + num(p.holiday) + num(p.nightDiff));
  const cols = {
    totalComp: t.comp,
    // The employee's contributions are inside the minimum wage and reported in item 19, so item 15 takes the rest.
    mweBasic: mwe ? round2(Math.max(0, num(p.basic) - t.ee)) : 0,
    mweOtherPay: mwe ? otherPay : 0,
    thirteenthOther: exemptBenefits, deMinimis: round2(num(p.deMinimis)), mandatoryContrib: t.ee, otherNonTax: round2(num(p.otherNonTax)),
    notSubjectToWht: 0, taxWithheld: t.tax,
  };
  const taxable = round2(cols.totalComp - cols.mweBasic - cols.mweOtherPay - cols.thirteenthOther - cols.deMinimis - cols.mandatoryContrib - cols.otherNonTax);
  if (!mwe && p.below250k === "Y") cols.notSubjectToWht = Math.max(0, taxable);
  return cols;
}
const COL_KEYS = ["totalComp", "mweBasic", "mweOtherPay", "thirteenthOther", "deMinimis", "mandatoryContrib", "otherNonTax", "notSubjectToWht", "taxWithheld"];

// What a saved line holds, in entry terms. An older line has no split of its contributions, so they stay in eeOther.
export function payOf(line, rec) {
  if (!line) return null;
  if (line.pay) return line.pay;
  const mwe = lineIsMwe(line, rec);
  const taxable = round2(num(line.totalComp) - num(line.mweBasic) - num(line.mweOtherPay) - num(line.thirteenthOther) - num(line.deMinimis) - num(line.mandatoryContrib) - num(line.otherNonTax));
  const ns = num(line.notSubjectToWht);
  return cleanPay({
    basic: num(line.totalComp) - num(line.mweOtherPay) - num(line.thirteenthOther) - num(line.deMinimis) - num(line.otherNonTax),
    overtime: num(line.mweOtherPay), deMinimis: line.deMinimis, benefits: line.thirteenthOther, otherNonTax: line.otherNonTax,
    otherDesc: line.otherNonTaxSpecify, eeOther: line.mandatoryContrib, tax: line.taxWithheld, mwe: mwe ? "Y" : "N",
    below250k: mwe || taxable <= 0 ? "" : Math.abs(ns - taxable) < 0.005 ? "Y" : ns === 0 ? "N" : "",
  });
}

/* ------------------------------ saving ------------------------------ */

const keyOf = (year, m) => `${year}-${String(m + 1).padStart(2, "0")}`;

// Re-derives the lines entered through line.pay for a year: the 13th month ceiling is used up in month order,
// so a change in one month can move a later month's split. Unchanged lines keep their identity.
function rederiveYear(forms, year, ceiling) {
  const used = new Map();
  let out = forms;
  for (let m = 0; m < 12; m++) {
    const f = forms[keyOf(year, m)];
    if (!f || !(f.lines || []).length) continue;
    let touched = false;
    const lines = f.lines.map((l) => {
      const before = used.get(l.employeeId) || 0;
      if (!l.pay) { used.set(l.employeeId, before + num(l.thirteenthOther)); return l; }
      const cols = deriveColumns(l.pay, before, ceiling);
      used.set(l.employeeId, before + cols.thirteenthOther);
      if (COL_KEYS.every((k) => Math.abs(num(l[k]) - cols[k]) < 0.005) && (l.otherNonTaxSpecify || "") === (l.pay.otherDesc || "")) return l;
      touched = true;
      const next = { id: l.id, employeeId: l.employeeId, pay: l.pay };
      COL_KEYS.forEach((k) => { if (cols[k]) next[k] = cols[k]; });
      if (l.pay.otherDesc) next.otherNonTaxSpecify = l.pay.otherDesc;
      return next;
    });
    if (touched) out = { ...out, [keyOf(year, m)]: { ...f, lines } };
  }
  return out;
}

export const snapshotOf = (form) => ({ at: new Date().toISOString(), v: compute1601c(form).v });

// Finishes any change to the monthly lines: re-derives the years touched and keeps the filed figures of a
// month whose lines change after filing.
function finish(data, forms, years) {
  const old = data.form1601c || {};
  let out = forms;
  [...new Set(years)].forEach((y) => { out = rederiveYear(out, y, num(compLimits(data, y).benefits)); });
  Object.keys(out).forEach((k) => {
    const was = old[k];
    if (was && was.filed && !was.filedSnapshot && was.lines !== out[k].lines) out = { ...out, [k]: { ...out[k], filedSnapshot: snapshotOf(was) } };
  });
  return { ...data, form1601c: out };
}

// Changes the lines of one month.
export function changeLines(data, monthKey, fn) {
  const forms = data.form1601c || {};
  const cur = forms[monthKey] || { m: {}, overrides: {}, lines: [] };
  return finish(data, { ...forms, [monthKey]: { ...cur, lines: fn(cur.lines || []) } }, [Number(monthKey.slice(0, 4))]);
}

// Saves employee-months: [{ monthKey, employeeId, pay }]. Each one replaces that employee's amounts for that month.
export function savePays(data, items) {
  let forms = data.form1601c || {};
  items.forEach(({ monthKey, employeeId, pay }) => {
    const cur = forms[monthKey] || { m: {}, overrides: {}, lines: [] };
    const lines = cur.lines || [];
    const old = lines.find((l) => l.employeeId === employeeId);
    const line = { id: old ? old.id : uid(), employeeId, pay: cleanPay(pay) };
    forms = { ...forms, [monthKey]: { ...cur, lines: old ? lines.map((l) => (l === old ? line : l)) : [...lines, line] } };
  });
  return finish(data, forms, items.map((i) => Number(i.monthKey.slice(0, 4))));
}

export function saveCompLimits(data, entry) {
  const compLimitsNext = [...(data.compLimits || []).filter((l) => Number(l.from) !== Number(entry.from)), entry].sort((a, b) => a.from - b.from);
  const next = { ...data, compLimits: compLimitsNext };
  return finish(next, next.form1601c || {}, Object.keys(next.form1601c || {}).map((k) => Number(k.slice(0, 4))).filter((y) => y >= Number(entry.from)));
}

/* ------------------------------ checks and annual totals ------------------------------ */

// Year-to-date limits an employee has gone past, up to and including month index `upTo`.
export function yearIssues(data, year, upTo = 11) {
  const lim = compLimits(data, year);
  const ytd = new Map();
  for (let m = 0; m <= upTo; m++) {
    (((data.form1601c || {})[keyOf(year, m)] || {}).lines || []).forEach((l) => {
      const s = ytd.get(l.employeeId) || { exempted: 0, below: 0 };
      s.exempted += num(l.thirteenthOther); s.below += num(l.notSubjectToWht);
      ytd.set(l.employeeId, s);
    });
  }
  const out = new Map();
  ytd.forEach((s, id) => {
    const w = [];
    if (s.exempted > num(lim.benefits) + 0.004) w.push("Item 17 is over the 13th month ceiling for the year. Re-enter the month's salary so Haki splits it.");
    if (s.below > num(lim.exempt) + 0.004) w.push("Taxable pay marked Below 250K is over the annual exempt amount.");
    if (w.length) out.set(id, w);
  });
  return out;
}

// Alphalist / 2316 figures of one employee as the sum of the year's months, or null when no month is saved.
export function annualFromMonths(data, year, employeeId) {
  const s = { nonTax13: 0, deMin: 0, contrib: 0, other: 0, below: 0, comp: 0, tax: 0, mweBasic: 0, holiday: 0, ot: 0, nd: 0, excess: 0, extraTaxable: 0, months: 0 };
  for (let m = 0; m < 12; m++) {
    const l = (((data.form1601c || {})[keyOf(year, m)] || {}).lines || []).find((x) => x.employeeId === employeeId);
    if (!l) continue;
    s.months++;
    s.comp += num(l.totalComp); s.nonTax13 += num(l.thirteenthOther); s.deMin += num(l.deMinimis); s.contrib += num(l.mandatoryContrib);
    s.other += num(l.otherNonTax); s.below += num(l.notSubjectToWht); s.tax += num(l.taxWithheld); s.mweBasic += num(l.mweBasic);
    const p = l.pay;
    if (num(l.mweOtherPay)) { if (p) { s.holiday += num(p.holiday); s.ot += num(p.overtime); s.nd += num(p.nightDiff); } else s.ot += num(l.mweOtherPay); }
    if (p && p.below250k !== "Y") {
      s.excess += Math.max(0, num(p.benefits) - num(l.thirteenthOther));
      if (p.mwe !== "Y") s.extraTaxable += num(p.overtime) + num(p.holiday) + num(p.nightDiff);
    }
  }
  if (!s.months) return null;
  const nonTax = round2(s.nonTax13 + s.deMin + s.contrib + s.other + s.below + s.mweBasic + s.holiday + s.ot + s.nd);
  const taxable = round2(s.comp - nonTax);
  const excess = round2(Math.max(0, Math.min(s.excess, taxable)));
  const extra = round2(Math.max(0, Math.min(s.extraTaxable, taxable - excess)));
  return {
    months: s.months, gross: round2(s.comp), nonTax, taxable, tax: round2(s.tax),
    fields: {
      p13thMonthNonTax: round2(s.nonTax13), pDeMinimis: round2(s.deMin), pContributions: round2(s.contrib), pSalariesNonTax: round2(s.other + s.below),
      pBasicSalary: round2(taxable - excess - extra), p13thMonthExcess: excess, pSalariesTax: extra,
      mweBasicPay: round2(s.mweBasic), mweHolidayPay: round2(s.holiday), mweOvertimePay: round2(s.ot), mweNightDiff: round2(s.nd), mweHazardPay: 0,
      taxWithheldPresent: round2(s.tax),
    },
  };
}

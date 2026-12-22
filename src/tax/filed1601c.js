// Filed 1601-C months: what changed since filing, and turning a filed return into an amended one.
import { num, round2, uid } from "../BookkeepingApp";
import { PAYMENT_ROWS, paymentTotal } from "./shared";
import { compute1601c, schedAdjustment } from "./Form1601C";
import { snapshotOf } from "./salary";

// A filed month keeps the figures saved at filing. Months filed before those were saved use current records.
export const isAsFiled = (f) => !!(f && f.filed && f.filedSnapshot);
export const figuresOf = (f) => (isAsFiled(f) ? { ...compute1601c(f).v, ...f.filedSnapshot.v } : compute1601c(f).v);

const ITEMS = Array.from({ length: 23 }, (_, i) => String(14 + i));
export function changesAfterFiling(form) {
  if (!isAsFiled(form)) return [];
  const was = form.filedSnapshot.v, now = compute1601c(form).v;
  return ITEMS.map((no) => ({ no, k: "i" + no, filed: num(was["i" + no]), now: num(now["i" + no]) }))
    .map((r) => ({ ...r, diff: round2(r.now - r.filed) })).filter((r) => r.diff);
}

// Schedule 1 rows on other months that adjust this one: [{ key, amount }].
export function adjustmentsFor(data, key) {
  const mm = `${key.slice(5)}/${key.slice(0, 4)}`;
  return Object.entries(data.form1601c || {}).sort(([a], [b]) => a.localeCompare(b)).filter(([k]) => k > key)
    .flatMap(([k, f]) => (f.sched || []).filter((s) => s.month === mm).map((s) => ({ key: k, amount: schedAdjustment(s) })));
}

/* Saves merge into the stored record, so cleared values are written as blanks. */
const OWN = ["amended", "amendNo", "i28", "i32", "i33", "i34"]; // belong to one filing, not to the month
const pickM = (m) => Object.fromEntries(OWN.map((k) => [k, (m || {})[k] ?? ""]));
const blankPayment = () => Object.fromEntries(PAYMENT_ROWS.map(([k]) => [k, { bank: "", number: "", date: "", amount: "", specify: "" }]));

// Reopens a filed month as an amended return. The earlier filing is kept in priorFilings, and item 28
// starts from the tax due on it plus anything it already deducted for filings before it.
export function startAmended(form) {
  const snap = form.filedSnapshot || snapshotOf(form), v = snap.v, m = form.m || {}, again = m.amended === "Yes";
  const prior = { id: uid(), at: snap.at, v, dateFiled: form.dateFiled || "", filedRef: form.filedRef || "", payment: form.payment || {}, m: pickM(m) };
  return {
    ...form, filed: false, filedSnapshot: null, dateFiled: "", filedRef: "", payment: blankPayment(),
    m: { ...m, amended: "Yes", amendNo: again ? (Number(m.amendNo) || 1) + 1 : 1, i28: Math.max(0, round2(num(v.i28) + num(v.i31))), i32: "", i33: "", i34: "" },
    priorFilings: [...(form.priorFilings || []), prior],
  };
}

// Drops the amendment and puts the last filing back. Employee records are not touched.
export function cancelAmended(form) {
  const all = form.priorFilings || [], p = all[all.length - 1];
  if (!p || form.filed) return form;
  const payment = blankPayment();
  Object.entries(p.payment || {}).forEach(([k, r]) => { payment[k] = { ...(payment[k] || {}), ...r }; });
  return { ...form, filed: true, filedSnapshot: { at: p.at, v: p.v }, dateFiled: p.dateFiled, filedRef: p.filedRef, payment, m: { ...(form.m || {}), ...p.m }, priorFilings: all.slice(0, -1) };
}

// What earlier filings of an amended month already paid, penalties included.
export const paidOnEarlierFilings = (form) => round2((form.priorFilings || []).reduce((s, p) => s + (paymentTotal(p) || Math.max(0, num(p.v.i36))), 0));
export const penaltiesOnEarlierFilings = (form) => round2((form.priorFilings || []).reduce((s, p) => s + num(p.v.i35), 0));

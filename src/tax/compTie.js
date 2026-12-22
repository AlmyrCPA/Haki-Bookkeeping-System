// GL tie-out for the 1601-C: what the returns say against what the mapped accounts say, month by month.
// Variance = GL - Return. The GL never changes a return figure.
import { num, round2, MONTHS, parseAppDate, monthEnd } from "../BookkeepingApp";
import { compute1601c, schedAdjustment } from "./Form1601C";
import { figuresOf, isAsFiled } from "./filed1601c";
import { employeeDisplayName } from "./EmployeesRecord";

const monthKey = (year, m) => `${year}-${String(m + 1).padStart(2, "0")}`;
const idxOf = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
export const keyOfIdx = (i) => monthKey(Math.floor(i / 12), i % 12);
export const monthName = (key) => `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

// `side`: which way the mapped accounts grow. `needs`: the mapping the check can't work without.
export const CHECKS = [
  { id: "A", label: "Tax withheld", ret: "Item 27", gl: "Net credits, excluding remittances", needs: "wht", side: "credit" },
  { id: "B", label: "Gross compensation", ret: "Item 14", gl: "Net debits", needs: "gross", side: "debit" },
  { id: "C", label: "Employee contributions", ret: "Item 19", gl: "Credits, excluding remittances", needs: "ee", side: "credit" },
  { id: "ER", label: "Employer contributions", ret: "Employer share in the salary records", gl: "Credits, excluding remittances", needs: "er", side: "credit" },
  { id: "D", label: "Remittance", ret: "Item 31", gl: "Payments linked to the month", needs: "wht", side: "debit" },
];

/* ------------------------------ accounts ------------------------------ */

// Only accounts that still exist in the chart count as mapped.
export function compAccounts(data) {
  const t = data.taxAccounts || {}, have = new Set((data.coa || []).map((a) => a.code));
  const list = (k) => (t[k] || []).filter((c) => have.has(c));
  return { wht: have.has(t.compWht) ? [t.compWht] : [], gross: list("compGross"), ee: list("compEe"), er: list("compEr") };
}
export const saveCompAccounts = (d, a) => ({ ...d, taxAccounts: { ...(d.taxAccounts || {}), compWht: a.wht[0] || "", compGross: a.gross, compEe: a.ee, compEr: a.er } });

export function accountErrors(a, ewtAccounts) {
  const e = [];
  if (a.ee.some((c) => a.er.includes(c))) e.push("Employee and employer shares need separate accounts.");
  if (a.wht.some((c) => a.ee.includes(c) || a.er.includes(c))) e.push("The withholding account can't also be a contributions account.");
  if (a.wht.some((c) => ewtAccounts.includes(c))) e.push("That withholding account is already used for expanded withholding tax.");
  return e;
}

/* ------------------------------ reading the books ------------------------------ */

export const entryKey = (p) => `${p.journalKey}:${p.rowId}:${p.lineId || ""}:${p.code}`;
export const STATUS_TEXT = { tied: "Tied", variance: "Variance", none: "No activity", unknown: "Not recorded", setup: "Set up accounts" };
export const NOT_PAYMENT = "adj";

// Everything the checks need from the ledger, read once.
export function tieBase(data, postings) {
  const acc = compAccounts(data), links = data.compPayLinks || {};
  const cash = new Set(["1000", "1010", ...(data.coa || []).filter((a) => a.type === "Asset" && (a.accountType === "Bank" || /\b(cash|bank)\b/i.test(a.name || ""))).map((a) => a.code)]);
  const paidByCash = new Set(postings.filter((p) => cash.has(p.code) && p.credit - p.debit > 0).map((p) => p.journalKey + p.rowId));
  const groups = { wht: new Set(acc.wht), gross: new Set(acc.gross), ee: new Set(acc.ee), er: new Set(acc.er) };
  const months = new Map(), debits = [], whtAll = [];
  postings.forEach((p) => {
    const g = Object.keys(groups).filter((k) => groups[k].has(p.code));
    if (!g.length || p.closing) return;
    const d = parseAppDate(p.date);
    if (!d) return;
    const idx = d.getFullYear() * 12 + d.getMonth();
    g.forEach((k) => {
      let payment = false;
      if (k !== "gross" && p.debit - p.credit > 0) {
        payment = paidByCash.has(p.journalKey + p.rowId);
        if (k === "wht") {
          const key = entryKey(p), link = links[key] || "";
          if (link) payment = link !== NOT_PAYMENT;
          debits.push({ p, key, idx, payment, month: payment && link ? link : null, amount: round2(p.debit - p.credit) });
        }
      }
      if (k === "wht") whtAll.push({ idx, amt: p.credit - p.debit });
      if (payment) return;
      const mk = k + idx;
      if (!months.has(mk)) months.set(mk, []);
      months.get(mk).push(p);
    });
  });
  debits.sort((a, b) => a.idx - b.idx || parseAppDate(a.p.date) - parseAppDate(b.p.date));
  return { data, acc, months, debits, whtAll };
}

const amountOf = (p, side) => (side === "debit" ? p.debit - p.credit : p.credit - p.debit);
const entriesOf = (base, check, idx) => (check.id === "D"
  ? base.debits.filter((d) => d.month && idxOf(d.month) === idx).map((d) => d.p)
  : base.months.get(check.needs + idx) || []);

/* ------------------------------ reading the returns ------------------------------ */

const erShare = (l) => (l.pay ? num(l.pay.sssEr) + num(l.pay.phicEr) + num(l.pay.hdmfEr) : 0);
const LINE_AMOUNT = { A: (l) => num(l.taxWithheld), B: (l) => num(l.totalComp), C: (l) => num(l.mandatoryContrib), ER: erShare };

// A filed month is compared as filed, even if its records changed later.
function returnOf(data, key) {
  const f = (data.form1601c || {})[key];
  if (!f) return null;
  return { f, now: compute1601c(f).v, v: figuresOf(f), asFiled: isAsFiled(f) };
}
// Payments include the original return's, so an amended return's item 28 is added back.
const dueOf = (r) => round2(num(r.v.i31) + num(r.v.i28));
const RET = {
  A: (r) => num(r.v.i27), B: (r) => num(r.v.i14), C: (r) => num(r.v.i19),
  ER: (r) => round2((r.f.lines || []).reduce((s, l) => s + erShare(l), 0)), D: (r) => Math.max(0, dueOf(r)),
};

/* ------------------------------ checks ------------------------------ */

export function checkMonth(base, check, idx) {
  const r = returnOf(base.data, keyOfIdx(idx));
  const mapped = base.acc[check.needs].length > 0;
  const ret = r ? round2(RET[check.id](r)) : 0;
  const entries = mapped ? entriesOf(base, check, idx) : [];
  const gl = round2(entries.reduce((s, p) => s + amountOf(p, check.side), 0));
  const variance = round2(gl - ret) || 0;
  // Salaries saved without the employer share can't be called tied.
  const noSplit = check.id === "ER" && !!r && (r.f.lines || []).some((l) => !l.pay && num(l.mandatoryContrib));
  const status = !mapped ? "setup" : !entries.length && !ret && !(r && (r.f.lines || []).length) ? "none" : variance !== 0 ? "variance" : noSplit ? "unknown" : "tied";
  return { check, idx, key: keyOfIdx(idx), ret, gl, variance, status, entries, r, noSplit };
}

export function checkYear(base, check, year) {
  const rows = MONTHS.map((_, m) => checkMonth(base, check, year * 12 + m));
  const sum = (k) => round2(rows.reduce((s, r) => s + r[k], 0)) || 0;
  const off = rows.filter((r) => r.status === "variance").length;
  // Months that offset each other don't make a tied year.
  const status = rows[0].status === "setup" ? "setup" : off ? "variance" : rows.some((r) => r.status === "unknown") ? "unknown" : rows.some((r) => r.status === "tied") ? "tied" : "none";
  return { rows, ret: sum("ret"), gl: sum("gl"), variance: sum("variance"), off, status };
}

// The withholding account's balance at month end against the tax due on the returns so far, less linked payments.
export function balanceAt(base, idx) {
  const gl = round2(base.whtAll.reduce((s, x) => (x.idx <= idx ? s + x.amt : s), 0)) || 0;
  let due = 0;
  Object.keys(base.data.form1601c || {}).forEach((k) => { if (idxOf(k) <= idx) due += dueOf(returnOf(base.data, k)); });
  const paid = base.debits.reduce((s, d) => (d.month && d.idx <= idx ? s + d.amount : s), 0);
  const unremitted = round2(due - paid) || 0;
  return { gl, unremitted, difference: round2(gl - unremitted) || 0 };
}

/* ------------------------------ what a variance is made of ------------------------------ */

const words = (s) => ` ${String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]+/g, " ").trim()} `;
// The one employee whose last and first name both appear in the entry, or null.
function employeeMatcher(records) {
  const list = records.map((e) => ({ id: e.id, last: words(e.lastName), first: ` ${words(e.firstName).trim().split(" ")[0]} ` })).filter((e) => e.last.trim() && e.first.trim());
  return (p) => { const t = words(`${p.party} ${p.desc}`); const hits = list.filter((e) => t.includes(e.last) && t.includes(e.first)); return hits.length === 1 ? hits[0].id : null; };
}

export const GROUPS = [
  ["records", "In employee records, not in the GL"], ["gl", "In the GL, not in employee records"], ["month", "Posted in a different month"],
  ["amount", "Amount differs"], ["unexplained", "Unexplained"],
];

export function explain(base, c) {
  const { data } = base, { check } = c;
  const recs = data.employeeRecords || [], nameOf = new Map(recs.map((e) => [e.id, employeeDisplayName(e)]));
  const match = employeeMatcher(recs);
  const read = (x) => {
    const ret = new Map(), gl = new Map(), loose = [];
    ((x.r && x.r.f.lines) || []).forEach((l) => { const a = LINE_AMOUNT[check.id](l); if (a) ret.set(l.employeeId, round2((ret.get(l.employeeId) || 0) + a)); });
    x.entries.forEach((p) => { const id = match(p); if (id) gl.set(id, round2((gl.get(id) || 0) + amountOf(p, check.side))); else loose.push(p); });
    return { ret, gl, loose };
  };
  const here = read(c);
  const byEmployee = here.gl.size > 0;
  const retRows = [...here.ret].map(([id, amount]) => ({ id, label: nameOf.get(id) || "Employee record deleted", amount }));
  // Parts of the return figure that don't belong to one employee.
  const extra = [];
  if (check.id === "A" && c.r) {
    if (!c.r.asFiled) {
      (c.r.f.sched || []).forEach((s) => { const a = schedAdjustment(s); if (a) extra.push({ label: `Schedule 1 adjustment, ${s.month || "no month"}`, amount: a }); });
      const typed = num((c.r.f.m || {}).i26);
      if (typed) extra.push({ label: "Item 26 typed without a schedule", amount: typed });
    } else if (num(c.r.v.i26)) extra.push({ label: "Item 26 as filed", amount: num(c.r.v.i26) });
  }
  const gap = round2(c.ret - retRows.reduce((s, r) => s + r.amount, 0) - extra.reduce((s, r) => s + r.amount, 0));
  if (gap) extra.push({ label: "Employee records changed after filing", amount: gap, changed: true });

  const out = [];
  const add = (kind, label, ret, gl, more) => out.push({ kind, label, ret: round2(ret), gl: round2(gl), diff: round2(gl - ret), ...more });
  const entryLabel = (p) => [p.ref, p.party, p.desc].filter(Boolean).join(" · ") || p.source;
  const near = [c.idx - 1, c.idx + 1].map((i) => checkMonth(base, check, i));
  if (c.variance) {
    if (byEmployee) {
      const nearBy = near.map((x) => ({ x, ...read(x) }));
      new Set([...here.ret.keys(), ...here.gl.keys()]).forEach((id) => {
        const r = here.ret.get(id) || 0, g = here.gl.get(id) || 0, diff = round2(g - r);
        if (!diff) return;
        const other = nearBy.find((o) => round2((o.gl.get(id) || 0) - (o.ret.get(id) || 0)) === -diff);
        add(other ? "month" : !g ? "records" : !r ? "gl" : "amount", nameOf.get(id) || "Employee record deleted", r, g, { employeeId: id, note: other ? `Same amount, opposite sign in ${monthName(other.x.key)}` : "" });
      });
      here.loose.forEach((p) => add("gl", entryLabel(p), 0, amountOf(p, check.side), { entry: p }));
      extra.forEach((x) => add(x.changed ? "unexplained" : "records", x.label, x.amount, 0));
    } else {
      const other = near.find((x) => x.variance === -c.variance);
      if (other) add("month", "Month total", c.ret, c.gl, { note: `Same amount, opposite sign in ${monthName(other.key)}. Check the posting dates` });
      else if (!c.entries.length) { retRows.forEach((r) => add("records", r.label, r.amount, 0, { employeeId: r.id })); extra.forEach((x) => add(x.changed ? "unexplained" : "records", x.label, x.amount, 0)); }
      else if (!c.ret && !retRows.length && !extra.length) c.entries.forEach((p) => add("gl", entryLabel(p), 0, amountOf(p, check.side), { entry: p }));
    }
    const rest = round2(c.variance - out.reduce((s, x) => s + x.diff, 0));
    if (rest) add("unexplained", out.length ? "Not explained by the items above" : "Month total", out.length ? 0 : c.ret, out.length ? rest : c.gl);
  }
  return { byEmployee, returnRows: [...retRows, ...extra].sort((a, b) => a.label.localeCompare(b.label)), groups: GROUPS.map(([kind, label]) => { const items = out.filter((x) => x.kind === kind); return { kind, label, items, total: round2(items.reduce((s, x) => s + x.diff, 0)) }; }).filter((g) => g.items.length) };
}

/* ------------------------------ fixes ------------------------------ */

const MDY = (d) => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
// A draft for the General Journal form: the mapped account's side that closes the variance, the other side blank.
export function draftEntry(base, c) {
  const amt = Math.abs(c.variance), codes = base.acc[c.check.needs];
  const raise = c.variance < 0, debit = c.check.side === "debit" ? raise : !raise;
  return {
    date: MDY(monthEnd(Math.floor(c.idx / 12), c.idx % 12)), particulars: `1601-C tie-out, ${monthName(c.key)}: ${c.check.label.toLowerCase()}`,
    lines: [{ account: codes.length === 1 ? codes[0] : "", debit: debit ? amt : 0, credit: debit ? 0 : amt }, { account: "", debit: debit ? 0 : amt, credit: debit ? amt : 0 }],
  };
}

// Months whose return is still open, after the month being corrected.
export function openMonthsAfter(data, idx, count = 24) {
  return Array.from({ length: count }, (_, i) => keyOfIdx(idx + 1 + i)).filter((k) => !((data.form1601c || {})[k] || {}).filed);
}
export function addPriorAdjustment(d, targetKey, row) {
  const all = d.form1601c || {}, cur = all[targetKey] || { m: {}, overrides: {}, lines: [] };
  return { ...d, form1601c: { ...all, [targetKey]: { ...cur, sched: [...(cur.sched || []), row] } } };
}
// Saves merge into the stored record, so a link is blanked rather than deleted.
export const setPayLinks = (d, patch) => ({ ...d, compPayLinks: { ...(d.compPayLinks || {}), ...patch } });

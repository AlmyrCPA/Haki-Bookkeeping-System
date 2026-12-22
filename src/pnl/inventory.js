// Beginning and ending inventory amounts. Typed amounts live in data.inventoryLog, keyed by the date they
// describe, so every period has its own pair: { year, month, beginning, ending } for a balance on the first /
// last day of a month (the tax returns read these too), { date, beginning | ending } for any other day.
import { num, round2, uid, parseAppDate, buildPostings, suggestNextJvNo } from "../BookkeepingApp";
import { mdy, addDays } from "./periods";
import { statementSection, timedPostings } from "./statement";

const FIELD = { beg: "beginning", end: "ending" };
const onMonthEdge = (which, date) => (which === "beg" ? date.getDate() === 1 : addDays(date, 1).getDate() === 1);
const matcher = (which, date) => (onMonthEdge(which, date)
  ? (x) => x.year === date.getFullYear() && x.month === date.getMonth()
  : (x) => x.date === mdy(date) && FIELD[which] in x);

export function typedInventory(data, which, date) {
  const rec = (data.inventoryLog || []).find(matcher(which, date));
  return num(rec && rec[FIELD[which]]);
}

export function setTypedInventory(d, which, date, value) {
  const log = d.inventoryLog || [];
  const rec = log.find(matcher(which, date));
  const amount = num(value);
  if (num(rec && rec[FIELD[which]]) === amount) return d;
  if (rec) return { ...d, inventoryLog: log.map((x) => (x === rec ? { ...x, [FIELD[which]]: amount } : x)) };
  const base = onMonthEdge(which, date) ? { year: date.getFullYear(), month: date.getMonth(), beginning: 0, ending: 0 } : { date: mdy(date) };
  return { ...d, inventoryLog: [...log, { id: uid(), ...base, [FIELD[which]]: amount }] };
}

/* ============================== POSTED INVENTORY ============================== */

// An ending inventory entry is an ordinary General Journal voucher marked inventoryPosting: true. Which
// accounts it uses is read from its lines, so an edit in the journal is followed everywhere.
const CORE_COGS = ["5001", "5002", "5003"];
export const isInventoryCostAccount = (a) => !!a && a.type === "Cost of Sales" && !CORE_COGS.includes(a.code) && statementSection(a) === "cogs";

export function inventoryEntries(data) {
  return (data.generalJournal || []).filter((jv) => jv.inventoryPosting)
    .map((jv) => ({ jv, t: (parseAppDate(jv.date) || { getTime: () => NaN }).getTime() }))
    .filter((x) => !isNaN(x.t)).sort((a, b) => a.t - b.t);
}

// Account codes the posted inventory entries use: { asset: Set, cost: Set }.
export function inventoryCodes(data, entries = inventoryEntries(data)) {
  const coa = new Map((data.coa || []).map((a) => [a.code, a]));
  const asset = new Set(), cost = new Set();
  entries.forEach(({ jv }) => (jv.lines || []).forEach((l) => {
    const a = coa.get(l.account);
    if (a && a.type === "Asset") asset.add(a.code);
    if (isInventoryCostAccount(a)) cost.add(a.code);
  }));
  return { asset, cost };
}

export function balanceOf(postings, codes, until) {
  const t1 = until.getTime();
  return round2(timedPostings(postings).reduce((s, { p, t }) => (t <= t1 && codes.has(p.code) ? s + p.debit - p.credit : s), 0)) || 0;
}

/**
 * Beginning and ending inventory for a range. Before the first posted entry the typed amounts count; from
 * then on the ledger does, and a typed ending amount is only a preview until it is posted.
 *   beg, end   the amounts the statement uses
 *   other      cost of goods sold the inventory accounts carry beyond beg - end, from other entries, so the
 *              statement always equals the ledger
 *   posted     the inventory entry in this range (the last one), last: the latest one up to its end date
 */
export function resolveInventory(data, postings, start, end, typed) {
  const entries = inventoryEntries(data);
  const codes = inventoryCodes(data, entries);
  const typedBeg = num(typed.beg), typedEnd = num(typed.end);
  const s = start.getTime(), e = end.getTime();
  const cost = round2(timedPostings(postings).reduce((sum, { p, t }) => (t >= s && t <= e && !p.closing && codes.cost.has(p.code) ? sum + p.debit - p.credit : sum), 0));
  const past = entries.filter((x) => x.t <= e);
  if (!past.length) return { fromLedger: false, beg: typedBeg, end: typedEnd, other: cost || 0, unposted: !!typedEnd, posted: null, last: null, codes };
  const beg = balanceOf(postings, codes.asset, addDays(start, -1));
  const close = balanceOf(postings, codes.asset, end);
  const last = past[past.length - 1];
  const posted = last.t >= s ? last.jv : null;
  const unposted = !posted && !!typedEnd;
  return { fromLedger: true, beg, end: unposted ? typedEnd : close, other: round2(cost - (beg - close)) || 0, unposted, posted, last: last.jv, codes };
}

/* ============================== POSTING ============================== */

export const INVENTORY_ACCOUNTS = [
  { key: "asset", label: "Inventory (asset)", match: /^(merchandise )?inventor(y|ies)$/i, create: ["1300", "Merchandise Inventory", "Asset", "Current asset"] },
  { key: "beg", label: "Beginning Inventory (cost of goods sold)", match: /^(beginning inventory|inventory,? beginning)$/i, create: ["5000", "Beginning Inventory", "Cost of Sales", "Cost of Goods Sold"] },
  { key: "end", label: "Ending Inventory (cost of goods sold)", match: /^(ending inventory|inventory,? ending)$/i, create: ["5007", "Ending Inventory", "Cost of Sales", "Cost of Goods Sold"] },
];
export const inventoryAccountChoices = (data, key) => (data.coa || []).filter((a) => (key === "asset" ? a.type === "Asset" : isInventoryCostAccount(a)));

// The accounts used last time, or the client's only account by that name; otherwise blank for the user to choose.
export function suggestedInventoryAccounts(data) {
  const saved = data.inventoryAccounts || {};
  return Object.fromEntries(INVENTORY_ACCOUNTS.map(({ key, match }) => {
    const choices = inventoryAccountChoices(data, key);
    if (choices.some((a) => a.code === saved[key])) return [key, saved[key]];
    const named = choices.filter((a) => match.test(String(a.name || "").trim()));
    return [key, named.length === 1 ? named[0].code : ""];
  }));
}

export function newInventoryAccount(data, key) {
  const [base, name, type, category] = INVENTORY_ACCOUNTS.find((x) => x.key === key).create;
  const used = new Set((data.coa || []).map((a) => String(a.code)));
  let code = Number(base);
  while (used.has(String(code))) code++;
  return { id: String(code), code: String(code), name, type, category, accountType: category, notes: "" };
}

// Lines of the entry: the ending balance, and the balance still on the asset account moved into cost.
export function inventoryLines(postings, { date, amount, accounts }) {
  const amt = round2(num(amount));
  const balance = accounts.asset ? balanceOf(postings, new Set([accounts.asset]), date) : 0;
  const lines = [];
  if (amt > 0) lines.push({ account: accounts.asset, debit: amt, credit: 0 }, { account: accounts.end, debit: 0, credit: amt });
  if (balance > 0) lines.push({ account: accounts.beg, debit: balance, credit: 0 }, { account: accounts.asset, debit: 0, credit: balance });
  if (balance < 0) lines.push({ account: accounts.asset, debit: -balance, credit: 0 }, { account: accounts.beg, debit: 0, credit: -balance });
  return { balance, lines };
}

export const inventoryEntryOn = (data, mdyDate) => inventoryEntries(data).find((x) => x.jv.date === mdyDate) || null;

// Adds the entry and clears the typed amounts it replaces, in one update.
export function postInventory(d, { id, date, amount, accounts, particulars, period }) {
  if (inventoryEntryOn(d, date)) return d; // one active entry per posting date
  const { lines } = inventoryLines(buildPostings(d), { date: parseAppDate(date), amount, accounts });
  if (!lines.length) return d;
  let next = setTypedInventory(d, "end", period.end, 0);
  next = setTypedInventory(next, "end", parseAppDate(date), 0);
  next = setTypedInventory(next, "beg", period.start, 0);
  return {
    ...next,
    inventoryAccounts: { ...accounts },
    generalJournal: [...d.generalJournal, {
      id, jvNo: suggestNextJvNo(d.generalJournal, date), date, particulars, inventoryPosting: true,
      lines: lines.map((l, i) => ({ id: `${id}-${i + 1}`, ...l })),
    }],
  };
}

// Inventory entries whose beginning inventory line no longer matches the balance before them, because an
// earlier entry changed: Map of voucher id -> { expected, actual }.
export function inventoryMismatches(data, postings) {
  const entries = inventoryEntries(data);
  const out = new Map();
  if (!entries.length) return out;
  const { asset } = inventoryCodes(data, entries);
  entries.forEach(({ jv, t }) => {
    const own = (jv.lines || []).filter((l) => asset.has(l.account));
    const ownNet = own.reduce((s, l) => s + num(l.debit) - num(l.credit), 0);
    const expected = round2(balanceOf(postings, asset, new Date(t)) - ownNet);
    const actual = round2(own.reduce((s, l) => s + num(l.credit), 0));
    if (expected >= 0 && Math.abs(expected - actual) >= 0.005) out.set(jv.id, { expected, actual });
  });
  return out;
}
export const laterInventoryEntry = (data, jv) => {
  const t = (parseAppDate(jv.date) || { getTime: () => NaN }).getTime();
  return (inventoryEntries(data).find((x) => x.t > t && x.jv.id !== jv.id) || {}).jv || null;
};

// The one Income Statement computation. Every column on the page, both exports, the drill-down and the
// income tax returns call computeStatement() with a date range — there is no second formula.
import { round2, parseAppDate } from "../BookkeepingApp";
import { resolveInventory } from "./inventory";

/* ============================== ACCOUNT CLASSES ============================== */

// The default accounts, for postings whose account was since removed from the Chart of Accounts.
const CORE_ACCOUNTS = [
  ["4000", "Sales", "Revenue", "Revenue"], ["4001", "Sales Discount", "Revenue", "Revenue"],
  ["4002", "Other Income", "Revenue", "Other Income"], ["5001", "Purchases", "Cost of Sales", "Cost of Goods Sold"],
  ["5002", "Handling Costs", "Cost of Sales", "Cost of Goods Sold"], ["5003", "Purchase Returns and Allowances", "Cost of Sales", "Cost of Goods Sold"],
].map(([code, name, type, category]) => ({ code, name, type, category, accountType: category }));

export const isContraRevenue = (a) => /discount|return|allowance/i.test(a.name || "") || /contra/i.test(a.notes || "");
export const isOtherIncome = (a) => /other income/i.test(`${a.category || ""} ${a.accountType || ""}`) || /other income|interest income|gain/i.test(a.name || "");

// Section of the statement an account belongs to: sales | cogs | cos | opex | otherIncome | otherExpense | tax (null = Balance Sheet).
export function statementSection(a) {
  const cat = String(a.category || a.accountType || "");
  if (a.type === "Revenue") {
    if (a.code === "4000" || isContraRevenue(a)) return "sales";
    return isOtherIncome(a) ? "otherIncome" : "sales";
  }
  if (a.type === "Cost of Sales") {
    return /cost of services?/i.test(cat) ? "cos" : "cogs";
  }
  if (a.type === "Expense") return /income tax/i.test(cat) ? "tax" : /other expense/i.test(cat) ? "otherExpense" : "opex";
  return null;
}

const byCode = (a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true });

// Every statement account once, in display order.
export function statementAccounts(coa) {
  const seen = new Set();
  const out = [];
  [...(coa || []), ...CORE_ACCOUNTS].forEach((a) => {
    if (!a.code || seen.has(a.code)) return;
    seen.add(a.code);
    const section = statementSection(a);
    if (section) out.push({ code: a.code, name: a.name || a.code, section, contra: section === "sales" && a.code !== "4000" && isContraRevenue(a) });
  });
  const cogsOrder = { 5001: 0, 5003: 1, 5002: 2 };
  return out.sort((a, b) => (a.contra - b.contra)
    || (a.section === "cogs" && b.section === "cogs" ? (cogsOrder[a.code] ?? 9) - (cogsOrder[b.code] ?? 9) : 0)
    || byCode(a, b));
}

/* ============================== POSTINGS BY DATE ============================== */

// Dates are parsed once per postings array; a 13-column view would otherwise re-parse them 13 times.
const timeCache = new WeakMap();
export function timedPostings(postings) {
  let t = timeCache.get(postings);
  if (!t) {
    t = postings.map((p) => ({ p, t: (parseAppDate(p.date) || { getTime: () => NaN }).getTime() })).filter((x) => !isNaN(x.t));
    timeCache.set(postings, t);
  }
  return t;
}

/* ============================== THE COMPUTATION ============================== */

// Year-end closing entries are left out; otherwise a closed year would show zero income.
// typed: { beg, end } — the inventory amounts entered on the page for this range; posted inventory replaces them.
export function computeStatement(data, postings, start, end, typed = {}) {
  const s = start.getTime(), e = end.getTime();
  const net = new Map(); // code -> debit less credit
  let entryCount = 0;
  timedPostings(postings || []).forEach(({ p, t }) => {
    if (t < s || t > e || p.closing) return;
    entryCount++;
    net.set(p.code, (net.get(p.code) || 0) + p.debit - p.credit);
  });

  const accounts = statementAccounts(data.coa);
  const inventory = resolveInventory(data, postings || [], start, end, typed);
  const amounts = {}; // code -> amount in statement sign (income: credit less debit; cost and expense: debit less credit)
  const sums = { sales: 0, cogs: 0, cos: 0, opex: 0, otherIncome: 0, otherExpense: 0, tax: 0 };
  accounts.forEach((a) => {
    const d = net.get(a.code) || 0;
    const amt = round2(a.section === "sales" || a.section === "otherIncome" ? -d : d) || 0;
    amounts[a.code] = amt;
    if (!inventory.codes.cost.has(a.code)) sums[a.section] += amt; // those are shown as beginning / ending inventory
  });

  const netSales = round2(sums.sales);
  const cogs = round2(sums.cogs + inventory.beg - inventory.end + inventory.other);
  const cos = round2(sums.cos);
  const grossProfit = round2(netSales - cogs - cos);
  const opex = round2(sums.opex);
  const operatingIncome = round2(grossProfit - opex);
  const otherIncome = round2(sums.otherIncome), otherExpense = round2(sums.otherExpense);
  const incomeBeforeTax = round2(operatingIncome + otherIncome - otherExpense);
  const tax = round2(sums.tax);
  return {
    accounts, amounts, inventory, entryCount,
    netSales, cogs, cos, grossProfit, opex, operatingIncome, otherIncome, otherExpense, incomeBeforeTax, tax,
    netIncome: round2(incomeBeforeTax - tax),
  };
}

// The closing entries left out of any of the periods, once each: [{ ref, date }].
export function closingEntriesIn(postings, periods) {
  const out = new Map();
  timedPostings(postings).forEach(({ p, t }) => {
    if (p.closing && periods.some((x) => t >= x.start.getTime() && t <= x.end.getTime())) out.set(p.rowId, { ref: p.ref, date: p.date });
  });
  return [...out.values()];
}

// Turns computed statements (one per period) into the rows shown on screen and written to Excel / PDF,
// so the three always carry the same accounts, amounts and order.
import { round2 } from "../BookkeepingApp";

// Row: { key, kind, label, amounts: [one per period], effect: 1 | -1, indent?, code?, inventory?, calc?, unposted? }
//   kind   "head" (expandable) | "line" | "note" | "section" | "total" | "grand" | "final"
//   effect 1 when a higher amount raises net income, -1 when it lowers it
//   calc   [[rowKey, sign]] — how a subtotal is built from other rows (the Excel formulas)
export function buildRows(stmts, { hideZero = true, expanded = {} } = {}) {
  const rows = [];
  const pick = (k) => stmts.map((s) => s[k]);
  const accounts = stmts[0].accounts.filter((a) => !stmts[0].inventory.codes.cost.has(a.code));
  const lines = (section, effect, indent) => accounts.filter((a) => a.section === section)
    .map((a) => ({ key: "a:" + a.code, kind: "line", label: (a.contra || a.code === "5003" ? "Less: " : "") + a.name, code: a.code, amounts: stmts.map((s) => s.amounts[a.code] || 0), effect, indent, parent: section }))
    .filter((r) => !hideZero || r.amounts.some((v) => v !== 0));
  const sum = (rs) => rs.map((r) => [r.key, 1]);

  const salesLines = lines("sales", 1, true);
  rows.push({ key: "netSales", kind: "head", label: "Net Sales", amounts: pick("netSales"), effect: 1, expands: "sales", calc: sum(salesLines) });
  if (expanded.sales) rows.push(...salesLines);

  const cogsLines = [
    { key: "inv:beg", kind: "line", label: "Beginning Inventory", inventory: "beg", amounts: stmts.map((s) => s.inventory.beg), effect: -1, indent: true, parent: "cogs" },
    ...lines("cogs", -1, true),
    ...(stmts.some((s) => s.inventory.other) ? [{ key: "inv:other", kind: "line", label: "Inventory Recorded by Other Entries", inventory: "other", amounts: stmts.map((s) => s.inventory.other), effect: -1, indent: true, parent: "cogs" }] : []),
    { key: "inv:end", kind: "line", label: "Less: Ending Inventory", inventory: "end", unposted: stmts.some((s) => s.inventory.unposted), amounts: stmts.map((s) => -s.inventory.end || 0), effect: -1, indent: true, parent: "cogs" },
  ];
  rows.push({ key: "cogs", kind: "head", label: "Cost of Goods Sold", amounts: pick("cogs"), effect: -1, expands: "cogs", calc: sum(cogsLines) });
  if (expanded.cogs) rows.push(...cogsLines);

  const cos = lines("cos", -1);
  rows.push({ key: "s:cos", kind: "section", label: "Cost of Services" });
  if (cos.length) rows.push(...cos); else rows.push({ key: "n:cos", kind: "note", label: "No cost of services posted this period" });
  rows.push({ key: "cos", kind: "total", label: "Total Cost of Services", amounts: pick("cos"), effect: -1, calc: sum(cos) });
  rows.push({ key: "grossProfit", kind: "grand", label: "Gross Profit", amounts: pick("grossProfit"), effect: 1, calc: [["netSales", 1], ["cogs", -1], ["cos", -1]] });

  const group = (section, title, totalLabel, effect) => {
    const ls = lines(section, effect);
    if (!ls.length) return [];
    rows.push({ key: "s:" + section, kind: "section", label: title }, ...ls,
      { key: section, kind: "total", label: totalLabel, amounts: pick(section), effect, calc: sum(ls) });
    return [[section, effect]];
  };
  const opex = group("opex", "Less: Operating Expenses", "Total Operating Expenses", -1);
  rows.push({ key: "operatingIncome", kind: "grand", label: "Operating Income", amounts: pick("operatingIncome"), effect: 1, calc: [["grossProfit", 1], ...opex] });
  const other = [...group("otherIncome", "Add: Other Income", "Total Other Income", 1), ...group("otherExpense", "Less: Other Expenses", "Total Other Expenses", -1)];
  rows.push({ key: "incomeBeforeTax", kind: "grand", label: "Income Before Tax", amounts: pick("incomeBeforeTax"), effect: 1, calc: [["operatingIncome", 1], ...other] });
  const tax = group("tax", "Less: Provision for Income Tax", "Total Provision for Income Tax", -1);
  rows.push({ key: "netIncome", kind: "final", label: "Net Income (Loss)", amounts: pick("netIncome"), effect: 1, calc: [["incomeBeforeTax", 1], ...tax] });
  return rows;
}

// One cell's value: a number, or null for a dash (no basis to divide by).
export function cellValue(row, col, stmts) {
  if (!row.amounts) return undefined;
  const [cur, comp] = row.amounts;
  if (col.type === "amount") return row.amounts[col.period];
  if (col.type === "pct") { const ns = stmts[col.period].netSales; return ns ? row.amounts[col.period] / ns : null; }
  const change = round2(cur - comp) || 0;
  if (col.type === "change") return change;
  return comp ? change / Math.abs(comp) : null;
}

export const fmtPct = (v) => {
  if (v == null) return "—";
  const s = (Math.abs(v) * 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
  return v < 0 && s !== "0.00%" ? `(${s})` : s;
};

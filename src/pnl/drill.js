// The journal entries behind a statement amount.
import { round2 } from "../BookkeepingApp";
import { statementAccounts, timedPostings } from "./statement";
import { dmy, addDays } from "./periods";

// Entries for one account row in one period, oldest first, with a running balance in the statement's sign
// (income: credit less debit; cost and expense: debit less credit).
export function entriesFor({ data, postings, row, period, amount, stmt }) {
  if (row.inventory) return inventoryEntriesFor({ postings, row, period, amount, stmt });
  const income = ["sales", "otherIncome"].includes((statementAccounts(data.coa).find((a) => a.code === row.code) || {}).section);
  const s = period.start.getTime(), e = period.end.getTime();
  let debit = 0, credit = 0;
  const entries = timedPostings(postings)
    .filter(({ p, t }) => p.code === row.code && !p.closing && t >= s && t <= e)
    .sort((a, b) => a.t - b.t)
    .map(({ p }) => {
      debit += p.debit; credit += p.credit;
      return { ...p, balance: round2(income ? credit - debit : debit - credit) || 0 };
    });
  const net = round2(income ? credit - debit : debit - credit) || 0;
  return { title: `${dmy(period.start)} to ${dmy(period.end)}`, entries, debit: round2(debit), credit: round2(credit), net, amount, difference: round2(amount - net) || 0 };
}

// Posted inventory. Beginning and ending are balances, so they list the asset account up to their date;
// the "other entries" line lists what moved the inventory accounts without a matching balance change.
function inventoryEntriesFor({ postings, row, period, amount, stmt }) {
  const { asset, cost } = stmt.inventory.codes;
  const until = row.inventory === "beg" ? addDays(period.start, -1) : period.end;
  let list = timedPostings(postings).filter(({ t }) => t <= until.getTime());
  if (row.inventory === "other") {
    list = list.filter(({ p, t }) => t >= period.start.getTime() && !p.closing && (cost.has(p.code) || (stmt.inventory.fromLedger && asset.has(p.code))));
    const sums = new Map();
    list.forEach(({ p }) => sums.set(p.journalKey + p.rowId, round2((sums.get(p.journalKey + p.rowId) || 0) + p.debit - p.credit)));
    list = list.filter(({ p }) => sums.get(p.journalKey + p.rowId));
  } else list = list.filter(({ p }) => asset.has(p.code));
  let debit = 0, credit = 0;
  const entries = list.sort((a, b) => a.t - b.t).map(({ p }) => {
    debit += p.debit; credit += p.credit;
    return { ...p, balance: round2(debit - credit) || 0 };
  });
  const shown = row.inventory === "end" ? -amount || 0 : amount;
  const net = round2(debit - credit) || 0;
  return {
    title: row.inventory === "other" ? `${dmy(period.start)} to ${dmy(period.end)}` : `Balance as of ${dmy(until)}`,
    entries, debit: round2(debit), credit: round2(credit), net, amount: shown, difference: round2(shown - net) || 0,
  };
}

// Whether clicking this row's amount in a period opens entries. A typed inventory amount has none.
export function canDrill(row, stmt) {
  if (row.code) return true;
  if (row.inventory === "other") return true;
  return !!row.inventory && stmt.inventory.fromLedger && !(row.inventory === "end" && stmt.inventory.unposted);
}

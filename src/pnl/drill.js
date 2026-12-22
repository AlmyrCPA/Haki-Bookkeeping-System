// The journal entries behind a statement amount.
import { round2 } from "../BookkeepingApp";
import { statementAccounts, timedPostings } from "./statement";
import { dmy } from "./periods";

// Entries for one account row in one period, oldest first, with a running balance in the statement's sign
// (income: credit less debit; cost and expense: debit less credit).
export function entriesFor({ data, postings, row, period, amount }) {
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

// Whether clicking this row's amount opens entries.
export const canDrill = (row) => !!row.code;

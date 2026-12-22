// Periods and columns for the Income Statement's views.
import { parseAppDate } from "../BookkeepingApp";
import { fiscalYearRange, addDays, mdy } from "../tax/shared";

export { mdy, addDays };
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dmy = (d) => `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const VIEWS = [
  ["single", "Single period"], ["monthly", "Monthly"], ["quarterly", "Quarterly"],
  ["priorYear", "Versus prior year"], ["priorPeriod", "Versus prior period"],
];

const isMonthStart = (d) => d.getDate() === 1;
const isMonthEnd = (d) => addDays(d, 1).getDate() === 1;

// The fiscal year is named after the calendar year it ends in, as on the income tax returns.
export function fiscalYearOf(date, company) {
  const endMonth = Number(company && company.fiscalYearEndMonth) || 12;
  return date.getFullYear() + (date.getMonth() + 1 > endMonth ? 1 : 0);
}
export const fiscalRange = (year, company) => fiscalYearRange(year, Number(company && company.fiscalYearEndMonth) || 12);

const oneYearBack = (d) => {
  const y = d.getFullYear() - 1;
  return new Date(y, d.getMonth(), Math.min(d.getDate(), new Date(y, d.getMonth() + 1, 0).getDate()));
};
export const priorYearRange = (start, end) => ({ start: oneYearBack(start), end: oneYearBack(end) });

// Whole months: the same number of whole months before. Otherwise: the same number of days before.
export function priorPeriodRange(start, end) {
  const prevEnd = addDays(start, -1);
  if (isMonthStart(start) && isMonthEnd(end)) {
    const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() + 1;
    return { start: new Date(start.getFullYear(), start.getMonth() - months, 1), end: prevEnd };
  }
  const days = Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000) + 1;
  return { start: addDays(start, -days), end: prevEnd };
}

/**
 * The periods a view computes and the columns it shows.
 *   periods: [{ key, title, start, end }]
 *   columns: [{ type: "amount" | "pct" | "change" | "changePct", period }]
 *   main:    index of the period the statement is headed with (Total, or the current period)
 * Returns { error } when the dates can't be used.
 */
export function buildView(ui, company) {
  let periods, main = 0, changes = false;
  if (ui.view === "monthly" || ui.view === "quarterly") {
    const fy = fiscalRange(ui.year, company);
    const step = ui.view === "monthly" ? 1 : 3;
    periods = Array.from({ length: 12 / step }, (_, i) => {
      const start = new Date(fy.start.getFullYear(), fy.start.getMonth() + i * step, 1);
      return { key: "p" + i, title: step === 1 ? `${MON[start.getMonth()]} ${start.getFullYear()}` : `Q${i + 1}`, start, end: new Date(start.getFullYear(), start.getMonth() + step, 0) };
    });
    periods.push({ key: "total", title: "Total", start: fy.start, end: fy.end, isTotal: true });
    main = periods.length - 1;
  } else {
    const start = parseAppDate(ui.from), end = parseAppDate(ui.to);
    if (!start || !end) return { error: "Enter a From and a To date (MM/DD/YYYY)." };
    if (start > end) return { error: "The From date is after the To date." };
    periods = [{ key: "current", title: ui.view === "single" ? "Amount" : "Current", start, end }];
    if (ui.view === "priorYear") periods.push({ key: "comparative", title: "Prior year", ...priorYearRange(start, end), comparative: true });
    if (ui.view === "priorPeriod") periods.push({ key: "comparative", title: "Prior period", ...priorPeriodRange(start, end), comparative: true });
    changes = periods.length > 1;
  }
  const columns = [];
  periods.forEach((_, i) => {
    columns.push({ type: "amount", period: i });
    if (ui.showPct) columns.push({ type: "pct", period: i });
  });
  if (changes) columns.push({ type: "change" }, { type: "changePct" });
  return { periods, columns, main, changes };
}

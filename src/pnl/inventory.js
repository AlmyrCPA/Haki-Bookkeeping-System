// Beginning and ending inventory amounts. Typed amounts live in data.inventoryLog, keyed by the date they
// describe, so every period has its own pair: { year, month, beginning, ending } for a balance on the first /
// last day of a month (the tax returns read these too), { date, beginning | ending } for any other day.
import { num, uid } from "../BookkeepingApp";
import { mdy, addDays } from "./periods";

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

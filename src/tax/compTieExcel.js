// GL tie-out workbook for one year: Summary by Month, Variance Details, Return Lines by Month.
import { MONTHS, num, round2 } from "../BookkeepingApp";
import { newWorkbook, XL_NUM, XL_DATE, excelDate, colLetter } from "../reportExport";
import { CHECKS, balanceAt, checkYear, explain, monthName, STATUS_TEXT } from "./compTie";

const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const GRAY = fill("FFDEDEDE"), LIGHT = fill("FFF2F2F2");
const LINES = [
  ["14", "Total Amount of Compensation"], ["15", "Statutory Minimum Wage for MWEs"], ["16", "Holiday, Overtime, Night Shift Differential and Hazard Pay (MWEs)"], ["17", "13th Month Pay and Other Benefits"],
  ["18", "De Minimis Benefits"], ["19", "SSS, GSIS, PHIC, HDMF Mandatory Contributions & Union Dues (employee's share)"], ["20", "Other Non-Taxable Compensation"], ["21", "Total Non-Taxable Compensation", "15+16+17+18+19+20"],
  ["22", "Total Taxable Compensation", "14-21"], ["23", "Taxable compensation not subject to withholding tax"], ["24", "Net Taxable Compensation", "22-23"], ["25", "Total Taxes Withheld"],
  ["26", "Adjustment of Taxes Withheld from Previous Month/s"], ["27", "Taxes Withheld for Remittance", "25+26"], ["28", "Tax Remitted in Return Previously Filed"], ["29", "Other Remittances Made"],
  ["30", "Total Tax Remittances Made", "28+29"], ["31", "Tax Still Due/(Over-remittance)", "27-30"], ["32", "Surcharge"], ["33", "Interest"], ["34", "Compromise"], ["35", "Total Penalties", "32+33+34"], ["36", "TOTAL AMOUNT STILL DUE/(Over-remittance)", "31+35"],
];
const filedText = (r) => (!r.r ? "No return" : r.r.f.filed ? `Filed ${r.r.f.dateFiled || ""}`.trim() : "Draft");

export async function buildTieWorkbook(base, year, { company = "", tin = "", total1604c = 0 } = {}) {
  const wb = await newWorkbook();
  const heading = (ws, title) => { [title, `${company || "Company name not set"}${tin ? ` · TIN ${tin}` : ""}`, `Year ${year}`].forEach((t, i) => { ws.addRow([t]).font = { bold: i === 0, size: i === 0 ? 12 : 10 }; }); };
  const headRow = (ws, cells, firstNum) => { const r = ws.addRow(cells); r.eachCell((c, i) => { c.font = { bold: true }; c.fill = GRAY; c.alignment = { wrapText: true, vertical: "middle", horizontal: i >= firstNum[0] && i <= firstNum[1] ? "right" : "left" }; }); return r; };
  const money = (ws, ref, v) => { const c = ws.getCell(ref); c.value = v; c.numFmt = XL_NUM; return c; };
  const f = (formula, result) => ({ formula, result: round2(result) || 0 });
  const totalStyle = (row, n) => { for (let i = 1; i <= n; i++) { row.getCell(i).font = { bold: true }; row.getCell(i).border = { top: { style: "thin" } }; } };
  const years = CHECKS.map((c) => ({ c, y: checkYear(base, c, year) }));

  /* ---------------- Summary by Month ---------------- */
  const s = wb.addWorksheet("Summary by Month");
  heading(s, "1601-C GL Tie-out: Summary by Month");
  s.addRow(["Variance = GL less Return. Filed months use the figures as filed."]);
  let item27Total = null;
  years.forEach(({ c, y }) => {
    const A = c.id === "A", D = c.id === "D", mapped = y.status !== "setup", n = D ? 11 : 8;
    s.addRow([]);
    s.addRow([c.label]).font = { bold: true, size: 11 };
    headRow(s, ["Month", A ? "Item 25" : "", A ? "Item 26" : "", `Return: ${c.ret}`, `GL: ${c.gl}`, "Variance", "Status", "Return status", ...(D ? ["Account balance", "Unremitted tax", "Difference"] : [])], [2, 6]);
    if (D) s.lastRow.eachCell((x, i) => { if (i >= 9) x.alignment = { wrapText: true, vertical: "middle", horizontal: "right" }; });
    const first = s.rowCount + 1;
    y.rows.forEach((r, m) => {
      const i = s.addRow([MONTHS[m]]).number;
      if (r.r) { if (A) { money(s, `B${i}`, num(r.r.v.i25)); money(s, `C${i}`, num(r.r.v.i26)); } money(s, `D${i}`, r.ret); }
      if (mapped) { money(s, `E${i}`, r.gl); money(s, `F${i}`, f(`E${i}-D${i}`, r.variance)); }
      s.getCell(`G${i}`).value = STATUS_TEXT[r.status]; s.getCell(`H${i}`).value = filedText(r);
      if (D && mapped) { const b = balanceAt(base, year * 12 + m); money(s, `I${i}`, b.gl); money(s, `J${i}`, b.unremitted); money(s, `K${i}`, f(`I${i}-J${i}`, b.difference)); }
    });
    const last = s.rowCount, t = s.addRow([`Year ${year}`]), i = t.number;
    const sum = (col, v) => money(s, `${col}${i}`, f(`SUM(${col}${first}:${col}${last})`, v));
    if (A) { sum("B", y.rows.reduce((a, r) => a + (r.r ? num(r.r.v.i25) : 0), 0)); sum("C", y.rows.reduce((a, r) => a + (r.r ? num(r.r.v.i26) : 0), 0)); item27Total = `D${i}`; }
    sum("D", y.ret);
    if (mapped) { sum("E", y.gl); money(s, `F${i}`, f(`E${i}-D${i}`, y.variance)); }
    s.getCell(`G${i}`).value = STATUS_TEXT[y.status];
    totalStyle(t, n);
    if (A) {
      const a = s.addRow(["1604-C total tax withheld as adjusted"]).number; money(s, `D${a}`, round2(total1604c));
      const b = s.addRow(["Difference: item 27 less 1604-C"]).number; money(s, `D${b}`, f(`${item27Total}-D${a}`, y.ret - total1604c));
    }
  });
  [38, 16, 16, 20, 20, 16, 16, 18, 17, 17, 16].forEach((w, i) => { s.getColumn(i + 1).width = w; });

  /* ---------------- Variance Details ---------------- */
  const d = wb.addWorksheet("Variance Details");
  heading(d, "1601-C GL Tie-out: Variance Details");
  const missing = years.filter(({ y }) => y.status === "setup").map(({ c }) => c.label);
  if (missing.length) d.addRow([`Not checked, accounts not set up: ${missing.join(", ")}`]);
  d.addRow([]);
  headRow(d, ["Check", "Month", "Cause", "Detail", "Return", "GL", "Variance", "Date", "Book", "Reference"], [5, 7]);
  d.views = [{ state: "frozen", ySplit: d.rowCount }];
  const line = (cells, ret, gl, p) => {
    const i = d.addRow(cells).number;
    money(d, `E${i}`, ret); money(d, `F${i}`, gl); money(d, `G${i}`, f(`F${i}-E${i}`, gl - ret));
    if (p) { const x = d.getCell(`H${i}`); x.value = excelDate(p.date); x.numFmt = XL_DATE; d.getCell(`I${i}`).value = p.source || ""; d.getCell(`J${i}`).value = p.ref || ""; }
  };
  const about = (p) => [p.party, p.desc].filter(Boolean).join(" · ") || p.source || "";
  let any = false;
  years.forEach(({ c, y }) => y.rows.filter((r) => r.status === "variance").forEach((r) => {
    any = true;
    const first = d.rowCount + 1, month = monthName(r.key);
    if (c.id === "D") {
      line([c.label, month, "Tax due on the return", c.ret], r.ret, 0);
      r.entries.forEach((p) => line([c.label, month, "Payment linked to the month", about(p)], 0, round2(p.debit - p.credit), p));
    } else explain(base, r).groups.forEach((g) => g.items.forEach((x) => line([c.label, month, g.label, x.label + (x.note ? ` (${x.note})` : "")], x.ret, x.gl, x.entry)));
    const last = d.rowCount, t = d.addRow([c.label, month, "Total variance"]), i = t.number;
    const add = (col) => { let v = 0; for (let n = first; n <= last; n++) v += num(d.getCell(`${col}${n}`).value); return v; };
    [["E", add("E")], ["F", add("F")], ["G", r.variance]].forEach(([col, v]) => money(d, `${col}${i}`, f(`SUM(${col}${first}:${col}${last})`, v)));
    totalStyle(t, 10); t.eachCell({ includeEmpty: true }, (x) => { x.fill = LIGHT; });
  }));
  if (!any) d.addRow(["No variances."]);
  const open = base.debits.filter((x) => x.payment && !x.month && Math.floor(x.idx / 12) === year);
  if (open.length) {
    d.addRow([]); d.addRow(["Payments with no return month yet. They are not in any check above."]).font = { bold: true };
    open.forEach((x) => { const i = d.addRow(["Remittance", "", "No return month", about(x.p)]).number; money(d, `F${i}`, x.amount); const h = d.getCell(`H${i}`); h.value = excelDate(x.p.date); h.numFmt = XL_DATE; d.getCell(`I${i}`).value = x.p.source || ""; d.getCell(`J${i}`).value = x.p.ref || ""; });
  }
  [22, 17, 32, 52, 16, 16, 16, 12, 20, 18].forEach((w, i) => { d.getColumn(i + 1).width = w; });

  /* ---------------- Return Lines by Month ---------------- */
  const l = wb.addWorksheet("Return Lines by Month");
  heading(l, "1601-C Return Lines by Month");
  l.addRow([]);
  headRow(l, ["Item", "Description", ...MONTHS, `Year ${year}`], [3, 15]);
  const rets = years[0].y.rows, st = l.addRow(["", "Status", ...rets.map(filedText)]);
  st.eachCell((c) => { c.font = { italic: true }; c.alignment = { horizontal: "right" }; }); st.getCell(2).alignment = { horizontal: "left" };
  l.views = [{ state: "frozen", ySplit: l.rowCount, xSplit: 2 }];
  const top = l.rowCount + 1, rowOf = Object.fromEntries(LINES.map(([no], i) => [no, top + i]));
  LINES.forEach(([no, label, calc]) => {
    const row = l.addRow([Number(no), label]), i = row.number;
    let total = 0;
    rets.forEach((r, m) => {
      if (!r.r) return;
      const col = colLetter(m + 3), v = num(r.r.v["i" + no]); total += v;
      money(l, `${col}${i}`, calc ? f(calc.replace(/\d+/g, (n) => col + rowOf[n]), v) : v);
    });
    money(l, `O${i}`, f(`SUM(C${i}:N${i})`, total));
    if (calc) totalStyle(row, 15);
  });
  [7, 62, ...Array(12).fill(16), 17].forEach((w, i) => { l.getColumn(i + 1).width = w; });
  wb.worksheets.forEach((ws) => { ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 }; });
  return wb;
}

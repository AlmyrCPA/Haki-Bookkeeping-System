// Excel and PDF versions of the statement on screen: same rows, columns and rounding.
import { round2, companyHeaderLines, loadJsPDF, withTimeout } from "../BookkeepingApp";
import { newWorkbook, addReportSheet, downloadWorkbook, safeFilename, colLetter, fmtAmt, nextFrame, XL_NUM } from "../reportExport";
import { timedPostings } from "./statement";
import { cellValue, fmtPct } from "./rows";
import { dmy, isoDate } from "./periods";

const XL_PCT = "0.00%;(0.00%);0.00%";
const DASH = "—";

const rowLabel = (r) => r.label + (r.unposted ? " (not posted)" : "");

function colTitle(col, view, peso) {
  if (col.type === "pct") return "% of Sales";
  if (col.type === "change") return `Change (${peso})`;
  if (col.type === "changePct") return "Change (%)";
  const p = view.periods[col.period];
  return view.changes ? `${p.title}\n${dmy(p.start)} - ${dmy(p.end)}` : p.title;
}

export function exportMeta(company, view) {
  const main = view.periods[view.main];
  const periods = view.changes ? `, compared with ${dmy(view.periods[1].start)} to ${dmy(view.periods[1].end)}` : "";
  return {
    headerLines: [...companyHeaderLines(company), "Income Statement", `For the period ${dmy(main.start)} to ${dmy(main.end)}${periods}`],
    base: `${safeFilename(company.registeredName || company.name || "Client")}_IncomeStatement_${isoDate(main.start)}_to_${isoDate(main.end)}`,
  };
}

/* ============================== EXCEL ============================== */

export async function buildStatementWorkbook({ data, postings, view, stmts, rows }) {
  const wb = await newWorkbook();
  const { headerLines } = exportMeta(data.company, view);
  const ws = wb.addWorksheet("Income Statement");
  headerLines.forEach((t, i) => { ws.addRow([t]).getCell(1).font = { bold: i === 0 || i === 3, size: i === 0 ? 12 : 10 }; });
  ws.addRow([]);
  const head = ws.addRow(["Account", ...view.columns.map((c) => colTitle(c, view, "₱"))]);
  head.eachCell((cell, i) => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDEDEDE" } };
    cell.alignment = { vertical: "middle", horizontal: i === 1 ? "left" : "right", wrapText: true };
  });

  const first = head.number + 1;
  const rowNo = Object.fromEntries(rows.map((r, i) => [r.key, first + i]));
  const amountCol = {}; // period index -> column letter
  view.columns.forEach((c, i) => { if (c.type === "amount") amountCol[c.period] = colLetter(i + 2); });
  // Subtotals are formulas over the rows they come from; in the Summary, Net Sales and Cost of Goods Sold have none.
  const subtotal = (r, L) => {
    const terms = (r.calc || []).filter(([k]) => rowNo[k]);
    if (!terms.length || terms.length !== r.calc.length) return null;
    const nos = terms.map(([k]) => rowNo[k]);
    if (terms.every(([, s]) => s > 0) && nos.every((n, i) => !i || n === nos[i - 1] + 1)) return `SUM(${L}${nos[0]}:${L}${nos[nos.length - 1]})`;
    return terms.map(([k, s], i) => `${s < 0 ? "-" : i ? "+" : ""}${L}${rowNo[k]}`).join("");
  };
  rows.forEach((r) => {
    const n = rowNo[r.key];
    const row = ws.getRow(n);
    row.getCell(1).value = rowLabel(r);
    row.getCell(1).alignment = { indent: r.indent ? 2 : r.kind === "line" || r.kind === "note" ? 1 : 0 };
    const bold = ["head", "section", "total", "grand", "final"].includes(r.kind);
    view.columns.forEach((c, i) => {
      if (!r.amounts) return;
      const cell = row.getCell(i + 2);
      const v = cellValue(r, c, stmts);
      const result = v == null ? DASH : v;
      cell.alignment = { horizontal: "right" };
      if (c.type === "amount") {
        const f = subtotal(r, amountCol[c.period]);
        cell.value = f ? { formula: f, result: round2(v) } : round2(v);
        cell.numFmt = XL_NUM;
      } else if (c.type === "pct") {
        const L = amountCol[c.period], ns = `${L}$${rowNo.netSales}`;
        cell.value = { formula: `IF(${ns}=0,"${DASH}",${L}${n}/${ns})`, result };
        cell.numFmt = XL_PCT;
      } else {
        const a = `${amountCol[0]}${n}`, b = `${amountCol[1]}${n}`;
        cell.value = { formula: c.type === "change" ? `${a}-${b}` : `IF(${b}=0,"${DASH}",(${a}-${b})/ABS(${b}))`, result };
        cell.numFmt = c.type === "change" ? XL_NUM : XL_PCT;
      }
    });
    for (let i = 1; i <= view.columns.length + 1; i++) {
      const cell = row.getCell(i);
      const muted = i > 1 && view.columns[i - 2].type === "pct";
      cell.font = { bold: bold && !muted, ...(muted ? { size: 9, color: { argb: "FF666666" } } : {}) };
      if (["total", "grand", "final"].includes(r.kind)) cell.border = { top: { style: "thin" }, ...(r.kind === "final" ? { bottom: { style: "double" } } : {}) };
      if (r.kind === "section") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
    }
  });
  ws.getColumn(1).width = Math.min(48, Math.max(30, ...rows.map((r) => r.label.length + 4)));
  view.columns.forEach((c, i) => { ws.getColumn(i + 2).width = c.type === "pct" || c.type === "changePct" ? 11 : view.changes && c.type === "amount" ? 25 : 17; });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: head.number }];
  ws.pageSetup = { orientation: view.columns.length > 4 ? "landscape" : "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${head.number}:${head.number}` };

  // Second sheet: every journal line behind the statement.
  const names = new Map(stmts[0].accounts.map((a) => [a.code, a.name]));
  const periods = view.periods.filter((p) => !p.isTotal);
  const lines = periods.flatMap((p) => timedPostings(postings)
    .filter(({ p: x, t }) => names.has(x.code) && !x.closing && t >= p.start.getTime() && t <= p.end.getTime())
    .sort((a, b) => a.t - b.t)
    .map(({ p: x }) => [p.key === "current" && !view.changes ? `${dmy(p.start)} to ${dmy(p.end)}` : p.title, x.code, names.get(x.code), x.date, x.source, x.ref || "", x.party || "", x.desc || "", x.debit || null, x.credit || null]));
  addReportSheet(wb, "Entries", {
    headerLines: [...headerLines.slice(0, 3), "Entries behind the Income Statement", headerLines[4]],
    columns: ["Period", "Account Code", "Account", "Date", "Book", "Reference No.", "Customer / Supplier", "Particulars", "Debit", "Credit"]
      .map((header) => ({ header, type: header === "Date" ? "date" : header === "Debit" || header === "Credit" ? "num" : "text" })),
    groups: [{ rows: lines }], grandTotalLabel: "Total", labelCol: 7, emptyMessage: "No entries for this period",
  });
  return wb;
}

export async function exportStatementExcel(ctx) {
  await downloadWorkbook(await buildStatementWorkbook(ctx), exportMeta(ctx.data.company, ctx.view).base + ".xlsx");
}

/* ============================== PDF ============================== */

const pdfText = (s) => String(s).replace(/₱/g, "PHP").replace(/[–—]/g, "-");

export function renderStatementPdf(jsPDFCtor, { data, view, stmts, rows }) {
  const { headerLines } = exportMeta(data.company, view);
  const landscape = view.columns.length > 4;
  const doc = new jsPDFCtor({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  const margin = 12, pad = 1.2, vpad = landscape ? 0.75 : 1.1;

  const text = (r, c) => {
    if (!r.amounts) return "";
    const v = cellValue(r, c, stmts);
    return pdfText(c.type === "amount" || c.type === "change" ? fmtAmt(v) : fmtPct(v));
  };
  // Columns that don't fit one page width at a readable size continue in a second table, accounts repeated.
  const labelW = landscape ? 56 : 66;
  const MIN_FONT = 6.5, MAX_FONT = 8.5;
  const widthAt = (font, c) => {
    doc.setFont("helvetica", "bold"); doc.setFontSize(font);
    return Math.max(...rows.map((r) => doc.getTextWidth(text(r, c))), ...pdfText(colTitle(c, view, "PHP")).split("\n").map((t) => doc.getTextWidth(t))) + pad * 2 + 0.6;
  };
  const avail = pageW - margin * 2 - labelW;
  const total = (font, cols) => cols.reduce((s, c) => s + widthAt(font, c), 0);
  let font = MAX_FONT;
  while (font > MIN_FONT && total(font, view.columns) > avail) font -= 0.25;
  const tables = [[]];
  let used = 0;
  view.columns.forEach((c, i) => {
    const w = widthAt(font, c);
    // Keep each amount together with its % column.
    const next = view.columns[i + 1];
    const need = c.type === "amount" && next && next.type === "pct" ? w + widthAt(font, next) : w;
    if (c.type !== "pct" && used + need > avail && tables[tables.length - 1].length) { tables.push([]); used = 0; }
    tables[tables.length - 1].push(c); used += w;
  });

  let y = 14;
  headerLines.forEach((t, i) => {
    doc.setFont("helvetica", i === 0 || i === 3 ? "bold" : "normal");
    doc.setFontSize(i === 0 ? 13 : i === 3 ? 11 : 9);
    const wrapped = doc.splitTextToSize(pdfText(t), pageW - margin * 2);
    doc.text(wrapped, margin, y);
    y += wrapped.length * (i === 0 ? 5.5 : 4.4);
  });
  y += 2;

  const BOLD = ["head", "section", "total", "grand", "final"];
  tables.forEach((cols, ti) => {
    if (ti) { doc.addPage(); y = 14; }
    const spare = Math.max(0, avail - total(font, cols));
    const extra = Math.min(8, spare / cols.length);
    doc.autoTable({
      head: [["Account", ...cols.map((c) => pdfText(colTitle(c, view, "PHP")))]],
      body: rows.map((r) => [pdfText(rowLabel(r)), ...cols.map((c) => text(r, c))]),
      startY: y, margin: { left: margin, right: margin, top: 14, bottom: 16 }, showHead: "everyPage", theme: "plain", rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: font, cellPadding: { top: vpad, bottom: vpad, left: pad, right: pad }, textColor: 0, lineColor: 0, valign: "middle" },
      headStyles: { fontStyle: "bold", halign: "right", valign: "bottom", lineWidth: { bottom: 0.3 } },
      columnStyles: Object.fromEntries([[0, { cellWidth: labelW + spare - extra * cols.length }], ...cols.map((c, i) => [i + 1, { cellWidth: widthAt(font, c) + extra, halign: "right" }])]),
      didParseCell: (d) => {
        if (d.section === "head") { if (d.column.index === 0) d.cell.styles.halign = "left"; return; }
        const r = rows[d.row.index], c = cols[d.column.index - 1];
        if (BOLD.includes(r.kind) && !(c && c.type === "pct")) d.cell.styles.fontStyle = "bold";
        if (c && c.type === "pct") d.cell.styles.textColor = 90;
        if (d.column.index === 0 && (r.indent || r.kind === "line" || r.kind === "note")) d.cell.styles.cellPadding = { top: vpad, bottom: vpad, left: r.indent ? 7 : 4, right: pad };
        if (["total", "grand", "final"].includes(r.kind) && c) d.cell.styles.lineWidth = { top: 0.15 };
      },
      didDrawCell: (d) => {
        if (d.section !== "body" || rows[d.row.index].kind !== "final" || d.column.index === 0) return;
        const b = d.cell.y + d.cell.height;
        doc.setDrawColor(0); doc.setLineWidth(0.15);
        doc.line(d.cell.x, b, d.cell.x + d.cell.width, b); doc.line(d.cell.x, b + 0.7, d.cell.x + d.cell.width, b + 0.7);
      },
    });
    y = doc.lastAutoTable.finalY;
  });

  if (y + 34 > pageH - 14) { doc.addPage(); y = 14; }
  y += 24;
  doc.setFontSize(9); doc.setFont("helvetica", "normal"); doc.setTextColor(0); doc.setDrawColor(0); doc.setLineWidth(0.2);
  [["Prepared by", margin], ["Approved by", pageW / 2 + 6]].forEach(([label, x]) => {
    doc.line(x, y, x + 66, y);
    doc.text(label, x, y + 4.5);
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setFont("helvetica", "normal");
    doc.text(`Page ${i} of ${pages}`, pageW - margin, pageH - 7, { align: "right" });
  }
  return doc;
}

export async function exportStatementPdf(ctx) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 10000);
  await nextFrame();
  renderStatementPdf(jsPDFCtor, ctx).save(exportMeta(ctx.data.company, ctx.view).base + ".pdf");
}

// Shared Excel / PDF report export helpers (ExcelJS workbooks, jsPDF + autoTable documents).
// Used by Transaction Details and the VAT / EWT tie-out exports so every report export looks alike:
// amounts are real numbers (#,##0.00, negatives in parentheses), dates are real Excel dates,
// subtotals and totals are SUM formulas, header rows are bold on gray RGB(222,222,222), frozen and filtered.

export const XL_NUM = "#,##0.00;(#,##0.00);0.00";
export const XL_DATE = "mm/dd/yyyy";
const GRAY_ARGB = "FFDEDEDE";
const GRAY_RGB = [222, 222, 222];
const LIGHT_ARGB = "FFF2F2F2";

export async function loadExcelJSModule() {
  const mod = await import("exceljs");
  return mod.default || mod;
}

export async function newWorkbook() {
  const ExcelJS = await loadExcelJSModule();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Haki";
  wb.created = new Date();
  return wb;
}

export async function downloadWorkbook(wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Strips characters Windows doesn't allow in file names.
export function safeFilename(s) {
  return String(s || "").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
}

// "MM/DD/YYYY" → a Date at UTC midnight (ExcelJS writes Dates as UTC, so this keeps the calendar day).
export function excelDate(mdy) {
  const m = String(mdy || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return mdy || null;
  return new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])));
}

export const colLetter = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; };
const r2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

/**
 * Adds one report sheet.
 *   headerLines: string[] written above the table (first one bold)
 *   columns:     [{ header, type: "text" | "num" | "date", width? }]
 *   groups:      [{ title?, rows: any[][], subtotalLabel? }]   — rows align with columns
 *                A group with subtotalLabel gets a bold SUM-formula subtotal row after its rows.
 *   grandTotalLabel: adds a bold grand-total row (sum of the subtotals, or SUM of all rows when no subtotals)
 *   labelCol:    0-based column where subtotal/total labels go (default: the column before the first number)
 *   emptyMessage: written as a single row when there are no rows at all
 * Returns { ws, headerRow, lastRow }.
 */
export function addReportSheet(wb, name, { headerLines = [], columns, groups = [], grandTotalLabel, labelCol, emptyMessage } = {}) {
  const ws = wb.addWorksheet(String(name).slice(0, 31));
  const ncol = columns.length;
  const numCols = columns.map((c, i) => (c.type === "num" ? i : -1)).filter((i) => i >= 0);
  const lc = labelCol != null ? labelCol : Math.max(0, (numCols[0] ?? 1) - 1);
  const widths = columns.map((c) => Math.max(8, String(c.header).length + 2));
  const note = (i, v) => {
    if (v == null || v === "") return;
    const len = typeof v === "number" ? r2(v).toLocaleString("en-US", { minimumFractionDigits: 2 }).length + 2 : String(v).length + 1;
    widths[i] = Math.max(widths[i], Math.min(60, len));
  };

  headerLines.forEach((t, i) => {
    const row = ws.addRow([t]);
    row.getCell(1).font = { bold: i === 0, size: i === 0 ? 12 : 10 };
  });
  if (headerLines.length) ws.addRow([]);

  const head = ws.addRow(columns.map((c) => c.header));
  const headerRow = head.number;
  head.eachCell((cell, i) => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRAY_ARGB } };
    cell.alignment = { vertical: "middle", horizontal: columns[i - 1].type === "num" ? "right" : "left", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FF808080" } } };
  });

  const writeData = (vals) => {
    const row = ws.addRow(columns.map((c, i) => {
      const v = vals[i];
      if (c.type === "num") return v === "" || v == null ? null : r2(v);
      if (c.type === "date") return excelDate(v);
      return v == null ? "" : v;
    }));
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (c.type === "num") cell.numFmt = XL_NUM;
      if (c.type === "date") cell.numFmt = XL_DATE;
      if (c.type === "text") cell.alignment = { wrapText: false };
      note(i, c.type === "date" ? "00/00/0000" : vals[i]);
    });
    return row;
  };
  const writeTotal = (label, formulaFor, resultFor, fill) => {
    const vals = new Array(ncol).fill(null);
    vals[lc] = label;
    const row = ws.addRow(vals);
    numCols.forEach((i) => {
      const cell = row.getCell(i + 1);
      cell.value = { formula: formulaFor(i), result: r2(resultFor(i)) };
      cell.numFmt = XL_NUM;
    });
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true };
      if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      cell.border = { top: { style: "thin" } };
    });
    note(lc, label);
    return row;
  };

  const totalRows = groups.reduce((a, g) => a + g.rows.length, 0);
  const subtotalRefs = []; // row numbers of subtotal rows
  const sums = numCols.map(() => 0);
  let firstData = null, lastData = null;

  if (totalRows === 0 && emptyMessage) {
    const row = ws.addRow([emptyMessage]);
    row.getCell(1).font = { italic: true };
  }
  groups.forEach((g) => {
    if (g.title) {
      const row = ws.addRow([g.title]);
      row.getCell(1).font = { bold: true };
      row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIGHT_ARGB } }; });
      for (let i = 2; i <= ncol; i++) row.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIGHT_ARGB } };
    }
    let start = null, end = null;
    const gsum = numCols.map(() => 0);
    g.rows.forEach((vals) => {
      const row = writeData(vals);
      if (start == null) start = row.number;
      end = row.number;
      if (firstData == null) firstData = row.number;
      lastData = row.number;
      numCols.forEach((ci, k) => { gsum[k] += Number(vals[ci]) || 0; sums[k] += Number(vals[ci]) || 0; });
    });
    if (g.subtotalLabel) {
      const row = writeTotal(g.subtotalLabel,
        (ci) => (start == null ? "0" : `SUM(${colLetter(ci + 1)}${start}:${colLetter(ci + 1)}${end})`),
        (ci) => gsum[numCols.indexOf(ci)]);
      subtotalRefs.push(row.number);
    }
  });

  if (grandTotalLabel) {
    const row = writeTotal(grandTotalLabel,
      (ci) => {
        const L = colLetter(ci + 1);
        if (subtotalRefs.length) return subtotalRefs.map((r) => `${L}${r}`).join("+");
        return firstData == null ? "0" : `SUM(${L}${firstData}:${L}${lastData})`;
      },
      (ci) => sums[numCols.indexOf(ci)], LIGHT_ARGB);
    row.eachCell({ includeEmpty: true }, (cell) => { cell.border = { top: { style: "thin" }, bottom: { style: "double" } }; });
  }

  widths.forEach((w, i) => { ws.getColumn(i + 1).width = columns[i].width || w; });
  ws.views = [{ state: "frozen", ySplit: headerRow }];
  const lastRow = ws.lastRow ? ws.lastRow.number : headerRow;
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: Math.max(headerRow, lastData || headerRow), column: ncol } };
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return { ws, headerRow, lastRow };
}

// Writes a small label / value block (Summary sheets). rows: [{ cells: any[], bold?, num?: number[] (0-based cols), fill? }]
export function writeBlock(ws, rows) {
  rows.forEach((r) => {
    const row = ws.addRow(r.cells || []);
    (r.cells || []).forEach((v, i) => {
      const cell = row.getCell(i + 1);
      if (r.bold) cell.font = { bold: true };
      if (r.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: r.fill === "gray" ? GRAY_ARGB : r.fill } };
      if (typeof v === "number" || (v && typeof v === "object" && "formula" in v)) cell.numFmt = XL_NUM;
    });
    r.rowRef && r.rowRef(row.number);
  });
}

// "(1,234.56)" for negatives — PDF / screen text.
export const fmtAmt = (n) => {
  const v = r2(n);
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${s})` : s;
};

/**
 * Landscape table PDF with a header on every page, repeating column headings,
 * "Generated … by …" + "Page x of y" footer, gray header shading and a double-underlined grand total.
 *   columns: [{ header, type, width? (mm) }]; rows: any[][]; totalRow: any[] | null (strings or numbers)
 */
export function renderTablePdf(jsPDFCtor, { headerLines, columns, rows, totalRow, footerLeft, filename, format = "a4" }) {
  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const left = 10, right = 10;
  const headerH = 8 + headerLines.length * 4.6;
  const totalPagesExp = "{total_pages_count_string}";
  const cell = (c, v) => (c.type === "num" ? (v === "" || v == null ? "" : fmtAmt(v)) : (v == null ? "" : String(v)));
  const numIdx = columns.map((c, i) => (c.type === "num" ? i : -1)).filter((i) => i >= 0);
  const columnStyles = {};
  columns.forEach((c, i) => {
    columnStyles[i] = { halign: c.type === "num" ? "right" : "left", ...(c.width ? { cellWidth: c.width } : {}) };
  });

  doc.autoTable({
    head: [columns.map((c) => c.header)],
    body: rows.map((r) => columns.map((c, i) => cell(c, r[i]))),
    foot: totalRow ? [columns.map((c, i) => cell(c, totalRow[i]))] : undefined,
    showHead: "everyPage",
    showFoot: "lastPage",
    startY: headerH + 4,
    margin: { left, right, top: headerH + 4, bottom: 14 },
    theme: "plain",
    styles: { fontSize: 7.5, cellPadding: 1.4, overflow: "linebreak", valign: "top", textColor: 20, lineColor: [200, 200, 200] },
    headStyles: { fillColor: GRAY_RGB, textColor: 0, fontStyle: "bold", lineWidth: { bottom: 0.3 } },
    footStyles: { fillColor: [255, 255, 255], textColor: 0, fontStyle: "bold" },
    bodyStyles: { lineWidth: { bottom: 0.1 } },
    columnStyles,
    didParseCell: (d) => {
      if (d.section === "head" && numIdx.includes(d.column.index)) d.cell.styles.halign = "right";
      if (d.section === "foot" && numIdx.includes(d.column.index)) d.cell.styles.halign = "right";
    },
    didDrawCell: (d) => {
      if (d.section === "foot" && numIdx.includes(d.column.index) && d.cell.raw !== "") {
        const y = d.cell.y + d.cell.height - 0.6;
        doc.setDrawColor(0); doc.setLineWidth(0.2);
        doc.line(d.cell.x + 1, d.cell.y + 0.3, d.cell.x + d.cell.width - 1, d.cell.y + 0.3);
        doc.line(d.cell.x + 1, y, d.cell.x + d.cell.width - 1, y);
        doc.line(d.cell.x + 1, y + 0.7, d.cell.x + d.cell.width - 1, y + 0.7);
      }
    },
    didDrawPage: (d) => {
      let y = 10;
      headerLines.forEach((t, i) => {
        doc.setFont("helvetica", i === 0 ? "bold" : "normal");
        doc.setFontSize(i === 0 ? 11 : 8.5);
        doc.text(String(t), left, y, { maxWidth: pageW - left - right });
        y += i === 0 ? 5 : 4.2;
      });
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(90);
      doc.text(footerLeft || "", left, pageH - 6);
      doc.text(`Page ${d.pageNumber} of ${totalPagesExp}`, pageW - right, pageH - 6, { align: "right" });
      doc.setTextColor(0);
    },
  });
  if (typeof doc.putTotalPages === "function") doc.putTotalPages(totalPagesExp);
  doc.save(filename);
}

// Yields to the browser so a spinner can paint before a long synchronous build.
export const nextFrame = () => new Promise((r) => setTimeout(r, 30));

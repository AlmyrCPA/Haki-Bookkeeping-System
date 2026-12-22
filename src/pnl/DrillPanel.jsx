// Side panel listing the entries behind a statement amount. Rows open the source entry in its own book.
import React, { useEffect, useRef, useState } from "react";
import { FileDown, X } from "lucide-react";
import { fmtPlain, fmtParen } from "../BookkeepingApp";
import { newWorkbook, addReportSheet, downloadWorkbook, safeFilename } from "../reportExport";

export function DrillPanel({ title, groups, headerLines, fileBase, onClose, onOpenEntry }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [error, setError] = useState(null);
  useEffect(() => {
    const opener = document.activeElement;
    if (box.current) box.current.focus();
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); } };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (opener && opener.isConnected) opener.focus(); };
  }, []);

  const exportExcel = async () => {
    setError(null);
    try {
      const wb = await newWorkbook();
      groups.forEach((g, i) => addReportSheet(wb, groups.length > 1 ? g.label : "Entries", {
        headerLines: [...headerLines, title, `${g.title}  ·  Statement amount ${fmtParen(g.amount)}`],
        columns: [{ header: "Date", type: "date" }, { header: "Book", type: "text" }, { header: "Reference No.", type: "text" }, { header: "Customer / Supplier", type: "text" },
          { header: "Particulars", type: "text" }, { header: "Debit", type: "num" }, { header: "Credit", type: "num" }],
        groups: [{ rows: g.entries.map((p) => [p.date, p.source, p.ref || "", p.party || "", p.desc || "", p.debit || null, p.credit || null]) }],
        grandTotalLabel: "Total", labelCol: 4, emptyMessage: "No entries for this period",
      }));
      await downloadWorkbook(wb, safeFilename(fileBase) + ".xlsx");
    } catch (e) { console.error(e); setError("Couldn't generate the Excel file."); }
  };

  return (
    <div className="pnl-drill-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pnl-drill" role="dialog" aria-modal="true" aria-label={`Entries: ${title}`} tabIndex={-1} ref={box}>
        <div className="pnl-drill-head">
          <h2>{title}</h2>
          <button className="io-btn" onClick={exportExcel}><FileDown size={13} /> Export Excel</button>
          <button className="modal-close" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>
        {error && <div className="import-msg error">{error}</div>}
        {groups.map((g) => (
          <section key={g.key}>
            <div className="pnl-drill-sub"><span>{g.label ? <strong>{g.label}: </strong> : null}{g.title}</span><strong>{fmtParen(g.amount)}</strong></div>
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead><tr><th>Date</th><th>Book</th><th>Reference</th><th>Customer / Supplier</th><th>Particulars</th><th className="num-head">Debit</th><th className="num-head">Credit</th><th className="num-head">Balance</th></tr></thead>
                <tbody>
                  {g.entries.length === 0 && <tr><td colSpan={8} className="empty-row">No entries for this period.</td></tr>}
                  {g.entries.map((p) => (
                    <tr key={p.id} className="pnl-drill-row" tabIndex={0} title="Open this entry" onClick={() => onOpenEntry(p)} onKeyDown={(e) => { if (e.key === "Enter") onOpenEntry(p); }}>
                      <td>{p.date}</td><td>{p.source}</td><td>{p.ref || "—"}</td><td>{p.party || "—"}</td><td>{p.desc || "—"}</td>
                      <td className="num">{p.debit ? fmtPlain(p.debit) : "—"}</td><td className="num">{p.credit ? fmtPlain(p.credit) : "—"}</td><td className="num">{fmtParen(p.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={5} className="totals-label">Total</td><td className="num">{fmtPlain(g.debit)}</td><td className="num">{fmtPlain(g.credit)}</td><td className="num">{fmtParen(g.net)}</td></tr></tfoot>
              </table>
            </div>
            {g.difference !== 0 && <div className="pnl-drill-diff">These entries differ from the statement by {fmtParen(g.difference)}.</div>}
          </section>
        ))}
      </aside>
      <style>{`
        .pnl-drill-scrim { position: fixed; inset: 0; z-index: 55; background: var(--overlay); display: flex; justify-content: flex-end; }
        .pnl-drill { width: min(980px, 94vw); height: 100%; overflow-y: auto; background: var(--bg-surface-raised); color: var(--text-primary); box-shadow: var(--shadow-pop); padding: 18px 20px; outline: none; }
        .pnl-drill-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .pnl-drill-head h2 { font-family: 'Fraunces', serif; font-size: 17px; margin: 0; flex: 1; color: var(--text-heading); }
        .pnl-drill-sub { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; margin: 14px 0 8px; }
        .pnl-drill-row { cursor: pointer; }
        .pnl-drill-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
        .pnl-drill td { padding: 7px 8px; }
        .pnl-drill-diff { color: var(--negative); font-weight: 600; font-size: 12.5px; padding: 8px 2px; }
      `}</style>
    </div>
  );
}

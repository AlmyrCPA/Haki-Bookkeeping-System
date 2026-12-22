// The Download button on the Income Statement: Summary or Detailed, Excel or PDF.
import React, { useEffect, useRef, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";

export function ExportMenu({ detailedOnScreen, disabled, onExport }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const run = async (kind) => {
    setBusy(kind); setError(null);
    try { await onExport(kind, detail); setOpen(false); } catch (e) {
      console.error(e);
      setError(kind === "pdf" ? "Couldn't generate the PDF. It needs an internet connection the first time." : "Couldn't generate the Excel file.");
    }
    setBusy(null);
  };
  return (
    <div className="pnl-export" ref={box}>
      <button className="pnl-icon-btn" title="Export" aria-label="Export" aria-expanded={open} disabled={disabled} onClick={() => { setDetail(detailedOnScreen); setError(null); setOpen(!open); }}><FileDown size={15} /></button>
      {open && (
        <div className="pnl-export-menu">
          <label><input type="radio" name="pnl-detail" checked={!detail} onChange={() => setDetail(false)} /> <span><strong>Summary</strong><br />Net Sales and Cost of Goods Sold as single rows</span></label>
          <label><input type="radio" name="pnl-detail" checked={detail} onChange={() => setDetail(true)} /> <span><strong>Detailed</strong><br />With both breakdowns</span></label>
          <div className="pnl-export-actions">
            {[["xlsx", "Export Excel"], ["pdf", "Export PDF"]].map(([k, label]) => (
              <button key={k} className="io-btn" disabled={!!busy} onClick={() => run(k)}>{busy === k ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} {label}</button>
            ))}
          </div>
          {error && <div className="import-msg error">{error}</div>}
        </div>
      )}
    </div>
  );
}

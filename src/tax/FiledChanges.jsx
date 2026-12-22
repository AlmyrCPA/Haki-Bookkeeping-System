// The notices for a filed 1601-C: what changed since filing with the two ways to report it, and the earlier
// filing behind an amended return.
import React from "react";
import { fmtParen, num } from "../BookkeepingApp";
import { Notice } from "./shared";
import { monthName } from "./compTie";

export function FiledChanges({ changes, adjustments, onAmend, onAdjust }) {
  if (!changes.length) return null;
  const tax = (changes.find((c) => c.no === "27") || { diff: 0 }).diff;
  const adjusted = Math.round(adjustments.reduce((s, a) => s + a.amount, 0) * 100) / 100;
  const where = [...new Set(adjustments.map((a) => monthName(a.key)))].join(", ");
  return (
    <Notice>
      <strong>Records changed after filing.</strong> This page still shows the figures as filed.
      <div className="table-scroll"><table className="ledger-table c16-changes">
        <thead><tr><th>Item</th><th className="num-head">As filed</th><th className="num-head">Current records</th><th className="num-head">Difference</th></tr></thead>
        <tbody>{changes.map((c) => <tr key={c.no}><td>{c.no}</td><td className="num">{fmtParen(c.filed)}</td><td className="num">{fmtParen(c.now)}</td><td className="num">{fmtParen(c.diff)}</td></tr>)}</tbody>
      </table></div>
      {adjustments.length > 0 ? <div>{adjusted === tax ? `The tax difference is already adjusted in Schedule 1 of ${where}.` : `Schedule 1 of ${where} adjusts ${fmtParen(adjusted)}, but the tax difference is now ${fmtParen(tax)}. Correct that row.`}</div> : (
        <div className="c16-choices">
          <button className="io-btn" onClick={onAmend}>Start amended return</button>
          {tax !== 0 && <button className="io-btn" onClick={onAdjust}>Record prior-month adjustment</button>}
          <span>{tax ? "Choose one, not both." : "The tax didn't change, so a prior-month adjustment doesn't apply."}</span>
        </div>)}
    </Notice>
  );
}

export function EarlierFilings({ form, onCancel }) {
  const all = form.priorFilings || [];
  if (!all.length) return null;
  return (
    <Notice>
      {all.map((p, i) => <div key={p.id}>{i ? "Amended return" : "Original return"} filed {p.dateFiled || "(no date)"}{p.filedRef ? `, ${p.filedRef}` : ""}: item 27 {fmtParen(num(p.v.i27))}, item 36 {fmtParen(num(p.v.i36))}.</div>)}
      {!form.filed && <div className="c16-choices"><span>Item 28 came from the earlier filing. Check that it equals the tax paid, without penalties.</span><button className="io-btn" onClick={onCancel}>Cancel the amendment</button></div>}
    </Notice>
  );
}

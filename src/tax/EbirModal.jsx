// Download of a return as an eBIRForms draft: problems to fix, the figures in the file, then what to do with it.
import React, { useState } from "react";
import { FileDown, X } from "lucide-react";
import { Field, LabeledField, fmtParen, useOverlayClose } from "../BookkeepingApp";
import { Notice } from "./shared";

const PLACE = { company: "Open Company Details", "c16-sched": "Go to Schedule 1", "c16-header": "Go to the header", "c16-part2": "Go to Part II", "c16-employees": "Go to employees",
  "ewt-header": "Go to the header", "ewt-atc": "Go to the ATC rows", "ewt-part2": "Go to remittances", atc: "Open ATC Reference",
  "vat-header": "Go to the header", "vat-relief": "Go to Part I", "vat-part4": "Go to Part IV", "vat-part2": "Go to Part II", "vat-s1": "Go to Schedule 1", "vat-s2": "Go to Schedule 2", "vat-s3": "Go to Schedule 3", "vat-s4": "Go to Schedule 4",
  "pt-header": "Go to the header", "pt-relief": "Go to Part I", "pt-s1": "Go to Schedule 1", "pt-part2": "Go to Part II",
  "a16-header": "Go to the header", "a16-part1": "Go to Part I", "a16-part2": "Go to Part II", "a16-s1": "Go to Schedule 1", "a16-s2": "Go to Schedule 2",
  "iq-header": "Go to the header", "iq-part1": "Go to Part I", "iq-part2": "Go to Part II", "iq-part3": "Go to Part III", "iq-s1": "Go to Schedule 1", "iq-s2": "Go to Schedule 2", "iq-s3": "Go to Schedule 3", "iq-s4": "Go to Schedule 4",
  "ii-election": "Go to tax rate and deduction", "ii-s1": "Go to Schedule I", "ii-s2": "Go to Schedule II", "ii-s3": "Go to Schedule III", "ii-s4": "Go to Schedule IV",
  "an-header": "Go to the header", "an-election": "Go to type, ATC and tax rate", "an-part2": "Go to Part II", "an-s1": "Go to Schedule 1", "an-s2": "Go to Schedule 2", "an-s3": "Go to Schedule 3", "an-s5": "Go to Schedule 5", "an-s6": "Go to Schedule 6", "an-part6": "Go to Part VI", "an-part7": "Go to Part VII", "an-part9": "Go to Part IX",
  "rt-header": "Go to the header", "rt-part2": "Go to Part II", "rt-part4": "Go to Part IV", "rt-s2": "Go to Schedule II", "rt-s3a": "Go to Schedule IIIA", "rt-s4": "Go to Schedule IV", "rt-s5": "Go to Schedule V" };
export function EbirModal({ result, formName = "1601-C", version = "1601Cv2018", period, amended, amendNo, onAmendNo, onGo, onClose }) {
  const overlay = useOverlayClose(onClose);
  const [done, setDone] = useState(null);
  const { errors, warnings, draft } = result;
  const download = () => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(draft.content, (c) => c.charCodeAt(0))], { type: "application/octet-stream" })); // one byte per character, as eBIRForms saves it
    const a = document.createElement("a");
    a.href = url; a.download = draft.filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDone(draft.filename);
  };
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box" role="dialog" aria-label="eBIRForms draft file" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>eBIRForms draft: {formName}, {period}</h2><button className="modal-close" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
        <div className="modal-body sal-review">
          {done ? (<>
            <Notice tone="ok">Downloaded {done}. This doesn't file the return or mark it as filed.</Notice>
            <ol className="ebir-steps">
              <li>Open eBIRForms once with this client's TIN and save the profile, including the email address.</li>
              <li>Move the file to the <strong>savefile</strong> folder inside your eBIRForms folder, usually C:\eBIRForms\savefile. If a file with the same name is already there, back it up first. Replacing it loses that version.</li>
              <li>If the browser added (1) to the name, remove it. The name must be exactly <strong>{done}</strong>.</li>
              <li>In eBIRForms, enter the TIN, select the {version} return in the list and click View.</li>
              <li>Review, edit if needed, Validate, then Submit.</li>
            </ol>
            <p className="tx-note" style={{ padding: 0 }}>Don't use the eBIRForms import function. It accepts encrypted files only. Changes made in eBIRForms don't come back to Haki, so enter them here before you mark the return as filed.</p>
          </>) : (<>
            {errors.length > 0 && <><p><strong>Fix {errors.length === 1 ? "this" : `these ${errors.length}`} first:</strong></p>
              <ul className="ebir-list">{errors.map((e) => <li key={e.text}>{e.text} {e.place && <button className="tx-link" onClick={() => onGo(e.place)}>{PLACE[e.place]}</button>}</li>)}</ul></>}
            {amended && <LabeledField label="Which amendment is this?"><Field type="select" options={[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ value: n, label: `Amendment ${n} (V${n})` }))} value={amendNo} onChange={(v) => onAmendNo(v || 1)} /></LabeledField>}
            {draft && <><table className="ledger-table ebir-totals"><tbody>{draft.rows.map(([n, l, v]) => <tr key={n + l}><td>{n}</td><td>{l}</td><td className="num">{fmtParen(v)}</td></tr>)}</tbody></table>
              <p className="tx-note" style={{ padding: "8px 0" }}>File name: <strong>{draft.filename}</strong>.{!formName.startsWith("1604") && " Payment details and the tax agent are left blank, as in a new eBIRForms return."}{formName.startsWith("1604") && " It has the return only. Submit the alphalist separately with its DAT file."}</p></>}
            {warnings.map((w) => <Notice key={w}>{w}</Notice>)}
          </>)}
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onClose}>{done ? "Close" : "Cancel"}</button>
          {!done && <button className="primary-btn" disabled={!draft} onClick={download}><FileDown size={13} /> Download draft</button>}
        </div>
      </div>
    </div>
  );
}

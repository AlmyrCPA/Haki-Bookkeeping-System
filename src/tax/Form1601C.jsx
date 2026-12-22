// BIR Form 1601-C (January 2018 ENCS) — Monthly Remittance Return of Income Taxes Withheld on
// Compensation. Employees come from the Employees Record; their monthly figures roll up into Part II.
// Items 1 to 40 are worded as on page 1 of the filed form. Page 2 (Part IV, Schedule 1) hasn't been checked
// against the official file yet.
import React, { useMemo, useState } from "react";
import { FileText, Plus, Trash2, Copy, Users, Pencil, X } from "lucide-react";
import {
  Field, NumberField, SectionHeader, getAvailableYears, MONTHS, uid, num, round2, fmtPlain, fmtParen,
  useRowSelection, SelectAllCheckbox, RowCheckbox, SelectionBar, EntryModalShell, LabeledField, useOverlayClose, parseAppDate,
} from "../BookkeepingApp";
import {
  TaxStyle, makeCalc, useReturn, FormSection, ReturnStatusBar, BackgroundBlock, CompanyPrereqWarning, PaymentDetails,
  Declaration, companyInfo, monthKey, sectionBlock, infoBlock, paymentBlock, signatureBlock, useWorksheetExport,
  WorksheetButtons, ExportStatus, YearSelect, Notice, SubTabs,
} from "./shared";
import { employeeDisplayName, formatEmployeeTin, isMweRecord, employedDuring } from "./EmployeesRecord";
import { payOf, lineIsMwe, changeLines, snapshotOf, yearIssues } from "./salary";
import { SalaryEditModal, SalaryExcelBar } from "./MonthlySalaries";
import { CHECKS, checkMonth, tieBase } from "./compTie";
import { CompTieOut, PriorMonthModal, TieChip } from "./CompTieOut";
import { adjustmentsFor, cancelAmended, changesAfterFiling, figuresOf, isAsFiled, startAmended } from "./filed1601c";
import { EarlierFilings, FiledChanges } from "./FiledChanges";
import { total1604c } from "./AnnualInfo";
import { ebirDraft } from "./ebirMap";
import { EbirModal } from "./EbirModal";

export const LINE_FIELDS_1601C = [
  ["totalComp", "Total Compensation", "14"],
  ["mweBasic", "Statutory Minimum Wage (MWE)", "15"],
  ["mweOtherPay", "Holiday / OT / Night Diff / Hazard (MWE)", "16"],
  ["thirteenthOther", "13th Month Pay & Other Benefits", "17"],
  ["deMinimis", "De Minimis Benefits", "18"],
  ["mandatoryContrib", "SSS / GSIS / PHIC / HDMF & Union Dues", "19"],
  ["otherNonTax", "Other Non-Taxable Compensation", "20"],
  ["notSubjectToWht", "Taxable Comp. Not Subject to WHT", "23"],
  ["taxWithheld", "Tax Withheld", "25"],
];

export function computeLine1601c(l) {
  const totalNonTax = round2(num(l.mweBasic) + num(l.mweOtherPay) + num(l.thirteenthOther) + num(l.deMinimis) + num(l.mandatoryContrib) + num(l.otherNonTax));
  const taxable = round2(num(l.totalComp) - totalNonTax);
  const netTaxable = round2(taxable - num(l.notSubjectToWht));
  return { totalNonTax, taxable, netTaxable };
}

export function lineWarnings1601c(l, rec) {
  const c = computeLine1601c(l);
  const w = [];
  if (c.totalNonTax > num(l.totalComp) + 0.004) w.push("Non-taxable amounts exceed Total Compensation");
  const mwe = lineIsMwe(l, rec);
  if (l.pay && !mwe && !l.pay.below250k && c.taxable > 0) w.push("Below 250K isn't answered yet. Edit the salary to choose Yes or No");
  if (!mwe && (num(l.mweBasic) || num(l.mweOtherPay))) w.push("MWE columns used, but the record says SMW = No");
  if (mwe && num(l.taxWithheld) > 0) w.push("Minimum wage earner with tax withheld");
  if (num(l.taxWithheld) > 0 && c.netTaxable <= 0) w.push("Tax withheld with zero net taxable compensation");
  return w;
}

/* ------------------------------ Part IV, Schedule 1 ------------------------------ */

export const schedAdjustment = (r) => round2(num(r.shouldBeDue) - num(r.taxPaid));
export function schedIssues(r, all, year, monthIdx) {
  const w = [];
  const m = String(r.month || "").match(/^(0[1-9]|1[0-2])\/(20\d{2})$/);
  if (!m) w.push("Enter the month as MM/YYYY");
  else {
    if (Number(m[2]) * 12 + Number(m[1]) - 1 >= year * 12 + monthIdx) w.push("The month must be before this return's month");
    if (all.some((x) => x !== r && x.month === r.month)) w.push("This month is listed twice");
  }
  if (num(r.taxPaid) < 0 || num(r.shouldBeDue) < 0) w.push("Enter amounts of zero or more. The adjustment can be negative");
  if (r.datePaid && !parseAppDate(r.datePaid)) w.push("Date paid isn't a valid date");
  return w;
}

// The whole return's computation. Also used by the 1604-C (Part II monthly remittances, reconciliation).
export function compute1601c(form) {
  const c = makeCalc(form);
  const lines = form.lines || [];
  // Item 3 only says whether tax was withheld. Compensation is reported either way.
  const sum = (k) => round2(lines.reduce((s, l) => s + num(l[k]), 0));
  c.set("i14", sum("totalComp"));
  c.set("i15", sum("mweBasic"));
  c.set("i16", sum("mweOtherPay"));
  c.set("i17", sum("thirteenthOther"));
  c.set("i18", sum("deMinimis"));
  c.set("i19", sum("mandatoryContrib"));
  c.set("i20", sum("otherNonTax"));
  c.set("i21", c.v.i15 + c.v.i16 + c.v.i17 + c.v.i18 + c.v.i19 + c.v.i20);
  c.set("i22", c.v.i14 - c.v.i21);
  c.set("i23", sum("notSubjectToWht"));
  c.set("i24", c.v.i22 - c.v.i23);
  c.set("i25", sum("taxWithheld"));
  // Schedule 1 total. Amounts typed into item 26 before the schedule existed still count until removed.
  c.set("sched", (form.sched || []).reduce((s, r) => s + schedAdjustment(r), 0));
  c.set("i26", c.v.sched + c.m("i26"));
  c.set("i27", c.v.i25 + c.v.i26);
  c.set("i28", c.t("amended") === "Yes" ? c.m("i28") : 0);
  c.set("i29", c.m("i29"));
  c.set("i30", c.v.i28 + c.v.i29);
  c.set("i31", c.v.i27 - c.v.i30);
  c.man("i32"); c.man("i33"); c.man("i34");
  c.set("i35", c.v.i32 + c.v.i33 + c.v.i34);
  c.set("i36", c.v.i31 + c.v.i35);
  return c;
}

export const due1601c = (year, monthIdx) => (monthIdx === 11 ? new Date(year + 1, 0, 25) : new Date(year, monthIdx + 1, 10));

const TREATY_OPTIONS = ["Special Law", "International Tax Treaty", "Special Law and International Tax Treaty"]; // the choices in eBIRForms
function sections1601c(c, form, info) {
  const amended = c.t("amended") === "Yes";
  const treaty = c.t("taxReliefSpecify");
  return {
    header: {
      title: "Return Header (items 1 to 5)", lines: [
        { no: "1", label: "For the Month (MM/YYYY)", k: "_month", t: "ro", text: info.monthLabel },
        { no: "2", label: "Amended Return?", k: "amended", t: "yesno", dflt: "No" },
        { no: "3", label: "Any Taxes Withheld?", k: "anyTaxWithheld", t: "select", opts: ["Yes", "No"], dflt: info.defaultAnyTax },
        { no: "4", label: "Number of Sheet/s Attached", k: "sheetsAttached", t: "int" },
        { no: "5", label: "ATC", k: "_atc", t: "ro", text: info.atc },
      ],
    },
    relief: {
      title: "Part I – Tax Relief", lines: [
        { no: "13", label: "Are there payees availing of tax relief under Special Law or International Tax Treaty?", k: "taxRelief", t: "yesno", dflt: "No" },
        { no: "13A", label: "If yes, specify", k: "taxReliefSpecify", t: "select", opts: [...new Set([...TREATY_OPTIONS, treaty].filter(Boolean))], hide: c.t("taxRelief") !== "Yes" },
      ],
    },
    part2: {
      title: "Part II – Computation of Tax", lines: [
        { no: "14", label: "Total Amount of Compensation", k: "i14", t: "calc" },
        { heading: "Less: Non-Taxable / Exempt Compensation" },
        { no: "15", label: "Statutory Minimum Wage for Minimum Wage Earners (MWEs)", k: "i15", t: "calc" },
        { no: "16", label: "Holiday Pay, Overtime Pay, Night Shift Differential Pay, Hazard Pay (for MWEs only)", k: "i16", t: "calc" },
        { no: "17", label: "13th Month Pay and Other Benefits", k: "i17", t: "calc" },
        { no: "18", label: "De Minimis Benefits", k: "i18", t: "calc" },
        { no: "19", label: "SSS, GSIS, PHIC, HDMF Mandatory Contributions & Union Dues (employee's share only)", k: "i19", t: "calc" },
        { no: "20", label: "Other Non-Taxable Compensation (specify)", k: "i20", t: "calc" },
        { no: "", label: "Item 20: specify", k: "i20Specify", t: "text", dflt: info.other20, hide: !c.v.i20 && !c.t("i20Specify") },
        { no: "21", label: "Total Non-Taxable Compensation (Sum of Items 15 to 20)", k: "i21", t: "calc", strong: true, f: (ref) => `${ref("i15")}+${ref("i16")}+${ref("i17")}+${ref("i18")}+${ref("i19")}+${ref("i20")}` },
        { no: "22", label: "Total Taxable Compensation (Item 14 Less Item 21)", k: "i22", t: "calc", f: (ref) => `${ref("i14")}-${ref("i21")}` },
        { no: "23", label: "Less: Taxable compensation not subject to withholding tax (for employees, other than MWEs, receiving P250,000 & below for the year)", k: "i23", t: "calc" },
        { no: "24", label: "Net Taxable Compensation (Item 22 Less Item 23)", k: "i24", t: "calc", strong: true, f: (ref) => `${ref("i22")}-${ref("i23")}` },
        { no: "25", label: "Total Taxes Withheld", k: "i25", t: "calc", strong: true },
        { no: "26", label: "Add/(Less): Adjustment of Taxes Withheld from Previous Month/s (From Part IV-Schedule 1, Item 4)", k: "i26", t: "calc", note: c.m("i26") ? "Includes an amount typed without a schedule. See Part IV." : null },
        { no: "27", label: "Taxes Withheld for Remittance (Sum of Items 25 and 26)", k: "i27", t: "calc", strong: true, f: (ref) => `${ref("i25")}+${ref("i26")}` },
        { no: "28", label: "Less: Tax Remitted in Return Previously Filed, if this is an amended return", k: "i28", t: "man", dis: !amended },
        { no: "29", label: "Other Remittances Made (specify)", k: "i29", t: "man" },
        { no: "", label: "Item 29: specify", k: "i29Specify", t: "text", hide: !c.v.i29 && !c.t("i29Specify") },
        { no: "30", label: "Total Tax Remittances Made (Sum of Items 28 and 29)", k: "i30", t: "calc", f: (ref) => `${ref("i28")}+${ref("i29")}` },
        { no: "31", label: "Tax Still Due/(Over-remittance) (Item 27 Less Item 30)", k: "i31", t: "calc", due: true, f: (ref) => `${ref("i27")}-${ref("i30")}` },
        { heading: "Add: Penalties" },
        { no: "32", label: "Surcharge", k: "i32", t: "man" },
        { no: "33", label: "Interest", k: "i33", t: "man" },
        { no: "34", label: "Compromise", k: "i34", t: "man" },
        { no: "35", label: "Total Penalties (Sum of Items 32 to 34)", k: "i35", t: "calc", f: (ref) => `${ref("i32")}+${ref("i33")}+${ref("i34")}` },
        { no: "36", label: "TOTAL AMOUNT STILL DUE/(Over-remittance) (Sum of Items 31 and 35)", k: "i36", t: "calc", strong: true, due: true, f: (ref) => `${ref("i31")}+${ref("i35")}` },
      ],
    },
  };
}

// Figures that come straight from the employees' monthly records, and the line field behind each.
const ITEM_FIELD = { ...Object.fromEntries(LINE_FIELDS_1601C.map(([k, , n]) => ["i" + n, k])) };

function ItemEmployeesModal({ item, lines, recById, total, filed, onEdit, onClose }) {
  const overlay = useOverlayClose(onClose);
  const k = ITEM_FIELD[item.k];
  const rows = lines.filter((l) => num(l[k])).map((l) => ({ l, rec: recById.get(l.employeeId) })).sort((a, b) => employeeDisplayName(a.rec).localeCompare(employeeDisplayName(b.rec)));
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Item ${item.no}`}>
        <div className="modal-head"><h2>Item {item.no}: {item.label.replace(/ \((Sum|for employees).*$/, "")}</h2><button className="modal-close" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
        <div className="modal-body sal-review">
          {filed != null && num(filed) !== num(total) && <Notice>These are the current records. The return was filed with {fmtParen(num(filed))}.</Notice>}
          <div className="table-scroll"><table className="ledger-table">
            <thead><tr><th>Employee</th><th>TIN</th><th className="num-head">Amount</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={4} className="empty-row">No employee has an amount here this month.</td></tr>}
              {rows.map(({ l, rec }) => <tr key={l.id}><td>{rec ? employeeDisplayName(rec) : "Employee record deleted"}</td><td>{rec ? formatEmployeeTin(rec.tin) : ""}</td><td className="num">{fmtParen(num(l[k]))}</td>
                <td>{rec && <button className="tx-link" onClick={() => onEdit(l.employeeId)}>Edit salary</button>}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={2} className="totals-label">Total ({rows.length} of {lines.length} employees)</td><td className="num">{fmtParen(total)}</td><td></td></tr></tfoot>
          </table></div>
        </div>
        <div className="modal-foot"><button className="btn-outline" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

const typeMonth = (raw) => { const d = String(raw).replace(/\D/g, "").slice(0, 6); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const SCHED_HEAD = ["Previous Month (MM/YYYY)", "Date Paid (MM/DD/YYYY)", "Drawee Bank/Agency", "Number", "Tax Paid (excluding penalties)", "Should Be Tax Due", "Adjustment"];

function AdjustmentSchedule({ rt, calc, year, monthIdx }) {
  const rows = rt.form.sched || [];
  const typed = calc.m("i26");
  const write = (fn) => rt.update((cur) => ({ ...cur, sched: fn(cur.sched || []) }));
  const set = (id, k, v) => write((s) => s.map((r) => (r.id === id ? { ...r, [k]: v } : r)));
  return (
    <div className="tx-card" id="c16-sched">
      <div className="tx-card-head"><span>Part IV – Schedule 1: Adjustment of Taxes Withheld from Previous Month/s</span>
        <button className="io-btn" onClick={() => write((s) => [...s, { id: uid() }])}><Plus size={13} /> Add month</button></div>
      <div className="table-scroll">
        <table className="tx-form c16-sched">
          <thead><tr><th></th>{SCHED_HEAD.map((h, i) => <th key={h} className={i > 3 ? "num-head" : ""}>{h}</th>)}<th></th></tr></thead>
          <tbody>
            {!rows.length && !typed && <tr><td colSpan={9} className="tx-note">No adjustments from previous months.</td></tr>}
            {typed !== 0 && <tr><td></td><td colSpan={6}>Amount typed in item 26, no schedule. {rows.length > 0 && <span className="tx-amber">Remove it if the rows below already cover it.</span>}</td><td className="num">{fmtParen(typed)}</td>
              <td><button className="tx-icon-btn" title="Remove the typed amount" aria-label="Remove the typed amount" onClick={() => rt.setM("i26", "")}><Trash2 size={13} /></button></td></tr>}
            {rows.map((r, i) => {
              const issues = schedIssues(r, rows, year, monthIdx);
              return (
                <React.Fragment key={r.id}>
                  <tr>
                    <td className="tx-no">{i + 1}</td>
                    <td><Field value={r.month} onChange={(v) => set(r.id, "month", typeMonth(v))} placeholder="MM/YYYY" /></td>
                    <td><Field type="date" value={r.datePaid} onChange={(v) => set(r.id, "datePaid", v)} /></td>
                    <td><Field value={r.bank} onChange={(v) => set(r.id, "bank", v)} /></td>
                    <td><Field value={r.number} onChange={(v) => set(r.id, "number", v)} /></td>
                    <td className="num"><NumberField value={r.taxPaid} onChange={(v) => set(r.id, "taxPaid", v)} align="right" /></td>
                    <td className="num"><NumberField value={r.shouldBeDue} onChange={(v) => set(r.id, "shouldBeDue", v)} align="right" /></td>
                    <td className="num">{fmtParen(schedAdjustment(r))}</td>
                    <td><button className="tx-icon-btn" title="Remove this month" aria-label={`Remove schedule row ${i + 1}`} onClick={() => write((s) => s.filter((x) => x.id !== r.id))}><Trash2 size={13} /></button></td>
                  </tr>
                  {issues.length > 0 && <tr><td></td><td colSpan={8} className="tx-amber">{issues.join(". ")}.</td></tr>}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot><tr className="tx-strong"><td className="tx-no">4</td><td colSpan={6}>Total Adjustment (to Item 26)</td><td className="num">{fmtParen(calc.v.i26)}</td><td></td></tr></tfoot>
        </table>
      </div>
    </div>
  );
}

const DECLARATION_1601C = "I/We declare under the penalties of perjury that this remittance return, and all its attachments, have been made in good faith, verified by me/us, and to the best of my/our knowledge and belief, is true and correct, pursuant to the provisions of the National Internal Revenue Code, as amended, and the regulations issued under authority thereof. Further, I give my consent to the processing of my information as contemplated under the Data Privacy Act of 2012 (R.A. No. 10173) for legitimate and lawful purposes. (If Authorized Representative, attach authorization letter)";

function EmployeePickerModal({ candidates, onCancel, onPick }) {
  const [picked, setPicked] = useState(new Set());
  const [q, setQ] = useState("");
  const list = candidates.filter((e) => `${employeeDisplayName(e)} ${e.tin} ${e.empNo}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <EntryModalShell title="Add employees" submitLabel={`Add ${picked.size || ""}`.trim()} onCancel={onCancel} onSubmit={() => picked.size && onPick([...picked])}>
      <LabeledField label="Search" wide><Field value={q} onChange={setQ} placeholder="Name, TIN or employee no." /></LabeledField>
      <div className="table-scroll" style={{ maxHeight: 360 }}>
        <table className="ledger-table">
          <thead><tr><th></th><th>Employee</th><th>TIN</th><th>MWE</th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={4} className="empty-row">No active employees left to add for this month.</td></tr>}
            {list.map((e) => (
              <tr key={e.id} onClick={() => toggle(e.id)} style={{ cursor: "pointer" }}>
                <td className="text-center"><input type="checkbox" className="row-check" checked={picked.has(e.id)} readOnly /></td>
                <td>{employeeDisplayName(e)}</td><td>{formatEmployeeTin(e.tin)}</td><td>{isMweRecord(e) ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </EntryModalShell>
  );
}

const newLine = (rec, copyFrom) => {
  const mwe = isMweRecord(rec) ? "Y" : "N";
  // Copy keeps the regular pay; one-off 13th month / other benefits and the tax withheld are left for the user.
  const pay = copyFrom ? { ...payOf(copyFrom, rec), benefits: 0, tax: 0, days: 0 } : { basic: num(rec.defaultMonthlyBasic), mwe };
  return { id: uid(), employeeId: rec.id, pay };
};

export function Form1601CPage({ data, setData, postings, onNavigate, onOpenEntry, ui: savedUi, setUi }) {
  const now = new Date();
  const ui = { year: now.getFullYear(), monthIdx: now.getMonth(), view: "return", check: "A", month: null, ...(savedUi || {}) };
  const { year, monthIdx } = ui;
  const setYear = (v) => setUi({ year: v, month: null });
  const setMonthIdx = (v) => setUi({ monthIdx: v });
  const base = useMemo(() => tieBase(data, postings), [data, postings]);
  const tie = checkMonth(base, CHECKS[0], year * 12 + monthIdx);
  const isTie = ui.view === "tie";
  const key = monthKey(year, monthIdx);
  const rt = useReturn(data, setData, "form1601c", key, { lines: [] });
  const form = rt.form;
  const info0 = companyInfo(data);
  const records = data.employeeRecords || [];
  const recById = useMemo(() => new Map(records.map((e) => [e.id, e])), [records]);
  const lines = form.lines || [];
  const asFiled = isAsFiled(form);
  const live = useMemo(() => compute1601c(form), [form]);
  // A filed month shows, prints and exports its filed figures.
  const calc = useMemo(() => (asFiled ? { ...live, v: figuresOf(form) } : live), [live, form, asFiled]);
  const totalTax = num(calc.v.i25);
  const info = {
    monthLabel: `${String(monthIdx + 1).padStart(2, "0")}/${year}`,
    atc: info0.category === "Government" ? "WW020" : "WW010",
    defaultAnyTax: totalTax > 0 ? "Yes" : "No",
    other20: [...new Set(lines.filter((l) => num(l.otherNonTax)).map((l) => String(l.otherNonTaxSpecify || "").trim()).filter(Boolean))].join(", "),
  };
  const secs = sections1601c(calc, form, info);
  const anyTax = calc.t("anyTaxWithheld", info.defaultAnyTax);
  const sel = useRowSelection();
  const [picker, setPicker] = useState(false);
  const [editId, setEditId] = useState(null);
  const [openItem, setOpenItem] = useState(null);
  const [ebir, setEbir] = useState(false);
  const [prior, setPrior] = useState(false);
  const goTo = (id) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  // On screen: items 2 and 3 are set in the toolbar, and sourced figures open the records behind them.
  const headerView = { ...secs.header, lines: secs.header.lines.map((l) => (l.k === "amended" ? { ...l, t: "ro", text: calc.t("amended", "No") } : l.k === "anyTaxWithheld" ? { ...l, t: "ro", text: anyTax } : l)) };
  const part2View = { ...secs.part2,
    headRight: <button className="tx-link" onClick={() => goTo("c16-employees")}>Employees and amounts ({lines.length})</button>,
    lines: secs.part2.lines.map((l) => (asFiled && l.t === "man" ? { ...l, dis: true } : ITEM_FIELD[l.k] && l.t === "calc" ? { ...l, onOpen: () => setOpenItem(l), openTitle: "Show the employees behind this amount" }
      : l.k === "i26" ? { ...l, onOpen: () => goTo("c16-sched"), openTitle: "Go to Schedule 1" } : l)) };
  const issues = useMemo(() => yearIssues(data, year, monthIdx), [data.form1601c, data.compLimits, year, monthIdx]);
  const changedAfter = useMemo(() => changesAfterFiling(form), [form]);

  const monthStart = new Date(year, monthIdx, 1), monthEndD = new Date(year, monthIdx + 1, 0);
  const inMonth = new Set(lines.map((l) => l.employeeId));
  // Inactive records stay pickable for the months before their separation date.
  const candidates = records.filter((e) => (e.active !== "No" || e.dateSeparated) && employedDuring(e, monthStart, monthEndD) && !inMonth.has(e.id));
  const setLines = (fn) => setData((d) => changeLines(d, key, fn));
  const addEmployees = (ids) => { setLines((ls) => [...ls, ...ids.map((id) => newLine(recById.get(id)))]); setPicker(false); };
  const prevKey = monthIdx === 0 ? monthKey(year - 1, 11) : monthKey(year, monthIdx - 1);
  const prevLines = ((data.form1601c || {})[prevKey] || {}).lines || [];
  const copyPrev = () => setLines((ls) => {
    const have = new Set(ls.map((l) => l.employeeId));
    return [...ls, ...prevLines.filter((l) => !have.has(l.employeeId) && recById.has(l.employeeId) && employedDuring(recById.get(l.employeeId), monthStart, monthEndD)).map((l) => newLine(recById.get(l.employeeId), l))];
  });
  const setCell = (id, k, v) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, [k]: v } : l));
  const removeSelected = () => { setLines((ls) => ls.filter((l) => !sel.selected.has(l.id))); sel.clear(); };

  const tot = (k) => round2(lines.reduce((s, l) => s + num(l[k]), 0));
  const totC = lines.reduce((a, l) => { const c = computeLine1601c(l); return { nt: a.nt + c.totalNonTax, tx: a.tx + c.taxable, net: a.net + c.netTaxable }; }, { nt: 0, tx: 0, net: 0 });

  const due = due1601c(year, monthIdx);
  const exp = useWorksheetExport(() => ({
    title: "BIR Form No. 1601-C — Monthly Remittance Return of Income Taxes Withheld on Compensation",
    version: "January 2018 (ENCS)", formNo: "1601-C", period: `For the month of ${MONTHS[monthIdx]} ${year}`, company: info0,
    blocks: [
      sectionBlock(secs.header, calc, { m: { anyTaxWithheld: info.defaultAnyTax, ...(form.m || {}) } }),
      infoBlock("Part I – Background Information", bgItems(info0)),
      sectionBlock(secs.relief, calc, form),
      sectionBlock(secs.part2, calc, form),
      paymentBlock(form, "Part III – Details of Payment (items 37 to 40)"),
      { type: "table", title: "Part IV – Schedule 1: Adjustment of Taxes Withheld from Previous Month/s", head: SCHED_HEAD,
        body: [...(calc.m("i26") ? [["Typed, no schedule", "", "", "", "", "", calc.m("i26")]] : []), ...(form.sched || []).map((r) => [r.month || "", r.datePaid || "", r.bank || "", r.number || "", num(r.taxPaid), num(r.shouldBeDue), schedAdjustment(r)])],
        foot: ["Total (to Item 26)", "", "", "", "", "", calc.v.i26], numCols: [4, 5, 6] },
      { type: "table", title: `Annex: Employees' compensation for the month${changedAfter.length ? " (current records, changed after filing)" : ""}`, sheet: "Employees", small: true,
        head: ["Employee", "TIN", ...LINE_FIELDS_1601C.slice(0, 7).map(([, h, n]) => `${h} (${n})`), "Total Non-Taxable (21)", "Taxable (22)", "Not Subj. to WHT (23)", "Net Taxable (24)", "Tax Withheld (25)"],
        body: lines.map((l) => { const rec = recById.get(l.employeeId); const c = computeLine1601c(l); return [employeeDisplayName(rec), formatEmployeeTin(rec && rec.tin), ...LINE_FIELDS_1601C.slice(0, 7).map(([k]) => num(l[k])), c.totalNonTax, c.taxable, num(l.notSubjectToWht), c.netTaxable, num(l.taxWithheld)]; }),
        foot: ["TOTAL", "", ...LINE_FIELDS_1601C.slice(0, 7).map(([k]) => tot(k)), round2(totC.nt), round2(totC.tx), tot("notSubjectToWht"), round2(totC.net), tot("taxWithheld")],
        numCols: Array.from({ length: 12 }, (_, i) => i + 2), landscape: true },
    ],
    signature: signatureBlock(data), filename: `${info0.tin9 || "TIN"}_1601C_${String(monthIdx + 1).padStart(2, "0")}${year}_worksheet.pdf`,
  }));

  return (
    <div>
      <TaxStyle />
      <SectionHeader icon={FileText} title="BIR Form 1601-C" subtitle="Monthly Remittance Return of Income Taxes Withheld on Compensation (January 2018 ENCS). Download a draft for eBIRForms, or a worksheet for eFPS."
        right={<div className="header-actions"><button className="io-btn accent" onClick={() => setEbir(true)}><FileText size={13} /> Download eBIRForms File</button><WorksheetButtons hook={exp} /></div>} />
      <ExportStatus status={exp.status} />
      <CompanyPrereqWarning data={data} onNavigate={onNavigate} fields={[["tin", "TIN"], ["rdo", "RDO Code"], ["address", "Registered Address"], ["zipCode", "ZIP"], ["contactNumber", "Contact Number"], ["email", "Email Address"], ["withholdingCategory", "Category of Withholding Agent"], ["authorizedSignatory", "Authorized Signatory"]]} />
      <SubTabs tabs={[["return", "Return"], ["tie", "GL Tie-out"]]} value={ui.view} onChange={(v) => setUi({ view: v })} />
      <div className="pnl-shell c16-shell">
      <div className="pnl-toolbar">
      {isTie ? <YearSelect years={getAvailableYears(data)} value={year} onChange={setYear} /> : <ReturnStatusBar extra={<TieChip status={tie.status} variance={tie.variance} onClick={() => setUi({ view: "tie", check: "A", month: tie.status === "variance" ? monthIdx : null })} />} rt={rt} dueDefault={due} dueNote={monthIdx === 11 ? "December: January 25 · verify" : "verify weekends / holidays / eFPS"}
        onFiled={() => rt.patch({ filedSnapshot: snapshotOf(form) })} onUnfiled={() => rt.patch({ filedSnapshot: null })}
        confirmFiled={<>Item 14 ({fmtParen(calc.v.i14)}), item 25 ({fmtParen(calc.v.i25)}) and item 36 ({fmtParen(calc.v.i36)}) match the submitted return. If you changed anything in eBIRForms, enter it here first.</>}>
        <select className="io-select" aria-label="Month" value={monthIdx} onChange={(e) => setMonthIdx(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
        <YearSelect years={getAvailableYears(data)} value={year} onChange={setYear} />
        <label className="c16-ctl">Amended Return <select className="io-select" disabled={asFiled} value={calc.t("amended", "No")} onChange={(e) => rt.setM("amended", e.target.value)}><option>No</option><option>Yes</option></select></label>
        <label className="c16-ctl">Any Taxes Withheld <select className="io-select" disabled={asFiled} value={anyTax} onChange={(e) => rt.setM("anyTaxWithheld", e.target.value)}><option>No</option><option>Yes</option></select></label>
      </ReturnStatusBar>}
      </div>
      <div className="pnl-card c16-body">
      {isTie ? <CompTieOut data={data} setData={setData} base={base} year={year} ui={ui} setUi={setUi} onOpenEntry={onOpenEntry} total1604c={total1604c(data, year)} /> : <>
      <div className="pnl-card-head">
        <div className="pnl-card-title">1601-C: {MONTHS[monthIdx]} {year}</div>
        <div className="pnl-company">{info0.name || "Company name not set"}</div>
        <div className="pnl-currency">Total amount still due/(over-remittance), item 36: <strong>{fmtParen(calc.v.i36)}</strong></div>
      </div>
      <FiledChanges changes={changedAfter} adjustments={adjustmentsFor(data, key)} onAmend={() => rt.update(startAmended)} onAdjust={() => setPrior(true)} />
      <EarlierFilings form={form} onCancel={() => rt.update(cancelAmended)} />
      {calc.t("amended") === "Yes" && !asFiled && !(form.priorFilings || []).length && <Notice>Amended return: enter the tax remitted in the return previously filed in item 28.</Notice>}
      {anyTax === "No" && calc.v.i25 > 0 && <Notice>Any Taxes Withheld is No, but item 25 has tax withheld. Change it to Yes.</Notice>}
      {anyTax === "Yes" && lines.length > 0 && !(calc.v.i25 > 0) && <Notice>Any Taxes Withheld is Yes, but item 25 is zero. eBIRForms rejects that. Change it to No.</Notice>}
      <div id="c16-header"><FormSection section={headerView} calc={calc} rt={rt} /></div>
      <BackgroundBlock items={bgItems(info0)} onNavigate={onNavigate} />
      <FormSection section={secs.relief} calc={calc} rt={rt} />
      <div id="c16-part2"><FormSection section={part2View} calc={calc} rt={rt} /></div>
      <Declaration data={data} rt={rt} text={DECLARATION_1601C} signatoryLabel={info0.indiv ? "Signature over Printed Name of Taxpayer/Authorized Representative/Tax Agent" : "Signature over Printed Name of President/Vice President/Authorized Officer or Representative/Tax Agent"} />
      <PaymentDetails rt={rt} title="Part III – Details of Payment (items 37 to 40)" firstItem={37} amountDue={calc.v.i36} />
      <fieldset className="c16-lock" disabled={asFiled}><AdjustmentSchedule rt={rt} calc={calc} year={year} monthIdx={monthIdx} /></fieldset>

      <div className="tx-card" id="c16-employees">
        <div className="tx-card-head">
          <span>Employees' compensation for the month</span>
          <div className="io-toolbar">
            <button className="io-btn" onClick={() => setPicker(true)}><Plus size={13} /> Add employee</button>
            <button className="io-btn" onClick={() => addEmployees(candidates.map((e) => e.id))} disabled={!candidates.length}><Users size={13} /> Add all active employees ({candidates.length})</button>
            <button className="io-btn" onClick={copyPrev} disabled={!prevLines.length} title="Copies the employee list and pay of the previous month. Tax withheld is left blank."><Copy size={13} /> Copy lines from previous month</button>
          </div>
        </div>
        <div className="tx-note"><SalaryExcelBar data={data} setData={setData} year={year} monthIdx={monthIdx} /></div>
        {records.length === 0 && <div className="tx-note">No employees yet. Add them in Setup → Employees Record. {onNavigate && <button className="tx-link" onClick={() => onNavigate("employeerecords")}>Open Employees Record</button>}</div>}
        {sel.selected.size > 0 && <SelectionBar count={sel.selected.size} onClear={sel.clear}><button className="io-btn danger" onClick={removeSelected}><Trash2 size={13} /> Remove selected</button></SelectionBar>}
        <div className="table-scroll">
          <table className="ledger-table tx-table">
            <thead><tr>
              <th style={{ width: 32 }}><SelectAllCheckbox ids={lines.map((l) => l.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{ minWidth: 200 }}>Employee</th><th>TIN</th>
              {LINE_FIELDS_1601C.slice(0, 7).map(([k, h, n]) => <th key={k} className="num-head" style={{ minWidth: 120 }} title={`Feeds item ${n}`}>{h} <span className="tx-pill">{n}</span></th>)}
              <th className="num-head">Total Non-Taxable</th><th className="num-head">Taxable Comp.</th>
              <th className="num-head" style={{ minWidth: 120 }}>Not Subj. to WHT <span className="tx-pill">23</span></th>
              <th className="num-head">Net Taxable</th>
              <th className="num-head" style={{ minWidth: 120 }}>Tax Withheld <span className="tx-pill">25</span></th>
            </tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={15} className="empty-row">No employees on this month's return yet.</td></tr>}
              {lines.map((l) => {
                const rec = recById.get(l.employeeId);
                const c = computeLine1601c(l);
                const warns = lineWarnings1601c(l, rec);
                return (
                  <tr key={l.id} className={sel.selected.has(l.id) ? "row-selected" : ""}>
                    <td className="text-center"><RowCheckbox id={l.id} selected={sel.selected} toggle={sel.toggle} /></td>
                    <td className="wrap">{rec ? employeeDisplayName(rec) : <span className="tx-amber">Employee record deleted</span>}{rec && lineIsMwe(l, rec) && <span className="tx-pill">MWE</span>}{l.pay && rec && <button className="tx-icon-btn" title="Edit salary" aria-label={`Edit salary, ${employeeDisplayName(rec)}`} onClick={() => setEditId(l.employeeId)}><Pencil size={12} /></button>}
                      {[...warns, ...(issues.get(l.employeeId) || [])].map((w) => <div key={w} className="tx-amber">⚠ {w}</div>)}
                      {!l.pay && num(l.otherNonTax) !== 0 && <div style={{ maxWidth: 220 }}><Field value={l.otherNonTaxSpecify} onChange={(v) => setCell(l.id, "otherNonTaxSpecify", v)} placeholder="Other non-taxable: specify" /></div>}
                    </td>
                    <td>{rec ? formatEmployeeTin(rec.tin) : ""}</td>
                    {LINE_FIELDS_1601C.slice(0, 7).map(([k]) => (l.pay ? <td key={k} className="num">{fmtPlain(num(l[k]))}</td> : <td key={k}><NumberField value={l[k]} onChange={(v) => setCell(l.id, k, v)} align="right" /></td>))}
                    <td className="num">{fmtPlain(c.totalNonTax)}</td>
                    <td className="num">{fmtParen(c.taxable)}</td>
                    {l.pay ? <td className="num">{fmtPlain(num(l.notSubjectToWht))}</td> : <td><NumberField value={l.notSubjectToWht} onChange={(v) => setCell(l.id, "notSubjectToWht", v)} align="right" /></td>}
                    <td className="num">{fmtParen(c.netTaxable)}</td>
                    {l.pay ? <td className="num">{fmtPlain(num(l.taxWithheld))}</td> : <td><NumberField value={l.taxWithheld} onChange={(v) => setCell(l.id, "taxWithheld", v)} align="right" /></td>}
                  </tr>
                );
              })}
            </tbody>
            {lines.length > 0 && (
              <tfoot><tr>
                <td colSpan={3} className="totals-label">Totals ({lines.length})</td>
                {LINE_FIELDS_1601C.slice(0, 7).map(([k]) => <td key={k} className="num">{fmtPlain(tot(k))}</td>)}
                <td className="num">{fmtPlain(totC.nt)}</td><td className="num">{fmtParen(totC.tx)}</td>
                <td className="num">{fmtPlain(tot("notSubjectToWht"))}</td><td className="num">{fmtParen(totC.net)}</td><td className="num">{fmtPlain(tot("taxWithheld"))}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>

      </>}
      </div>
      </div>
      <style>{C16_STYLE}</style>
      {ebir && <EbirModal result={ebirDraft({ data, form, calc, year, monthIdx, anyTax, other20: info.other20, tie, changedAfter: changedAfter.length > 0 })} period={`${MONTHS[monthIdx]} ${year}`}
        amended={calc.t("amended") === "Yes"} amendNo={calc.t("amendNo", 1)} onAmendNo={(v) => rt.setM("amendNo", v)} onClose={() => setEbir(false)}
        onGo={(place) => { setEbir(false); if (place === "company") onNavigate("company"); else { setUi({ view: "return" }); setTimeout(() => goTo(place), 60); } }} />}
      {openItem && !editId && <ItemEmployeesModal item={openItem} lines={lines} recById={recById} total={live.v[openItem.k]} filed={asFiled ? calc.v[openItem.k] : null} onEdit={setEditId} onClose={() => setOpenItem(null)} />}
      {editId && <SalaryEditModal key={editId + key} data={data} setData={setData} employeeId={editId} monthKey={key} onClose={() => setEditId(null)} />}
      {prior && <PriorMonthModal data={data} setData={setData} base={base} c={tie} onClose={() => setPrior(false)} onSaved={() => {}} />}
      {picker && <EmployeePickerModal candidates={candidates} onCancel={() => setPicker(false)} onPick={addEmployees} />}
    </div>
  );
}

// The form sits in the statement card, so its surfaces and lines take that card's colors.
const C16_STYLE = `
  .c16-shell { max-width: none; }
  .c16-lock { border: none; padding: 0; margin: 0; min-width: 0; }
  .c16-changes { max-width: 560px; margin: 8px 0; } .c16-changes td { padding: 5px 8px !important; }
  .c16-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
  .c16-body { --white: var(--pnl-bg-2); --bg-surface: var(--pnl-bg-2); --paper-deep: var(--pnl-bg-3); --table-header-bg: var(--pnl-bg-3); --table-total-bg: var(--pnl-bg-3); --table-row-alt: var(--pnl-bg-2); --table-row-hover: var(--pnl-bg-3);
    --line: var(--pnl-border); --line-soft: var(--pnl-border); --border: var(--pnl-border); --ink: var(--pnl-text); --text-primary: var(--pnl-text); --ink-soft: var(--pnl-text-dim); --text-secondary: var(--pnl-text-dim); --green-deep: var(--pnl-text-strong);
    color: var(--pnl-text); padding-top: 16px; }
  .c16-body .pnl-card-head { margin-bottom: 14px; }
  .c16-body .pnl-currency strong { color: var(--pnl-text-strong); }
  .c16-shell .tx-statusbar { background: none; border: none; padding: 0; margin: 0; }
  .c16-ctl { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--pnl-text-dim); }
  .c16-body .tx-form .ledger-field { border-color: var(--pnl-border); }
  .c16-sched td, .c16-sched td.num { min-width: 92px; width: auto; } .c16-sched td:first-child, .c16-sched td:last-child { min-width: 0; width: 32px; }
  .tie-chip { cursor: pointer; font-family: inherit; }
  .tie-table .tx-pill { white-space: nowrap; }
  .tie-table td, .tie-table tfoot td { padding: 7px 8px !important; } .tie-table thead th { white-space: normal; vertical-align: bottom; }
  .tie-group td { font-weight: 600; background: var(--table-header-bg); padding: 7px 8px !important; }
  .tie-sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 14px; padding: 12px; }
  #tie-detail .ledger-table tbody td, #tie-payments .ledger-table tbody td { padding: 6px 8px; }
  .tie-side-head { font-size: 12px; font-weight: 600; margin-bottom: 6px; color: var(--pnl-text-strong); }
  .tie-block { margin-bottom: 14px; } .tie-block-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
  .tie-accts { max-height: 150px; overflow-y: auto; border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; margin-top: 4px; font-size: 12.5px; display: grid; gap: 4px; }
  .c16-sched th { white-space: normal; vertical-align: bottom; } .c16-sched th.num-head { text-align: right; }
`;

export const bgItems = (i) => [
  ["6", "TIN", i.tinText], ["7", "RDO Code", i.rdo], ["8", "Withholding Agent's Name", i.name],
  ["9", "Registered Address", i.address], ["9A", "ZIP Code", i.zip], ["10", "Contact Number", i.contact],
  ["11", "Category of Withholding Agent", i.category], ["12", "Email Address", i.email],
];

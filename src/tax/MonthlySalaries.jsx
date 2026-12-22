// Monthly salaries: the tab in Employees Record, the one-month edit form, and the Excel download / upload with
// its review. Everything saves through savePays(), into the same monthly lines the 1601-C reads.
import React, { useMemo, useRef, useState } from "react";
import { FileDown, FileUp, Pencil, X } from "lucide-react";
import {
  Field, LabeledField, EntryModalShell, ComputedPreview, MONTHS, num, round2, fmtPlain, fmtParen, getAvailableYears, useOverlayClose,
} from "../BookkeepingApp";
import { Notice, YearSelect } from "./shared";
import { employeeDisplayName, formatEmployeeTin, employedDuring, isMweRecord, normalizeImportedEmployeeRecords } from "./EmployeesRecord";
import { compute1601c } from "./Form1601C";
import { PAY_FIELDS, PAY_LABEL, payOf, payTotals, deriveColumns, savePays, compLimits, saveCompLimits, yearIssues } from "./salary";
import { downloadSalaryTemplate, readSalaryFile, planSalaryUpload, recordsFromUnknown, monthLabel } from "./salaryExcel";

const YN = [{ value: "", label: "—" }, { value: "Y", label: "Yes" }, { value: "N", label: "No" }];
const yn = (v) => (v === "Y" ? "Yes" : v === "N" ? "No" : "—");
const pad = (m) => String(m + 1).padStart(2, "0");

/* ------------------------------ one employee, one month ------------------------------ */

export function SalaryEditModal({ data, setData, employeeId, monthKey, onClose }) {
  const rec = (data.employeeRecords || []).find((e) => e.id === employeeId);
  const form = (data.form1601c || {})[monthKey] || {};
  const line = (form.lines || []).find((l) => l.employeeId === employeeId);
  const [p, setP] = useState(() => ({ mwe: isMweRecord(rec) ? "Y" : "N", ...(payOf(line, rec) || {}) }));
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));
  // What the 1601-C would get, with the 13th month ceiling used up by earlier months.
  const cols = useMemo(() => {
    const next = savePays(data, [{ monthKey, employeeId, pay: p }]);
    return next.form1601c[monthKey].lines.find((l) => l.employeeId === employeeId);
  }, [data, monthKey, employeeId, p]);
  const t = payTotals(p);
  const needsBelow = p.mwe !== "Y" && !p.below250k && deriveColumns({ ...p, below250k: "Y" }, 0, Infinity).notSubjectToWht > 0;
  const negative = PAY_FIELDS.some(([k]) => num(p[k]) < 0);
  const group = (g) => PAY_FIELDS.filter(([, , x]) => x === g).map(([k, label]) => (
    <LabeledField key={k} label={label}><Field type="number" align="right" value={p[k]} onChange={(v) => set(k, v)} /></LabeledField>
  ));
  return (
    <EntryModalShell title={`${employeeDisplayName(rec)} — ${monthLabel(monthKey)}`} submitLabel="Save salary" submitDisabled={needsBelow || negative} onCancel={onClose}
      onSubmit={() => { setData((d) => savePays(d, [{ monthKey, employeeId, pay: p }])); onClose(); }}>
      <div className="sal-full">
      {form.filed && <Notice>{monthLabel(monthKey)} is marked as filed. The filed figures are kept, but this changes the saved records.</Notice>}
      <div className="sub-block-title" style={{ marginTop: 0 }}>Compensation (before contributions)</div>
      <div className="form-grid">{group("comp")}
        {num(p.otherNonTax) !== 0 && <LabeledField label="Other non-taxable: specify"><Field value={p.otherDesc} onChange={(v) => set("otherDesc", v)} /></LabeledField>}</div>
      <div className="sub-block-title">Employee share</div>
      <div className="form-grid">{group("ee")}</div>
      <div className="sub-block-title">Employer share (not on the 1601-C)</div>
      <div className="form-grid">{group("er")}</div>
      <div className="sub-block-title">Tax</div>
      <div className="form-grid">
        <LabeledField label="Minimum wage earner"><Field type="select" options={YN.slice(1)} value={p.mwe} onChange={(v) => set("mwe", v)} /></LabeledField>
        {p.mwe !== "Y" && <LabeledField label="Below 250K for the year"><Field type="select" options={YN} value={p.below250k || ""} onChange={(v) => set("below250k", v)} /></LabeledField>}
        {group("tax")}{group("info")}
      </div>
      {needsBelow && <p className="tx-amber">Choose Yes or No for Below 250K.</p>}
      {negative && <p className="tx-amber">Amounts can't be negative.</p>}
      <ComputedPreview items={[["Total compensation (14)", fmtPlain(t.comp)], ["13th month, non-taxable (17)", fmtPlain(cols.thirteenthOther)], ["Contributions (19)", fmtPlain(t.ee)], ["Not subject to tax (23)", fmtPlain(cols.notSubjectToWht)]]} />
      </div>
    </EntryModalShell>
  );
}

/* ------------------------------ Excel download / upload ------------------------------ */

export function SalaryExcelBar({ data, setData, year, monthIdx }) {
  const [scope, setScope] = useState("month");
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState(null);
  const input = useRef(null);
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(null), 7000); };
  const download = async () => {
    try { await downloadSalaryTemplate(data, year, scope === "year" ? MONTHS.map((_, i) => i) : [monthIdx]); }
    catch (e) { console.error(e); flash({ error: true, text: "Couldn't build the Excel file. Try again." }); }
  };
  const pick = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const read = readSalaryFile(await f.arrayBuffer());
      if (!read.rows.length) { flash({ error: true, text: read.problems.join(" ") }); return; }
      setFile({ ...read, name: f.name });
    } catch (err) { console.error(err); flash({ error: true, text: `Couldn't read "${f.name}". Make sure it is an Excel file.` }); }
  };
  return (
    <div>
      <div className="io-toolbar">
        <select className="io-select" value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Period to download">
          <option value="month">{MONTHS[monthIdx]} {year}</option><option value="year">Whole year {year}</option>
        </select>
        <button className="io-btn" onClick={download} disabled={!(data.employeeRecords || []).length}><FileDown size={13} /> Download Excel</button>
        <button className="io-btn" onClick={() => input.current.click()}><FileUp size={13} /> Upload Excel</button>
        <input ref={input} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={pick} data-testid="salary-file" />
      </div>
      {msg && <div className={"import-msg" + (msg.error ? " error" : "")} role="status">{msg.text}</div>}
      {file && <SalaryUploadModal data={data} setData={setData} file={file} prefer={`${year}-${pad(monthIdx)}`} onClose={(text) => { setFile(null); if (text) flash({ text }); }} />}
    </div>
  );
}

const STATUS = { new: "New", changed: "Changed", unchanged: "Unchanged", error: "Error", blank: "No amounts" };
const showVal = (k, v) => (["mwe", "below250k"].includes(k) ? yn(v) : k === "otherDesc" ? v || "blank" : fmtPlain(num(v)));

export function SalaryUploadModal({ data, setData, file, prefer, onClose }) {
  const overlay = useOverlayClose(() => onClose());
  // A payroll workbook usually keeps every past month; start with the month being worked on.
  const [months, setMonths] = useState(() => new Set(file.rows.some((r) => r.file) && file.months.length > 1 ? file.months.filter((m) => m === prefer) : file.months));
  const [opts, setOpts] = useState({ choices: {}, below: {}, useFileTax: false });
  const [filedOk, setFiledOk] = useState(false);
  const [view, setView] = useState("all");
  const rows = useMemo(() => file.rows.filter((r) => !r.month || months.has(r.month)), [file, months]);
  const items = useMemo(() => planSalaryUpload(data, rows, opts), [data, rows, opts]);
  const saving = items.filter((i) => i.status === "new" || i.status === "changed");
  const after = useMemo(() => (saving.length ? savePays(data, saving.map((i) => ({ monthKey: i.monthKey, employeeId: i.rec.id, pay: i.pay }))) : data), [data, items]);
  // Months not in the file whose 13th month split moves because an earlier month changed.
  const ripple = useMemo(() => {
    const mine = new Set(saving.map((i) => i.monthKey + i.rec.id)), out = [];
    Object.entries(after.form1601c || {}).forEach(([k, f]) => {
      const old = new Map((((data.form1601c || {})[k] || {}).lines || []).map((l) => [l.id, l]));
      (f.lines || []).forEach((l) => { if (old.get(l.id) !== l && !mine.has(k + l.employeeId)) out.push({ k, id: l.employeeId, filed: !!f.filed }); });
    });
    return out;
  }, [after]);
  // A client is one Firestore document, limited to 1 MiB.
  const bytes = useMemo(() => (saving.length ? new TextEncoder().encode(JSON.stringify(after)).length : 0), [after]);
  const tooBig = bytes > 1000000;
  const filed = [...new Set([...saving.filter((i) => i.filed).map((i) => i.monthKey), ...ripple.filter((r) => r.filed).map((r) => r.k)])].sort();
  const unknown = recordsFromUnknown(items);
  const count = (s) => items.filter((i) => i.status === s).length;
  const shown = view === "all" ? items : items.filter((i) => i.status === view);
  const totals = [...months].sort().map((k) => {
    const mine = items.filter((i) => i.monthKey === k && i.status !== "error");
    const sum = (fn) => round2(mine.reduce((s, i) => s + fn(payTotals(i.status === "blank" ? {} : i.pay)), 0));
    const f = (after.form1601c || {})[k];
    return { k, n: mine.length, comp: sum((t) => t.comp), ee: sum((t) => t.ee), er: sum((t) => t.er), tax: sum((t) => t.tax), v: f ? compute1601c(f).v : null };
  });
  const fileHasTax = rows.some((r) => r.file && r.file.tax && r.cells.tax === undefined);
  const openBelow = items.filter((i) => i.asksBelow && !i.pay.below250k);
  const setBelow = (ids, v) => setOpts((o) => ({ ...o, below: { ...o.below, ...Object.fromEntries(ids.map((id) => [id, v])) } }));
  const save = () => {
    const errs = count("error");
    setData((d) => savePays(d, saving.map((i) => ({ monthKey: i.monthKey, employeeId: i.rec.id, pay: i.pay }))));
    onClose(`Saved ${saving.length} salary record${saving.length === 1 ? "" : "s"} from "${file.name}".${errs ? ` ${errs} row${errs === 1 ? " was" : "s were"} not saved because of errors.` : ""}`);
  };
  const recOptions = (data.employeeRecords || []).map((e) => ({ value: e.id, label: `${employeeDisplayName(e)} · ${formatEmployeeTin(e.tin) || "no TIN"}` }));
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box import-preview-box sal-review-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Review salaries before saving</h2><button className="modal-close" aria-label="Close" onClick={() => onClose()}><X size={16} /></button></div>
        <div className="modal-body import-preview-body sal-review">
          <p className="import-preview-note">From "{file.name}". Saving replaces each employee's amounts for that month. Blank amounts and employees not in the file stay as they are. Nothing is posted to the books.</p>
          {file.problems.map((p) => <Notice key={p}>{p}</Notice>)}
          {file.months.length > 1 && (
            <div className="sal-months"><strong>Months to save</strong>
              {file.months.map((m) => <label key={m}><input type="checkbox" checked={months.has(m)} onChange={() => setMonths((s) => { const n = new Set(s); n.has(m) ? n.delete(m) : n.add(m); return n; })} /> {monthLabel(m)}</label>)}
            </div>
          )}
          {unknown.length > 0 && <Notice tone="info">{unknown.length} employee{unknown.length === 1 ? " is" : "s are"} not in Employees Record: {unknown.map((u) => `${u.lastName}, ${u.firstName}`).join("; ")}.{" "}
            <button className="tx-link" onClick={() => setData((d) => ({ ...d, employeeRecords: [...(d.employeeRecords || []), ...normalizeImportedEmployeeRecords(unknown, d)] }))}>Add {unknown.length === 1 ? "this employee" : `these ${unknown.length} employees`} to Employees Record</button></Notice>}
          {openBelow.length > 0 && <Notice>{openBelow.length} row{openBelow.length === 1 ? " needs" : "s need"} a Yes or No for Below 250K. Set all to{" "}
            <button className="tx-link" onClick={() => setBelow(openBelow.map((i) => i.id), "Y")}>Yes</button> or <button className="tx-link" onClick={() => setBelow(openBelow.map((i) => i.id), "N")}>No</button>.</Notice>}
          {(fileHasTax || opts.useFileTax) && <label className="sal-check"><input type="checkbox" checked={opts.useFileTax} onChange={(e) => setOpts((o) => ({ ...o, useFileTax: e.target.checked }))} /> Save the file's "Tax required to be withheld" as the tax actually withheld (item 25)</label>}

          {totals.length > 0 && <div className="table-scroll"><table className="ledger-table sal-totals">
            <thead><tr><th>Month</th><th>Rows</th><th className="num-head">Total compensation</th><th className="num-head">Employee share</th><th className="num-head">Employer share</th><th className="num-head">Tax withheld</th><th className="num-head">Item 14 after saving</th><th className="num-head">Item 19</th><th className="num-head">Item 25</th></tr></thead>
            <tbody>{totals.map((t) => <tr key={t.k}><td>{monthLabel(t.k)}</td><td>{t.n}</td>{[t.comp, t.ee, t.er, t.tax].map((x, i) => <td key={i} className="num">{fmtPlain(x)}</td>)}{["i14", "i19", "i25"].map((k) => <td key={k} className="num">{t.v ? fmtPlain(t.v[k]) : "—"}</td>)}</tr>)}</tbody>
          </table></div>}

          <div className="sal-filter">{["all", "new", "changed", "unchanged", "blank", "error"].map((s) => (s === "all" || count(s) > 0) && (
            <button key={s} className={"tx-tab" + (view === s ? " active" : "")} onClick={() => setView(s)}>{s === "all" ? "All" : STATUS[s]} ({s === "all" ? items.length : count(s)})</button>))}</div>
          <div className="import-preview-scroll sal-rows">
            <table className="ledger-table">
              <thead><tr><th>Row</th><th>Month</th><th>Employee</th><th>Status</th><th className="num-head">Compensation</th><th className="num-head">Employee share</th><th className="num-head">Tax</th><th>Below 250K</th><th>Changes and checks</th></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={9} className="empty-row">{months.size ? "No rows here." : "Choose a month above."}</td></tr>}
                {shown.map((i) => { const t = payTotals(i.pay); return (
                  <tr key={i.id}>
                    <td>{i.row.rowNo}</td><td>{i.monthKey ? monthLabel(i.monthKey) : "—"}</td>
                    <td>{i.name}<div className="tx-muted">{i.rec ? formatEmployeeTin(i.rec.tin) : formatEmployeeTin(i.row.tin) || "no TIN"}</div>
                      {i.pick && !i.unknown && <div style={{ minWidth: 240 }}><Field type="combo" options={recOptions} value={opts.choices[i.id] || ""} onChange={(v) => setOpts((o) => ({ ...o, choices: { ...o.choices, [i.id]: v } }))} placeholder="Choose the employee" /></div>}</td>
                    <td><span className={"tx-pill" + (i.status === "error" ? " warn" : "")}>{STATUS[i.status]}</span></td>
                    <td className="num">{fmtPlain(t.comp)}</td><td className="num">{fmtPlain(t.ee)}</td><td className="num">{fmtPlain(t.tax)}</td>
                    <td>{i.asksBelow ? <select className="io-select" aria-label={`Below 250K, ${i.name}`} value={i.pay.below250k || ""} onChange={(e) => setBelow([i.id], e.target.value)}>{YN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : yn(i.pay.below250k)}{i.belowFromFile && i.asksBelow && <div className="tx-muted">from the file</div>}</td>
                    <td className="sal-notes">{i.errors.map((e) => <div key={e} className="sal-err">{e}.</div>)}{i.warnings.map((w) => <div key={w} className="tx-amber">{w}.</div>)}
                      {i.status === "changed" && i.changes.map((c) => <div key={c.k}>{c.label}: {showVal(c.k, c.from)} → <strong>{showVal(c.k, c.to)}</strong></div>)}</td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
          {bytes > 750000 && <Notice>{tooBig ? "This client's records would be larger than the database allows. Save fewer months." : `This client's records would use ${Math.round(bytes / 10485.76)}% of the space allowed for one client. Haki can't save past 100%.`}</Notice>}
          {ripple.length > 0 && <Notice tone="info">The 13th month split also changes in: {ripple.map((r) => `${employeeDisplayName((data.employeeRecords || []).find((e) => e.id === r.id))}, ${monthLabel(r.k)}`).join("; ")}.</Notice>}
          {filed.length > 0 && <Notice><label><input type="checkbox" checked={filedOk} onChange={(e) => setFiledOk(e.target.checked)} /> {filed.map(monthLabel).join(", ")} {filed.length === 1 ? "is" : "are"} marked as filed. Change the saved records anyway. The filed figures are kept.</label></Notice>}
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={() => onClose()}>{saving.length ? "Cancel" : "Close"}</button>
          <button className="primary-btn" disabled={!saving.length || tooBig || (filed.length > 0 && !filedOk)} onClick={save}>{saving.length ? `Save ${saving.length} record${saving.length === 1 ? "" : "s"}${count("error") ? `, skip ${count("error")} with errors` : ""}` : "Nothing to save"}</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ limits ------------------------------ */

function LimitsModal({ data, setData, year, onClose }) {
  const cur = compLimits(data, year);
  const [v, setV] = useState({ from: year, benefits: cur.benefits, exempt: cur.exempt });
  const ok = Number(v.from) >= 2018 && Number(v.from) < 2100 && num(v.benefits) > 0 && num(v.exempt) > 0;
  return (
    <EntryModalShell title="Yearly limits" submitLabel="Save limits" submitDisabled={!ok} onCancel={onClose}
      onSubmit={() => { setData((d) => saveCompLimits(d, { from: Number(v.from), benefits: round2(num(v.benefits)), exempt: round2(num(v.exempt)) })); onClose(); }}>
      <div className="sal-full">
      <p className="section-head-note">Applies from this year until a later year has its own limits. Earlier years keep theirs. Changing the ceiling splits the 13th month pay again for the years it covers.</p>
      <div className="form-grid">
        <LabeledField label="Effective from year"><Field value={v.from} onChange={(x) => setV({ ...v, from: String(x).replace(/\D/g, "").slice(0, 4) })} /></LabeledField>
        <LabeledField label="13th month and other benefits ceiling"><Field type="number" align="right" value={v.benefits} onChange={(x) => setV({ ...v, benefits: x })} /></LabeledField>
        <LabeledField label="Annual exempt amount"><Field type="number" align="right" value={v.exempt} onChange={(x) => setV({ ...v, exempt: x })} /></LabeledField>
      </div>
      </div>
    </EntryModalShell>
  );
}

/* ------------------------------ the tab ------------------------------ */

const TABLE_COLS = PAY_FIELDS.filter(([, , g]) => g !== "info");
export function MonthlySalariesTab({ data, setData }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIdx, setMonthIdx] = useState(now.getMonth());
  const [edit, setEdit] = useState(null);
  const [limits, setLimits] = useState(false);
  const key = `${year}-${pad(monthIdx)}`;
  const form = (data.form1601c || {})[key] || {};
  const lim = compLimits(data, year);
  const issues = useMemo(() => yearIssues(data, year, monthIdx), [data, year, monthIdx]);
  const rows = useMemo(() => {
    const lines = new Map((form.lines || []).map((l) => [l.employeeId, l]));
    return (data.employeeRecords || []).filter((e) => lines.has(e.id) || ((e.active !== "No" || e.dateSeparated) && employedDuring(e, new Date(year, monthIdx, 1), new Date(year, monthIdx + 1, 0))))
      .map((e) => ({ e, line: lines.get(e.id), pay: payOf(lines.get(e.id), e) })).sort((a, b) => employeeDisplayName(a.e).localeCompare(employeeDisplayName(b.e)));
  }, [data.employeeRecords, form.lines, year, monthIdx]);
  const used = TABLE_COLS.filter(([k]) => k === "basic" || k === "tax" || rows.some((r) => r.pay && num(r.pay[k])));
  const total = (fn) => round2(rows.reduce((s, r) => s + (r.pay ? num(fn(r.pay)) : 0), 0));
  return (
    <div>
      <div className="tx-statusbar">
        <div className="tx-selectors">
          <select className="io-select" value={monthIdx} onChange={(e) => setMonthIdx(Number(e.target.value))} aria-label="Month">{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
          <YearSelect years={getAvailableYears(data)} value={year} onChange={setYear} />
          {form.filed && <span className="tx-chip filed">1601-C filed</span>}
        </div>
        <SalaryExcelBar data={data} setData={setData} year={year} monthIdx={monthIdx} />
      </div>
      <div className="ledger-wrap">
        <div className="table-scroll">
          <table className="ledger-table tx-table">
            <thead><tr><th style={{ minWidth: 200 }}>Employee</th>{used.map(([k, l]) => <th key={k} className="num-head">{l}</th>)}<th className="num-head">Total compensation</th><th>Below 250K</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={used.length + 4} className="empty-row">No employees were employed in this month.</td></tr>}
              {rows.map(({ e, line, pay }) => (
                <tr key={e.id}>
                  <td className="wrap">{employeeDisplayName(e)}{pay && pay.mwe === "Y" && <span className="tx-pill">MWE</span>}{line && !line.pay && <span className="tx-pill" title="Saved from the 1601-C page without a pay breakdown">No breakdown</span>}
                    {(issues.get(e.id) || []).map((w) => <div key={w} className="tx-amber">{w}</div>)}</td>
                  {used.map(([k]) => <td key={k} className="num">{pay ? fmtPlain(num(pay[k])) : "—"}</td>)}
                  <td className="num">{pay ? fmtPlain(payTotals(pay).comp) : "—"}</td><td>{pay ? yn(pay.below250k) : "—"}</td>
                  <td><button className="io-btn" style={{ padding: "4px 8px" }} onClick={() => setEdit(e.id)}><Pencil size={12} /> {pay ? "Edit" : "Enter"}</button></td>
                </tr>
              ))}
            </tbody>
            {rows.some((r) => r.pay) && <tfoot><tr><td className="totals-label">Totals</td>{used.map(([k]) => <td key={k} className="num">{fmtParen(total((p) => p[k]))}</td>)}<td className="num">{fmtParen(total((p) => payTotals(p).comp))}</td><td></td><td></td></tr></tfoot>}
          </table>
        </div>
      </div>
      <p className="tx-note">Limits for {year}: 13th month and other benefits exempt up to {fmtPlain(lim.benefits)}; annual exempt amount {fmtPlain(lim.exempt)}. <button className="tx-link" onClick={() => setLimits(true)}>Change</button></p>
      {edit && <SalaryEditModal key={edit + key} data={data} setData={setData} employeeId={edit} monthKey={key} onClose={() => setEdit(null)} />}
      {limits && <LimitsModal data={data} setData={setData} year={year} onClose={() => setLimits(false)} />}
    </div>
  );
}

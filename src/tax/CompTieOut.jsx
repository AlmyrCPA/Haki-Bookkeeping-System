// The 1601-C's GL Tie-out view: account setup, the monthly checks, what makes up a variance, and the fixes.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, FileSpreadsheet, Plus } from "lucide-react";
import { MONTHS, num, uid, fmtPlain, fmtParen, Field, NumberField, LabeledField, EntryModalShell, JournalVoucherModal } from "../BookkeepingApp";
import { Notice, companyInfo } from "./shared";
import { downloadWorkbook, safeFilename } from "../reportExport";
import { buildTieWorkbook } from "./compTieExcel";
import { SalaryEditModal } from "./MonthlySalaries";
import {
  CHECKS, NOT_PAYMENT, accountErrors, addPriorAdjustment, balanceAt, checkYear, compAccounts, draftEntry, explain, keyOfIdx, monthName, openMonthsAfter, saveCompAccounts, setPayLinks, STATUS_TEXT as STATUS,
} from "./compTie";

export function TieChip({ status, variance, onClick }) {
  const text = status === "variance" ? `Variance: PHP ${fmtParen(variance)}` : status === "tied" ? "Tied to the GL" : status === "setup" ? "Set up GL accounts" : "No GL activity";
  return <button type="button" className={"tx-chip tie-chip" + (status === "tied" ? " filed" : "")} onClick={onClick} title="Open the GL tie-out">{text}</button>;
}
const Pill = ({ status }) => <span className={"tx-pill" + (["variance", "setup", "unknown"].includes(status) ? " warn" : "")}>{status === "tied" && <Check size={10} />} {STATUS[status]}</span>;

/* ------------------------------ accounts ------------------------------ */

const NEW_ACCOUNTS = {
  wht: ["2310", "Withholding Tax Payable - Compensation"], ee: ["2410", "SSS, PhilHealth and HDMF Payable - Employee Share"], er: ["2420", "SSS, PhilHealth and HDMF Payable - Employer Share"],
};
function AccountSetup({ data, setData, onClose }) {
  const [a, setA] = useState(() => compAccounts(data));
  const coa = data.coa || [];
  const errors = accountErrors(a, (data.taxAccounts || {}).ewtPayable || ["2300"]);
  const liab = coa.filter((x) => x.type === "Liability"), cost = coa.filter((x) => x.type === "Expense" || x.type === "Cost of Sales");
  const toggle = (k, code) => setA((x) => ({ ...x, [k]: x[k].includes(code) ? x[k].filter((c) => c !== code) : [...x[k], code] }));
  const create = (k) => {
    let code = Number(NEW_ACCOUNTS[k][0]);
    while (coa.some((x) => x.code === String(code))) code++;
    const acct = { id: uid(), code: String(code), name: NEW_ACCOUNTS[k][1], type: "Liability", category: "Current Liabilities", accountType: "Current Liabilities", notes: "" };
    setData((d) => (d.coa.some((x) => x.code === acct.code) ? d : { ...d, coa: [...d.coa, acct].sort((x, y) => String(x.code).localeCompare(String(y.code), undefined, { numeric: true })) }));
    setA((x) => ({ ...x, [k]: k === "wht" ? [acct.code] : [...x[k], acct.code] }));
  };
  const contribExpense = cost.filter((x) => a.gross.includes(x.code) && /sss|philhealth|hdmf|pag-?ibig|contribution/i.test(x.name || ""));
  const list = (k, options) => <div className="tie-accts">{options.map((x) => <label key={x.code}><input type="checkbox" checked={a[k].includes(x.code)} onChange={() => toggle(k, x.code)} /> {x.code} · {x.name}</label>)}</div>;
  const block = (k, title, hint, body) => <div className="tie-block"><div className="tie-block-head"><strong>{title}</strong>{NEW_ACCOUNTS[k] && !coa.some((x) => x.name === NEW_ACCOUNTS[k][1]) && <button className="io-btn" onClick={() => create(k)}><Plus size={12} /> Create account</button>}</div>{hint && <div className="tx-muted">{hint}</div>}{body}</div>;
  return (
    <EntryModalShell title="Accounts for the 1601-C tie-out" submitLabel="Save accounts" submitDisabled={errors.length > 0} onCancel={onClose} onSubmit={() => { setData((d) => saveCompAccounts(d, a)); onClose(); }}>
      <div className="sal-full">
        {block("wht", "Withholding Tax Payable - Compensation", "One account.", <Field type="select" options={liab.map((x) => ({ value: x.code, label: `${x.code} · ${x.name}` }))} value={a.wht[0] || ""} onChange={(v) => setA((x) => ({ ...x, wht: v ? [v] : [] }))} />)}
        {block("gross", "Gross compensation", "Salaries, wages, overtime, 13th month and allowances, including labor in cost of sales. Leave out the employer's contributions.", list("gross", cost))}
        {block("ee", "Employee contributions payable", null, list("ee", liab))}
        {block("er", "Employer contributions payable", null, list("er", liab))}
        {errors.map((e) => <p key={e} className="sal-err">{e}</p>)}
        {contribExpense.length > 0 && <p className="tx-amber">{contribExpense.map((x) => x.name).join(", ")} looks like the employer's contributions. Those don't belong in gross compensation.</p>}
      </div>
    </EntryModalShell>
  );
}

/* ------------------------------ prior-month adjustment ------------------------------ */

export function PriorMonthModal({ data, setData, base, c, onClose, onSaved }) {
  const targets = openMonthsAfter(data, c.idx);
  const pays = base.debits.filter((d) => d.month === c.key);
  const last = pays[pays.length - 1];
  const form = (data.form1601c || {})[c.key] || {};
  const pay = Object.values(form.payment || {}).find((p) => p && num(p.amount)) || {};
  const [target, setTarget] = useState(targets[0]);
  const [v, setV] = useState({ taxPaid: pays.length ? pays.reduce((s, d) => s + d.amount, 0) : c.ret, shouldBeDue: c.r ? num(c.r.now.i27) : 0, datePaid: (last && last.p.date) || pay.date || "", bank: pay.bank || "", number: pay.number || (last && last.p.ref) || "" });
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const mm = `${c.key.slice(5)}/${c.key.slice(0, 4)}`;
  const dup = (((data.form1601c || {})[target] || {}).sched || []).some((s) => s.month === mm);
  const adj = Math.round((num(v.shouldBeDue) - num(v.taxPaid)) * 100) / 100;
  const bad = !target || dup || !adj || num(v.taxPaid) < 0 || num(v.shouldBeDue) < 0;
  return (
    <EntryModalShell title={`Prior-month adjustment for ${monthName(c.key)}`} submitLabel="Add to Schedule 1" submitDisabled={bad} onCancel={onClose}
      onSubmit={() => { setData((d) => addPriorAdjustment(d, target, { id: uid(), month: mm, ...v, taxPaid: num(v.taxPaid), shouldBeDue: num(v.shouldBeDue) })); onSaved(`Added to Schedule 1 of ${monthName(target)}. It changes item 26 there.`); onClose(); }}>
      <LabeledField label="Add it to the return for"><Field type="select" options={targets.map((k) => ({ value: k, label: monthName(k) }))} value={target} onChange={setTarget} /></LabeledField>
      <LabeledField label="Date paid"><Field type="date" value={v.datePaid} onChange={set("datePaid")} /></LabeledField>
      <LabeledField label="Drawee Bank/Agency"><Field value={v.bank} onChange={set("bank")} /></LabeledField>
      <LabeledField label="Number"><Field value={v.number} onChange={set("number")} /></LabeledField>
      <LabeledField label="Tax paid (excluding penalties)"><NumberField value={v.taxPaid} onChange={set("taxPaid")} align="right" /></LabeledField>
      <LabeledField label="Should be tax due"><NumberField value={v.shouldBeDue} onChange={set("shouldBeDue")} align="right" /></LabeledField>
      <div className="sal-full">
        <p>Adjustment to item 26: <strong>{fmtParen(adj)}</strong></p>
        <p className="tx-muted">Tax paid starts from the {pays.length ? "payments linked to this month" : "filed return"}, and tax due from the current employee records. Check both.</p>
        {target && <p className="tx-muted">If the books also need correcting, date that entry in {monthName(target)}, so that month ties.</p>}
        {dup && <p className="sal-err">{monthName(target)} already has a row for {mm}. Edit it in Schedule 1.</p>}
        {!dup && !adj && <p className="tx-amber">The two amounts are the same, so there is nothing to adjust.</p>}
      </div>
    </EntryModalShell>
  );
}

/* ------------------------------ entries and payments ------------------------------ */

function EntryTable({ entries, side, onOpenEntry }) {
  const t = entries.reduce((s, p) => ({ d: s.d + p.debit, c: s.c + p.credit }), { d: 0, c: 0 });
  return (
    <div className="table-scroll"><table className="ledger-table">
      <thead><tr><th>Date</th><th>Book</th><th>Reference</th><th>Description</th><th className="num-head">Debit</th><th className="num-head">Credit</th></tr></thead>
      <tbody>
        {!entries.length && <tr><td colSpan={6} className="empty-row">No entries in the mapped accounts.</td></tr>}
        {entries.map((p) => <tr key={p.id}><td>{p.date}</td><td>{p.source}</td><td><button className="tx-link" title="Open this entry" onClick={() => onOpenEntry(p)}>{p.ref || "Open"}</button></td><td>{[p.party, p.desc].filter(Boolean).join(" · ") || "—"}</td>
          <td className="num">{p.debit ? fmtPlain(p.debit) : "—"}</td><td className="num">{p.credit ? fmtPlain(p.credit) : "—"}</td></tr>)}
      </tbody>
      {entries.length > 0 && <tfoot><tr><td colSpan={4} className="totals-label">Net {side}: {fmtParen(side === "debit" ? t.d - t.c : t.c - t.d)}</td><td className="num">{fmtPlain(t.d)}</td><td className="num">{fmtPlain(t.c)}</td></tr></tfoot>}
    </table></div>
  );
}

// Every debit to the withholding account in the year (or linked to one of its months), with its return month.
function PaymentLinks({ base, setData, year, onOpenEntry }) {
  const rows = base.debits.filter((d) => Math.floor(d.idx / 12) === year || (d.month && d.month.startsWith(String(year))));
  const open = rows.filter((d) => d.payment && !d.month);
  if (!rows.length) return <div className="tx-card"><div className="tx-card-head"><span>Payments from the withholding account</span></div><div className="tx-note">No debits to the withholding account in {year}.</div></div>;
  return (
    <div className="tx-card" id="tie-payments">
      <div className="tx-card-head"><span>Payments from the withholding account</span>
        {open.length > 0 && <button className="io-btn" onClick={() => setData((d) => setPayLinks(d, Object.fromEntries(open.map((x) => [x.key, keyOfIdx(x.idx - 1)]))))}>Link all {open.length} to the month before they were posted</button>}</div>
      <div className="tx-note">Choose the return month each payment is for. Choose "Not a payment" for a correction, so it counts in Tax withheld instead.</div>
      <div className="table-scroll"><table className="ledger-table">
        <thead><tr><th>Date</th><th>Book</th><th>Reference</th><th>Description</th><th className="num-head">Debit</th><th>Return month</th></tr></thead>
        <tbody>{rows.map((x) => (
          <tr key={x.key}><td>{x.p.date}</td><td>{x.p.source}</td><td><button className="tx-link" onClick={() => onOpenEntry(x.p)}>{x.p.ref || "Open"}</button></td><td>{[x.p.party, x.p.desc].filter(Boolean).join(" · ") || "—"}</td><td className="num">{fmtPlain(x.amount)}</td>
            <td><select className="io-select" aria-label={`Return month for ${x.p.ref || x.p.date}`} value={!x.payment ? NOT_PAYMENT : x.month || ""} onChange={(e) => setData((d) => setPayLinks(d, { [x.key]: e.target.value }))}>
              <option value="">Choose a month</option><option value={NOT_PAYMENT}>Not a payment</option>
              {[...new Set([x.month, ...Array.from({ length: 24 }, (_, i) => keyOfIdx(x.idx - i))])].filter(Boolean).map((k) => <option key={k} value={k}>{monthName(k)}</option>)}
            </select></td></tr>))}</tbody>
      </table></div>
    </div>
  );
}

/* ------------------------------ the view ------------------------------ */

export function CompTieOut({ data, setData, base, year, ui, setUi, onOpenEntry, total1604c }) {
  const [setup, setSetup] = useState(false);
  const [modal, setModal] = useState(null); // { kind: "gj" | "prior" | "salary", ... }
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const exportExcel = async () => {
    setBusy(true);
    try {
      const info = companyInfo(data);
      await downloadWorkbook(await buildTieWorkbook(base, year, { company: info.name, tin: info.tinText, total1604c }), safeFilename(`1601C_GL_TieOut_${year}_${info.name || "Company"}.xlsx`));
      say(`Downloaded the ${year} tie-out.`);
    } catch (e) { say(`The Excel file couldn't be created: ${e.message}`); }
    setBusy(false);
  };
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (t) => { setMsg(t); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(null), 7000); };
  const years = useMemo(() => Object.fromEntries(CHECKS.map((k) => [k.id, checkYear(base, k, year)])), [base, year]);
  const check = CHECKS.find((k) => k.id === ui.check) || CHECKS[0];
  const y = years[check.id];
  const c = ui.month != null ? y.rows[ui.month] : null;
  const ex = useMemo(() => (c && check.id !== "D" && c.status !== "setup" ? explain(base, c) : null), [base, c, check]);
  const detail = useRef(null);
  useEffect(() => { if (ui.month != null && detail.current) detail.current.scrollIntoView({ behavior: "smooth", block: "start" }); }, [ui.month, ui.check]);
  const unlinked = base.debits.filter((d) => d.payment && !d.month).length;
  const missing = CHECKS.filter((k) => years[k.id].status === "setup").map((k) => k.label);
  const isD = check.id === "D", isA = check.id === "A";
  const bal = useMemo(() => (isD ? MONTHS.map((_, m) => balanceAt(base, year * 12 + m)) : null), [base, year, isD]);
  const cols = 5 + (isA ? 2 : 0) + (isD ? 3 : 0);
  const items27 = years.A.ret, gap = Math.round((items27 - total1604c) * 100) / 100;
  return (
    <div>
      {msg && <div className="import-msg" role="status">{msg}</div>}
      {missing.length > 0 && <div className="tx-notice info"><div>Choose this client's accounts to run: {missing.join(", ")}. <button className="tx-link" onClick={() => setSetup(true)}>Set up accounts</button></div></div>}
      <div className="tx-tabs">
        {CHECKS.map((k) => <button key={k.id} className={"tx-tab" + (k.id === check.id ? " active" : "")} onClick={() => setUi({ check: k.id, month: null })}>{k.label}{years[k.id].status === "variance" ? ` (${years[k.id].off})` : years[k.id].status === "tied" ? " ✓" : ""}</button>)}
        <button className="io-btn" style={{ marginLeft: "auto" }} disabled={busy} onClick={exportExcel}><FileSpreadsheet size={13} /> {busy ? "Preparing…" : `Excel (${year})`}</button>
        <button className="io-btn" onClick={() => setSetup(true)}>Accounts</button>
      </div>
      {(isA || isD) && unlinked > 0 && <Notice>{unlinked} payment{unlinked === 1 ? " has" : "s have"} no return month yet. {isD ? "Choose it in the list below." : <button className="tx-link" onClick={() => setUi({ check: "D", month: null })}>Link payments</button>}</Notice>}
      <div className="tx-card">
        <div className="tx-card-head"><span>{check.label}, {year}</span><span className="tx-muted">Variance = GL less return</span></div>
        <div className="table-scroll"><table className="ledger-table tie-table">
          <thead><tr><th>Month</th>{isA && <><th className="num-head">Item 25</th><th className="num-head">Item 26</th></>}<th className="num-head">Return: {check.ret}</th><th className="num-head">GL: {check.gl}</th><th className="num-head">Variance</th><th>Status</th>
            {isD && <><th className="num-head">Account balance</th><th className="num-head">Unremitted tax</th><th className="num-head">Difference</th></>}</tr></thead>
          <tbody>{y.rows.map((r, m) => (
            <tr key={r.key} className={ui.month === m ? "row-selected" : ""}>
              <td>{MONTHS[m]}{r.r && r.r.f.filed && <span className="tx-pill">Filed</span>}{r.noSplit && <span className="tx-pill warn" title="Some salaries were saved without the employer share">No employer share</span>}</td>
              {isA && <><td className="num">{r.r ? fmtPlain(num(r.r.v.i25)) : "—"}</td><td className="num">{r.r ? fmtParen(num(r.r.v.i26)) : "—"}</td></>}
              <td className="num">{r.r ? fmtParen(r.ret) : "—"}</td><td className="num">{r.status === "setup" || r.status === "none" ? "—" : fmtParen(r.gl)}</td>
              <td className="num">{r.status === "setup" || r.status === "none" ? "—" : <button className="tx-amt-btn" title="Show what is behind this" onClick={() => setUi({ month: ui.month === m ? null : m })}>{fmtParen(r.variance)}</button>}</td>
              <td><Pill status={r.status} /></td>
              {isD && (r.status === "setup" ? <td colSpan={3}></td> : <><td className="num">{fmtParen(bal[m].gl)}</td><td className="num">{fmtParen(bal[m].unremitted)}</td><td className="num">{fmtParen(bal[m].difference)}</td></>)}
            </tr>))}</tbody>
          <tfoot><tr><td>Year {year}</td>{isA && <><td className="num">{fmtPlain(y.rows.reduce((s, r) => s + (r.r ? num(r.r.v.i25) : 0), 0))}</td><td className="num">{fmtParen(y.rows.reduce((s, r) => s + (r.r ? num(r.r.v.i26) : 0), 0))}</td></>}
            <td className="num">{fmtParen(y.ret)}</td><td className="num">{y.status === "setup" ? "—" : fmtParen(y.gl)}</td><td className="num">{y.status === "setup" ? "—" : fmtParen(y.variance)}</td><td><Pill status={y.status} /></td>{isD && <td colSpan={cols - 5}></td>}</tr></tfoot>
        </table></div>
        {isA && <div className="tx-note">1601-C item 27 for {year}: <strong>{fmtParen(items27)}</strong>. 1604-C total tax withheld as adjusted: <strong>{fmtParen(total1604c)}</strong>. Difference: <strong>{fmtParen(gap)}</strong>. These should agree once the December return is complete.</div>}
      </div>

      {isD && !missing.includes(check.label) && <PaymentLinks base={base} setData={setData} year={year} onOpenEntry={onOpenEntry} />}

      {c && c.status !== "setup" && (
        <div className="tx-card" ref={detail} id="tie-detail">
          <div className="tx-card-head"><span>{check.label}, {monthName(c.key)}: variance {fmtParen(c.variance)}</span>
            <div className="io-toolbar">
              {isA && c.r && c.r.f.filed && <button className="io-btn" onClick={() => setModal({ kind: "prior", c })}>Record prior-month adjustment</button>}
              {c.variance !== 0 && !isD && <button className="io-btn" onClick={() => setModal({ kind: "gj", c })}><Plus size={12} /> Create General Journal entry</button>}
              <button className="io-btn" onClick={() => setUi({ month: null })}>Close</button>
            </div></div>
          {c.r && c.r.asFiled && <div className="tx-note">Compared with the figures as filed.</div>}
          {ex && ex.groups.length > 0 && !ex.byEmployee && c.entries.length > 0 && <div className="tx-note">The entries don't name employees, so only the month totals can be compared.</div>}
          {ex && ex.groups.length > 0 && <div className="table-scroll"><table className="ledger-table">
            <thead><tr><th>Difference</th><th className="num-head">Return</th><th className="num-head">GL</th><th className="num-head">Variance</th><th></th></tr></thead>
            <tbody>{ex.groups.map((g) => (
              <React.Fragment key={g.kind}>
                <tr className="tie-group"><td colSpan={3}>{g.label}</td><td className="num">{fmtParen(g.total)}</td><td></td></tr>
                {g.items.map((x, i) => <tr key={i}><td style={{ paddingLeft: 18 }}>{x.label}{x.note && <div className="tx-muted">{x.note}</div>}</td><td className="num">{fmtParen(x.ret)}</td><td className="num">{fmtParen(x.gl)}</td><td className="num">{fmtParen(x.diff)}</td>
                  <td>{x.employeeId && (data.employeeRecords || []).some((e) => e.id === x.employeeId) && <button className="tx-link" onClick={() => setModal({ kind: "salary", id: x.employeeId, key: c.key })}>Edit salary</button>}{x.entry && <button className="tx-link" onClick={() => onOpenEntry(x.entry)}>Open entry</button>}</td></tr>)}
              </React.Fragment>))}</tbody>
            <tfoot><tr><td>Total variance</td><td></td><td></td><td className="num">{fmtParen(c.variance)}</td><td></td></tr></tfoot>
          </table></div>}
          <div className="tie-sides">
            {ex && <div><div className="tie-side-head">Return: {check.ret}</div><div className="table-scroll"><table className="ledger-table">
              <thead><tr><th>Employee</th><th className="num-head">Amount</th></tr></thead>
              <tbody>{!ex.returnRows.length && <tr><td colSpan={2} className="empty-row">No amounts in the records.</td></tr>}
                {ex.returnRows.map((r, i) => <tr key={i}><td>{r.id && (data.employeeRecords || []).some((e) => e.id === r.id) ? <button className="tx-link" onClick={() => setModal({ kind: "salary", id: r.id, key: c.key })}>{r.label}</button> : r.label}</td><td className="num">{fmtParen(r.amount)}</td></tr>)}</tbody>
              <tfoot><tr><td>Total</td><td className="num">{fmtParen(c.ret)}</td></tr></tfoot>
            </table></div></div>}
            <div><div className="tie-side-head">{isD ? "Payments linked to this month" : `GL: ${check.gl}`}</div><EntryTable entries={c.entries} side={check.side} onOpenEntry={onOpenEntry} /></div>
          </div>
        </div>
      )}
      {setup && <AccountSetup data={data} setData={setData} onClose={() => setSetup(false)} />}
      {modal && modal.kind === "gj" && <JournalVoucherModal data={data} initial={draftEntry(base, modal.c)} title={`Adjusting entry for ${monthName(modal.c.key)}`} submitLabel="Post to General Journal" onCancel={() => setModal(null)}
        onSubmit={(jv) => { setData((d) => ({ ...d, generalJournal: [...d.generalJournal, jv] })); setModal(null); }} />}
      {modal && modal.kind === "prior" && <PriorMonthModal data={data} setData={setData} base={base} c={modal.c} onClose={() => setModal(null)} onSaved={say} />}
      {modal && modal.kind === "salary" && <SalaryEditModal key={modal.id + modal.key} data={data} setData={setData} employeeId={modal.id} monthKey={modal.key} onClose={() => setModal(null)} />}
    </div>
  );
}

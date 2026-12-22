// Income Statement page: view and date controls, the statement table, and the inventory inputs.
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BarChart3, RefreshCw, ChevronDown, ChevronRight, ChevronsUpDown, ChevronsDownUp, Info } from "lucide-react";
import { Field, CommitOnBlurDate, fmtParen, getAvailableYears, MONTHS, companyHeaderLines, parseAppDate } from "../BookkeepingApp";
import { computeStatement, closingEntriesIn } from "./statement";
import { typedInventory, setTypedInventory, inventoryMismatches } from "./inventory";
import { PostInventoryModal } from "./PostInventoryModal";
import { VIEWS, buildView, fiscalYearOf, fiscalRange, mdy, dmy, isoDate } from "./periods";
import { buildRows, cellValue, fmtPct } from "./rows";
import { canDrill, entriesFor } from "./drill";
import { DrillPanel } from "./DrillPanel";
import { ExportMenu } from "./ExportMenu";
import { exportStatementExcel, exportStatementPdf } from "./exports";

export function defaultPnlUi(company) {
  const year = fiscalYearOf(new Date(), company);
  const fy = fiscalRange(year, company);
  return { view: "single", year, from: mdy(fy.start), to: mdy(fy.end), hideZero: true, pct: { monthly: false }, expanded: { sales: false, cogs: false } };
}

export function computeForPeriod(data, postings, p) {
  return computeStatement(data, postings, p.start, p.end, { beg: typedInventory(data, "beg", p.start), end: typedInventory(data, "end", p.end) });
}

// Shortcuts that fill the From / To dates from a fiscal year.
function quickRanges(year, company) {
  const fy = fiscalRange(year, company);
  const m = (i) => new Date(fy.start.getFullYear(), fy.start.getMonth() + i, 1);
  const upTo = (i) => new Date(fy.start.getFullYear(), fy.start.getMonth() + i, 0);
  return [
    { label: "Full year", from: mdy(fy.start), to: mdy(fy.end) },
    ...[0, 1, 2, 3].map((q) => ({ label: `Q${q + 1}`, from: mdy(m(q * 3)), to: mdy(upTo(q * 3 + 3)) })),
    ...Array.from({ length: 12 }, (_, i) => ({ label: MONTHS[m(i).getMonth()], from: mdy(m(i)), to: mdy(upTo(i + 1)) })),
  ];
}

export function IncomeStatementPage({ data, setData, postings, ui: savedUi, setUi: saveUi, onOpenEntry }) {
  const company = data.company;
  const ui = savedUi || defaultPnlUi(company);
  const setUi = (patch) => saveUi((saved) => { const u = saved || defaultPnlUi(company); return { ...u, ...(typeof patch === "function" ? patch(u) : patch) }; });
  const showPct = ui.pct[ui.view] !== false;
  const view = useMemo(() => buildView({ ...ui, showPct }, company), [ui.view, ui.year, ui.from, ui.to, showPct, company]); // eslint-disable-line react-hooks/exhaustive-deps
  const stmts = useMemo(() => (view.error ? null : view.periods.map((p) => computeForPeriod(data, postings, p))), [view, data, postings]);
  const rows = useMemo(() => (stmts ? buildRows(stmts, { hideZero: ui.hideZero, expanded: ui.expanded }) : []), [stmts, ui.hideZero, ui.expanded]);
  const closing = useMemo(() => (view.error ? [] : closingEntriesIn(postings, view.periods)), [view, postings]);
  const mismatched = useMemo(() => data.generalJournal.filter((jv) => inventoryMismatches(data, postings).has(jv.id)), [data, postings]);
  const [postPeriod, setPostPeriod] = useState(null); // the period whose ending inventory is being posted
  const [, forceRefresh] = useState(0);
  const exportAs = (kind, detailed) => (kind === "pdf" ? exportStatementPdf : exportStatementExcel)({
    data, postings, view, stmts, rows: buildRows(stmts, { hideZero: ui.hideZero, expanded: { sales: detailed, cogs: detailed } }),
  });

  // The amount whose entries are open: { rowKey, period } (period null = both sides of a change).
  const drillRow = ui.drill && stmts ? buildRows(stmts, { hideZero: false, expanded: { sales: true, cogs: true } }).find((r) => r.key === ui.drill.rowKey) : null;
  const drillGroups = drillRow ? view.periods.map((p, i) => ({ p, i })).filter(({ i }) => (ui.drill.period == null || ui.drill.period === i) && canDrill(drillRow, stmts[i])).map(({ p, i }) => ({
    key: p.key, label: view.changes ? p.title : "", ...entriesFor({ data, postings, row: drillRow, period: p, amount: drillRow.amounts[i], stmt: stmts[i] }),
  })) : [];
  const drill = drillGroups.length ? { title: `${drillRow.code ? drillRow.code + " " : ""}${drillRow.label.replace(/^Less: /, "")}`, groups: drillGroups } : null;

  // Opening an entry leaves the page; coming back restores the scroll position with everything else.
  const scroller = useRef(null);
  const openEntry = (p) => {
    const main = document.querySelector(".main");
    setUi({ scroll: { top: main ? main.scrollTop : 0, left: scroller.current ? scroller.current.scrollLeft : 0 } });
    onOpenEntry(p);
  };
  const openJv = (jv) => openEntry({ journalKey: "generaljournal", rowId: jv.id, ref: jv.jvNo });
  useLayoutEffect(() => {
    if (!ui.scroll) return;
    const main = document.querySelector(".main");
    if (main) main.scrollTop = ui.scroll.top;
    if (scroller.current) scroller.current.scrollLeft = ui.scroll.left;
    setUi({ scroll: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const byYear = ui.view === "monthly" || ui.view === "quarterly";
  const quick = quickRanges(ui.year, company);
  const quickIdx = quick.findIndex((r) => r.from === ui.from && r.to === ui.to);
  const setYear = (year) => {
    const next = quickRanges(year, company)[quickIdx >= 0 ? quickIdx : 0];
    setUi({ year, ...(byYear && quickIdx < 0 ? {} : { from: next.from, to: next.to }) });
  };
  const toggle = (k) => setUi((u) => ({ expanded: { ...u.expanded, [k]: !u.expanded[k] } }));
  const setBoth = (v) => setUi({ expanded: { sales: v, cogs: v } });
  const main = view.error ? null : view.periods[view.main];
  const mainStmt = stmts && stmts[view.main];
  const inv = mainStmt && mainStmt.inventory;
  const cogsTag = !inv || ui.expanded.cogs ? null : inv.unposted ? "Inventory not posted" : !inv.beg && !inv.end && !inv.posted ? "Inventory not entered" : null;
  const fyEndsDec = (Number(company.fiscalYearEndMonth) || 12) === 12;

  return (
    <div className="pnl-shell">
      <PnlStyle />
      <div className="pnl-toolbar">
        <div className="pnl-toolbar-top">
          <h1>Income Statement</h1>
          <label className="pnl-view">View
            <select className="pnl-select" value={ui.view} onChange={(e) => setUi({ view: e.target.value })}>
              {VIEWS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="pnl-controls-row">
          <select className="pnl-select" aria-label="Fiscal year" value={ui.year} onChange={(e) => setYear(Number(e.target.value))}>
            {getAvailableYears(data).map((y) => <option key={y} value={y}>{fyEndsDec ? y : `FY ${y}`}</option>)}
          </select>
          {!byYear && <>
            <select className="pnl-select" aria-label="Quick range" value={quickIdx} onChange={(e) => { const r = quick[Number(e.target.value)]; if (r) setUi({ from: r.from, to: r.to }); }}>
              {quickIdx < 0 && <option value={-1}>Custom dates</option>}
              {quick.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
            </select>
            <span className="pnl-date-field">From <CommitOnBlurDate value={ui.from} onCommit={(v) => setUi({ from: v })} /></span>
            <span className="pnl-date-field">To <CommitOnBlurDate value={ui.to} onCommit={(v) => setUi({ to: v })} /></span>
          </>}
          <label className="pnl-check"><input type="checkbox" checked={ui.hideZero} onChange={(e) => setUi({ hideZero: e.target.checked })} /> Hide zero accounts</label>
          <label className="pnl-check"><input type="checkbox" checked={showPct} onChange={(e) => setUi((u) => ({ pct: { ...u.pct, [u.view]: e.target.checked } }))} /> Show % of Sales</label>
          <div className="pnl-toolbar-actions">
            <button className="pnl-icon-btn" title="Expand all" aria-label="Expand all" onClick={() => setBoth(true)}><ChevronsUpDown size={15} /></button>
            <button className="pnl-icon-btn" title="Collapse all" aria-label="Collapse all" onClick={() => setBoth(false)}><ChevronsDownUp size={15} /></button>
            <button className="pnl-icon-btn" title="Chart view"><BarChart3 size={15} /></button>
            <ExportMenu disabled={!stmts} detailedOnScreen={ui.expanded.sales || ui.expanded.cogs} onExport={exportAs} />
            <button className="pnl-refresh-btn" onClick={() => forceRefresh((n) => n + 1)}><RefreshCw size={13} /> Refresh</button>
          </div>
        </div>
      </div>

      <div className="pnl-card">
        {view.error ? <div className="pnl-notice">{view.error}</div> : <>
          <div className="pnl-card-head">
            <div className="pnl-card-title">Income Statement</div>
            <div className="pnl-company">{company.name || "Your Company Name Inc."}</div>
            <div className="pnl-currency">PHP (Philippine Peso)</div>
            <div className="pnl-period">For the period {dmy(main.start)} to {dmy(main.end)}.</div>
          </div>
          {closing.length > 0 && (
            <div className="pnl-notice"><Info size={13} /> Year-end closing entries left out of this statement: {closing.map((c) => `${c.ref || "no JV No."} (${c.date})`).join(", ")}.</div>
          )}
          {mismatched.map((jv) => (
            <div key={jv.id} className="pnl-notice warn"><span>The beginning inventory line of {jv.jvNo || "an inventory entry"} ({jv.date}) no longer matches the balance before it. <button className="pnl-link" onClick={() => openJv(jv)}>Correct it in the journal</button></span></div>
          ))}
          <div className="pnl-scroll" ref={scroller}>
            <table className="pnl-table pnl-grid">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  {view.columns.map((c, i) => <HeadCell key={i} col={c} view={view} stmts={stmts} />)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Row key={r.key} row={r} view={view} stmts={stmts} open={r.expands && ui.expanded[r.expands]} onToggle={() => toggle(r.expands)}
                    tag={r.key === "cogs" ? cogsTag : null} onPost={setPostPeriod} onOpenJv={openJv}
                    onDrill={(period) => setUi({ drill: { rowKey: r.key, period } })}
                    onInventory={(which, date, v) => setData((d) => setTypedInventory(d, which, date, v))} />
                ))}
              </tbody>
            </table>
          </div>
        </>}
      </div>
      {postPeriod && <PostInventoryModal data={data} setData={setData} postings={postings} period={postPeriod} onClose={() => setPostPeriod(null)} />}
      {drill && (
        <DrillPanel title={drill.title} groups={drill.groups} headerLines={companyHeaderLines(company)} onClose={() => setUi({ drill: null })} onOpenEntry={openEntry}
          fileBase={`${company.registeredName || company.name || "Client"} - Entries - ${drill.title} - ${isoDate(main.start)} to ${isoDate(main.end)}`} />
      )}
    </div>
  );
}

// An amount that opens its entries when it has any behind it.
function Amount({ value, onOpen, label }) {
  if (!onOpen) return fmtParen(value);
  return <button type="button" className="pnl-amt" aria-label={`${label}: ${fmtParen(value)}. Show entries`} onClick={onOpen}>{fmtParen(value)}</button>;
}

function HeadCell({ col, view, stmts }) {
  if (col.type === "change") return <th scope="col" className="num">Change (₱)</th>;
  if (col.type === "changePct") return <th scope="col" className="num pnl-pct">Change (%)</th>;
  if (col.type === "pct") return <th scope="col" className="num pnl-pct">% of Sales</th>;
  const p = view.periods[col.period];
  return (
    <th scope="col" className="num">
      {p.comparative && stmts[col.period].entryCount === 0 && <div className="pnl-noentries">No entries for this period</div>}
      {p.title}
      {view.changes && <div className="pnl-head-dates">{dmy(p.start)} – {dmy(p.end)}</div>}
    </th>
  );
}

// A typed inventory amount, or the posted entry it became.
function InventoryCell({ row, stmt, period, amount, onInventory, onPost, onOpenJv }) {
  const which = row.inventory, { fromLedger, posted, unposted, last } = stmt.inventory;
  const isEnd = which === "end";
  if (isEnd ? posted : fromLedger) {
    const older = isEnd && parseAppDate(posted.date) < period.end;
    return (
      <>
        {amount}
        {isEnd && (
          <div className="pnl-inv-note">
            {posted.jvNo || "Posted"} · {dmy(parseAppDate(posted.date))}<br />
            <button className="pnl-link" onClick={() => onOpenJv(posted)}>Edit in journal</button>
            {older && <> · <button className="pnl-link" onClick={() => onPost(period)}>Post a later count</button></>}
          </div>
        )}
      </>
    );
  }
  const typed = isEnd && fromLedger && !unposted ? 0 : stmt.inventory[which];
  return (
    <>
      <span className="pnl-input-cell">
        {isEnd && "("}
        <Field type="number" align="right" value={typed} onChange={(v) => onInventory(which, isEnd ? period.end : period.start, v)} />
        {isEnd && ")"}
      </span>
      {isEnd && (
        <div className="pnl-inv-note">
          {unposted && <span className="pnl-tag">Not posted</span>} <button className="io-btn pnl-post" onClick={() => onPost(period)}>Post</button>
          {fromLedger && !unposted && <div>Using {fmtParen(stmt.inventory.end)} from {dmy(parseAppDate(last.date))}</div>}
        </div>
      )}
    </>
  );
}

function Row({ row, view, stmts, open, onToggle, tag, onDrill, onInventory, onPost, onOpenJv }) {
  if (row.kind === "section") return <tr className="pnl-section"><td>{row.label}</td><td colSpan={view.columns.length} /></tr>;
  if (row.kind === "note") return <tr className="pnl-line"><td className="dim">{row.label}</td><td className="num" colSpan={view.columns.length}>—</td></tr>;
  const cls = { head: "pnl-headrow", line: "pnl-line" + (row.indent ? " pnl-indent" : ""), total: "pnl-total", grand: "pnl-grand", final: "pnl-grand pnl-final" }[row.kind];
  return (
    <tr className={cls} onClick={row.expands ? onToggle : undefined}>
      <td>
        {row.expands
          ? <button type="button" className="pnl-toggle" aria-expanded={!!open}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{row.label}</button>
          : row.label}
        {tag && <span className="pnl-tag">{tag}</span>}
      </td>
      {view.columns.map((c, i) => {
        const v = cellValue(row, c, stmts);
        if (c.type === "pct" || c.type === "changePct") return <td key={i} className="num pnl-pct">{fmtPct(v)}</td>;
        if (c.type === "change") {
          const good = v * row.effect;
          return <td key={i} className={"num" + (good > 0 ? " pnl-good" : good < 0 ? " pnl-bad" : "")} title={good ? (good > 0 ? "Favourable to net income" : "Unfavourable to net income") : undefined}><Amount value={v} label={`${row.label}, change`} onOpen={stmts.some((s) => canDrill(row, s)) ? () => onDrill(null) : null} /></td>;
        }
        const p = view.periods[c.period];
        const amount = <Amount value={v} label={`${row.label}, ${p.title}`} onOpen={canDrill(row, stmts[c.period]) ? () => onDrill(c.period) : null} />;
        const editable = (row.inventory === "beg" || row.inventory === "end") && !p.isTotal;
        return <td key={i} className="num">{editable ? <InventoryCell row={row} stmt={stmts[c.period]} period={p} amount={amount} onInventory={onInventory} onPost={onPost} onOpenJv={onOpenJv} /> : amount}</td>;
      })}
    </tr>
  );
}

function PnlStyle() {
  return <style>{`
    .pnl-view, .pnl-check, .pnl-date-field { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--pnl-text-dim); }
    .pnl-check { cursor: pointer; color: var(--pnl-text); }
    .pnl-date-field .ledger-field { width: 104px; background: var(--pnl-bg-2); border: 1px solid var(--pnl-border); color: var(--pnl-text); border-radius: 6px; padding: 7px 9px; font-size: 12px; }
    .pnl-notice { display: flex; gap: 7px; align-items: flex-start; background: var(--pnl-bg-3); color: var(--pnl-text); border-radius: 6px; padding: 9px 12px; margin-bottom: 8px; font-size: 12px; line-height: 1.45; }
    .pnl-notice svg { flex-shrink: 0; margin-top: 2px; }
    .pnl-notice.warn { background: var(--warning-bg); color: var(--warning-text); border: 1px solid var(--warning-border); }
    .pnl-scroll { overflow-x: auto; }
    .pnl-grid th { text-align: left; font-size: 11.5px; font-weight: 600; color: var(--pnl-text-dim); padding: 8px 10px; border-bottom: 1px solid var(--pnl-border); vertical-align: bottom; white-space: nowrap; }
    .pnl-grid th.num { text-align: right; }
    .pnl-grid td { padding-left: 10px; padding-right: 10px; }
    .pnl-grid td.num { white-space: nowrap; }
    .pnl-grid th:first-child, .pnl-grid td:first-child { position: sticky; left: 0; z-index: 1; background: var(--pnl-bg-2); min-width: 210px; max-width: 340px; }
    .pnl-grid tr.pnl-section td:first-child { background: var(--pnl-bg-3); border-radius: 4px 0 0 4px; }
    .pnl-grid tr.pnl-indent td:first-child { padding-left: 34px; }
    .pnl-grid tr th.pnl-pct, .pnl-grid tr[class] td.pnl-pct { font-size: 11px; color: var(--pnl-text-dim); font-weight: 400; }
    .pnl-grid tr.pnl-headrow { cursor: pointer; }
    .pnl-grid tr.pnl-headrow td { font-weight: 700; color: var(--pnl-text-strong); padding-top: 10px; padding-bottom: 10px; }
    .pnl-grid tr.pnl-headrow:hover td { background: var(--pnl-bg-3); }
    .pnl-toggle { display: inline-flex; align-items: center; gap: 6px; background: none; border: none; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }
    .pnl-toggle:focus-visible, .pnl-amt:focus-visible { outline: none; box-shadow: var(--focus-ring); border-radius: 4px; }
    .pnl-inv-note { font-family: 'IBM Plex Sans', sans-serif; font-size: 10.5px; color: var(--pnl-text-dim); margin-top: 4px; line-height: 1.5; }
    .pnl-link { background: none; border: none; padding: 0; font: inherit; color: var(--pnl-link); cursor: pointer; text-decoration: underline; }
    .pnl-post { padding: 3px 9px; font-size: 11px; }
    .pnl-wide { grid-column: 1 / -1; margin: 0; }
    .pnl-export { position: relative; }
    .pnl-export-menu { position: absolute; right: 0; top: 36px; z-index: 20; width: 290px; padding: 12px; background: var(--bg-surface-raised); color: var(--text-primary); border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--shadow-pop); font-size: 12px; line-height: 1.4; }
    .pnl-export-menu label { display: flex; gap: 8px; align-items: flex-start; padding: 5px 0; cursor: pointer; }
    .pnl-export-actions { display: flex; gap: 8px; margin-top: 8px; }
    .pnl-amt { background: none; border: none; padding: 0; font: inherit; color: inherit; cursor: pointer; }
    .pnl-amt:hover { text-decoration: underline; }
    .pnl-tag { display: inline-block; margin-left: 8px; font-size: 10.5px; font-weight: 500; padding: 2px 7px; border-radius: 999px; background: var(--warning-bg); color: var(--warning-text); border: 1px solid var(--warning-border); white-space: nowrap; }
    .pnl-head-dates, .pnl-noentries { font-weight: 400; font-size: 10.5px; }
    .pnl-noentries { color: var(--warning-text); }
    .pnl-grid tr[class] td.pnl-good { color: var(--positive); }
    .pnl-grid tr[class] td.pnl-bad { color: var(--negative); }
    .pnl-input-cell { display: inline-flex; }
  `}</style>;
}

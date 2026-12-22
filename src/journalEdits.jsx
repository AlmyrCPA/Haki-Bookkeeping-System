// Edit history of General Journal entries. Each saved change adds one record to jv.edits, in the same update
// as the change itself, holding only what changed (all of a client's data shares one 1 MiB document):
//   { at, by, date?, jvNo?, particulars?, closingEntry?, amount?, lines? } — the previous values
//   lines: [{ n, account, debit, credit, removed? } | { n, added }]
import React, { useState } from "react";
import { num, round2, fmtPlain } from "./BookkeepingApp";

const lineOf = (l) => ({ account: l.account || "", debit: num(l.debit), credit: num(l.credit) });
const isBlank = (l) => !l.account && !num(l.debit) && !num(l.credit);
const sameLine = (a, b) => a.account === b.account && a.debit === b.debit && a.credit === b.credit;
const total = (jv) => round2((jv.lines || []).reduce((s, l) => s + num(l.debit), 0));

// What an edit replaced, or null when nothing changed.
export function journalChange(before, after) {
  const rec = {};
  ["date", "jvNo", "particulars"].forEach((k) => { if ((before[k] || "") !== (after[k] || "")) rec[k] = before[k] || ""; });
  if (!!before.closingEntry !== !!after.closingEntry) rec.closingEntry = !!before.closingEntry;
  const old = before.lines || [], now = after.lines || [];
  const ids = new Set(old.map((l) => l.id));
  const byId = now.some((l) => ids.has(l.id));
  const lines = [];
  const matched = new Set();
  old.forEach((l, i) => {
    const m = byId ? now.find((x) => x.id === l.id) : now[i];
    if (m) matched.add(m);
    if (isBlank(l)) { if (m && !isBlank(m)) lines.push({ n: i + 1, added: true }); return; }
    if (!m || isBlank(m)) lines.push({ n: i + 1, ...lineOf(l), removed: true });
    else if (!sameLine(lineOf(l), lineOf(m))) lines.push({ n: i + 1, ...lineOf(l) });
  });
  now.forEach((l, i) => { if (!matched.has(l) && !isBlank(l)) lines.push({ n: i + 1, added: true }); });
  if (lines.length) rec.lines = lines;
  if (total(before) !== total(after)) rec.amount = total(before);
  return Object.keys(rec).length ? rec : null;
}

// Adds the records for every existing entry `next` changes. History itself can't be edited or removed.
export function recordJournalEdits(prev, next, user, at = new Date()) {
  if (next === prev || next.generalJournal === prev.generalJournal) return next;
  const before = new Map((prev.generalJournal || []).map((jv) => [jv.id, jv]));
  return {
    ...next,
    generalJournal: (next.generalJournal || []).map((jv) => {
      const old = before.get(jv.id);
      if (!old || old === jv) return jv;
      const change = journalChange(old, jv);
      if (!change) return old.edits === jv.edits ? jv : { ...jv, edits: old.edits || [] };
      return { ...jv, edits: [...(old.edits || []), { at: at.toISOString(), by: user, ...change }] };
    }),
  };
}

const when = (iso) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute} ${p.dayPeriod}`;
};
const amountText = (e) => (e.amount === undefined ? "Amount unchanged" : `Previous amount: ${fmtPlain(e.amount)}`);

function details(e, names) {
  const out = [];
  if (e.date !== undefined) out.push(`Previous date: ${e.date || "blank"}`);
  if (e.jvNo !== undefined) out.push(`Previous JV No.: ${e.jvNo || "blank"}`);
  if (e.particulars !== undefined) out.push(`Previous particulars: ${e.particulars || "blank"}`);
  if (e.closingEntry !== undefined) out.push(`Previously ${e.closingEntry ? "" : "not "}marked as a year-end closing entry`);
  (e.lines || []).forEach((l) => out.push(l.added ? `Line ${l.n}: added`
    : `Line ${l.n}${l.removed ? " (removed)" : ""}, previously: ${l.account ? `${l.account} ${names[l.account] ? names[l.account].name : ""}`.trim() : "no account"}, ${l.credit ? `credit ${fmtPlain(l.credit)}` : `debit ${fmtPlain(l.debit)}`}`));
  return out;
}

export function EditNote({ edits, coaByCode }) {
  const [open, setOpen] = useState(false);
  if (!edits || !edits.length) return null;
  const last = edits[edits.length - 1];
  return (
    <div className="jv-edit-note">
      <button type="button" aria-expanded={open} title={open ? "Hide the edit history" : "Show the edit history"} onClick={() => setOpen(!open)}>
        Last edited by {last.by}, {when(last.at)}. {amountText(last)}{edits.length > 1 ? ` (${edits.length} edits)` : ""}
      </button>
      {open && (
        <ol reversed>
          {[...edits].reverse().map((e, i) => (
            <li key={edits.length - i}><strong>{e.by}, {when(e.at)}.</strong> {[amountText(e), ...details(e, coaByCode)].join(". ")}.</li>
          ))}
        </ol>
      )}
    </div>
  );
}

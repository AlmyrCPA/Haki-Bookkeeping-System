// Posts the ending inventory of a statement period to the General Journal.
import React, { useRef, useState } from "react";
import { EntryModalShell, LabeledField, Field, fmtPlain, num, round2, uid, toMDY, parseAppDate, suggestNextJvNo } from "../BookkeepingApp";
import { INVENTORY_ACCOUNTS, balanceOf, inventoryAccountChoices, inventoryEntryOn, inventoryLines, laterInventoryEntry, newInventoryAccount, postInventory, suggestedInventoryAccounts, typedInventory } from "./inventory";
import { addDays, dmy, mdy } from "./periods";

export function PostInventoryModal({ data, setData, postings, period, onClose }) {
  const [date, setDate] = useState(mdy(period.end));
  const [amount, setAmount] = useState(typedInventory(data, "end", period.end));
  const [accounts, setAccounts] = useState(() => suggestedInventoryAccounts(data));
  const [note, setNote] = useState(null); // particulars, once typed over
  const [saving, setSaving] = useState(false);
  const sent = useRef(false);

  const posting = /^\d{2}\/\d{2}\/\d{4}$/.test(date) && toMDY(date) === date ? parseAppDate(date) : null;
  const particulars = note ?? `Ending inventory as of ${posting ? dmy(posting) : date}`;
  const { balance, lines } = posting ? inventoryLines(postings, { date: posting, amount, accounts }) : { balance: 0, lines: [] };
  const names = Object.fromEntries(data.coa.map((a) => [a.code, a.name]));
  const create = (key) => {
    const acct = newInventoryAccount(data, key);
    setData((d) => (d.coa.some((a) => a.code === acct.code) ? d : { ...d, coa: [...d.coa, acct].sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true })) }));
    setAccounts((x) => ({ ...x, [key]: acct.code }));
  };

  const errors = [], warnings = [];
  if (!posting) errors.push("Enter a valid posting date.");
  if (num(amount) < 0) errors.push("Ending inventory can't be negative.");
  if (!accounts.asset || !accounts.end || (balance && !accounts.beg)) errors.push("Choose or create each missing account.");
  if (posting && accounts.asset && !num(amount) && !balance) errors.push("Enter the ending inventory amount.");
  const same = posting && inventoryEntryOn(data, date);
  if (same) errors.push(`${same.jv.jvNo || "An inventory entry"} is already posted on this date. Edit it in the General Journal instead.`);
  if (posting && (posting < period.start || posting > period.end)) warnings.push(`This date is outside the statement's dates (${dmy(period.start)} to ${dmy(period.end)}).`);
  if (accounts.asset) {
    const marked = new Set(data.generalJournal.filter((jv) => jv.inventoryPosting).map((jv) => jv.id));
    const others = new Set(postings.filter((p) => p.code === accounts.asset && !(p.journalKey === "generaljournal" && marked.has(p.rowId))).map((p) => `${p.journalKey}:${p.rowId}`)).size;
    if (others) warnings.push(`${others} other ${others === 1 ? "entry affects" : "entries affect"} ${accounts.asset} ${names[accounts.asset]}. If this client keeps perpetual inventory, don't post here.`);
    const typedBeg = typedInventory(data, "beg", period.start);
    const ledgerBeg = balanceOf(postings, new Set([accounts.asset]), addDays(period.start, -1));
    if (typedBeg && Math.abs(typedBeg - ledgerBeg) >= 0.005) warnings.push(`Beginning Inventory was typed as ${fmtPlain(typedBeg)}, but the ledger balance is ${fmtPlain(ledgerBeg)}. After posting, the statement uses the ledger and the typed amount is cleared. If the typed amount is right, record the opening balance in the General Journal first.`);
  }
  const later = posting && laterInventoryEntry(data, { id: "", date });
  if (later) warnings.push(`A later inventory entry exists (${later.jvNo}, ${later.date}). Its beginning inventory line must be corrected after this.`);

  const post = () => {
    if (sent.current || errors.length) return;
    sent.current = true;
    setSaving(true);
    const id = uid();
    setData((d) => postInventory(d, { id, date, amount, accounts, particulars, period }));
    onClose();
  };
  const total = round2(lines.reduce((s, l) => s + l.debit, 0));

  return (
    <EntryModalShell title="Post ending inventory" submitLabel="Post to General Journal" onCancel={onClose} onSubmit={post} submitDisabled={saving || errors.length > 0} lockDates={[date]}>
      <LabeledField label="Posting date"><Field type="date" value={date} onChange={setDate} /></LabeledField>
      <LabeledField label="Ending inventory"><Field type="number" align="right" value={amount} onChange={setAmount} /></LabeledField>
      {INVENTORY_ACCOUNTS.map(({ key, label }) => (
        <LabeledField key={key} label={label}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <Field type="combo" options={inventoryAccountChoices(data, key).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }))} value={accounts[key]} onChange={(v) => setAccounts((x) => ({ ...x, [key]: v }))} placeholder="Choose an account" />
            {!accounts[key] && <button className="io-btn accent" onClick={() => create(key)}>Create</button>}
          </div>
        </LabeledField>
      ))}
      <LabeledField label="Particulars" wide><Field value={particulars} onChange={setNote} /></LabeledField>
      <div className="modal-lines">
        <table className="ledger-table">
          <thead><tr><th>{posting ? suggestNextJvNo(data.generalJournal, date) : "Entry"}</th><th className="num-head">Debit</th><th className="num-head">Credit</th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}><td>{l.account ? `${l.account} · ${names[l.account] || ""}` : "Account not chosen"}</td><td className="num">{l.debit ? fmtPlain(l.debit) : "—"}</td><td className="num">{l.credit ? fmtPlain(l.credit) : "—"}</td></tr>
            ))}
            {!lines.length && <tr><td colSpan={3} className="empty-row">Enter an amount to see the entry.</td></tr>}
          </tbody>
          <tfoot><tr><td className="totals-label">Total</td><td className="num">{fmtPlain(total)}</td><td className="num">{fmtPlain(round2(lines.reduce((s, l) => s + l.credit, 0)))}</td></tr></tfoot>
        </table>
      </div>
      {errors.map((t) => <div key={t} className="pnl-notice pnl-wide">{t}</div>)}
      {warnings.map((t) => <div key={t} className="pnl-notice warn pnl-wide">{t}</div>)}
    </EntryModalShell>
  );
}

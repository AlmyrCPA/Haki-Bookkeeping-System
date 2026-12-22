// Year-end closing entries. They move income and expenses to equity, so a statement that counted them would
// show a closed year as zero. A voucher's "Year-end closing entry" box decides (jv.closingEntry); until
// someone sets it, an entry counts as closing when its particulars say so and it moves income or expense
// accounts against equity or an Income Summary account.
const PL_TYPES = ["Revenue", "Cost of Sales", "Expense"];
const isSummary = (a) => /income (and expenses? )?summary/i.test((a && a.name) || "");

export function isClosingEntry(jv, coaMap) {
  if (jv.inventoryPosting) return false; // it belongs in the statement
  if (typeof jv.closingEntry === "boolean") return jv.closingEntry;
  if (!/\bclos(e|ed|ing)\b/i.test(jv.particulars || "")) return false;
  const accts = (jv.lines || []).map((l) => coaMap[l.account]).filter(Boolean);
  return accts.some((a) => PL_TYPES.includes(a.type) && !isSummary(a)) && accts.some((a) => a.type === "Equity" || isSummary(a));
}

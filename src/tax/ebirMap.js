// Maps a Haki 1601-C to the input of the supplied eBIRForms builder (ebir1601c.js), and lists what must be
// fixed first. Amounts are whole centavos.
import { num, toMDY } from "../BookkeepingApp";
import { companyInfo } from "./shared";
import { build1601CDraft, validate1601C } from "./ebir1601c";

const cents = (v) => Math.round(num(v) * 100);
const TREATY = { "Special Law": "special", "International Tax Treaty": "treaty", "Special Law and International Tax Treaty": "both" };
const AMOUNTS = [14, 15, 16, 17, 18, 19, 20, 23, 25, 28, 29, 32, 33, 34];
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const digits = (s) => String(s ?? "").replace(/\D/g, "");

// eBIRForms stores three characters: "43A", "050". Also reads "043A", "50" and "043A - Pasig".
export function rdoOf(text) {
  const m = String(text ?? "").trim().toUpperCase().match(/^(?:RDO\s*(?:NO\.?|CODE)?\s*)?0?(\d{2}[A-Z])(?![0-9A-Z])|^(?:RDO\s*(?:NO\.?|CODE)?\s*)?(\d{2,3})(?![0-9A-Z])/);
  return m ? m[1] || m[2].padStart(3, "0") : "";
}

export function ebirInput({ data, form, calc, year, monthIdx, anyTax, other20 }) {
  const i = companyInfo(data);
  return {
    month: monthIdx + 1, year, amended: calc.t("amended") === "Yes", amendmentNo: Number(calc.t("amendNo", 1)) || 1, taxWithheld: anyTax === "Yes",
    sheets: Number(calc.t("sheetsAttached", 0)), tin: i.tin9, branchCode: digits(i.branch).padStart(5, "0"), rdoCode: rdoOf(i.rdo),
    name: oneLine(i.name), address: oneLine(i.address), zip: i.zip, contactNumber: i.contact, email: String(i.email).trim(), category: String(i.category).toLowerCase(), lineOfBusiness: i.c.lineOfBusiness || "",
    treaty: calc.t("taxRelief") === "Yes" ? TREATY[calc.t("taxReliefSpecify")] || "?" : "none",
    amounts: Object.fromEntries(AMOUNTS.map((n) => [n, cents(calc.v["i" + n])])),
    other20: calc.v.i20 ? calc.t("i20Specify", other20) : "", other29: calc.v.i29 ? calc.t("i29Specify") : "",
    schedule: (form.sched || []).map((r) => ({ month: r.month || "", datePaid: r.datePaid ? toMDY(r.datePaid) : "", bankCode: r.bank || "", number: r.number || "", taxPaid: cents(r.taxPaid), shouldBeDue: cents(r.shouldBeDue) })),
  };
}

// Where to fix each problem: a page, or a section of the return.
const PLACES = [
  [/TIN|Branch|RDO|agent name|address|Category|ZIP|Contact|Email/i, "company"], [/Schedule|Item 26/, "c16-sched"], [/13A|sheets/i, "c16-header"], [/description|Item (28|29|3[2-4])\b/, "c16-part2"], [/^Item/, "c16-employees"],
];
export const placeOf = (text) => (PLACES.find(([re]) => re.test(text)) || [])[1] || null;

// → { errors: [{ text, place }], warnings: [text], draft: { filename, content, totals } | null }
export function ebirDraft(args, today = new Date()) {
  const { calc, tie, changedAfter } = args;
  const r = ebirInput(args);
  const errors = validate1601C(r, today);
  if (calc.m("i26")) errors.push("Item 26 has an amount typed without a schedule. Add its month in Schedule 1, then remove the typed amount.");
  if (r.schedule.some((s) => s.month && Number(s.month.slice(3)) * 12 + Number(s.month.slice(0, 2)) >= year12(r))) errors.push("Schedule 1 has a month that isn't before this return's month.");
  if (calc.v.i21 > calc.v.i14 || calc.v.i23 > calc.v.i22) errors.push("Item 21 is more than item 14, or item 23 is more than item 22. Check the employees' amounts.");
  if (errors.length) return { errors: errors.map((text) => ({ text, place: placeOf(text) })), warnings: [], draft: null };
  const draft = build1601CDraft(r, today);
  // The file must carry the page's figures, to the centavo.
  const off = Object.keys(draft.totals).filter((n) => draft.totals[n] !== cents(calc.v["i" + n]));
  if (off.length) return { errors: [{ text: `Items ${off.join(", ")} don't match the page. The file wasn't created.`, place: null }], warnings: [], draft: null };
  const warnings = [...draft.warnings];
  if (tie && tie.status === "variance") warnings.push("Tax withheld doesn't match the GL for this month. See GL Tie-out.");
  if (changedAfter) warnings.push("This month's records changed after filing. The file has the figures as filed. To report the change, start an amended return.");
  if (r.category === "government") warnings.push("The file carries ATC WW010. Check item 5 in eBIRForms for a government agency.");
  if (!r.email) warnings.push("There is no email address in Company Details. eBIRForms needs one in the client's profile.");
  if (calc.v.i36 < 0) warnings.push("Item 36 is an over-remittance.");
  const rows = [[14, "Total amount of compensation"], [21, "Total non-taxable compensation"], [25, "Total taxes withheld"], [26, "Adjustment from previous months"], [36, "Total amount still due/(over-remittance)"]].map(([n, label]) => [n, label, draft.totals[n] / 100]);
  return { errors: [], warnings, draft: { ...draft, rows } };
}
const year12 = (r) => r.year * 12 + r.month;

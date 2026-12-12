import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import {
  LayoutDashboard, Building2, BookOpenText, Users, Truck, ListChecks,
  Receipt, Wallet, ArrowDownToLine, ArrowUpFromLine, ScrollText, Scale,
  ClipboardList, TrendingUp, Landmark, Plus, Trash2, Menu, X, Info,
  ChevronDown, Save, RotateCcw, FileDown, FileUp, BarChart3, RefreshCw, Search, FileText, LogOut,
  Settings, Check, Coins, Pencil, Undo2, Percent, Lock, UserRound, Loader2, AlertTriangle,
} from "lucide-react";
import * as XLSX from "xlsx";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { themeTokenCss, useTheme, useThemeColors } from "./theme";
import { auth } from "./firebase";
import { newWorkbook, addReportSheet, downloadWorkbook, renderTablePdf, safeFilename, nextFrame, writeBlock } from "./reportExport";
import { db } from "./firebase";
import { EmployeesRecordPage, employeeDisplayName, alphalistFieldsFromRecord, normalizeImportedEmployeeRecords } from "./tax/EmployeesRecord";
import { Form1601CPage } from "./tax/Form1601C";
import { QuarterlyTaxPage } from "./tax/QuarterlyTax";
import { EwtReturnsPage } from "./tax/EwtReturns";
import { IncomeQuarterlyPage } from "./tax/IncomeQuarterly";
import { IncomeAnnualPage } from "./tax/IncomeAnnual";
import { AnnualInfoPage, downloadEmployeeAlphalistPdf } from "./tax/AnnualInfo";

/* ============================== CONSTANTS ============================== */

const PESO = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 });
const fmt = (n) => PESO.format(Number(n) || 0);
const fmtPlain = (n) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtParen = (n) => { const v = Number(n) || 0; return v < 0 ? `(${fmtPlain(Math.abs(v))})` : fmtPlain(v); };
const formatDMY = (d) => `${pad2(d.getDate())} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]} ${d.getFullYear()}`;
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isNaN(n) ? 0 : n; };
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
// The year range is no longer a fixed cap — it always includes a sensible window around today,
// but widens automatically to cover whatever years actually appear in the entered data (journals,
// importation, etc.), so nothing is ever hidden just because it falls outside a hardcoded range.
function getAvailableYears(data) {
  const currentYear = new Date().getFullYear();
  const years = new Set([currentYear - 1, currentYear, currentYear + 1, currentYear + 2]);
  const collect = (rows, dateField) => {
    (rows || []).forEach((r) => {
      const d = parseAppDate(r[dateField]);
      if (d) years.add(d.getFullYear());
    });
  };
  if (data) {
    collect(data.sales, "date");
    collect(data.purchases, "date");
    collect(data.disbursements, "date");
    collect(data.receipts, "date");
    collect(data.generalJournal, "date");
    collect(data.pettyCash, "date");
    collect(data.importation, "date");
  }
  const min = Math.min(...years), max = Math.max(...years);
  const result = [];
  for (let y = min; y <= max; y++) result.push(y);
  return result;
}
const QUARTERS = [
  { label: "Q1 (Jan–Mar)", months: [0,1,2] },
  { label: "Q2 (Apr–Jun)", months: [3,4,5] },
  { label: "Q3 (Jul–Sep)", months: [6,7,8] },
  { label: "Q4 (Oct–Dec)", months: [9,10,11] },
];

const BANK_ACCOUNTS = ["Cash on Hand", "Cash in Bank"];
const TERMS = ["Cash", "Credit"];
export const PARTY_TYPES = ["Individual", "Non-Individual"];
const ITEM_TYPES = ["Services", "Other than Capital Goods", "Capital Goods"];
const COA_TYPES = ["Asset", "Liability", "Equity", "Revenue", "Cost of Sales", "Expense"];
const COA_SUBCLASSES = ["Current asset","Non Current Asset","Current Liabilities","Non-current Liabilities","Equity","Revenue","Cost of Goods Sold","Cost of services","Operating expense","Other Income","Other Expense","Income Tax expense"];
const COA_ACCOUNT_TYPES = ["Bank","Account Receivable","Current asset","Fixed Assets","Non Current Asset","Accounts Payable","Current Liabilities","Non-current Liabilities","Equity","Revenue","Cost of Goods Sold","Cost of services","Operating expense","Other Income","Other Expense","Income Tax expense"];
// Seed list for the Fixed Asset "Category" combo — free-form, grows via data.assetCategories.
const ASSET_CATEGORIES = ["Transportation Vehicle","Furniture and Fixtures","Office Equipment","Machinery and Equipment","Building and Improvements","Other"];
const ASSET_STATUSES = ["Active", "Fully Depreciated", "Disposed"];
function assetCategoryOptions(data) {
  const seen = new Set(); const out = [];
  [...ASSET_CATEGORIES, ...((data && data.assetCategories) || [])].forEach((c) => {
    const k = String(c || "").trim();
    if (k && !seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); }
  });
  return out;
}

const DEFAULT_COA = [
  ["1000","Cash on Hand","Asset","Current asset","Bank",""],
  ["1010","Cash in Bank","Asset","Current asset","Bank",""],
  ["1200","Accounts Receivable","Asset","Current asset","Account Receivable",""],
  ["1300","Inventories","Asset","Current asset","Current asset",""],
  ["1400","Input VAT","Asset","Current asset","Current asset","Auto-summarized on VAT Schedule"],
  ["1500","Creditable Withholding Tax","Asset","Current asset","Current asset","From Cash Receipts"],
  ["1600","Security Deposit","Asset","Current asset","Current asset",""],
  ["1700","Transportation Vehicle","Asset","Non Current Asset","Fixed Assets",""],
  ["1701","Furniture and Fixtures","Asset","Non Current Asset","Fixed Assets",""],
  ["1710","Accumulated Depn - Trans. Vehicle","Asset","Non Current Asset","Fixed Assets","Contra-asset"],
  ["1711","Accumulated Depn - Furniture and Fixture","Asset","Non Current Asset","Fixed Assets","Contra-asset"],
  ["2000","Accounts Payable","Liability","Current Liabilities","Accounts Payable",""],
  ["2020","VAT Payable","Liability","Current Liabilities","Current Liabilities",""],
  ["2100","Accrued Expenses","Liability","Current Liabilities","Current Liabilities",""],
  ["2200","Output VAT","Liability","Current Liabilities","Current Liabilities","Auto-summarized on VAT Schedule"],
  ["2300","Withholding Taxes Expanded","Liability","Current Liabilities","Current Liabilities","From Cash Disbursements"],
  ["2400","SSS, PhilHealth and HDMF Payable","Liability","Current Liabilities","Current Liabilities",""],
  ["2500","Advances from Stockholders","Liability","Non-current Liabilities","Non-current Liabilities",""],
  ["2600","Loans Payable","Liability","Non-current Liabilities","Non-current Liabilities",""],
  ["3000","Capital Stock","Equity","Equity","Equity",""],
  ["3001","Retained Earnings","Equity","Equity","Equity","Auto-computed from Net Income"],
  ["3002","Owner's Drawing","Equity","Equity","Equity","Contra-equity"],
  ["4000","Sales","Revenue","Revenue","Revenue",""],
  ["4001","Sales Discount","Revenue","Revenue","Revenue","Contra-revenue"],
  ["4002","Other Income","Revenue","Other Income","Other Income",""],
  ["5001","Purchases","Cost of Sales","Cost of Goods Sold","Cost of Goods Sold",""],
  ["5002","Handling Costs","Cost of Sales","Cost of Goods Sold","Cost of Goods Sold",""],
  ["5003","Purchase Returns and Allowances","Cost of Sales","Cost of Goods Sold","Cost of Goods Sold","Contra-cost-of-sales"],
  ["5004","Logistics Expense","Cost of Sales","Cost of services","Cost of services",""],
  ["5005","Freight","Cost of Sales","Cost of services","Cost of services",""],
  ["5006","Other Services","Cost of Sales","Cost of services","Cost of services",""],
  ["6010","Salaries and Wages","Expense","Operating expense","Operating expense",""],
  ["6020","Depreciation","Expense","Operating expense","Operating expense",""],
  ["6030","Insurance","Expense","Operating expense","Operating expense",""],
  ["6040","Taxes and Licenses","Expense","Operating expense","Operating expense",""],
  ["6050","Transportation and Travel","Expense","Operating expense","Operating expense",""],
  ["6070","Rent Expense","Expense","Operating expense","Operating expense",""],
  ["6080","Association Dues","Expense","Operating expense","Operating expense",""],
  ["6090","Communication, Light and Water","Expense","Operating expense","Operating expense",""],
  ["6120","Gas and Oil","Expense","Operating expense","Operating expense",""],
  ["6130","Office Supplies","Expense","Operating expense","Operating expense",""],
  ["6140","Depreciation - Other","Expense","Operating expense","Operating expense",""],
  ["6150","Representation","Expense","Operating expense","Operating expense",""],
  ["6160","Repairs and Maintenance","Expense","Operating expense","Operating expense",""],
  ["6170","Miscellaneous","Expense","Operating expense","Operating expense",""],
  ["6180","SSS, PhilHealth and HDMF Contributions","Expense","Operating expense","Operating expense",""],
  ["6190","Brokerage Fee","Expense","Operating expense","Operating expense",""],
  ["7100","Income Tax Expense","Expense","Income Tax expense","Income Tax expense",""],
].map(([code,name,type,category,accountType,notes]) => ({ id: code, code, name, type, category, accountType, notes }));

const DEFAULT_ITEMS = [
  ["GASOLINE","6050","Services"],
  ["MATERIALS","5001","Other than Capital Goods"],
  ["PARKING FEE","6050","Services"],
  ["RENT","6070","Services"],
  ["PARKING RENT","6070","Services"],
  ["REPAIRS - GOODS","6160","Other than Capital Goods"],
  ["OFFICE SUPPLIES","6130","Other than Capital Goods"],
  ["TOLL FEE","6050","Services"],
  ["LPG","6120","Services"],
  ["WATER","6090","Services"],
  ["TELEPHONE","6090","Services"],
  ["ELECTRICITY","6090","Services"],
  ["CUSA","6080","Services"],
].map(([item,account,type]) => ({ id: item, item, account, type }));

// EWT Schedule rate groups. Rate alone can't decide the group (Rentals and Professional are both
// 5%), so each ATC carries an explicit ewtGroup; a blank or unknown group counts as "Other".
const EWT_GROUPS = ["Rentals 5%", "Goods 1%", "Services 2%", "Professional 5%", "Professional 10%", "Professional 15%", "Other"];
const DEFAULT_ATC_EWT_GROUPS = {
  WC100: "Rentals 5%", WI100: "Rentals 5%",
  WC158: "Goods 1%", WI158: "Goods 1%",
  WC160: "Services 2%", WI160: "Services 2%", WC120: "Services 2%", WI120: "Services 2%",
  WI010: "Professional 5%", WI011: "Professional 10%", WC010: "Professional 10%", WC011: "Professional 15%",
};

const DEFAULT_ATC = [
  ["WI010",0.05,"Professional/talent fees – individuals (sworn declaration on file, gross income ₱3M or below)"],
  ["WI011",0.10,"Professional/talent fees – individuals (no sworn declaration, or gross income over ₱3M)"],
  ["WC010",0.10,"Professional fees – corporations (gross income ₱720,000 or below)"],
  ["WC011",0.15,"Professional fees – corporations (gross income over ₱720,000)"],
  ["WI100",0.05,"Rental of real property – individual lessor"],
  ["WC100",0.05,"Rental of real property – corporate lessor"],
  ["WI120",0.02,"Contractors (engineering/building/specialty) – individual"],
  ["WC120",0.02,"Contractors (engineering/building/specialty) – corporate"],
  ["WI158",0.01,"Purchases of goods – Top Withholding Agent, individual supplier"],
  ["WC158",0.01,"Purchases of goods – Top Withholding Agent, corporate supplier"],
  ["WI160",0.02,"Purchases of services – Top Withholding Agent, individual supplier"],
  ["WC160",0.02,"Purchases of services – Top Withholding Agent, corporate supplier"],
].map(([code,rate,desc], i) => ({ id: "atc"+i, code, rate, desc, ewtGroup: DEFAULT_ATC_EWT_GROUPS[code] || "" }));

// Earlier builds shipped the four professional-fee ATCs with their rates (and descriptions) swapped.
// Corrects ONLY rows still holding the old wrong rate for that code, so deliberate edits survive; the
// description is replaced only when it is still the old default text. Also fills ewtGroup on default
// codes where the field is missing (never overwrites a value, including a deliberate blank).
// Idempotent — safe to run on every load / backup restore.
const ATC_RATE_FIXES = {
  WI010: { wrong: 0.10, right: 0.05, oldDesc: "Professional/talent fees – individuals (no sworn declaration, or gross income over ₱3M)" },
  WI011: { wrong: 0.05, right: 0.10, oldDesc: "Professional/talent fees – individuals (sworn declaration on file, ₱3M or below)" },
  WC010: { wrong: 0.15, right: 0.10, oldDesc: "Professional fees – corporations (gross income over ₱720,000)" },
  WC011: { wrong: 0.10, right: 0.15, oldDesc: "Professional fees – corporations (gross income ₱720,000 or below)" },
};
const PROF_FEE_ATCS = Object.keys(ATC_RATE_FIXES);
function fixAtcDefaults(atcRows) {
  if (!Array.isArray(atcRows)) return atcRows;
  return atcRows.map((r) => {
    const code = String(r.code || "").trim().toUpperCase();
    let next = r;
    const fix = ATC_RATE_FIXES[code];
    if (fix && Math.abs(num(r.rate) - fix.wrong) < 1e-9) {
      const corrected = DEFAULT_ATC.find((a) => a.code === code);
      next = { ...next, rate: fix.right, ...(r.desc === fix.oldDesc && corrected ? { desc: corrected.desc } : {}) };
    }
    if ((next.ewtGroup === undefined || next.ewtGroup === null) && DEFAULT_ATC_EWT_GROUPS[code]) next = { ...next, ewtGroup: DEFAULT_ATC_EWT_GROUPS[code] };
    return next;
  });
}

const VAT_TYPE_BOOKS = ["Purchase journal", "Sales journal"];
const VAT_TYPE_SLSPI_FIELDS = ["Services", "Capital goods", "Other than capital goods", "Exempt", "Zero-Rated", "Exempt Sales", "Zero-Rated Sales", "Taxable Sales", "Importation", "Importation – No VAT"];
const DEFAULT_VAT_TYPES = [
  ["12% VAT on Purchases (Services)", "Purchase journal", "Services"],
  ["12% VAT on Purchases (Goods)", "Purchase journal", "Other than capital goods"],
  ["12% VAT on Purchases (Capital Goods)", "Purchase journal", "Capital goods"],
  ["0% VAT-exempt Purchases", "Purchase journal", "Exempt"],
  ["0% Zero-rated VAT purchases", "Purchase journal", "Zero-Rated"],
  ["12% Services by Non-residents", "Purchase journal", "Services"],
  ["0% Non-VAT purchases", "Purchase journal", ""],
  ["0% Non VAT sales", "Sales journal", ""],
  ["0% VAT Exempt Sales", "Sales journal", "Exempt Sales"],
  ["0% Zero rated Sales", "Sales journal", "Zero-Rated Sales"],
  ["12% VATable Sales (Goods)", "Sales journal", "Taxable Sales"],
  ["12% VATable Sales (Services)", "Sales journal", "Taxable Sales"],
  ["Importation", "Purchase journal", "Importation"],
  ["Importation – No VAT", "Purchase journal", "Importation – No VAT"],
].map(([vatType, books, slspiField], i) => ({ id: "vt" + i, vatType, books, slspiField }));

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const pad2 = (n) => String(n).padStart(2, "0");
const todayMDY = () => { const d = new Date(); return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}`; };
const todayFileStamp = () => { const d = new Date(); return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${d.getFullYear()}`; };
// Parses either "MM/DD/YYYY" (current storage format) or legacy "YYYY-MM-DD" (older backups) into a Date at local midnight.
function parseAppDate(str) {
  if (!str) return null;
  const s = String(str).trim();
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) return new Date(Number(mdy[3]), Number(mdy[1]) - 1, Number(mdy[2]));
  const ymd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
// Normalizes any recognized date string to canonical "MM/DD/YYYY" for storage/display.
function toMDY(str) {
  const d = parseAppDate(str);
  return d ? `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}` : (str || "");
}

export const emptyCompany = {
  name: "", registeredName: "", address: "", zipCode: "", tin: "", rdo: "", lineOfBusiness: "",
  atp: "", dateRegistered: "", preparedBy: "", taxpayerType: "Non-Individual",
  surname: "", firstName: "", middleName: "",
  branchCode: "0000", addr1: "", addr2: "", tradeName: "",
  vatStatus: "VAT Registered",
  // Payor's Authorized Representative — feeds the 2307 certificate's signature block.
  authorizedSignatory: "", signatoryPosition: "", signatoryTin: "", signatureImage: "",
  // Shared by the BIR return tabs (1601-C, 2550Q/2551Q, 0619-E/1601-EQ, 1701Q/1702Q, 1701/1702-RT, 1604-C/E).
  contactNumber: "", email: "", withholdingCategory: "Private", topWithholdingAgent: "No",
  fiscalYearEndMonth: 12, yearBusinessStarted: "", dateIncorporation: "",
  // Individuals
  dateOfBirth: "", citizenship: "Filipino", civilStatus: "Single", spouseHasIncome: "No",
  spouseName: "", spouseTin: "", spouseEmployer: "", filerKind: "Business", taxRateElection: "Graduated + Itemized",
  foreignTaxNumber: "", claimsForeignTaxCredit: "No",
  // Non-individuals
  deductionMethod: "Itemized", incomeTaxRegime: "Regular 25%", taxRelief: "No", taxReliefSpecify: "",
  incomeExempt: "No", incomeSpecialRate: "No",
  treasurerName: "", treasurerTitle: "", treasurerTin: "",
  // Tax agent (optional)
  taxAgentAccreditationNo: "", taxAgentIssueDate: "", taxAgentExpiryDate: "", taxAgentTin: "", taxAgentRollNo: "", taxAgentMcle: "",
};

const NAV = [
  { group: "Overview", items: [
    { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  ]},
  { group: "Setup", items: [
    { key: "company", label: "Company Details", icon: Building2 },
    { key: "coa", label: "Chart of Accounts", icon: BookOpenText },
    { key: "customers", label: "Customers Master", icon: Users },
    { key: "suppliers", label: "Suppliers Master", icon: Truck },
    { key: "items", label: "Item Record", icon: ListChecks },
    { key: "employeerecords", label: "Employees Record", icon: UserRound },
    { key: "atc", label: "ATC Reference", icon: ListChecks },
    { key: "vattypes", label: "VAT Type", icon: Scale },
  ]},
  { group: "Journals", items: [
    { key: "sales", label: "Sales Journal", icon: Receipt },
    { key: "creditmemos", label: "Credit Memos (register)", icon: Undo2 },
    { key: "purchases", label: "Purchase Journal", icon: Wallet },
    { key: "disbursements", label: "Cash Disbursements", icon: ArrowUpFromLine },
    { key: "receipts", label: "Cash Receipts", icon: ArrowDownToLine },
    { key: "generaljournal", label: "General Journal", icon: ScrollText },
    { key: "pettycash", label: "Petty Cash Journal", icon: Coins },
    { key: "fixedassets", label: "Fixed Asset Ledger", icon: Landmark },
    { key: "generalledger", label: "General Ledger", icon: BookOpenText },
  ]},
  { group: "Reports", items: [
    { key: "vat", label: "VAT Schedule", icon: Scale },
    { key: "ewt", label: "EWT Schedule", icon: Percent },
    { key: "ledger", label: "Monthly Ledger", icon: ClipboardList },
    { key: "transactions", label: "Transaction Details", icon: Search },
    { key: "trial", label: "Trial Balance", icon: ClipboardList },
    { key: "income", label: "Income Statement", icon: TrendingUp },
    { key: "balance", label: "Balance Sheet", icon: Landmark },
    { key: "apaging", label: "AP Aging", icon: ClipboardList },
    { key: "araging", label: "AR Aging", icon: ClipboardList },
  ]},
  { group: "Tax Compliance", items: [
    { key: "importation", label: "Importation Ledger", icon: ArrowDownToLine },
    { key: "slspi", label: "SLSPI", icon: FileText },
    { key: "qap", label: "QAP", icon: FileText },
    { key: "ewtreturns", label: "0619-E / 1601-EQ", icon: FileText },
    { key: "sawt", label: "SAWT", icon: FileText },
    { key: "form2307", label: "Creditable Withholding Taxes", icon: FileText },
    { key: "form1601c", label: "1601-C", icon: FileText },
    { key: "quarterlytax", label: "2550Q - Quarterly VAT", icon: FileText },
    { key: "incomeq", label: "1702Q", icon: FileText },
    { key: "incomeannual", label: "1702-RT", icon: FileText },
    { key: "annualinfo", label: "1604-C / 1604-E", icon: FileText },
    { key: "alphalist", label: "Alphalist of Employees", icon: FileText },
  ]},
];
// Some Tax Compliance labels follow Company Details (VAT status / taxpayer type).
function navLabel(item, company) {
  const c = company || {};
  if (item.key === "quarterlytax") return c.vatStatus === "Non-VAT" ? "2551Q - Percentage Tax" : "2550Q - Quarterly VAT";
  if (item.key === "incomeq") return c.taxpayerType === "Individual" ? "1701Q" : "1702Q";
  if (item.key === "incomeannual") return c.taxpayerType === "Individual" ? "1701" : "1702-RT";
  return item.label;
}

/* ============================== INITIAL STATE ============================== */

export function makeInitialData() {
  return {
    company: { ...emptyCompany },
    coa: fillItrLineDefaults(DEFAULT_COA),
    items: DEFAULT_ITEMS,
    atc: DEFAULT_ATC,
    vatTypes: DEFAULT_VAT_TYPES,
    customers: [],
    suppliers: [],
    sales: [],
    purchases: [],
    disbursements: [],
    receipts: [],
    generalJournal: [],
    pettyCash: [], // unsupported cash purchases held as Drafts until posted to Cash Disbursements
    creditMemos: [], // Credit Memos register — Draft until posted as a General Journal entry
    vatSchedule: {}, // { [year]: { openingCarryOver, paid: [q1, q2, q3, q4] } } — the VAT Schedule's typed inputs
    ewtSchedule: {}, // { [year]: { [monthIdx]: { paid, dateFiled, datePaid, bank, refNo } } } — the EWT Schedule's typed inputs
    dismissedNotices: {}, // { [noticeKey]: true } — one-time notices the user has dismissed
    inventoryLog: [], // {id, year, month, beginning, ending}
    importation: [],
    fixedAssets: [],
    assetCategories: [],        // free-form Fixed Asset categories added by the user
    ignoredAssetCandidates: [], // source-transaction ids dismissed from the reconciliation notice
    form2307: [],
    employees: [],
    employeeRecords: [], // Employees Record master file (Setup)
    // BIR return worksheets, keyed by period: month "2026-10", quarter "2026-Q3", year "2026"
    form1601c: {}, form2550q: {}, form2551q: {}, form0619e: {}, form1601eq: {},
    form1701q: {}, form1702q: {}, form1701: {}, form1702: {}, form1604c: {}, form1604e: {},
    lockPeriod: null, // { year, month } — transactions dated through the end of that month are closed
  };
}

function makeSampleAddOns() {
  return {
    customers: [
      { id: uid(), tin: "008-064-433", name: "ARQUEE CORP", registeredName: "ARQUEE CORP", firstName: "", middleName: "", surname: "", address: "MANDAUE CITY, CEBU", type: "Non-Individual", account: "SALES", taxCode: 0.12 },
      { id: uid(), tin: "230-805-640", name: "DELA CERNA LIBRADO PRACULLUS", registeredName: "", firstName: "LIBRADO", middleName: "PRACULLUS", surname: "DELA CERNA", address: "STA ROSA, LAGUNA", type: "Individual", account: "SALES", taxCode: 0.12 },
    ],
    suppliers: [
      { id: uid(), tin: "259-225-658", name: "BAJARO JOHN PAULO D.", registeredName: "", firstName: "JOHN PAULO", middleName: "DECO", surname: "BAJARO", address: "METRO MANILA", itemCode: "MATERIALS", accountTitle: "Purchases", type: "Individual", taxCode: "Non-VAT", businessStyle: "MR DIY" },
      { id: uid(), tin: "200-035-311", name: "ACE HARDWARE PHILIPPINES INC.", registeredName: "ACE HARDWARE PHILIPPINES INC.", firstName: "", middleName: "", surname: "", address: "SM SEASIDE CITY CEBU", itemCode: "REPAIRS - GOODS", accountTitle: "Repairs and Maintenance", type: "Non-Individual", taxCode: "VAT", businessStyle: "" },
    ],
    sales: [
      computeSalesRow({ id: uid(), date: "01/05/2026", siNo: "SI-0001", customer: "ARQUEE CORP", tin: "008-064-433", address: "MANDAUE CITY, CEBU", desc: "Assorted merchandise sold", vatable: 5000, exempt: 0, zeroRated: 0, terms: "Cash", coaCode: "4000", bankAccount: "Cash on Hand" }),
    ],
    purchases: [
      computePurchaseRow({ id: uid(), date: "01/06/2026", invNo: "INV-8891", supplier: "ACE HARDWARE PHILIPPINES INC.", tin: "200-035-311", address: "SM SEASIDE CITY CEBU", itemCode: "REPAIRS - GOODS", desc: "REPAIRS - GOODS", vatType: "12% VAT on Purchases (Goods)", atc: "WC158", atcRate: 0.01, vatable: 10000, nonvat: 0, terms: "Credit", coaCode: "6160", bankAccount: "Cash on Hand" }),
    ],
    disbursements: [
      computeDisbRow({ id: uid(), date: "01/07/2026", tin: "", vendor: "Meralco", cvNo: "CV-001", desc: "January electricity bill", atc: "", atcRate: 0, amount: 3500, bankAccount: "Cash in Bank", coaCode: "6090" }),
      computeDisbRow({ id: uid(), date: "01/20/2026", tin: "259-225-658", vendor: "BAJARO JOHN PAULO D.", cvNo: "CV-002", desc: "Bookkeeping services, January", atc: "WI010", atcRate: 0.05, amount: 8000, bankAccount: "Cash in Bank", coaCode: "6160" }),
    ],
    receipts: [
      computeReceiptRow({ id: uid(), date: "01/08/2026", from: "Juan Dela Cruz Store", orNo: "OR-2201", desc: "Collection of December receivable", atc: "", atcRate: 0, amount: 5000, cwt: 0, bankAccount: "Cash on Hand", coaCode: "1200" }),
      computeReceiptRow({ id: uid(), date: "01/22/2026", from: "ARQUEE CORP", orNo: "OR-2202", desc: "Rental income, January", atc: "WI100", atcRate: 0.05, amount: 20000, cwt: 1000, bankAccount: "Cash in Bank", coaCode: "1200" }),
    ],
    generalJournal: [
      { id: uid(), jvNo: "JV-001", date: "01/31/2026", particulars: "To record January rent adjustment", lines: [
        { id: uid(), account: "6070", debit: 1000, credit: 0 },
        { id: uid(), account: "1010", debit: 0, credit: 1000 },
      ]},
    ],
  };
}

// Normalizes any legacy (e.g. YYYY-MM-DD) date strings in loaded/imported data to MM/DD/YYYY.
// Earlier builds shipped the two default purchase VAT types with their SLSPI Field swapped
// ("(Services)" -> Other than capital goods, "(Goods)" -> Services), which mis-bucketed the SLP.
// Corrects ONLY rows still holding the old wrong default value, so deliberate user edits are kept.
// Idempotent — safe to run on every load / backup restore.
const VAT_TYPE_SLSPI_FIXES = [
  ["12% VAT on Purchases (Services)", "Other than capital goods", "Services"],
  ["12% VAT on Purchases (Goods)", "Services", "Other than capital goods"],
];
function fixSwappedVatTypeDefaults(vatTypes) {
  if (!Array.isArray(vatTypes)) return vatTypes;
  return vatTypes.map((v) => {
    const fix = VAT_TYPE_SLSPI_FIXES.find(([name, wrong]) => v.vatType === name && v.slspiField === wrong);
    return fix ? { ...v, slspiField: fix[2] } : v;
  });
}

// Income tax return (1701 Schedule 4 / 1702-RT Schedule I) deduction lines an expense account maps to.
const ITR_LINES = [
  "1 Amortizations", "2 Bad debts", "3 Charitable contributions", "4 Depletion", "5 Depreciation",
  "6 Entertainment, amusement and recreation", "7 Fringe benefits", "8 Interest", "9 Losses", "10 Pension trusts",
  "11 Rental", "12 Research and development", "13 Salaries, wages and allowances",
  "14 SSS, GSIS, PhilHealth, HDMF and other contributions", "15 Taxes and licenses", "16 Transportation and travel",
  "17a Janitorial and messengerial", "17b Professional fees", "17c Security services", "17d Others",
];
const ITR_NON_DEDUCTIBLE = "Non-deductible";
const ITR_LINE_OPTIONS = [...ITR_LINES, ITR_NON_DEDUCTIBLE];
function guessItrLine(a) {
  const n = String(a.name || "").toLowerCase();
  if (/income tax/.test(n) || /income tax/i.test(a.category || "")) return ITR_NON_DEDUCTIBLE;
  const rules = [
    [/sss|philhealth|phic|hdmf|pag-?ibig|contribution/, 14], [/salar|wage|allowance|13th|bonus/, 13], [/depletion/, 4],
    [/depreciation/, 5], [/amorti/, 1], [/bad debt/, 2], [/charit|donation/, 3], [/represent|entertain|amusement/, 6],
    [/fringe/, 7], [/interest/, 8], [/pension|retirement/, 10], [/rent/, 11], [/research/, 12],
    [/taxes and licen|license|permit/, 15], [/transport|travel|gas and oil|fuel|parking|toll/, 16],
    [/janitor|messeng/, "17a"], [/professional|brokerage|legal|audit|accounting fee|consult/, "17b"], [/security/, "17c"], [/loss/, 9],
  ];
  const hit = rules.find(([re]) => re.test(n));
  return hit ? ITR_LINES.find((l) => l.startsWith(hit[1] + " ")) : "";
}
// Fills itrLine once per expense account (undefined only), so a user choice, including a blank, is never overwritten.
function fillItrLineDefaults(coa) {
  if (!Array.isArray(coa)) return coa;
  return coa.map((a) => (a.type === "Expense" && a.itrLine === undefined) ? { ...a, itrLine: guessItrLine(a) } : a);
}

function normalizeDatesInData(d) {
  const fixRows = (arr) => (arr || []).map((r) => ({ ...r, date: toMDY(r.date) }));
  const nonVat = d.company && d.company.vatStatus === "Non-VAT";
  return {
    ...d,
    ...(Array.isArray(d.coa) ? { coa: fillItrLineDefaults(d.coa) } : {}),
    ...(d.company ? { company: { ...emptyCompany, ...d.company } } : {}),
    ...(Array.isArray(d.vatTypes) ? { vatTypes: ensureImportationVatTypes(fixSwappedVatTypeDefaults(d.vatTypes)) } : {}),
    ...(Array.isArray(d.importation) ? { importation: migrateImportationRows(d.importation) } : {}),
    ...(Array.isArray(d.atc) ? { atc: fixAtcDefaults(d.atc) } : {}),
    // Non-VAT companies: older rows were saved with 12% output VAT; recompute them without it.
    sales: nonVat ? fixRows(d.sales).map((r) => (num(r.outputVat) ? computeSalesRow(r, false) : r)) : fixRows(d.sales),
    purchases: fixRows(d.purchases),
    disbursements: fixRows(d.disbursements),
    receipts: fixRows(d.receipts),
    generalJournal: (d.generalJournal || []).map((jv) => ({ ...jv, date: toMDY(jv.date) })),
    pettyCash: fixRows(d.pettyCash),
  };
}

/* ============================== ROW COMPUTE HELPERS ============================== */

// A Non-VAT company charges no output VAT, so its sales rows carry outputVat 0 and the total is the
// gross receipts as entered. Callers pass isVatCompany(data); omitted = VAT Registered (old behavior).
const isVatCompany = (data) => ((data && data.company && data.company.vatStatus) || "VAT Registered") !== "Non-VAT";
function computeSalesRow(r, isVat = true) {
  const vatable = num(r.vatable), exempt = num(r.exempt), zeroRated = num(r.zeroRated);
  const outputVat = isVat ? round2(vatable * 0.12) : 0;
  const total = round2(vatable + exempt + zeroRated + outputVat);
  return { ...r, outputVat, total };
}

function computePurchaseRow(r) {
  const vatable = num(r.vatable), nonvat = num(r.nonvat), atcRate = num(r.atcRate);
  const inputVat = round2(vatable * 0.12);
  const total = round2(vatable + nonvat + inputVat);
  const ewt = round2((vatable + nonvat) * atcRate);
  const net = round2(total - ewt);
  return { ...r, inputVat, total, ewt, net };
}

function computeDisbRow(r) {
  const amount = num(r.amount), atcRate = num(r.atcRate);
  const ewt = round2(amount * atcRate);
  return { ...r, ewt, net: round2(amount - ewt) };
}

function computeReceiptRow(r) {
  const amount = num(r.amount), cwt = num(r.cwt);
  return { ...r, net: round2(amount - cwt) };
}

// Philippine TINs are a 9-digit core identifier, optionally followed by a 3-4 digit branch code
// (e.g. "123-456-789" vs "123-456-789-000"). Matching on the full string would silently fail to
// find a customer whenever one side includes the branch code and the other doesn't — so this
// compares on the core 9 digits only, which is what actually identifies the taxpayer.
function normalizeTin(tin) {
  return String(tin ?? "").replace(/\D/g, "").slice(0, 9);
}

// BIR Form 2307 log — a manually-maintained record of certificates received. CWT is a plain
// product (Income Payment × Rate), unlike Cash Receipts' VAT-exclusive CWT formula, since a 2307
// certificate states the withheld amount directly rather than being derived from a VAT-inclusive
// collection.
function compute2307Row(r) {
  const cwt = round2(num(r.incomePayment) * num(r.atcRate));
  return { ...r, cwt };
}

// BIR Form 2316 / Alphalist of Employees. Taxable compensation is simply gross minus the
// non-taxable/exempt portion (statutory minimum wage, de minimis within limits, mandatory
// contributions, 13th month & other benefits within the ₱90,000 threshold, etc. — the user
// determines what's non-taxable and enters the net figure directly, matching how the BIR's own
// Alphalist Data Entry Module expects these two summary figures rather than a full itemized break).
// BIR Form 1604-C, Schedule 1 (regular employees) / Schedule 2 (minimum wage earners) — field
// numbers in comments match the official Alphalist layout so the mapping stays traceable.
// Non-taxable and taxable amounts are entered as their individual components (13th month, de
// minimis, mandatory contributions, basic salary, etc.) and every subtotal is derived exactly the
// way the BIR form derives it, rather than asking for pre-summed figures.
function computeEmployeeRow(r) {
  const mwe = r.isMWE === "Y";
  // Present employer — non-taxable (7b..7e), plus MWE's own non-taxable pay components when applicable
  const pNonTaxParts = [num(r.p13thMonthNonTax), num(r.pDeMinimis), num(r.pContributions), num(r.pSalariesNonTax)];
  if (mwe) pNonTaxParts.push(num(r.mweBasicPay), num(r.mweHolidayPay), num(r.mweOvertimePay), num(r.mweNightDiff), num(r.mweHazardPay));
  const pTotalNonTax = round2(pNonTaxParts.reduce((a, v) => a + v, 0)); // 7f
  // Present employer — taxable (7g..7i)
  const pTotalTax = round2(num(r.pBasicSalary) + num(r.p13thMonthExcess) + num(r.pSalariesTax)); // 7j
  const pGross = round2(pTotalNonTax + pTotalTax); // 7a

  // Previous employer, same shape (12b..12j)
  const prevTotalNonTax = round2(num(r.prev13thMonthNonTax) + num(r.prevDeMinimis) + num(r.prevContributions) + num(r.prevSalariesNonTax)); // 12f
  const prevTotalTax = round2(num(r.prevBasicSalary) + num(r.prev13thMonthExcess) + num(r.prevSalariesTax)); // 12j
  const prevGross = round2(prevTotalNonTax + prevTotalTax); // 12a

  const totalTaxableComp = round2(pTotalTax + prevTotalTax); // 13
  const totalWithheld = round2(num(r.taxWithheldPrev) + num(r.taxWithheldPresent)); // 15a+15b
  const netAfterCredit = round2(num(r.taxDue) - totalWithheld - num(r.taxCredit5pct));
  const amtWithheldDec = Math.max(0, netAfterCredit); // 17a
  const amtRefunded = Math.max(0, -netAfterCredit); // 17b

  return {
    ...r,
    pTotalNonTax, pTotalTax, pGross,
    prevTotalNonTax, prevTotalTax, prevGross,
    totalTaxableComp, amtWithheldDec, amtRefunded,
  };
}

// Landed cost = dutiable value + customs duty + excise tax + other BOC charges.
// VAT on importation = 12% × landed cost, unless the user typed the IEIRD figure (vatOverride).
// Total paid to BOC = duties + excise + other charges + VAT (the dutiable value goes to the supplier).
function computeImportationRow(r) {
  const dutiableValue = num(r.dutiableValue), customsDuty = num(r.customsDuty), exciseTax = num(r.exciseTax), otherCharges = num(r.otherCharges);
  const vatRate = r.vatRate === "" || r.vatRate == null ? 0.12 : num(r.vatRate);
  const landedCost = round2(dutiableValue + customsDuty + exciseTax + otherCharges);
  const vatComputed = round2(landedCost * vatRate);
  const hasOverride = r.vatOverride !== undefined && r.vatOverride !== null && r.vatOverride !== "";
  const vatPaid = hasOverride ? round2(num(r.vatOverride)) : vatComputed;
  const bocCharges = round2(customsDuty + exciseTax + otherCharges);
  const totalPaidBoc = round2(bocCharges + vatPaid);
  return { ...r, landedCost, vatComputed, vatPaid, bocCharges, totalPaidBoc };
}
// Rows saved before the posting change kept VAT = dutiable × rate; freeze that figure as the typed
// VAT so the schedule doesn't move, and give them the default payment method / VAT status.
function migrateImportationRows(rows) {
  return (rows || []).map((r) => {
    if (r.vatModel === 2) return r;
    return computeImportationRow({
      paymentMethod: "BOC paid directly", vatStatus: "VAT-registered – VAT creditable", ...r,
      vatOverride: r.vatOverride != null && r.vatOverride !== "" ? r.vatOverride : (r.vatPaid != null ? num(r.vatPaid) : ""),
      vatModel: 2,
    });
  });
}
const IMPORTATION_VAT_TYPES = [
  { id: "vt-imp", vatType: "Importation", books: "Purchase journal", slspiField: "Importation" },
  { id: "vt-imp-novat", vatType: "Importation – No VAT", books: "Purchase journal", slspiField: "Importation – No VAT" },
];
function ensureImportationVatTypes(vatTypes) {
  const list = Array.isArray(vatTypes) ? vatTypes : [];
  const missing = IMPORTATION_VAT_TYPES.filter((t) => !list.some((v) => v.vatType === t.vatType));
  return missing.length ? [...list, ...missing] : list;
}

// Straight-line depreciation, the standard method for simple bookkeeping. Accumulated depreciation
// is an Opening balance (whatever was already recorded under a prior system before this asset was
// set up in Haki) plus what's ACTUALLY been posted to the General Journal since (via postedPeriods)
// — so the ledger ties out to the books while still supporting migrated assets.
function computeAssetRow(r) {
  const cost = num(r.cost), salvage = num(r.salvageValue), lifeYears = num(r.usefulLifeYears);
  const depreciableBase = Math.max(0, round2(cost - salvage));
  const totalMonths = Math.round(lifeYears * 12);
  const monthlyDep = totalMonths > 0 ? round2(depreciableBase / totalMonths) : 0;
  const postedCount = (r.postedPeriods || []).length;
  const openingAccumDep = num(r.openingAccumulatedDep);       // recorded before this asset entered Haki
  const postedDep = round2(monthlyDep * postedCount);          // posted through Haki's own monthly posting
  const accumulatedDep = Math.min(depreciableBase, round2(openingAccumDep + postedDep));
  const bookValue = round2(cost - accumulatedDep);
  const fullyDepreciated = depreciableBase > 0 && accumulatedDep >= depreciableBase;
  return { ...r, monthlyDep, accumulatedDep, bookValue, fullyDepreciated };
}
// The date Haki should start computing NEW monthly depreciation from — same as Acquisition Date for
// an asset bought after adopting Haki, but different for a migrated asset (the gap is covered by the
// Opening Accumulated Depreciation).
const assetDepStartDate = (a) => a.depreciationStartDate || a.acquisitionDate;

/* ============================== EXCEL IMPORT / EXPORT ============================== */


const SALES_COLS = [
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "SI/OR No.", field: "siNo" },
  { header: "Customer Name", field: "customer" },
  { header: "TIN", field: "tin" },
  { header: "Address", field: "address" },
  { header: "Description", field: "desc" },
  { header: "VATable Sales", field: "vatable", type: "number" },
  { header: "VAT-Exempt", field: "exempt", type: "number" },
  { header: "Zero-Rated", field: "zeroRated", type: "number" },
  { header: "Terms (Cash/Credit)", field: "terms" },
  { header: "Account Code", field: "coaCode" },
  { header: "Bank Account", field: "bankAccount" },
];
const PURCHASE_COLS = [
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "Supplier Inv./OR", field: "invNo" },
  { header: "Supplier Name", field: "supplier" },
  { header: "TIN", field: "tin" },
  { header: "Address", field: "address" },
  { header: "Item Code", field: "itemCode" },
  { header: "Description", field: "desc" },
  { header: "VAT Type", field: "vatType" },
  { header: "ATC Code", field: "atc" },
  { header: "VATable", field: "vatable", type: "number" },
  { header: "Non-VAT", field: "nonvat", type: "number" },
  { header: "Terms (Cash/Credit)", field: "terms" },
  { header: "Account Code", field: "coaCode" },
  { header: "Bank Account", field: "bankAccount" },
];
const DISB_COLS = [
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "TIN", field: "tin" },
  { header: "Suppliers Name", field: "vendor" },
  { header: "Payment Ref.", field: "cvNo" },
  { header: "Description", field: "desc" },
  { header: "ATC Code", field: "atc" },
  { header: "Amount", field: "amount", type: "number" },
  { header: "Bank Account", field: "bankAccount" },
  { header: "Account Code", field: "coaCode" },
];
const RECEIPT_COLS = [
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "Received From", field: "from" },
  { header: "OR/Ref No.", field: "orNo" },
  { header: "Description", field: "desc" },
  { header: "ATC Code", field: "atc" },
  { header: "Amount", field: "amount", type: "number" },
  { header: "CWT", field: "cwt", type: "number" },
  { header: "Bank Account", field: "bankAccount" },
  { header: "Account Code", field: "coaCode" },
];
const FORM2307_COLS = [
  { header: "Month (MM/DD/YYYY)", field: "date" },
  { header: "TIN", field: "tin" },
  { header: "Customer's Name", field: "customerName" },
  { header: "Surname", field: "surname" },
  { header: "First Name", field: "firstName" },
  { header: "Middle Name", field: "middleName" },
  { header: "ATC Code", field: "atc" },
  { header: "Income Payment", field: "incomePayment", type: "number" },
];
const EMPLOYEE_COLS = [
  { header: "Year", field: "year", type: "number" },
  { header: "TIN", field: "tin" },
  { header: "Last Name", field: "lastName" },
  { header: "First Name", field: "firstName" },
  { header: "Middle Name", field: "middleName" },
  { header: "Nationality (foreigners only)", field: "nationality" },
  { header: "Registered Address", field: "address" },
  { header: "ZIP Code", field: "zipCode" },
  { header: "Statutory Minimum Wage Earner (Y/N)", field: "isMWE" },
  { header: "Employment Status (R/CP/C/P/S)", field: "empStatus" },
  { header: "Employment Period From", field: "empFrom" },
  { header: "Employment Period To", field: "empTo" },
  { header: "Reason of Separation", field: "sepReason" },
  { header: "13th Month Pay & Other Benefits (Non-Taxable)", field: "p13thMonthNonTax", type: "number" },
  { header: "De Minimis Benefits", field: "pDeMinimis", type: "number" },
  { header: "SSS/GSIS/PHIC/HDMF & Union Dues", field: "pContributions", type: "number" },
  { header: "Salaries (₱250K & below) & Other Non-Taxable", field: "pSalariesNonTax", type: "number" },
  { header: "Basic Salary (Taxable, net of contributions)", field: "pBasicSalary", type: "number" },
  { header: "13th Month Pay & Other Benefits (Taxable Excess)", field: "p13thMonthExcess", type: "number" },
  { header: "Salaries & Other Forms of Compensation (Taxable)", field: "pSalariesTax", type: "number" },
  { header: "Basic SMW Per Day", field: "smwPerDay", type: "number" },
  { header: "Basic SMW Per Month", field: "smwPerMonth", type: "number" },
  { header: "Basic SMW Per Year", field: "smwPerYear", type: "number" },
  { header: "Factor Used (No. of Days/Year)", field: "factorDaysPerYear", type: "number" },
  { header: "MWE Basic/SMW Pay", field: "mweBasicPay", type: "number" },
  { header: "MWE Holiday Pay", field: "mweHolidayPay", type: "number" },
  { header: "MWE Overtime Pay", field: "mweOvertimePay", type: "number" },
  { header: "MWE Night Shift Differential", field: "mweNightDiff", type: "number" },
  { header: "MWE Hazard Pay", field: "mweHazardPay", type: "number" },
  { header: "Previous Employer Status", field: "prevEmpStatus" },
  { header: "Previous Employment Period From", field: "prevFrom" },
  { header: "Previous Employment Period To", field: "prevTo" },
  { header: "Previous Reason of Separation", field: "prevSepReason" },
  { header: "Previous: 13th Month & Other Benefits (Non-Taxable)", field: "prev13thMonthNonTax", type: "number" },
  { header: "Previous: De Minimis Benefits", field: "prevDeMinimis", type: "number" },
  { header: "Previous: SSS/GSIS/PHIC/HDMF & Union Dues", field: "prevContributions", type: "number" },
  { header: "Previous: Salaries (₱250K & below) & Other Non-Taxable", field: "prevSalariesNonTax", type: "number" },
  { header: "Previous: Basic Salary (Taxable)", field: "prevBasicSalary", type: "number" },
  { header: "Previous: 13th Month & Other Benefits (Taxable Excess)", field: "prev13thMonthExcess", type: "number" },
  { header: "Previous: Salaries & Other Forms (Taxable)", field: "prevSalariesTax", type: "number" },
  { header: "Tax Due", field: "taxDue", type: "number" },
  { header: "Tax Withheld — Previous Employer", field: "taxWithheldPrev", type: "number" },
  { header: "Tax Withheld — Present Employer", field: "taxWithheldPresent", type: "number" },
  { header: "5% Tax Credit (PERA Act of 2008)", field: "taxCredit5pct", type: "number" },
  { header: "Substituted Filing (Y/N)", field: "substitutedFiling" },
];
// Employees Record (Setup) — the master file the 1601-C, Alphalist and 1604-C read from.
const EMPLOYEE_RECORD_COLS = [
  { header: "Employee No.", field: "empNo" },
  { header: "TIN", field: "tin" },
  { header: "Last Name", field: "lastName" },
  { header: "First Name", field: "firstName" },
  { header: "Middle Name", field: "middleName" },
  { header: "Suffix", field: "suffix" },
  { header: "Date of Birth (MM/DD/YYYY)", field: "dob" },
  { header: "Nationality", field: "nationality" },
  { header: "Telephone / Mobile", field: "phone" },
  { header: "Email", field: "email" },
  { header: "Home Address Line 1", field: "addr1" },
  { header: "Home Address Line 2", field: "addr2" },
  { header: "ZIP Code", field: "zipCode" },
  { header: "Foreign Address", field: "foreignAddress" },
  { header: "SSS No.", field: "sssNo" },
  { header: "PhilHealth No.", field: "philhealthNo" },
  { header: "Pag-IBIG No.", field: "pagibigNo" },
  { header: "Date Hired (MM/DD/YYYY)", field: "dateHired" },
  { header: "Date Separated (MM/DD/YYYY)", field: "dateSeparated" },
  { header: "Employment Status (R/CP/C/P/S)", field: "empStatus" },
  { header: "Reason for Separation (NA/T/R/D/RT)", field: "sepReason" },
  { header: "Position", field: "position" },
  { header: "Department", field: "department" },
  { header: "Employer Type (Main/Secondary)", field: "employerType" },
  { header: "Region", field: "region" },
  { header: "Statutory Minimum Wage Earner (Y/N)", field: "isMWE" },
  { header: "SMW Per Day", field: "smwPerDay", type: "number" },
  { header: "SMW Per Month", field: "smwPerMonth", type: "number" },
  { header: "SMW Per Year", field: "smwPerYear", type: "number" },
  { header: "Factor (Days/Year)", field: "factorDaysPerYear", type: "number" },
  { header: "Default Monthly Basic Pay", field: "defaultMonthlyBasic", type: "number" },
  { header: "Substituted Filing (Y/N)", field: "substitutedFiling" },
  { header: "Previous Employer Name", field: "prevEmployerName" },
  { header: "Previous Employer TIN", field: "prevEmployerTin" },
  { header: "Previous Employer Address", field: "prevEmployerAddress" },
  { header: "Previous Employer ZIP", field: "prevEmployerZip" },
];
const GJ_COLS = [
  { header: "JV No.", field: "jvNo" },
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "Particulars", field: "particulars" },
  { header: "Account Code", field: "account" },
  { header: "Debit", field: "debit", type: "number" },
  { header: "Credit", field: "credit", type: "number" },
];
const FIXEDASSET_COLS = [
  { header: "Asset Name", field: "name" },
  { header: "Asset Code", field: "code" },
  { header: "Category", field: "category" },
  { header: "Acquisition Date (MM/DD/YYYY)", field: "acquisitionDate" },
  { header: "Depreciation Starting Date (MM/DD/YYYY)", field: "depreciationStartDate" },
  { header: "Cost", field: "cost", type: "number" },
  { header: "Salvage Value", field: "salvageValue", type: "number" },
  { header: "Useful Life (Years)", field: "usefulLifeYears", type: "number" },
  { header: "Opening Accumulated Depreciation", field: "openingAccumulatedDep", type: "number" },
  { header: "Asset Account Code", field: "assetAccount" },
  { header: "Accumulated Depreciation Account Code", field: "accumDepAccount" },
  { header: "Depreciation Expense Account Code", field: "depExpenseAccount" },
  { header: "Status (Active/Fully Depreciated/Disposed)", field: "status" },
];
const PETTY_COLS = [
  { header: "Date (MM/DD/YYYY)", field: "date" },
  { header: "Suppliers Name", field: "supplier" },
  { header: "Payment Ref No.", field: "refNo" },
  { header: "Description", field: "desc" },
  { header: "Amount", field: "amount", type: "number" },
  { header: "Bank Account", field: "bankAccount" },
  { header: "Account Code", field: "coaCode" },
  { header: "Remarks", field: "remarks" },
];

const IMPORTATION_COLS = [
  { header: "BOC Payment Date (MM/DD/YYYY)", field: "date" },
  { header: "Import Entry No.", field: "importEntryNo" },
  { header: "Foreign Supplier", field: "supplier" },
  { header: "Country of Origin", field: "countryOrigin" },
  { header: "Description of Goods", field: "desc" },
  { header: "BOC OR / eSOA No.", field: "orNo" },
  { header: "Payment Method", field: "paymentMethod" },
  { header: "Pay From Account Code", field: "payFromCode" },
  { header: "Check / Ref No.", field: "checkNo" },
  { header: "Broker", field: "broker" },
  { header: "Broker SOA No.", field: "brokerSoaNo" },
  { header: "VAT Status", field: "vatStatus" },
  { header: "Dutiable Value (PHP)", field: "dutiableValue", type: "number" },
  { header: "Customs Duty", field: "customsDuty", type: "number" },
  { header: "Excise Tax", field: "exciseTax", type: "number" },
  { header: "Other BOC Charges", field: "otherCharges", type: "number" },
  { header: "VAT on Importation (blank = 12% of landed cost)", field: "vatOverride", type: "number" },
];
const CREDITMEMO_COLS = [
  { header: "CM No.", field: "cmNo" },
  { header: "CM Date (MM/DD/YYYY)", field: "date" },
  { header: "Customer Name", field: "customer" },
  { header: "Original Invoice No.", field: "origInvoiceNo" },
  { header: "Invoice not in Haki (Y/N)", field: "external" },
  { header: "Invoice Date (if not in Haki)", field: "origInvoiceDate" },
  { header: "Original Amount (if not in Haki)", field: "origAmount", type: "number" },
  { header: "Type", field: "type" },
  { header: "Reason", field: "reason" },
  { header: "Settlement", field: "settlement" },
  { header: "Line Description", field: "desc" },
  { header: "Qty", field: "qty" },
  { header: "Amount (net of VAT)", field: "amount", type: "number" },
  { header: "VAT Type (Taxable / Zero-Rated / Exempt)", field: "vatClass" },
  { header: "Output VAT (blank = computed)", field: "vatOverride", type: "number" },
  { header: "Status", field: "status" },
  { header: "JV No.", field: "jvNo" },
];
const JOURNAL_SHEETS = {
  creditmemos: { title: "Credit Memos", cols: CREDITMEMO_COLS, dataKey: "creditMemos" },
  importation: { title: "Importation Ledger", cols: IMPORTATION_COLS, dataKey: "importation" },
  sales: { title: "Sales Journal", cols: SALES_COLS, dataKey: "sales" },
  purchases: { title: "Purchase Journal", cols: PURCHASE_COLS, dataKey: "purchases" },
  disbursements: { title: "Cash Disbursements", cols: DISB_COLS, dataKey: "disbursements" },
  receipts: { title: "Cash Receipts", cols: RECEIPT_COLS, dataKey: "receipts" },
  generaljournal: { title: "General Journal", cols: GJ_COLS, dataKey: "generalJournal" },
  pettycash: { title: "Petty Cash Journal", cols: PETTY_COLS, dataKey: "pettyCash" },
  fixedassets: { title: "Fixed Asset Ledger", cols: FIXEDASSET_COLS, dataKey: "fixedAssets" },
  form2307: { title: "Creditable Withholding Taxes", cols: FORM2307_COLS, dataKey: "form2307" },
  employees: { title: "Alphalist of Employees", cols: EMPLOYEE_COLS, dataKey: "employees" },
  employeerecords: { title: "Employees Record", cols: EMPLOYEE_RECORD_COLS, dataKey: "employeeRecords" },
};
// Sheet names that are NOT the entry sheet in an import workbook — used to locate the entry
// sheet by elimination. Includes the reference/context tabs and the dropdown "Lists" tab.
const REFERENCE_SHEET_NAMES = ["Instructions", "Chart of Accounts", "Item Record", "Customers Master", "Suppliers Master", "ATC Reference", "VAT Type", "Lists"];

// Template account columns show "code - name" so the user can tell accounts apart in the dropdown;
// on import only the code is kept.
const TEMPLATE_ACCOUNT_FIELDS = new Set(["coaCode", "account", "assetAccount", "accumDepAccount", "depExpenseAccount"]);
const coaTemplateLabel = (a) => `${a.code} - ${a.name}`;

function coaCodeLabel(coa, code) {
  const a = (coa || []).find((x) => x.code === code);
  return a ? coaTemplateLabel(a) : (code || "");
}

function parseTemplateAccount(coa, value) {
  const v = String(value ?? "").trim();
  if (!v || (coa || []).some((a) => a.code === v)) return v;
  const m = v.match(/^(\S+)\s+-\s+/);
  return m && (coa || []).some((a) => a.code === m[1]) ? m[1] : v;
}

function buildEntryAOA(journalKey, data) {
  const meta = JOURNAL_SHEETS[journalKey];
  const header = meta.cols.map((c) => c.header);
  const rows = [];
  if (journalKey === "generaljournal") {
    (data.generalJournal || []).forEach((jv) => {
      (jv.lines || []).forEach((l) => {
        rows.push([jv.jvNo || "", jv.date || "", jv.particulars || "", coaCodeLabel(data.coa, l.account), l.debit || "", l.credit || ""]);
      });
    });
  } else if (journalKey === "creditmemos") {
    creditMemoExportRows(data, data.creditMemos || []).forEach((r) => rows.push(meta.cols.map((c) => r[c.field] ?? "")));
  } else {
    (data[meta.dataKey] || []).forEach((r) => {
      rows.push(meta.cols.map((c) => TEMPLATE_ACCOUNT_FIELDS.has(c.field) ? coaCodeLabel(data.coa, r[c.field]) : (r[c.field] ?? "")));
    });
  }
  return [header, ...rows];
}

/* ============================== IMPORT TEMPLATES WITH IN-CELL DROPDOWNS ============================== */
// Templates are generated with `exceljs`, not `xlsx`: SheetJS's free build silently drops data
// validation on write, so it cannot produce working in-cell dropdowns (that's a paid SheetJS Pro
// feature). `xlsx` still handles everything else — reading imported files, the export reports, and
// the DAT-adjacent Excel outputs. `exceljs` is dynamically imported so it stays out of the main bundle.

const TEMPLATE_ROW_BUFFER = 300; // blank rows a fresh template offers with dropdowns already applied

// Fixed value lists — placed on a hidden-in-plain-sight "Lists" tab and referenced by range so
// there's no 255-char inline-list limit to worry about.
const TEMPLATE_FIXED_LISTS = {
  "Party Type": PARTY_TYPES,
  "Terms": TERMS,
  "Bank Account": BANK_ACCOUNTS,
  "Yes / No": ["Y", "N"],
  "No / Yes": ["No", "Yes"],
  "Employment Status": ["R", "CP", "C", "P", "S"],
  "Separation Reason": ["NA", "T", "R", "D", "RT"],
  "Employer Type": ["Main", "Secondary"],
  "Item Type": ITEM_TYPES,
  "COA Class": COA_TYPES,
  "COA Subclass": COA_SUBCLASSES,
  "COA Account Type": COA_ACCOUNT_TYPES,
  "VAT Books": VAT_TYPE_BOOKS,
  "SLSPI Field": VAT_TYPE_SLSPI_FIELDS,
  "Asset Status": ASSET_STATUSES,
  "EWT Group": EWT_GROUPS,
  "Import Payment Method": ["BOC paid directly", "Paid through broker"],
  "CM Type": ["Sales return", "Sales allowance"],
  "CM Settlement": ["Apply to open AR", "Refund to customer", "Credit for future invoices"],
  "CM VAT Type": ["Taxable", "Zero-Rated", "Exempt"],
  "Import VAT Status": ["VAT-registered – VAT creditable", "VAT not creditable"],
};

// field -> dropdown source. { list: "<key in TEMPLATE_FIXED_LISTS>" } | { sheet, col }
const JOURNAL_TEMPLATE_DROPDOWNS = {
  sales: { customer: { sheet: "Customers Master", col: "B" }, terms: { list: "Terms" }, coaCode: { sheet: "Chart of Accounts", col: "D" }, bankAccount: { list: "Bank Account" } },
  purchases: { supplier: { sheet: "Suppliers Master", col: "B" }, itemCode: { sheet: "Item Record", col: "A" }, vatType: { sheet: "VAT Type", col: "A" }, atc: { sheet: "ATC Reference", col: "A" }, terms: { list: "Terms" }, coaCode: { sheet: "Chart of Accounts", col: "D" }, bankAccount: { list: "Bank Account" } },
  disbursements: { vendor: { sheet: "Suppliers Master", col: "B" }, atc: { sheet: "ATC Reference", col: "A" }, bankAccount: { list: "Bank Account" }, coaCode: { sheet: "Chart of Accounts", col: "D" } },
  receipts: { atc: { sheet: "ATC Reference", col: "A" }, bankAccount: { list: "Bank Account" }, coaCode: { sheet: "Chart of Accounts", col: "D" } },
  creditmemos: { customer: { sheet: "Customers Master", col: "B" }, external: { list: "Yes / No" }, type: { list: "CM Type" }, settlement: { list: "CM Settlement" }, vatClass: { list: "CM VAT Type" } },
  importation: { paymentMethod: { list: "Import Payment Method" }, vatStatus: { list: "Import VAT Status" }, broker: { sheet: "Suppliers Master", col: "B" }, payFromCode: { sheet: "Chart of Accounts", col: "A" } },
  generaljournal: { account: { sheet: "Chart of Accounts", col: "D" } },
  pettycash: { bankAccount: { list: "Bank Account" }, coaCode: { sheet: "Chart of Accounts", col: "D" } },
  fixedassets: { assetAccount: { sheet: "Chart of Accounts", col: "D" }, accumDepAccount: { sheet: "Chart of Accounts", col: "D" }, depExpenseAccount: { sheet: "Chart of Accounts", col: "D" }, status: { list: "Asset Status" } },
  form2307: { atc: { sheet: "ATC Reference", col: "A" } },
  employees: { isMWE: { list: "Yes / No" }, substitutedFiling: { list: "Yes / No" }, empStatus: { list: "Employment Status" }, prevEmpStatus: { list: "Employment Status" } },
  employeerecords: { isMWE: { list: "Yes / No" }, substitutedFiling: { list: "Yes / No" }, empStatus: { list: "Employment Status" }, sepReason: { list: "Separation Reason" }, employerType: { list: "Employer Type" } },
};

const MASTER_TEMPLATE_DROPDOWNS = {
  "Chart of Accounts": { type: { list: "COA Class" }, category: { list: "COA Subclass" }, accountType: { list: "COA Account Type" } },
  "Customers Master": { type: { list: "Party Type" }, government: { list: "No / Yes" } },
  "Suppliers Master": { type: { list: "Party Type" }, exemptFromWht: { list: "No / Yes" }, itemCode: { sheet: "Item Record", col: "A" }, accountTitle: { sheet: "Chart of Accounts", col: "B" } },
  "Item Record": { account: { sheet: "Chart of Accounts", col: "A" }, type: { list: "Item Type" } },
  "ATC Reference": { ewtGroup: { list: "EWT Group" } },
  "VAT Type": { books: { list: "VAT Books" }, slspiField: { list: "SLSPI Field" } },
};

const excelColLetter = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; };

async function loadExcelJS() {
  const mod = await import("exceljs");
  return mod.default || mod;
}

// Adds reference/context tabs the dropdowns point at. Skips any name that already exists (a master
// template's own entry sheet can share a name with a reference tab). Returns { [sheetName]: rowCount }.
function addTemplateRefSheets(wb, data) {
  const sheets = {};
  const add = (name, header, rows) => {
    const existing = wb.getWorksheet(name);
    if (existing) { sheets[name] = Math.max(0, existing.rowCount - 1); return; }
    const ws = wb.addWorksheet(name);
    ws.addRow(header);
    ws.getRow(1).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    header.forEach((_, i) => { ws.getColumn(i + 1).width = 26; });
    sheets[name] = rows.length;
  };
  add("Chart of Accounts", ["Code", "Account Name", "Class", "Code - Account Name"], (data.coa || []).map((a) => [a.code, a.name, a.type, coaTemplateLabel(a)]));
  add("Item Record", ["Item", "Default Account Code", "Type"], (data.items || []).map((i) => [i.item, i.account, i.type]));
  add("Customers Master", ["TIN", "Customer Name", "Address"], (data.customers || []).map((c) => [c.tin, c.name, c.address]));
  add("Suppliers Master", ["TIN", "Supplier Name", "Address"], (data.suppliers || []).map((s) => [s.tin, s.name, s.address]));
  add("ATC Reference", ["ATC Code", "Rate", "Description"], (data.atc || []).map((a) => [a.code, a.rate, a.desc]));
  add("VAT Type", ["VAT Type", "Books"], (data.vatTypes || []).map((v) => [v.vatType, v.books]));
  return sheets;
}

// Adds a "Lists" tab with the fixed value lists (one per column) and returns their A1 ranges.
function addTemplateListsSheet(wb, listKeys) {
  if (listKeys.length === 0) return {};
  const ws = wb.getWorksheet("Lists") || wb.addWorksheet("Lists");
  const ranges = {};
  listKeys.forEach((key, i) => {
    const letter = excelColLetter(i + 1);
    const values = TEMPLATE_FIXED_LISTS[key] || [];
    ws.getCell(`${letter}1`).value = key;
    ws.getCell(`${letter}1`).font = { bold: true };
    values.forEach((v, r) => { ws.getCell(`${letter}${r + 2}`).value = v; });
    ws.getColumn(i + 1).width = Math.max(14, key.length + 4);
    ranges[key] = `Lists!$${letter}$2:$${letter}$${values.length + 1}`;
  });
  return ranges;
}

// Applies one list-type data validation per dropdown column across rows 2..lastRow.
function applyTemplateDropdowns(sheet, fieldColIndex, dropdownCfg, refSheets, listRanges, lastRow) {
  Object.entries(dropdownCfg).forEach(([field, cfg]) => {
    const ci = fieldColIndex[field];
    if (!ci) return;
    let formula;
    if (cfg.list) formula = listRanges[cfg.list];
    else if (cfg.sheet) {
      const count = refSheets[cfg.sheet] || 0;
      if (count === 0) return; // no values to choose from yet — leave the column free-text
      const col = cfg.col || "A";
      formula = `'${cfg.sheet}'!$${col}$2:$${col}$${count + 1}`;
    }
    if (!formula) return;
    const letter = excelColLetter(ci);
    sheet.dataValidations.add(`${letter}2:${letter}${lastRow}`, {
      type: "list", allowBlank: true, showErrorMessage: false, formulae: [formula],
    });
  });
}

async function saveExcelBuffer(wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function templateInstructionLines(journalKey) {
  const meta = JOURNAL_SHEETS[journalKey];
  const lines = [
    `${meta.title} — Import Template`,
    "",
    "How to use this file",
    `1. Fill out the "${meta.title}" sheet starting on row 2. Keep the header row and column order as-is.`,
    "2. Enter dates as MM/DD/YYYY, e.g. 01/31/2026.",
    "3. Columns with a dropdown arrow (Account Code, ATC Code, Terms, Bank Account, etc.) accept only values from the list — pick from the dropdown, don't type.",
  ];
  if (journalKey === "sales") lines.push('4. Pick the customer from the "Customer Name" dropdown so TIN and Address auto-fill on import.');
  else if (journalKey === "purchases") lines.push('4. Pick the supplier and item from their dropdowns so details and account auto-fill on import.');
  else if (journalKey === "generaljournal") lines.push('4. Give every line of the same voucher the same "JV No." — matching JV numbers are grouped back into one voucher on import.', "5. Make sure each voucher's total Debit equals its total Credit.");
  else if (journalKey === "pettycash") lines.push("4. Every imported line arrives as a Draft. Review it, then Post it from the Petty Cash Journal page to send it to Cash Disbursements.");
  else if (journalKey === "creditmemos") lines.push('4. One row per credit memo line. Rows with the same "CM No." become one credit memo.', '5. "Original Invoice No." must match a Sales Journal invoice, unless "Invoice not in Haki" is Y — then fill the invoice date and original amount.', "6. Imported credit memos arrive as Drafts. Post them from the Credit Memos page (Post selected).");
  else if (journalKey === "importation") lines.push("4. Each imported row creates its linked Cash Disbursements entry (BOC paid directly) or Purchase Journal entry (Paid through broker) when you confirm the import.", "5. Leave the VAT column blank to use 12% of the landed cost.");
  lines.push(
    "",
    "VAT, EWT/CWT, and Net/Total amounts are calculated automatically by the app — leave those out.",
    "",
    "The extra tabs (Chart of Accounts, ATC Reference, Lists, …) are the sources for the dropdowns — browse them for reference, but you don't need to edit them.",
    "Importing this file ADDS new rows/vouchers — it never overwrites or removes what's already in the app.",
  );
  return lines;
}

async function downloadJournalTemplate(journalKey, data) {
  const ExcelJS = await loadExcelJS();
  const meta = JOURNAL_SHEETS[journalKey];
  const wb = new ExcelJS.Workbook();

  const instr = wb.addWorksheet("Instructions");
  instr.getColumn(1).width = 110;
  templateInstructionLines(journalKey).forEach((line) => instr.addRow([line]));

  const sheet = wb.addWorksheet(meta.title.slice(0, 31));
  sheet.columns = meta.cols.map((c) => ({ header: c.header, key: c.field, width: TEMPLATE_ACCOUNT_FIELDS.has(c.field) ? 36 : Math.max(14, c.header.length + 2) }));
  sheet.getRow(1).font = { bold: true };
  const [, ...existing] = buildEntryAOA(journalKey, data); // drop the header row we already have
  existing.forEach((r) => sheet.addRow(r));

  const dropdownCfg = JOURNAL_TEMPLATE_DROPDOWNS[journalKey] || {};
  const refSheets = addTemplateRefSheets(wb, data);
  const listKeys = [...new Set(Object.values(dropdownCfg).filter((c) => c.list).map((c) => c.list))];
  const listRanges = addTemplateListsSheet(wb, listKeys);

  const fieldColIndex = {};
  meta.cols.forEach((c, i) => { fieldColIndex[c.field] = i + 1; });
  applyTemplateDropdowns(sheet, fieldColIndex, dropdownCfg, refSheets, listRanges, Math.max(existing.length + 1, TEMPLATE_ROW_BUFFER));

  await saveExcelBuffer(wb, `${meta.title.replace(/\s+/g, "-")}-Template.xlsx`);
}

async function importJournalExcel(journalKey, file, data) {
  const meta = JOURNAL_SHEETS[journalKey];
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames.includes(meta.title)
    ? meta.title
    : (wb.SheetNames.find((n) => !REFERENCE_SHEET_NAMES.includes(n)) || wb.SheetNames[0]);
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error("No entry sheet found in this workbook.");
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: "mm/dd/yyyy", defval: "" });
  const rows = aoa.slice(1).filter((r) => r.some((cell) => String(cell ?? "").trim() !== ""));

  if (journalKey === "creditmemos") {
    // One row per line; rows with the same CM No. become one Draft credit memo.
    const objs = rows.map((r) => { const o = {}; meta.cols.forEach((c, i) => { o[c.field] = c.type === "number" ? (String(r[i] ?? "").trim() === "" ? "" : round2(num(r[i]))) : String(r[i] ?? "").trim(); }); return o; });
    const byNo = new Map();
    const used = new Set((data.creditMemos || []).map((x) => String(x.cmNo).trim().toLowerCase()));
    const preview = [];
    objs.forEach((o) => {
      if (!o.cmNo || used.has(o.cmNo.toLowerCase())) return;
      let cm = byNo.get(o.cmNo);
      if (!cm) {
        const ext = /^y/i.test(o.external || "");
        const cust = data.customers.find((c) => (c.name || "").toLowerCase() === (o.customer || "").toLowerCase());
        const inv = ext ? null : (data.sales || []).find((s) => (s.siNo || "").trim().toLowerCase() === (o.origInvoiceNo || "").toLowerCase() && (!o.customer || (s.customer || "").toLowerCase() === o.customer.toLowerCase()));
        if (!ext && !inv) return; // must reference an existing invoice or be marked "Invoice not in Haki"
        cm = { id: uid(), cmNo: o.cmNo, date: toMDY(o.date), customer: o.customer || (inv && inv.customer) || "", tin: (cust && cust.tin) || (inv && inv.tin) || "", address: (cust && cust.address) || (inv && inv.address) || "",
          invoiceMode: ext ? "external" : "haki", origInvoiceId: inv ? inv.id : "", origInvoiceNo: o.origInvoiceNo, origInvoiceDate: inv ? inv.date : toMDY(o.origInvoiceDate), origAmount: inv ? num(inv.total) : num(o.origAmount),
          type: /allow/i.test(o.type) ? "Sales allowance" : "Sales return", reason: o.reason || "", settlement: CM_SETTLEMENTS.find((s) => s.toLowerCase() === (o.settlement || "").toLowerCase()) || (inv && inv.terms === "Credit" ? CM_SETTLE_AR : CM_SETTLE_REFUND),
          lines: [], goods: { enabled: false, cost: 0 }, status: "Draft" };
        byNo.set(o.cmNo, cm);
      }
      const cls = CM_CLASSES.find((k) => k.toLowerCase() === (o.vatClass || "").toLowerCase()) || "Taxable";
      cm.lines.push({ id: uid(), desc: o.desc, qty: o.qty, amount: num(o.amount), vatClass: cls, vatOverride: o.vatOverride === "" ? "" : o.vatOverride, account: "" });
      preview.push({ ...o, status: "Draft", jvNo: "" });
    });
    return { newRows: [...byNo.values()].map((cm) => computeCreditMemo(cm, data)), preview };
  }
  if (journalKey === "generaljournal") {
    const groups = {};
    const order = [];
    rows.forEach((r) => {
      const [jvNo, date, particulars, account, debit, credit] = r;
      const key = String(jvNo ?? "").trim() || `JV-IMPORT-${uid()}`;
      if (!groups[key]) { groups[key] = { id: uid(), jvNo: key, date: toMDY(String(date ?? "").trim()), particulars: String(particulars ?? "").trim(), lines: [] }; order.push(key); }
      if (!String(account ?? "").trim() && !num(debit) && !num(credit)) return;
      groups[key].lines.push({ id: uid(), account: parseTemplateAccount(data.coa, account), debit: round2(num(debit)), credit: round2(num(credit)) });
    });
    const newVouchers = order.map((k) => groups[k]).filter((v) => v.lines.length > 0);
    return { newVouchers };
  }

  const rawRows = rows.map((r) => {
    const obj = { id: uid() };
    meta.cols.forEach((c, i) => {
      if (c.field === "date") { obj.date = toMDY(String(r[i] ?? "").trim()); return; }
      if (TEMPLATE_ACCOUNT_FIELDS.has(c.field)) { obj[c.field] = parseTemplateAccount(data.coa, r[i]); return; }
      obj[c.field] = c.type === "number" ? round2(num(r[i])) : String(r[i] ?? "").trim();
    });
    return obj;
  });

  let newRows;
  if (journalKey === "sales") {
    newRows = rawRows.map((r) => {
      const cust = data.customers.find((c) => (c.name || "").toLowerCase() === (r.customer || "").toLowerCase());
      if (cust) { if (!r.tin) r.tin = cust.tin; if (!r.address) r.address = cust.address; }
      if (!r.coaCode) r.coaCode = "4000";
      if (!r.terms) r.terms = "Cash";
      if (!r.bankAccount) r.bankAccount = "Cash on Hand";
      return computeSalesRow(r, isVatCompany(data));
    });
  } else if (journalKey === "purchases") {
    newRows = rawRows.map((r) => {
      const supp = data.suppliers.find((s) => (s.name || "").toLowerCase() === (r.supplier || "").toLowerCase());
      if (supp) { if (!r.tin) r.tin = supp.tin; if (!r.address) r.address = supp.address; if (!r.itemCode) r.itemCode = supp.itemCode || ""; }
      const item = data.items.find((i) => (i.item || "").toLowerCase() === (r.itemCode || r.desc || "").toLowerCase());
      if (item) { if (!r.coaCode) r.coaCode = item.account; if (!r.desc) r.desc = item.item; }
      const atc = data.atc.find((a) => (a.code || "").toLowerCase() === (r.atc || "").toLowerCase());
      r.atcRate = atc ? num(atc.rate) : 0;
      if (atc) r.atc = atc.code;
      if (!r.coaCode) r.coaCode = "5001";
      if (!r.terms) r.terms = "Cash";
      if (!r.bankAccount) r.bankAccount = "Cash on Hand";
      return computePurchaseRow(r);
    });
  } else if (journalKey === "disbursements") {
    newRows = rawRows.map((r) => {
      const supp = data.suppliers.find((s) => (s.name || "").toLowerCase() === (r.vendor || "").toLowerCase());
      if (supp && !r.tin) r.tin = supp.tin;
      const atc = data.atc.find((a) => (a.code || "").toLowerCase() === (r.atc || "").toLowerCase());
      r.atcRate = atc ? num(atc.rate) : 0;
      if (atc) r.atc = atc.code;
      if (!r.bankAccount) r.bankAccount = "Cash on Hand";
      if (!r.coaCode) r.coaCode = "6170";
      return computeDisbRow(r);
    });
  } else if (journalKey === "importation") {
    // Each confirmed row gets its linked CDJ / PJ entry through applyImportation (see the ledger page).
    const used = new Set((data.importation || []).map((x) => String(x.importEntryNo || "").trim().toLowerCase()));
    newRows = rawRows.filter((r) => r.importEntryNo && !used.has(String(r.importEntryNo).trim().toLowerCase())).map((r) => {
      const base = blankImportation(data);
      const out = { ...base, ...r, id: uid(), date: toMDY(r.date), vatModel: 2 };
      out.paymentMethod = /broker/i.test(r.paymentMethod || "") ? "Paid through broker" : "BOC paid directly";
      out.vatStatus = /not/i.test(r.vatStatus || "") ? "VAT not creditable" : base.vatStatus;
      out.payFromCode = r.payFromCode || base.payFromCode;
      out.vatOverride = num(r.vatOverride) ? round2(num(r.vatOverride)) : "";
      return computeImportationRow(out);
    });
  } else if (journalKey === "pettycash") {
    // Imported lines always arrive as Drafts: nothing here creates a disbursement or a pettyCashId link.
    const names = pettySupplierNames(data);
    newRows = rawRows.map((r) => {
      r.supplier = snapSupplierName(names, r.supplier);
      if (r.supplier && !names.some((n) => supplierKey(n) === supplierKey(r.supplier))) names.push(r.supplier);
      if (!r.bankAccount) r.bankAccount = "Cash on Hand";
      return r;
    });
  } else if (journalKey === "receipts") {
    newRows = rawRows.map((r) => {
      const atc = data.atc.find((a) => (a.code || "").toLowerCase() === (r.atc || "").toLowerCase());
      r.atcRate = atc ? num(atc.rate) : 0;
      if (atc) r.atc = atc.code;
      if (atc && !r.cwt) r.cwt = round2(cwtTaxBase(data, r.amount) * r.atcRate);
      if (!r.bankAccount) r.bankAccount = "Cash on Hand";
      if (!r.coaCode) r.coaCode = "1200";
      return computeReceiptRow(r);
    });
  } else if (journalKey === "form2307") {
    newRows = rawRows.map((r) => {
      const cust = data.customers.find((c) => normalizeTin(c.tin) && normalizeTin(c.tin) === normalizeTin(r.tin));
      if (cust) {
        if (!r.customerName) r.customerName = cust.registeredName || cust.name || "";
        if (!r.surname) r.surname = cust.surname || "";
        if (!r.firstName) r.firstName = cust.firstName || "";
        if (!r.middleName) r.middleName = cust.middleName || "";
        if (!r.custType) r.custType = cust.type || "";
      }
      const atc = data.atc.find((a) => (a.code || "").toLowerCase() === (r.atc || "").toLowerCase());
      r.atcRate = atc ? num(atc.rate) : 0;
      if (atc) r.atc = atc.code;
      return compute2307Row(r);
    });
  } else if (journalKey === "fixedassets") {
    newRows = rawRows.map((r) => {
      r.acquisitionDate = toMDY(String(r.acquisitionDate ?? "").trim());
      r.depreciationStartDate = r.depreciationStartDate ? toMDY(String(r.depreciationStartDate).trim()) : "";
      if (!r.category) r.category = "Other";
      const st = String(r.status ?? "").trim().toLowerCase();
      r.status = st.startsWith("dispos") ? "Disposed" : (st.startsWith("full") ? "Fully Depreciated" : "Active");
      if (!num(r.usefulLifeYears)) r.usefulLifeYears = 5;
      r.postedPeriods = [];
      return computeAssetRow(r);
    });
  } else if (journalKey === "employees") {
    newRows = rawRows.map((r) => {
      if (!r.year) r.year = new Date().getFullYear();
      const mwe = String(r.isMWE ?? "").trim().toUpperCase();
      r.isMWE = mwe === "Y" || mwe === "YES" || mwe === "TRUE" ? "Y" : "N";
      const subFiling = String(r.substitutedFiling ?? "").trim().toUpperCase();
      r.substitutedFiling = subFiling === "Y" || subFiling === "YES" ? "Y" : (subFiling === "N" || subFiling === "NO" ? "N" : "");
      return computeEmployeeRow(r);
    });
  } else if (journalKey === "employeerecords") {
    newRows = normalizeImportedEmployeeRecords(rawRows, data);
  }
  return { newRows };
}

// journalKey === "generaljournal" counts vouchers; every other journal counts rows.
function journalImportCount(journalKey, result) {
  return result.newVouchers ? result.newVouchers.length : (result.newRows ? result.newRows.length : 0);
}

function useJournalImport(journalKey, data, onImported) {
  const fileInputRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [preview, setPreview] = useState(null); // { result, fileName, count } — parsed but NOT yet committed
  const triggerImport = () => fileInputRef.current?.click();
  const flash = (s, ms = 5000) => { setStatus(s); setTimeout(() => setStatus(null), ms); };
  const handleFileChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const result = await importJournalExcel(journalKey, file, data);
      const count = journalImportCount(journalKey, result);
      if (count === 0) { flash({ type: "error", text: `No data rows found in "${file.name}".` }); return; }
      setPreview({ result, fileName: file.name, count }); // wait for confirmation before merging
    } catch (err) {
      flash({ type: "error", text: `Couldn't read "${file.name}". Make sure it's an .xlsx file using this journal's template with the column order unchanged.` });
    }
  };
  const confirmImport = () => {
    if (!preview) return;
    onImported(preview.result);
    const noun = journalKey === "generaljournal" ? (preview.count === 1 ? "voucher" : "vouchers") : (preview.count === 1 ? "row" : "rows");
    flash({ type: "success", text: `Imported ${preview.count} ${noun} from "${preview.fileName}".` });
    setPreview(null);
  };
  const cancelImport = () => setPreview(null);
  return { fileInputRef, status, triggerImport, handleFileChange, preview, confirmImport, cancelImport };
}

function ImportExportBar({ journalKey, data, importHook }) {
  const title = JOURNAL_SHEETS[journalKey].title;
  const [tplState, setTplState] = useState(null); // null | "busy" | "error"
  const p = importHook.preview;
  const pvRows = p ? previewRows(journalKey, p.result) : [];
  const gj = journalKey === "generaljournal";
  const handleTemplate = async () => {
    setTplState("busy");
    try { await downloadJournalTemplate(journalKey, data); setTplState(null); }
    catch (e) { console.error("Template generation failed:", e); setTplState("error"); setTimeout(() => setTplState(null), 5000); }
  };
  return (
    <div className="io-toolbar">
      <button className="io-btn" onClick={handleTemplate} disabled={tplState === "busy"}>
        <FileDown size={13} /> {tplState === "busy" ? "Building template…" : `Download ${title} template`}
      </button>
      <button className="io-btn" onClick={importHook.triggerImport}><FileUp size={13} /> Import {title} Excel</button>
      <input ref={importHook.fileInputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={importHook.handleFileChange} />
      {tplState === "error" && <span className="io-inline-err">Couldn't build the template — try again.</span>}
      {p && (
        <ImportPreviewModal
          title={gj
            ? `Review ${p.count} voucher${p.count === 1 ? "" : "s"} (${pvRows.length} line${pvRows.length === 1 ? "" : "s"}) before importing`
            : `Review ${p.count} row${p.count === 1 ? "" : "s"} before importing`}
          confirmLabel={gj
            ? `Confirm import (${p.count} voucher${p.count === 1 ? "" : "s"})`
            : `Confirm import (${p.count} row${p.count === 1 ? "" : "s"})`}
          rows={pvRows}
          columns={previewColumns(journalKey)}
          onConfirm={importHook.confirmImport}
          onCancel={importHook.cancelImport}
        />
      )}
    </div>
  );
}
function ImportStatus({ status }) {
  if (!status) return null;
  return <div className={"import-msg" + (status.type === "error" ? " error" : "")}>{status.text}</div>;
}

/* ============================== IMPORT REVIEW / PREVIEW ============================== */

// Extra computed columns to show in the preview beyond the template's editable columns, so the
// user sees the FINAL figures (VAT, EWT/CWT, Net) they'd actually get — not just raw cells.
const PREVIEW_EXTRA_COLS = {
  sales: [["outputVat", "Output VAT"], ["total", "Total"]],
  purchases: [["inputVat", "Input VAT"], ["total", "Total"], ["ewt", "EWT"], ["net", "Net Amount"]],
  disbursements: [["ewt", "EWT"], ["net", "Net Amount"]],
  receipts: [["net", "Net Amount"]],
  importation: [["landedCost", "Landed Cost"], ["vatPaid", "VAT"], ["totalPaidBoc", "Total Paid to BOC"]],
  fixedassets: [["monthlyDep", "Monthly Dep."], ["accumulatedDep", "Accum. Dep."], ["bookValue", "Book Value"]],
  form2307: [["atcRate", "Rate"], ["cwt", "CWT"]],
  employees: [["pGross", "Gross (Present)"], ["totalTaxableComp", "Total Taxable Comp."], ["taxDue", "Tax Due"]],
  employeerecords: [],
  generaljournal: [],
  pettycash: [],
};

function previewColumns(journalKey) {
  const base = JOURNAL_SHEETS[journalKey].cols.map((c) => ({ key: c.field, label: c.header }));
  const extra = (PREVIEW_EXTRA_COLS[journalKey] || []).map(([key, label]) => ({ key, label }));
  return [...base, ...extra];
}

// Flattens a parsed import result into the rows the preview table renders. For the general
// journal that means one row per voucher line; every other journal is already one row per entry.
function creditMemoExportRows(data, cms) {
  const out = [];
  cms.forEach((cm0) => {
    const cm = computeCreditMemo(cm0, data);
    const jv = cmPostedJv(data, cm0);
    cm.lines.forEach((l) => out.push({
      cmNo: cm.cmNo, date: cm.date, customer: cm.customer, origInvoiceNo: cm.origInvoiceNo, external: cm.invoiceMode === "external" ? "Y" : "N",
      origInvoiceDate: cm.invoiceMode === "external" ? cm.origInvoiceDate : "", origAmount: cm.invoiceMode === "external" ? cm.origAmount : "",
      type: cm.type, reason: cm.reason, settlement: cm.settlement, desc: l.desc, qty: l.qty, amount: l.net, vatClass: l.vatClass, vatOverride: l.vat,
      status: jv ? "Posted" : "Draft", jvNo: jv ? jv.jvNo : "",
    }));
  });
  return out;
}
function previewRows(journalKey, result) {
  if (journalKey === "creditmemos") return result.preview || [];
  if (journalKey === "generaljournal") {
    const out = [];
    (result.newVouchers || []).forEach((v) => {
      (v.lines || []).forEach((l) => out.push({ jvNo: v.jvNo, date: v.date, particulars: v.particulars, account: l.account, debit: l.debit, credit: l.credit }));
    });
    return out;
  }
  return result.newRows || [];
}

function formatPreviewCell(v) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    return Number.isInteger(v) ? String(v) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return String(v);
}

// Confirmation step shown between "file parsed" and "rows committed to state". Cancelling
// discards the parsed rows with no state change.
function ImportPreviewModal({ title, confirmLabel, rows, columns, onConfirm, onCancel }) {
  const overlay = useOverlayClose(onCancel);
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box import-preview-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <div className="modal-body import-preview-body">
          <p className="import-preview-note">These are the exact values that will be added — including auto-filled lookups (TIN, address, account) and calculated amounts. Nothing is saved until you confirm.</p>
          <div className="import-preview-scroll">
            <table className="ledger-table">
              <thead><tr>{columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>{columns.map((c) => <td key={c.key}>{formatPreviewCell(r[c.key])}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onCancel}>Cancel</button>
          <button className="primary-btn" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/* ============================== PDF / A4 EXCEL EXPORT ============================== */

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

let jsPDFLoadPromise = null;
function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (!jsPDFLoadPromise) {
    jsPDFLoadPromise = loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js")
      .then(() => loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"))
      .then(() => {
        if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("PDF engine did not initialize");
        return window.jspdf.jsPDF;
      })
      .catch((err) => { jsPDFLoadPromise = null; throw err; });
  }
  return jsPDFLoadPromise;
}

// Builds a flat {headers, body, totalsRow} table for a journal, matching what's shown on screen
// (including computed columns like VAT/Net/Total), for PDF and print-Excel export.
function buildExportTable(journalKey, rows, coaByCode) {
  const acctLabel = (code) => { const a = coaByCode[code]; return a ? `${code} · ${a.name}` : (code || ""); };

  if (journalKey === "sales") {
    const headers = ["Date","SI/OR No.","Customer","TIN","Address","Description","VATable Sales","VAT-Exempt","Zero-Rated","Output VAT","Total","Terms","Account","Bank Account"];
    const body = rows.map((r) => [r.date, r.siNo, r.customer, r.tin, r.address, r.desc, fmtPlain(r.vatable), fmtPlain(r.exempt), fmtPlain(r.zeroRated), fmtPlain(r.outputVat), fmtPlain(r.total), r.terms, acctLabel(r.coaCode), r.bankAccount]);
    const t = rows.reduce((a, r) => ({ vatable: a.vatable + num(r.vatable), exempt: a.exempt + num(r.exempt), zeroRated: a.zeroRated + num(r.zeroRated), outputVat: a.outputVat + num(r.outputVat), total: a.total + num(r.total) }), { vatable: 0, exempt: 0, zeroRated: 0, outputVat: 0, total: 0 });
    const totalsRow = ["", "", "", "", "", "TOTALS", fmtPlain(t.vatable), fmtPlain(t.exempt), fmtPlain(t.zeroRated), fmtPlain(t.outputVat), fmtPlain(t.total), "", "", ""];
    return { headers, body, totalsRow, numericCols: [6,7,8,9,10] };
  }
  if (journalKey === "purchases") {
    const headers = ["Date","Supplier Inv./OR","Supplier","TIN","Address","Item Code","Description","VAT Type","ATC","Rate","VATable","Non-VAT","Input VAT","Total","EWT","Net Amount","Terms","Account","Bank Account"];
    const body = rows.map((r) => [r.date, r.invNo, r.supplier, r.tin, r.address, r.itemCode, r.desc, r.vatType, r.atc, r.atc ? `${round2(num(r.atcRate) * 100)}%` : "", fmtPlain(r.vatable), fmtPlain(r.nonvat), fmtPlain(r.inputVat), fmtPlain(r.total), fmtPlain(r.ewt), fmtPlain(r.net), r.terms, acctLabel(r.coaCode), r.bankAccount]);
    const t = rows.reduce((a, r) => ({ vatable: a.vatable + num(r.vatable), nonvat: a.nonvat + num(r.nonvat), inputVat: a.inputVat + num(r.inputVat), total: a.total + num(r.total), ewt: a.ewt + num(r.ewt), net: a.net + num(r.net) }), { vatable: 0, nonvat: 0, inputVat: 0, total: 0, ewt: 0, net: 0 });
    const totalsRow = ["", "", "", "", "", "", "", "", "TOTALS", fmtPlain(t.vatable), fmtPlain(t.nonvat), fmtPlain(t.inputVat), fmtPlain(t.total), fmtPlain(t.ewt), fmtPlain(t.net), "", "", ""];
    return { headers, body, totalsRow, numericCols: [10,11,12,13,14,15] };
  }
  if (journalKey === "disbursements") {
    const headers = ["Date","TIN","Suppliers Name","Payment Ref.","Description","ATC","Rate","Amount","EWT","Net Amount","Bank Account","Account"];
    const body = rows.map((r) => [r.date, r.tin, r.vendor, r.cvNo, r.desc, r.atc, r.atc ? `${round2(num(r.atcRate) * 100)}%` : "", fmtPlain(r.amount), fmtPlain(r.ewt), fmtPlain(r.net), r.bankAccount, acctLabel(r.coaCode)]);
    const t = rows.reduce((a, r) => ({ amount: a.amount + num(r.amount), ewt: a.ewt + num(r.ewt), net: a.net + num(r.net) }), { amount: 0, ewt: 0, net: 0 });
    const totalsRow = ["", "", "", "", "", "", "TOTALS", fmtPlain(t.amount), fmtPlain(t.ewt), fmtPlain(t.net), "", ""];
    return { headers, body, totalsRow, numericCols: [7,8,9] };
  }
  if (journalKey === "creditmemos") {
    // rows are the page's computed credit memos (lines with net / VAT, status and posted JV).
    const headers = ["CM No.","CM Date","Customer","Original Invoice","Type","Settlement","Reason","Description","VAT Type","Amount (net)","Output VAT","Status","JV No."];
    const body = [];
    let net = 0, vat = 0;
    rows.forEach((cm) => (cm.lines || []).forEach((l) => {
      net += num(l.net); vat += num(l.vat);
      body.push([cm.cmNo, cm.date, cm.customer, cm.origInvoiceNo || "", cm.type, cm.settlement, cm.reason, l.desc || "", l.vatClass, fmtPlain(l.net), fmtPlain(l.vat), cm.status || "Draft", cm.jv ? cm.jv.jvNo : ""]);
    }));
    return { headers, body, totalsRow: ["", "", "", "", "", "", "", "", "TOTALS", fmtPlain(round2(net)), fmtPlain(round2(vat)), "", ""], numericCols: [9, 10] };
  }
  if (journalKey === "importation") {
    const headers = ["BOC Payment Date","Import Entry No.","Foreign Supplier","Country","Description","BOC OR/eSOA","Payment Method","Pay From / Broker","VAT Status","Dutiable Value","Customs Duty","Excise Tax","Other Charges","Landed Cost","VAT","Total Paid to BOC","Linked Entry"];
    const body = rows.map((r0) => { const r = computeImportationRow(r0); return [r.date, r.importEntryNo, r.supplier, r.countryOrigin, r.desc, r.orNo, r.paymentMethod, r.paymentMethod === "Paid through broker" ? r.broker : acctLabel(r.payFromCode), r.vatStatus, fmtPlain(r.dutiableValue), fmtPlain(r.customsDuty), fmtPlain(r.exciseTax), fmtPlain(r.otherCharges), fmtPlain(r.landedCost), fmtPlain(r.vatPaid), fmtPlain(r.totalPaidBoc), r.journalType ? `${r.journalType === "purchases" ? "PJ" : r.journalType === "generaljournal" ? "GJ" : "CDJ"} ${r.journalRef || ""}`.trim() : "Not posted"]; });
    const t = rows.map(computeImportationRow).reduce((a, r) => ({ dv: a.dv + num(r.dutiableValue), cd: a.cd + num(r.customsDuty), ex: a.ex + num(r.exciseTax), oc: a.oc + num(r.otherCharges), lc: a.lc + num(r.landedCost), vat: a.vat + num(r.vatPaid), boc: a.boc + num(r.totalPaidBoc) }), { dv: 0, cd: 0, ex: 0, oc: 0, lc: 0, vat: 0, boc: 0 });
    const totalsRow = ["", "", "", "", "", "", "", "", "TOTALS", fmtPlain(t.dv), fmtPlain(t.cd), fmtPlain(t.ex), fmtPlain(t.oc), fmtPlain(t.lc), fmtPlain(t.vat), fmtPlain(t.boc), ""];
    return { headers, body, totalsRow, numericCols: [9,10,11,12,13,14,15] };
  }
  if (journalKey === "pettycash") {
    // `status` is derived by the page (Draft / Posted) and exported only, never imported.
    const headers = ["Date","Suppliers Name","Payment Ref No.","Description","Amount","Bank Account","Chart of Accounts","Remarks","Status"];
    const body = rows.map((r) => [r.date, r.supplier, r.refNo, r.desc, fmtPlain(r.amount), r.bankAccount, acctLabel(r.coaCode), r.remarks, r.status || "Draft"]);
    const total = rows.reduce((a, r) => a + num(r.amount), 0);
    const totalsRow = ["", "", "", "TOTALS", fmtPlain(total), "", "", "", ""];
    return { headers, body, totalsRow, numericCols: [4] };
  }
  if (journalKey === "receipts") {
    const headers = ["Date","Received From","OR/Ref No.","Description","ATC","Rate","Amount","CWT","Net Amount","Bank Account","Account"];
    const body = rows.map((r) => [r.date, r.from, r.orNo, r.desc, r.atc, r.atc ? `${round2(num(r.atcRate) * 100)}%` : "", fmtPlain(r.amount), fmtPlain(r.cwt), fmtPlain(r.net), r.bankAccount, acctLabel(r.coaCode)]);
    const t = rows.reduce((a, r) => ({ amount: a.amount + num(r.amount), cwt: a.cwt + num(r.cwt), net: a.net + num(r.net) }), { amount: 0, cwt: 0, net: 0 });
    const totalsRow = ["", "", "", "", "", "TOTALS", fmtPlain(t.amount), fmtPlain(t.cwt), fmtPlain(t.net), "", ""];
    return { headers, body, totalsRow, numericCols: [6,7,8] };
  }
  if (journalKey === "form2307") {
    const headers = ["Month","TIN","Customer's Name","Surname","First Name","Middle Name","ATC","Rate","Income Payment","CWT"];
    const body = rows.map((r) => [r.date, r.tin, r.customerName, r.surname, r.firstName, r.middleName, r.atc, r.atc ? `${round2(num(r.atcRate) * 100)}%` : "", fmtPlain(r.incomePayment), fmtPlain(r.cwt)]);
    const t = rows.reduce((a, r) => ({ incomePayment: a.incomePayment + num(r.incomePayment), cwt: a.cwt + num(r.cwt) }), { incomePayment: 0, cwt: 0 });
    const totalsRow = ["", "", "", "", "", "", "", "TOTALS", fmtPlain(t.incomePayment), fmtPlain(t.cwt)];
    return { headers, body, totalsRow, numericCols: [8,9] };
  }
  if (journalKey === "employees") {
    const headers = ["Year","TIN","Last Name","First Name","Middle Name","MWE","Gross (Present)","Non-Taxable","Taxable","Total Taxable Comp.","Tax Due","Tax Withheld"];
    const body = rows.map((r) => [r.year, r.tin, r.lastName, r.firstName, r.middleName, r.isMWE, fmtPlain(r.pGross), fmtPlain(r.pTotalNonTax), fmtPlain(r.pTotalTax), fmtPlain(r.totalTaxableComp), fmtPlain(r.taxDue), fmtPlain(round2(num(r.taxWithheldPrev) + num(r.taxWithheldPresent)))]);
    const t = rows.reduce((a, r) => ({ gross: a.gross + num(r.pGross), nonTax: a.nonTax + num(r.pTotalNonTax), tax: a.tax + num(r.pTotalTax), taxableComp: a.taxableComp + num(r.totalTaxableComp), due: a.due + num(r.taxDue), wh: a.wh + num(r.taxWithheldPrev) + num(r.taxWithheldPresent) }), { gross: 0, nonTax: 0, tax: 0, taxableComp: 0, due: 0, wh: 0 });
    const totalsRow = ["", "", "", "", "", "TOTALS", fmtPlain(t.gross), fmtPlain(t.nonTax), fmtPlain(t.tax), fmtPlain(t.taxableComp), fmtPlain(t.due), fmtPlain(t.wh)];
    return { headers, body, totalsRow, numericCols: [6,7,8,9,10,11] };
  }
  if (journalKey === "employeerecords") {
    const headers = ["Emp. No.","TIN","Last Name","First Name","Middle Name","Status","MWE","Date Hired","Date Separated","Position","Department","Active"];
    const body = rows.map((r) => [r.empNo, r.tin, r.lastName, r.firstName, r.middleName, r.empStatus, r.isMWE === "Y" ? "Yes" : "No", r.dateHired, r.dateSeparated, r.position, r.department, r.active || "Yes"]);
    return { headers, body, totalsRow: ["", "", `${rows.length} employee(s)`, "", "", "", "", "", "", "", "", ""], numericCols: [] };
  }
  if (journalKey === "fixedassets") {
    const headers = ["Asset Name","Code","Category","Acquisition Date","Dep. Start Date","Cost","Salvage Value","Life (Yrs)","Opening Accum. Dep.","Monthly Dep.","Accum. Dep.","Book Value","Asset Account","Accum. Dep. Account","Dep. Expense Account","Status"];
    const rowsC = rows.map((r) => computeAssetRow(r));
    const body = rowsC.map((r) => [r.name, r.code, r.category, r.acquisitionDate, r.depreciationStartDate || r.acquisitionDate, fmtPlain(r.cost), fmtPlain(r.salvageValue), r.usefulLifeYears, fmtPlain(num(r.openingAccumulatedDep)), fmtPlain(r.monthlyDep), fmtPlain(r.accumulatedDep), fmtPlain(r.bookValue), acctLabel(r.assetAccount), acctLabel(r.accumDepAccount), acctLabel(r.depExpenseAccount), r.status]);
    const t = rowsC.reduce((a, r) => ({ cost: a.cost + num(r.cost), salvage: a.salvage + num(r.salvageValue), opening: a.opening + num(r.openingAccumulatedDep), monthly: a.monthly + num(r.monthlyDep), accum: a.accum + num(r.accumulatedDep), book: a.book + num(r.bookValue) }), { cost: 0, salvage: 0, opening: 0, monthly: 0, accum: 0, book: 0 });
    const totalsRow = ["", "", "", "", "TOTALS", fmtPlain(t.cost), fmtPlain(t.salvage), "", fmtPlain(t.opening), fmtPlain(t.monthly), fmtPlain(t.accum), fmtPlain(t.book), "", "", "", ""];
    return { headers, body, totalsRow, numericCols: [5, 6, 8, 9, 10, 11] };
  }
  if (journalKey === "generaljournal") {
    const headers = ["JV No.","Date","Particulars","Account","Debit","Credit"];
    const body = [];
    let debitSum = 0, creditSum = 0;
    rows.forEach((jv) => {
      (jv.lines || []).forEach((l) => {
        debitSum += num(l.debit); creditSum += num(l.credit);
        body.push([jv.jvNo, jv.date, jv.particulars, acctLabel(l.account), fmtPlain(l.debit), fmtPlain(l.credit)]);
      });
      body.push(["", "", "", "", "", ""]); // blank row after each journal entry
    });
    const totalsRow = ["", "", "TOTALS", "", fmtPlain(round2(debitSum)), fmtPlain(round2(creditSum))];
    return { headers, body, totalsRow, numericCols: [4,5] };
  }
  return { headers: [], body: [], totalsRow: [], numericCols: [] };
}

async function exportJournalPDF(journalKey, data, rows, coaByCode) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const meta = JOURNAL_SHEETS[journalKey];
  const { headers, body, totalsRow } = buildExportTable(journalKey, rows, coaByCode);
  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format: "a4" });
  const marginLeft = 8;
  doc.setFontSize(13);
  doc.setFont(undefined, "bold");
  doc.text(data.company.name || "Your Company Name Inc.", marginLeft, 12);
  doc.setFontSize(9.5);
  doc.setFont(undefined, "normal");
  doc.text(`${meta.title} — Printed ${todayMDY()}`, marginLeft, 18);
  const fontSize = headers.length > 12 ? 6.5 : headers.length > 8 ? 8 : 9.5;
  doc.autoTable({
    head: [headers], body, foot: [totalsRow],
    startY: 23, margin: { left: marginLeft, right: marginLeft },
    styles: { fontSize, cellPadding: 1.6, overflow: "linebreak" },
    headStyles: { fillColor: [31, 95, 168], textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: [232, 241, 251], textColor: [15, 42, 77], fontStyle: "bold" },
    theme: "grid",
  });
  doc.save(`${meta.title.replace(/\s+/g, "-")}-A4-${todayFileStamp()}.pdf`);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms)),
  ]);
}

function patchXlsxPageSetup(arrayBuf, JSZipCtor) {
  return JSZipCtor.loadAsync(arrayBuf).then((zip) => {
    const sheetPath = "xl/worksheets/sheet1.xml";
    const file = zip.file(sheetPath);
    if (!file) return zip.generateAsync({ type: "blob" });
    return file.async("string").then((xml) => {
      const sheetPrXml = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
      const pageSetupXml = '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
      if (!xml.includes("<sheetPr")) xml = xml.replace(/(<worksheet[^>]*>)/, "$1" + sheetPrXml);
      if (xml.includes("<pageMargins")) xml = xml.replace(/(<pageMargins[^/]*\/>)/, "$1" + pageSetupXml);
      else xml = xml.replace("</worksheet>", pageSetupXml + "</worksheet>");
      zip.file(sheetPath, xml);
      return zip.generateAsync({ type: "blob" });
    });
  });
}

let jsZipLoadPromise = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jsZipLoadPromise) {
    jsZipLoadPromise = loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js")
      .then(() => { if (!window.JSZip) throw new Error("JSZip did not initialize"); return window.JSZip; })
      .catch((err) => { jsZipLoadPromise = null; throw err; });
  }
  return jsZipLoadPromise;
}

// Builds the workbook via SheetJS (headers/data/totals, column widths, merges), then — since the
// free SheetJS build parses "!pageSetup" on read but silently drops it on write — patches the raw
// worksheet XML afterward via JSZip to actually embed real landscape/A4 page setup. If JSZip can't
// be loaded (e.g. no internet on first use), still delivers a correct, working file without that patch.
async function exportJournalExcelPrint(journalKey, data, rows, coaByCode) {
  const meta = JOURNAL_SHEETS[journalKey];
  const { headers, body, totalsRow } = buildExportTable(journalKey, rows, coaByCode);
  const wb = XLSX.utils.book_new();
  const aoa = [
    [data.company.name || "Your Company Name Inc."],
    [meta.title],
    [`Printed ${todayMDY()}`],
    [],
    headers,
    ...body,
    totalsRow,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = headers.map((h) => ({ wch: Math.max(10, Math.min(24, h.length + 4)) }));
  ws["!margins"] = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
  if (headers.length > 1) {
    ws["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: headers.length - 1 } },
    ];
  }
  XLSX.utils.book_append_sheet(wb, ws, meta.title.slice(0, 31));
  const filename = `${meta.title.replace(/\s+/g, "-")}-A4-${todayFileStamp()}.xlsx`;

  try {
    const JSZipCtor = await withTimeout(loadJSZip(), 8000);
    const arrayBuf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = await withTimeout(patchXlsxPageSetup(arrayBuf, JSZipCtor), 8000);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { patched: true };
  } catch (err) {
    XLSX.writeFile(wb, filename);
    return { patched: false };
  }
}

function useJournalExport(journalKey, data, rows, coaByCode) {
  const [status, setStatus] = useState(null);
  const exportPDF = async () => {
    setStatus({ type: "pending", text: "Generating PDF…" });
    try {
      await exportJournalPDF(journalKey, data, rows, coaByCode);
      setStatus({ type: "success", text: "PDF downloaded." });
    } catch (err) {
      setStatus({ type: "error", text: "Couldn't generate the PDF — this needs an internet connection the first time. Please check your connection and try again." });
    }
    setTimeout(() => setStatus(null), 5000);
  };
  const exportExcel = async () => {
    setStatus({ type: "pending", text: "Generating Excel file…" });
    try {
      const result = await exportJournalExcelPrint(journalKey, data, rows, coaByCode);
      setStatus({ type: "success", text: result.patched ? "Excel file downloaded (A4 landscape)." : "Excel file downloaded — set Landscape/A4 manually when printing (needs internet the first time for automatic page setup)." });
    } catch (err) {
      setStatus({ type: "error", text: "Couldn't generate the Excel file." });
    }
    setTimeout(() => setStatus(null), 6000);
  };
  return { status, exportPDF, exportExcel };
}

function ExportBar({ exportHook }) {
  return (
    <div className="io-toolbar">
      <button className="io-btn" onClick={exportHook.exportPDF}><FileDown size={13} /> Export PDF (A4)</button>
      <button className="io-btn" onClick={exportHook.exportExcel}><FileDown size={13} /> Export Excel (A4)</button>
    </div>
  );
}
function ExportStatus({ status }) {
  if (!status) return null;
  return <div className={"import-msg" + (status.type === "error" ? " error" : "")}>{status.text}</div>;
}

// Flattens the General Ledger's grouped (header/opening/transactions/closing per account) view
// into row arrays for PDF/Excel export, tagging each row's kind so PDF export can style it.
function buildGeneralLedgerExportRows(groups) {
  const rows = [];
  const rowKinds = [];
  groups.forEach((g) => {
    rows.push([`${g.code} ${g.name}`, "", "", "", "", "", "", "", ""]);
    rowKinds.push("header");
    rows.push(["", "", `${g.code} ${g.name} Opening Balances`, "", "", "", "", "", fmtPlain(g.opening)]);
    rowKinds.push("opening");
    g.rows.forEach((r) => {
      rows.push([r.date, TRANSACTION_TYPE_LABELS[r.source] || r.source, r.desc || "", r.ref || "", r.acctName, r.code, r.debit ? fmtPlain(r.debit) : "", r.credit ? fmtPlain(r.credit) : "", fmtPlain(r.runningBalance)]);
      rowKinds.push("txn");
    });
    rows.push(["", "", `${g.code} ${g.name} Closing Balances`, "", "", "", "", "", fmtPlain(g.closing)]);
    rowKinds.push("closing");
  });
  return { rows, rowKinds };
}

const GL_EXPORT_HEADERS = ["Date","Transaction Type","Description","Reference","Account Name","Account Code","Debit (PHP)","Credit (PHP)","Running Balance (PHP)"];

async function exportGeneralLedgerPDF(data, groups, year) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const { rows, rowKinds } = buildGeneralLedgerExportRows(groups);
  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(13); doc.setFont(undefined, "bold");
  doc.text(data.company.name || "Your Company Name Inc.", 8, 12);
  doc.setFontSize(9.5); doc.setFont(undefined, "normal");
  doc.text(`General Ledger — ${year} — Printed ${todayMDY()}`, 8, 18);
  doc.autoTable({
    head: [GL_EXPORT_HEADERS], body: rows,
    startY: 23, margin: { left: 8, right: 8 },
    styles: { fontSize: 7, cellPadding: 1.4, overflow: "linebreak" },
    headStyles: { fillColor: [31, 95, 168], textColor: 255, fontStyle: "bold" },
    theme: "grid",
    didParseCell: (hookData) => {
      if (hookData.section !== "body") return;
      const kind = rowKinds[hookData.row.index];
      if (kind === "header") { hookData.cell.styles.fontStyle = "bold"; hookData.cell.styles.fillColor = [232, 241, 251]; hookData.cell.styles.textColor = [15, 42, 77]; }
      else if (kind === "opening" || kind === "closing") { hookData.cell.styles.fontStyle = "bold"; hookData.cell.styles.fillColor = [245, 248, 252]; }
    },
  });
  doc.save(`General-Ledger-${year}-A4-${todayFileStamp()}.pdf`);
}

async function exportGeneralLedgerExcelPrint(data, groups, year) {
  const { rows } = buildGeneralLedgerExportRows(groups);
  const wb = XLSX.utils.book_new();
  const aoa = [
    [data.company.name || "Your Company Name Inc."],
    [`General Ledger — ${year}`],
    [`Printed ${todayMDY()}`],
    [],
    GL_EXPORT_HEADERS,
    ...rows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = GL_EXPORT_HEADERS.map((h) => ({ wch: Math.max(10, Math.min(26, h.length + 4)) }));
  ws["!margins"] = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: GL_EXPORT_HEADERS.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: GL_EXPORT_HEADERS.length - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: GL_EXPORT_HEADERS.length - 1 } },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "General Ledger");
  const filename = `General-Ledger-${year}-A4-${todayFileStamp()}.xlsx`;
  try {
    const JSZipCtor = await withTimeout(loadJSZip(), 8000);
    const arrayBuf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = await withTimeout(patchXlsxPageSetup(arrayBuf, JSZipCtor), 8000);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { patched: true };
  } catch (err) {
    XLSX.writeFile(wb, filename);
    return { patched: false };
  }
}

function useGeneralLedgerExport(data, groups, year) {
  const [status, setStatus] = useState(null);
  const exportPDF = async () => {
    setStatus({ type: "pending", text: "Generating PDF…" });
    try {
      await exportGeneralLedgerPDF(data, groups, year);
      setStatus({ type: "success", text: "PDF downloaded." });
    } catch (err) {
      setStatus({ type: "error", text: "Couldn't generate the PDF — this needs an internet connection the first time. Please check your connection and try again." });
    }
    setTimeout(() => setStatus(null), 5000);
  };
  const exportExcel = async () => {
    setStatus({ type: "pending", text: "Generating Excel file…" });
    try {
      const result = await exportGeneralLedgerExcelPrint(data, groups, year);
      setStatus({ type: "success", text: result.patched ? "Excel file downloaded (A4 landscape)." : "Excel file downloaded — set Landscape/A4 manually when printing (needs internet the first time for automatic page setup)." });
    } catch (err) {
      setStatus({ type: "error", text: "Couldn't generate the Excel file." });
    }
    setTimeout(() => setStatus(null), 6000);
  };
  return { status, exportPDF, exportExcel };
}

/* ============================== POSTINGS ENGINE ============================== */

function buildPostings(data) {
  const postings = [];
  const push = (date, code, debit, credit, source, ref, journalKey, rowId, lineId, reclassable, party, desc) => {
    if (!date || !code) return;
    if (!debit && !credit) return;
    const id = `${journalKey}:${rowId}:${lineId || ""}:${code}:${postings.length}`;
    postings.push({ id, date, code, debit: debit || 0, credit: credit || 0, source, ref, journalKey, rowId, lineId: lineId || null, reclassable: !!reclassable, party: party || "", desc: desc || "" });
  };

  data.sales.forEach((r) => {
    if (!r.date) return;
    const bankCode = r.terms === "Credit" ? "1200" : (r.bankAccount === "Cash in Bank" ? "1010" : "1000");
    const salesAmt = round2(num(r.vatable) + num(r.exempt) + num(r.zeroRated));
    if (!num(r.total) && !salesAmt) return;
    push(r.date, bankCode, num(r.total), 0, "Sales Journal", r.siNo, "sales", r.id, null, false, r.customer, r.desc);
    push(r.date, r.coaCode || "4000", 0, salesAmt, "Sales Journal", r.siNo, "sales", r.id, null, true, r.customer, r.desc);
    push(r.date, "2200", 0, num(r.outputVat), "Sales Journal", r.siNo, "sales", r.id, null, false, r.customer, r.desc);
  });

  data.purchases.forEach((r) => {
    if (!r.date) return;
    const expenseAmt = round2(num(r.vatable) + num(r.nonvat));
    if (!expenseAmt && !num(r.inputVat)) return;
    push(r.date, r.coaCode || "5001", expenseAmt, 0, "Purchase Journal", r.invNo, "purchases", r.id, null, true, r.supplier, r.desc);
    push(r.date, "1400", num(r.inputVat), 0, "Purchase Journal", r.invNo, "purchases", r.id, null, false, r.supplier, r.desc);
    push(r.date, "2300", 0, num(r.ewt), "Purchase Journal", r.invNo, "purchases", r.id, null, false, r.supplier, r.desc);
    const creditCode = r.terms === "Credit" ? "2000" : (r.bankAccount === "Cash in Bank" ? "1010" : "1000");
    push(r.date, creditCode, 0, num(r.net), "Purchase Journal", r.invNo, "purchases", r.id, null, false, r.supplier, r.desc);
  });

  data.disbursements.forEach((r) => {
    if (!r.date || !num(r.amount)) return;
    push(r.date, r.coaCode || "6170", num(r.amount), 0, "Cash Disbursements", r.cvNo, "disbursements", r.id, null, true, r.vendor, r.desc);
    push(r.date, "2300", 0, num(r.ewt), "Cash Disbursements", r.cvNo, "disbursements", r.id, null, false, r.vendor, r.desc);
    const bankCode = r.payFromCode || (r.bankAccount === "Cash in Bank" ? "1010" : "1000");
    push(r.date, bankCode, 0, num(r.net), "Cash Disbursements", r.cvNo, "disbursements", r.id, null, false, r.vendor, r.desc);
  });

  data.receipts.forEach((r) => {
    if (!r.date || !num(r.amount)) return;
    const bankCode = r.bankAccount === "Cash in Bank" ? "1010" : "1000";
    push(r.date, bankCode, num(r.net), 0, "Cash Receipts", r.orNo, "receipts", r.id, null, false, r.from, r.desc);
    push(r.date, "1500", num(r.cwt), 0, "Cash Receipts", r.orNo, "receipts", r.id, null, false, r.from, r.desc);
    push(r.date, r.coaCode || "1200", 0, num(r.amount), "Cash Receipts", r.orNo, "receipts", r.id, null, true, r.from, r.desc);
  });

  data.generalJournal.forEach((jv) => {
    (jv.lines || []).forEach((l) => {
      if (!jv.date || !l.account || (!num(l.debit) && !num(l.credit))) return;
      push(jv.date, l.account, num(l.debit), num(l.credit), "General Journal", jv.jvNo, "generaljournal", jv.id, l.id, true, "", jv.particulars);
    });
  });

  return postings;
}

// Applies a reclass (new account code) to the journal row/line a posting originated from.
function reclassPosting(setData, posting, newCode) {
  const { journalKey, rowId, lineId } = posting;
  setData((d) => {
    if (journalKey === "sales") return { ...d, sales: d.sales.map((r) => r.id === rowId ? computeSalesRow({ ...r, coaCode: newCode }, isVatCompany(d)) : r) };
    if (journalKey === "purchases") return { ...d, purchases: d.purchases.map((r) => r.id === rowId ? computePurchaseRow({ ...r, coaCode: newCode }) : r) };
    if (journalKey === "disbursements") return { ...d, disbursements: d.disbursements.map((r) => r.id === rowId ? computeDisbRow({ ...r, coaCode: newCode }) : r) };
    if (journalKey === "receipts") return { ...d, receipts: d.receipts.map((r) => r.id === rowId ? computeReceiptRow({ ...r, coaCode: newCode }) : r) };
    if (journalKey === "generaljournal") {
      return { ...d, generalJournal: d.generalJournal.map((jv) => jv.id === rowId ? { ...jv, lines: jv.lines.map((l) => l.id === lineId ? { ...l, account: newCode } : l) } : jv) };
    }
    return d;
  });
}


/* ============================== LOCK PERIOD ============================== */

// data.lockPeriod = { year, month } (month 0-11) or null. Every transaction dated on or before the
// last day of that month is closed: it can't be added, edited or deleted until the lock is moved back.
const LOCKED_JOURNALS = [
  ["sales", "Sales Journal"], ["purchases", "Purchase Journal"], ["disbursements", "Cash Disbursements"],
  ["receipts", "Cash Receipts"], ["generalJournal", "General Journal"],
];
const LockPeriodContext = React.createContext(null);
function lockEndDate(lock) {
  if (!lock || lock.year == null || lock.month == null) return null;
  return monthEnd(Number(lock.year), Number(lock.month));
}
function lockLabel(lock) { return lock ? `${MONTHS[lock.month]} ${lock.year}` : ""; }
function lockEndMDY(lock) {
  const d = lockEndDate(lock);
  return d ? `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}` : "";
}
function isDateLocked(dateStr, lock) {
  const end = lockEndDate(lock);
  const d = parseAppDate(dateStr);
  return !!(end && d && d <= end);
}
// Counts rows in the locked period that `next` adds, changes or removes relative to `prev`.
function lockViolations(prev, next, lock) {
  if (!lockEndDate(lock)) return [];
  const out = [];
  LOCKED_JOURNALS.forEach(([key, label]) => {
    const a = prev[key] || [], b = next[key] || [];
    if (a === b) return;
    const before = new Map(a.map((r) => [r.id, r]));
    const after = new Map(b.map((r) => [r.id, r]));
    let n = 0;
    new Set([...before.keys(), ...after.keys()]).forEach((id) => {
      const x = before.get(id), y = after.get(id);
      if (x === y) return;
      if (!isDateLocked(x && x.date, lock) && !isDateLocked(y && y.date, lock)) return;
      if (x && y && JSON.stringify(x) === JSON.stringify(y)) return;
      n++;
    });
    if (n) out.push(`${n} ${label} row${n === 1 ? "" : "s"}`);
  });
  return out;
}

function LockedPeriodNotice({ dates }) {
  const lock = React.useContext(LockPeriodContext);
  if (!(dates || []).some((d) => isDateLocked(d, lock))) return null;
  return (
    <div className="lock-notice">
      <Lock size={14} /> The books are locked through <strong>{lockLabel(lock)}</strong>. Use a date after {lockEndMDY(lock)}, or move the lock period in Settings.
    </div>
  );
}

function monthEnd(year, monthIdx) { return new Date(year, monthIdx + 1, 0); }
function inRange(dateStr, start, end) {
  const d = parseAppDate(dateStr);
  return d && d >= start && d <= end;
}
function upTo(dateStr, end) {
  const d = parseAppDate(dateStr);
  return d && d <= end;
}

/* ============================== SMALL UI PRIMITIVES ============================== */

function SearchableSelect({ value, onChange, options, placeholder, disabled, align, onAddNew, addNewLabel, freeText: freeTextProp }) {
  const freeText = freeTextProp !== undefined ? freeTextProp : !!onAddNew; // free text allowed when explicitly requested, or implied by having an "add new" affordance
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [menuPos, setMenuPos] = useState(null);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const norm = (s) => String(s ?? "").toLowerCase();
  const optVal = (o) => ((typeof o === "string" || typeof o === "number") ? o : o.value);
  const optLabel = (o) => ((typeof o === "string" || typeof o === "number") ? o : o.label);

  const selected = options.find((o) => optVal(o) === value);
  const selectedLabel = freeText ? (value || "") : (selected ? optLabel(selected) : "");

  useEffect(() => { if (!open) setQuery(selectedLabel || ""); }, [selectedLabel, open]);

  const commitFreeText = () => {
    const q = query.trim();
    if (freeText && q !== (value || "")) onChange(q);
  };

  useEffect(() => {
    function onDocMouseDown(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        if (freeText) commitFreeText(); else setQuery(selectedLabel || "");
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [selectedLabel, freeText, query, value]);

  const computePos = () => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    setMenuPos({ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 240) });
  };

  const openMenu = (clearQuery) => {
    if (disabled) return;
    computePos();
    setOpen(true);
    setHighlight(0);
    if (clearQuery && !freeText) setQuery("");
  };

  const filtered = query.trim() === "" ? options : options.filter((o) => norm(optLabel(o)).includes(norm(query)) || norm(optVal(o)).includes(norm(query)));
  const hasExactMatch = options.some((o) => norm(optLabel(o)) === norm(query.trim()) || norm(optVal(o)) === norm(query.trim()));
  const showAddNew = !!onAddNew && query.trim() !== "" && !hasExactMatch;

  const pick = (o) => { onChange(optVal(o)); setQuery(optLabel(o)); setOpen(false); };
  const pickAddNew = () => { const q = query.trim(); setOpen(false); onAddNew(q); };

  const handleKeyDown = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) { openMenu(true); return; }
    if (!open) return;
    const total = filtered.length + (showAddNew ? 1 : 0);
    if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, total - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (showAddNew && highlight === filtered.length) pickAddNew();
      else if (filtered[highlight]) pick(filtered[highlight]);
      else if (freeText) { commitFreeText(); setOpen(false); }
    }
    else if (e.key === "Escape") { setOpen(false); setQuery(selectedLabel || ""); }
  };

  return (
    <div className="combo-wrap" ref={wrapRef}>
      <input
        ref={inputRef}
        type="text"
        className={"ledger-field combo-input" + (align === "right" ? " num" : "")}
        value={query}
        placeholder={placeholder || "Search…"}
        disabled={disabled}
        onFocus={() => openMenu(true)}
        onChange={(e) => { setQuery(e.target.value); if (!open) { computePos(); setOpen(true); } else computePos(); setHighlight(0); }}
        onKeyDown={handleKeyDown}
      />
      {open && menuPos && (
        <div className="combo-menu" style={{ position: "fixed", top: menuPos.top, left: menuPos.left, width: menuPos.width }}>
          {filtered.length === 0 && !showAddNew && <div className="combo-empty">No matches</div>}
          {filtered.map((o, i) => (
            <div key={optVal(o)} className={"combo-option" + (i === highlight ? " active" : "") + (optVal(o) === value ? " selected" : "")}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHighlight(i)}>
              {optLabel(o)}
            </div>
          ))}
          {showAddNew && (
            <div className={"combo-option combo-add-new" + (highlight === filtered.length ? " active" : "")}
              onMouseDown={(e) => { e.preventDefault(); pickAddNew(); }} onMouseEnter={() => setHighlight(filtered.length)}>
              + Add "{query.trim()}" as new {addNewLabel || "entry"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Safely evaluates a simple arithmetic expression like "112000/1.12" or "=(500*3)+250".
// Only digits, + - * / ( ) and decimal points are allowed — no eval(), no identifiers, nothing else.
function evalFormula(expr) {
  const cleaned = String(expr ?? "").trim().replace(/^=/, "");
  if (!cleaned) return null;
  if (!/^[0-9+\-*/().\s]+$/.test(cleaned)) return null;
  const s = cleaned.replace(/\s+/g, "");
  let i = 0;
  const parseExpr = () => {
    let v = parseTerm();
    while (s[i] === "+" || s[i] === "-") {
      const op = s[i++]; const rhs = parseTerm();
      v = op === "+" ? v + rhs : v - rhs;
    }
    return v;
  };
  const parseTerm = () => {
    let v = parseFactor();
    while (s[i] === "*" || s[i] === "/") {
      const op = s[i++]; const rhs = parseFactor();
      v = op === "*" ? v * rhs : v / rhs;
    }
    return v;
  };
  const parseFactor = () => {
    if (s[i] === "-") { i++; return -parseFactor(); }
    if (s[i] === "+") { i++; return parseFactor(); }
    if (s[i] === "(") {
      i++;
      const v = parseExpr();
      if (s[i] === ")") i++; else throw new Error("unbalanced");
      return v;
    }
    const start = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
    if (start === i) throw new Error("bad token");
    return parseFloat(s.slice(start, i));
  };
  try {
    const result = parseExpr();
    if (i !== s.length) return null;
    return isFinite(result) ? result : null;
  } catch (e) {
    return null;
  }
}

function NumberField({ value, onChange, align, placeholder, disabled }) {
  const [focused, setFocused] = useState(false);
  const [raw, setRaw] = useState(value === 0 || value == null || value === "" ? "" : String(value));

  useEffect(() => {
    if (!focused) setRaw(value === 0 || value == null || value === "" ? "" : String(value));
  }, [value, focused]);

  const displayValue = focused ? raw : (raw === "" ? "" : fmtPlain(num(raw)));
  const alignClass = align === "right" ? " num" : (align === "center" ? " center" : "");

  return (
    <input
      type="text" inputMode="decimal"
      className={"ledger-field" + alignClass}
      value={displayValue}
      placeholder={placeholder || "0.00"}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onChange={(e) => { setRaw(e.target.value); onChange(e.target.value); }}
      onBlur={(e) => {
        setFocused(false);
        const typed = e.target.value;
        if (typed !== "") {
          const isFormula = typed.trim().startsWith("=") || /[+\-*/()]/.test(typed.trim().slice(1));
          const evaluated = isFormula ? evalFormula(typed) : null;
          const rounded = round2(evaluated != null ? evaluated : num(typed));
          setRaw(String(rounded));
          onChange(rounded);
        }
      }}
    />
  );
}

// Stores the fraction (0.12) but displays/edits it as a percent (12.00%), matching how
// people naturally think about withholding/VAT rates.
function PercentField({ value, onChange, align, disabled }) {
  const [focused, setFocused] = useState(false);
  const toPct = (v) => (v === "" || v == null ? "" : String(round2(num(v) * 100)));
  const [raw, setRaw] = useState(toPct(value));

  useEffect(() => { if (!focused) setRaw(toPct(value)); }, [value, focused]);

  const displayValue = focused ? raw : (raw === "" ? "" : `${Number(raw).toFixed(2)}%`);
  const alignClass = align === "right" ? " num" : (align === "center" ? " center" : "");

  return (
    <input
      type="text" inputMode="decimal"
      className={"ledger-field" + alignClass}
      value={displayValue}
      placeholder="0.00%"
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onChange={(e) => setRaw(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        const typed = e.target.value;
        if (typed !== "") {
          const pct = round2(num(typed));
          setRaw(String(pct));
          onChange(round2(pct / 100));
        }
      }}
    />
  );
}

export function Field({ value, onChange, type = "text", options = [], align, placeholder, list, disabled, onAddNew, addNewLabel, freeText }) {
  const base = "ledger-field" + (align === "right" ? " num" : (align === "center" ? " center" : ""));
  if (type === "combo") {
    return <SearchableSelect value={value} onChange={onChange} options={options} placeholder={placeholder} disabled={disabled} align={align} onAddNew={onAddNew} addNewLabel={addNewLabel} freeText={freeText} />;
  }
  if (type === "select") {
    return (
      <select className={base} value={value ?? ""} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">—</option>
        {options.map((o) => {
          const val = (typeof o === "string" || typeof o === "number") ? o : o.value;
          const lab = (typeof o === "string" || typeof o === "number") ? o : o.label;
          return <option key={val} value={val}>{lab}</option>;
        })}
      </select>
    );
  }
  if (type === "date") {
    const formatTyped = (raw) => {
      const digits = raw.replace(/\D/g, "").slice(0, 8);
      if (digits.length > 4) return `${digits.slice(0,2)}/${digits.slice(2,4)}/${digits.slice(4)}`;
      if (digits.length > 2) return `${digits.slice(0,2)}/${digits.slice(2)}`;
      return digits;
    };
    return <input type="text" inputMode="numeric" className={base} value={value || ""} placeholder="MM/DD/YYYY" maxLength={10}
      onChange={(e) => onChange(formatTyped(e.target.value))}
      onBlur={(e) => { if (e.target.value) onChange(toMDY(e.target.value)); }}
      disabled={disabled} />;
  }
  if (type === "number") {
    return <NumberField value={value} onChange={onChange} align={align} placeholder={placeholder} disabled={disabled} />;
  }
  if (type === "percent") {
    return <PercentField value={value} onChange={onChange} align={align} disabled={disabled} />;
  }
  return <input type="text" className={base} value={value ?? ""} title={value ? String(value) : undefined} placeholder={placeholder} list={list} onChange={(e) => onChange(e.target.value)} disabled={disabled} />;
}

function ReadCell({ children, align }) {
  return <div className={"ledger-read" + (align === "right" ? " num" : (align === "center" ? " center" : ""))}>{children}</div>;
}

export function HakiLogo({ size = 34 }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="boltGradIcon" x1="204" y1="309" x2="320" y2="164" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8A6FFF" />
          <stop offset="100%" stopColor="#FF7A6E" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="512" height="512" rx="112" fill="#0B0F19" />
      <g transform="translate(85,76) scale(1.5)">
        <rect x="60" y="50" width="36" height="140" rx="8" fill="#F5F4F8" />
        <polygon points="128,50 168,50 160,190 136,190" fill="#F5F4F8" />
        <polygon points="96,145 96,117 150,77 150,105" fill="url(#boltGradIcon)" />
      </g>
    </svg>
  );
}

function SectionHeader({ icon: Icon, title, subtitle, right }) {
  return (
    <div className="section-head">
      <div className="flex items-start gap-3">
        <div className="section-icon"><Icon size={18} strokeWidth={2} /></div>
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

function AddRowBtn({ onClick, children }) {
  return <button onClick={onClick} className="add-row-btn"><Plus size={14} /> {children || "Add row"}</button>;
}
function DelBtn({ onClick }) {
  return <button onClick={onClick} className="del-btn" title="Delete row"><Trash2 size={13} /></button>;
}

function DelBtnLocked({ title }) {
  return <button className="del-btn" disabled title={title} style={{ opacity: 0.35, cursor: "not-allowed" }}><Trash2 size={14} /></button>;
}
// "From Importation Ledger – {Import Entry No.}" with a link back to the ledger.
function ImportationBadge({ row, onNavigate }) {
  return (
    <button type="button" className="td-tag system imp-badge" title="Amounts come from the Importation Ledger — click to edit there"
      onClick={() => onNavigate && onNavigate("importation")}>From Importation Ledger – {row.importEntryNo || "—"}</button>
  );
}
function EditBtn({ onClick, disabled, title }) {
  return <button onClick={onClick} className="edit-btn" disabled={disabled} title={title || "Edit in form (all fields, add lines)"}><Pencil size={13} /></button>;
}

/* ============================== MASTER TABLE (generic) ============================== */

async function downloadMasterTemplate(title, columns, rows, data) {
  const ExcelJS = await loadExcelJS();
  const dropdownCfg = MASTER_TEMPLATE_DROPDOWNS[title] || {};
  const wb = new ExcelJS.Workbook();

  const instr = wb.addWorksheet("Instructions");
  instr.getColumn(1).width = 110;
  [
    `${title} — Import Template`,
    "",
    "How to use this file",
    `1. Fill out the "${title}" sheet starting on row 2. Keep the header row and column order as-is.`,
    "2. Columns with a dropdown arrow accept only values from the list — pick, don't type.",
    "3. For percentage fields, enter the decimal value, e.g. 0.12 for 12%.",
    "",
    "Importing this file ADDS new rows — it never overwrites or removes what's already in the app.",
  ].forEach((l) => instr.addRow([l]));

  const sheet = wb.addWorksheet(title.slice(0, 31));
  sheet.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(14, c.label.length + 2) }));
  sheet.getRow(1).font = { bold: true };
  rows.forEach((r) => sheet.addRow(columns.map((c) => r[c.key] ?? "")));

  const refSheets = (data && Object.values(dropdownCfg).some((c) => c.sheet)) ? addTemplateRefSheets(wb, data) : {};
  const listKeys = [...new Set(Object.values(dropdownCfg).filter((c) => c.list).map((c) => c.list))];
  const listRanges = addTemplateListsSheet(wb, listKeys);

  const fieldColIndex = {};
  columns.forEach((c, i) => { fieldColIndex[c.key] = i + 1; });
  applyTemplateDropdowns(sheet, fieldColIndex, dropdownCfg, refSheets, listRanges, Math.max(rows.length + 1, TEMPLATE_ROW_BUFFER));

  await saveExcelBuffer(wb, `${title.replace(/\s+/g, "-")}-Template.xlsx`);
}

async function importMasterExcel(title, columns, file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames.includes(title.slice(0, 31)) ? title.slice(0, 31) : (wb.SheetNames.find((n) => n !== "Instructions") || wb.SheetNames[0]);
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error("No entry sheet found in this workbook.");
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: "mm/dd/yyyy", defval: "" });
  const rows = aoa.slice(1).filter((r) => r.some((cell) => String(cell ?? "").trim() !== ""));
  return rows.map((r) => {
    const obj = { id: uid() };
    columns.forEach((c, i) => {
      const raw = r[i];
      obj[c.key] = c.type === "number" ? round2(num(raw)) : (c.type === "percent" ? num(raw) : String(raw ?? "").trim());
    });
    return obj;
  });
}

function useMasterImport(title, columns, onImported) {
  const fileInputRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [preview, setPreview] = useState(null); // { rows, fileName } — parsed but NOT yet committed
  const triggerImport = () => fileInputRef.current?.click();
  const flash = (s, ms = 5000) => { setStatus(s); setTimeout(() => setStatus(null), ms); };
  const handleFileChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const newRows = await importMasterExcel(title, columns, file);
      if (newRows.length === 0) { flash({ type: "error", text: `No data rows found in "${file.name}".` }); return; }
      setPreview({ rows: newRows, fileName: file.name });
    } catch (err) {
      flash({ type: "error", text: `Couldn't read "${file.name}". Make sure it's an .xlsx file using this table's template with the column order unchanged.` });
    }
  };
  const confirmImport = () => {
    if (!preview) return;
    onImported(preview.rows);
    flash({ type: "success", text: `Imported ${preview.rows.length} row${preview.rows.length === 1 ? "" : "s"} from "${preview.fileName}".` });
    setPreview(null);
  };
  const cancelImport = () => setPreview(null);
  return { fileInputRef, status, triggerImport, handleFileChange, preview, confirmImport, cancelImport };
}

function MasterImportExportBar({ title, columns, rows, importHook, data }) {
  const [tplState, setTplState] = useState(null); // null | "busy" | "error"
  const p = importHook.preview;
  const handleTemplate = async () => {
    setTplState("busy");
    try { await downloadMasterTemplate(title, columns, rows, data); setTplState(null); }
    catch (e) { console.error("Template generation failed:", e); setTplState("error"); setTimeout(() => setTplState(null), 5000); }
  };
  return (
    <div className="io-toolbar">
      <button className="io-btn" onClick={handleTemplate} disabled={tplState === "busy"}>
        <FileDown size={13} /> {tplState === "busy" ? "Building template…" : `Download ${title} template`}
      </button>
      <button className="io-btn" onClick={importHook.triggerImport}><FileUp size={13} /> Import {title} Excel</button>
      <input ref={importHook.fileInputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={importHook.handleFileChange} />
      {tplState === "error" && <span className="io-inline-err">Couldn't build the template — try again.</span>}
      {p && (
        <ImportPreviewModal
          title={`Review ${p.rows.length} row${p.rows.length === 1 ? "" : "s"} before importing`}
          confirmLabel={`Confirm import (${p.rows.length} row${p.rows.length === 1 ? "" : "s"})`}
          rows={p.rows}
          columns={columns.map((c) => ({ key: c.key, label: c.label }))}
          onConfirm={importHook.confirmImport}
          onCancel={importHook.cancelImport}
        />
      )}
    </div>
  );
}

// Prevents the classic "select text near a modal's edge, mouse drifts outside while
// releasing" from being misread as an outside click and closing the modal. Only closes
// when BOTH the mousedown and the click landed directly on the backdrop itself.
function useOverlayClose(onClose) {
  const downOnSelf = useRef(false);
  return {
    onMouseDown: (e) => { downOnSelf.current = e.target === e.currentTarget; },
    onClick: (e) => { if (downOnSelf.current && e.target === e.currentTarget) onClose(); },
  };
}

function AddRecordModal({ title, columns, initial, onCancel, onSubmit }) {
  const [values, setValues] = useState(initial);
  const set = (k, v) => setValues((prev) => ({ ...prev, [k]: v }));
  const overlay = useOverlayClose(onCancel);
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <div className="modal-body">
          {columns.map((c) => (
            <LabeledField key={c.key} label={c.label}>
              <Field value={values[c.key]} type={c.type} options={c.options} onChange={(v) => set(c.key, v)} />
            </LabeledField>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onCancel}>Cancel</button>
          <button className="primary-btn" onClick={() => onSubmit(values)}>Add</button>
        </div>
      </div>
    </div>
  );
}

function MasterTable({ title, columns, rows, onChange, onDelete, addLabel, onCreate, onBulkAdd, initialValues, data }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const importHook = useMasterImport(title, columns, (newRows) => onBulkAdd(newRows));
  const sel = useRowSelection();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const emptyValues = () => {
    const base = Object.fromEntries(columns.map((c) => [c.key, (c.type === "number" || c.type === "percent") ? 0 : ""]));
    return { ...base, ...(initialValues || {}) };
  };
  const handleSubmit = (values) => { onCreate({ id: uid(), ...values }); setModalOpen(false); };
  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.trim().toLowerCase();
    return rows.filter((row) => columns.some((c) => String(row[c.key] ?? "").toLowerCase().includes(q)));
  }, [rows, search, columns]);
  const confirmDeleteSelected = () => {
    // onDelete is a functional setData updater; calling it per id composes correctly into one batched render.
    [...sel.selected].forEach((id) => onDelete(id));
    sel.clear();
    setConfirmDeleteOpen(false);
  };
  const emptyMsg = rows.length === 0 ? "No entries yet — add your first row above." : "No entries match this search.";
  return (
    <>
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <button className="io-btn danger" onClick={() => setConfirmDeleteOpen(true)}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <MasterImportExportBar title={title} columns={columns} rows={rows} importHook={importHook} data={data} />
            <SearchBar value={search} onChange={setSearch} placeholder={`Search ${title.toLowerCase()}…`} />
          </div>
          <AddRowBtn onClick={() => setModalOpen(true)}>{addLabel || "Add row"}</AddRowBtn>
        </div>
        <ImportStatus status={importHook.status} />
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}><SelectAllCheckbox ids={filteredRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
                {columns.map((c) => <th key={c.key} style={{ minWidth: c.width || 130 }}>{c.label}</th>)}
                <th style={{ width: 36 }}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 && (
                <tr><td colSpan={columns.length + 2} className="empty-row">{emptyMsg}</td></tr>
              )}
              {filteredRows.map((row) => (
                <tr key={row.id} className={sel.selected.has(row.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={row.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  {columns.map((c) => (
                    <td key={c.key}>
                      <Field value={row[c.key]} type={c.type} options={c.options} align={c.align}
                        onChange={(v) => onChange(row.id, c.key, v)} />
                    </td>
                  ))}
                  <td className="text-center"><DelBtn onClick={() => onDelete(row.id)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {modalOpen && (
        <AddRecordModal title={addLabel || "Add record"} columns={columns} initial={emptyValues()}
          onCancel={() => setModalOpen(false)} onSubmit={handleSubmit} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected row${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </>
  );
}

/* ============================== APP ============================== */

export default function BookkeepingApp({ clientId, clientSwitcher, onSignOut }) {
  const [data, setData] = useState(makeInitialData());
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState("dashboard");
  const [navOpen, setNavOpen] = useState(false);
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved

  // Tracks the last document we know Firestore holds, so the debounced save can
  // skip no-op writes (and the echo of our own snapshot) instead of looping.
  const lastSyncedRef = useRef(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  // Load + live sync — replaces window.storage.get / localStorage.getItem.
  // Switching clients just re-points this listener at the new clientId.
  useEffect(() => {
    if (!clientId) { setLoaded(false); return; }
    setLoaded(false);
    lastSyncedRef.current = null;
    const ref = doc(db, "clients", clientId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.metadata.hasPendingWrites) return; // our own not-yet-acked write
        const merged = snap.exists()
          ? { ...makeInitialData(), ...normalizeDatesInData(snap.data()) }
          : makeInitialData();
        const mergedJson = JSON.stringify(merged);
        lastSyncedRef.current = mergedJson;
        // Only replace local state when the remote copy actually differs — avoids
        // clobbering the user's in-progress edits with the echo of our own write.
        if (mergedJson !== JSON.stringify(dataRef.current)) setData(merged);
        setLoaded(true);
      },
      (err) => { console.error("Firestore sync failed:", err); setLoaded(true); }
    );
    return unsub;
  }, [clientId]);

  // Save — replaces window.storage.set / localStorage.setItem. Same 500ms debounce
  // Haki always used; guarded so an unchanged `data` never triggers a write.
  useEffect(() => {
    if (!loaded || !clientId) return;
    const json = JSON.stringify(data);
    if (json === lastSyncedRef.current) return;
    setSaveState("saving");
    const t = setTimeout(async () => {
      try {
        lastSyncedRef.current = json;
        await setDoc(doc(db, "clients", clientId), JSON.parse(json), { merge: true });
        setSaveState("saved");
      } catch (e) { console.error("Firestore save failed:", e); setSaveState("idle"); }
    }, 500);
    return () => clearTimeout(t);
  }, [data, loaded, clientId]);

  const loadSample = () => setData((d) => ({ ...d, ...makeSampleAddOns() }));
  const [confirmDialog, setConfirmDialog] = useState(null);
  const resetAll = () => {
    setConfirmDialog({
      title: "Reset workbook", danger: true, confirmLabel: "Reset workbook",
      message: "Clear all data and start fresh? This cannot be undone.",
      onConfirm: () => { setData(makeInitialData()); setConfirmDialog(null); },
    });
  };

  const backupInputRef = useRef(null);
  const [backupMsg, setBackupMsg] = useState(null);
  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `haki-backup-${todayFileStamp()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  const handleImportBackupFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      // A restored backup should uphold the same "kept in order" invariant as live editing —
      // otherwise accounts/customers/suppliers/items added before that behavior existed (or added
      // via any path that bypassed it) stay stuck wherever they happened to land in the saved file.
      const byCode = (a, b) => String(a.code || "").localeCompare(String(b.code || ""), undefined, { numeric: true, sensitivity: "base" });
      const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });
      const restored = { ...makeInitialData(), ...normalizeDatesInData(parsed) };
      if (Array.isArray(restored.coa)) restored.coa = [...restored.coa].sort(byCode);
      if (Array.isArray(restored.customers)) restored.customers = [...restored.customers].sort(byName);
      if (Array.isArray(restored.suppliers)) restored.suppliers = [...restored.suppliers].sort(byName);
      if (Array.isArray(restored.items)) restored.items = [...restored.items].sort(byName);
      setConfirmDialog({
        title: "Restore backup", danger: true, confirmLabel: "Restore backup",
        message: "Restore this backup? This replaces everything currently in Haki with the backup's contents.",
        onConfirm: () => { setData(restored); setConfirmDialog(null); setBackupMsg({ type: "success", text: "Backup restored." }); setTimeout(() => setBackupMsg(null), 4000); },
      });
    } catch (err) {
      setBackupMsg({ type: "error", text: "Couldn't read that file. Make sure it's a .json backup exported from Haki." });
      setTimeout(() => setBackupMsg(null), 5000);
    }
  };

  // Pages get a setData that refuses any change touching a transaction in the lock period — this
  // catches inline edits, deletes, imports, reclasses and petty-cash postings, not just the entry forms.
  const [lockMsg, setLockMsg] = useState(null);
  const lockMsgTimer = useRef(null);
  const guardedSetData = useCallback((update) => {
    setData((prev) => {
      const next = typeof update === "function" ? update(prev) : update;
      const hits = lockViolations(prev, next, prev.lockPeriod);
      if (!hits.length) return next;
      const text = `Not saved — the books are locked through ${lockLabel(prev.lockPeriod)} (${hits.join(", ")} affected). Move the lock period in Settings to change them.`;
      setTimeout(() => {
        setLockMsg(text);
        clearTimeout(lockMsgTimer.current);
        lockMsgTimer.current = setTimeout(() => setLockMsg(null), 7000);
      }, 0);
      return prev;
    });
  }, []);
  const setLockPeriod = (lock) => setData((d) => ({ ...d, lockPeriod: lock }));

  const postings = useMemo(() => buildPostings(data), [data]);
  const coaMap = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);

  if (!loaded) {
    return <div className="ph-books boot"><div className="boot-card">Opening the books…</div><Style /></div>;
  }

  const pageMeta = NAV.flatMap((g) => g.items).find((i) => i.key === page);

  return (
    <LockPeriodContext.Provider value={data.lockPeriod}>
    <div className="ph-books">
      <Style />
      <div className={"sidebar" + (navOpen ? " open" : "")}>
        <div className="brand">
          <div className="brand-mark"><HakiLogo size={34} /></div>
          <div>
            <div className="brand-title">Haki</div>
            <div className="brand-sub">Books of Accounts</div>
          </div>
          <button className="nav-close" onClick={() => setNavOpen(false)}><X size={18} /></button>
        </div>
        {clientSwitcher && <div className="client-switch-wrap">{clientSwitcher}</div>}
        <nav>
          {NAV.map((g) => (
            <div key={g.group} className="nav-group">
              <div className="nav-group-label">{g.group}</div>
              {g.items.map((it) => (
                <button key={it.key} className={"nav-item" + (page === it.key ? " active" : "")}
                  onClick={() => { setPage(it.key); setNavOpen(false); }}>
                  <it.icon size={16} strokeWidth={2} /><span>{navLabel(it, data.company)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="save-indicator">{saveState === "saving" ? "Saving…" : "Saved to the cloud"}</div>
          <button className={"nav-item settings-tab" + (page === "settings" ? " active" : "")}
            onClick={() => { setPage("settings"); setNavOpen(false); }}>
            <Settings size={16} strokeWidth={2} /><span>Settings</span>
          </button>
          <input ref={backupInputRef} type="file" accept=".json" style={{ display: "none" }} onChange={handleImportBackupFile} />
        </div>
      </div>

      {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}


      <div className="main">
        <div className="topbar">
          <button className="nav-open" onClick={() => setNavOpen(true)}><Menu size={20} /></button>
          <div className="topbar-title">{data.company.name || "Your Company Name Inc."}</div>
          <div className="topbar-tin">{data.company.tin ? `TIN: ${data.company.tin}` : ""}</div>
        </div>
        <div className="content">
          {page === "dashboard" && <Dashboard data={data} postings={postings} coaMap={coaMap} onLoadSample={loadSample} />}
          {page === "company" && <CompanyPage data={data} setData={guardedSetData} saveState={saveState} />}
          {page === "coa" && <CoaPage data={data} setData={guardedSetData} />}
          {page === "customers" && <CustomersPage data={data} setData={guardedSetData} />}
          {page === "suppliers" && <SuppliersPage data={data} setData={guardedSetData} />}
          {page === "items" && <ItemRecordPage data={data} setData={guardedSetData} />}
          {page === "atc" && <AtcReferencePage data={data} setData={guardedSetData} />}
          {page === "vattypes" && <VatTypesPage data={data} setData={guardedSetData} />}
          {page === "sales" && <SalesPage data={data} setData={guardedSetData} />}
          {page === "creditmemos" && <CreditMemosPage data={data} setData={guardedSetData} onNavigate={setPage} />}
          {page === "purchases" && <PurchasesPage data={data} setData={guardedSetData} onNavigate={setPage} />}
          {page === "disbursements" && <DisbursementsPage data={data} setData={guardedSetData} onNavigate={setPage} />}
          {page === "receipts" && <ReceiptsPage data={data} setData={guardedSetData} />}
          {page === "generaljournal" && <GeneralJournalPage data={data} setData={guardedSetData} onNavigate={setPage} />}
          {page === "pettycash" && <PettyCashPage data={data} setData={guardedSetData} />}
          {page === "fixedassets" && <FixedAssetLedgerPage data={data} setData={guardedSetData} />}
          {page === "generalledger" && <GeneralLedgerDetailPage data={data} postings={postings} coaMap={coaMap} />}
          {page === "vat" && <VatSchedulePage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "ewt" && <EwtSchedulePage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "ledger" && <GeneralLedgerPage data={data} postings={postings} coaMap={coaMap} />}
          {page === "transactions" && <TransactionDetailsPage data={data} setData={guardedSetData} postings={postings} coaMap={coaMap} />}
          {page === "trial" && <TrialBalancePage data={data} postings={postings} coaMap={coaMap} />}
          {page === "income" && <IncomeStatementPage data={data} setData={guardedSetData} postings={postings} coaMap={coaMap} />}
          {page === "balance" && <BalanceSheetPage data={data} postings={postings} coaMap={coaMap} />}
          {page === "apaging" && <AgingReportPage data={data} side="AP" />}
          {page === "araging" && <AgingReportPage data={data} side="AR" />}
          {page === "importation" && <ImportationLedgerPage data={data} setData={guardedSetData} onNavigate={setPage} />}
          {page === "slspi" && <SLSPIPage data={data} />}
          {page === "qap" && <QAPPage data={data} setData={guardedSetData} />}
          {page === "sawt" && <SAWTPage data={data} />}
          {page === "form2307" && <Form2307Page data={data} setData={guardedSetData} />}
          {page === "alphalist" && <AlphalistEmployeesPage data={data} setData={guardedSetData} />}
          {page === "employeerecords" && <EmployeesRecordPage data={data} setData={guardedSetData} />}
          {page === "form1601c" && <Form1601CPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "quarterlytax" && <QuarterlyTaxPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "ewtreturns" && <EwtReturnsPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "incomeq" && <IncomeQuarterlyPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "incomeannual" && <IncomeAnnualPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "annualinfo" && <AnnualInfoPage data={data} setData={guardedSetData} postings={postings} onNavigate={setPage} />}
          {page === "settings" && (
            <SettingsPage
              backupMsg={backupMsg}
              onExportBackup={handleExportBackup}
              onImportBackup={() => backupInputRef.current?.click()}
              onResetWorkbook={resetAll}
              onSignOut={onSignOut}
              lockPeriod={data.lockPeriod}
              onSetLockPeriod={setLockPeriod}
              years={getAvailableYears(data)}
            />
          )}
        </div>
      </div>
      {confirmDialog && (
        <ConfirmModal title={confirmDialog.title} message={confirmDialog.message} confirmLabel={confirmDialog.confirmLabel} danger={confirmDialog.danger}
          onCancel={() => setConfirmDialog(null)} onConfirm={confirmDialog.onConfirm} />
      )}
      {lockMsg && (
        <div className="lock-toast" role="alert">
          <Lock size={15} /><span>{lockMsg}</span>
          <button className="modal-close" onClick={() => setLockMsg(null)}><X size={14} /></button>
        </div>
      )}
    </div>
    </LockPeriodContext.Provider>
  );
}

/* ============================== SETTINGS ============================== */

// Settings → Appearance. Applies instantly; saved per user (Firestore /users/{uid}) and cached locally.
function ThemePreview({ dark }) {
  const c = dark
    ? { app: "#0F1620", side: "#0B121A", surf: "#17202B", head: "#1B2531", line: "#2A3646", text: "#A5B0BE", acc: "#4C8DF6" }
    : { app: "#F4F6F9", side: "#0F2A44", surf: "#FFFFFF", head: "#F1F4F8", line: "#E3E7ED", text: "#5B6778", acc: "#1B5FBF" };
  return (
    <svg viewBox="0 0 160 96" width="100%" height="96" aria-hidden="true" style={{ display: "block", borderRadius: 6 }}>
      <rect width="160" height="96" fill={c.app} />
      <rect width="34" height="96" fill={c.side} />
      <rect x="4" y="14" width="26" height="5" rx="2" fill={c.acc} opacity="0.9" />
      {[26, 36, 46, 56].map((y) => <rect key={y} x="6" y={y} width="20" height="3" rx="1.5" fill="#fff" opacity="0.35" />)}
      <rect x="34" width="126" height="12" fill={c.surf} /><rect x="34" y="12" width="126" height="1" fill={c.line} />
      <rect x="42" y="20" width="110" height="68" rx="4" fill={c.surf} stroke={c.line} />
      <rect x="42" y="20" width="110" height="10" rx="4" fill={c.head} />
      {[36, 46, 56, 66].map((y) => <g key={y}><rect x="48" y={y} width="40" height="3" rx="1.5" fill={c.text} opacity="0.6" /><rect x="118" y={y} width="28" height="3" rx="1.5" fill={c.text} opacity="0.6" /></g>)}
      <rect x="120" y="76" width="28" height="7" rx="2" fill={c.acc} />
    </svg>
  );
}
function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const opts = [{ key: "light", label: "Light", tag: "Recommended" }, { key: "dark", label: "Dark" }];
  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h3>Appearance</h3>
        <p>Choose how Haki looks on screen. Saved to your account, so it follows you to other devices. PDFs, Excel files and printouts always use the light print colors.</p>
      </div>
      <div className="theme-cards" role="radiogroup" aria-label="Theme">
        {opts.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={theme === o.key}
            className={"theme-card" + (theme === o.key ? " selected" : "")} onClick={() => setTheme(o.key)}>
            <ThemePreview dark={o.key === "dark"} />
            <div className="theme-card-foot">
              <span className="theme-card-label">{theme === o.key && <Check size={14} />} {o.label}</span>
              {o.tag && <span className="theme-chip">{o.tag}</span>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function SettingsPage({ backupMsg, onExportBackup, onImportBackup, onResetWorkbook, onSignOut, lockPeriod, onSetLockPeriod, years }) {
  const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const [draft, setDraft] = useState(lockPeriod || { year: lastMonth.getFullYear(), month: lastMonth.getMonth() });
  useEffect(() => { if (lockPeriod) setDraft(lockPeriod); }, [lockPeriod]);
  const dirty = !lockPeriod || lockPeriod.year !== draft.year || lockPeriod.month !== draft.month;
  return (
    <div>
      <SectionHeader icon={Settings} title="Settings" subtitle="Appearance, lock closed periods, back up or restore this client's books, start over, or sign out." />

      <AppearanceSection />

      <div className="settings-section">
        <div className="settings-section-head">
          <h3>Lock period</h3>
          <p>
            Close the books through a month. Transactions dated on or before the end of that month can't be added,
            edited or deleted in the Sales, Purchase, Cash Disbursements, Cash Receipts or General Journal.
          </p>
        </div>
        <div className="lock-status">
          <Lock size={14} />
          {lockPeriod
            ? <span>Locked through <strong>{lockLabel(lockPeriod)}</strong> — entries dated {lockEndMDY(lockPeriod)} or earlier are closed.</span>
            : <span>No lock — every period is open.</span>}
        </div>
        <div className="settings-actions">
          <select className="pnl-select" value={draft.month} onChange={(e) => setDraft((p) => ({ ...p, month: Number(e.target.value) }))}>
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <select className="pnl-select" value={draft.year} onChange={(e) => setDraft((p) => ({ ...p, year: Number(e.target.value) }))}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="settings-btn" onClick={() => onSetLockPeriod({ year: draft.year, month: draft.month })} disabled={!dirty}>
            <Lock size={15} /> {lockPeriod ? "Update lock" : "Lock period"}
          </button>
          {lockPeriod && <button className="settings-btn" onClick={() => onSetLockPeriod(null)}><Undo2 size={15} /> Remove lock</button>}
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <h3>Full backup</h3>
          <p>Everything for this client — company, masters &amp; all journals — as a single JSON file.</p>
        </div>
        <div className="settings-actions">
          <button className="settings-btn" onClick={onExportBackup}><FileDown size={15} /> Export full backup</button>
          <button className="settings-btn" onClick={onImportBackup}><FileUp size={15} /> Import full backup</button>
        </div>
        {backupMsg && <div className={"backup-msg" + (backupMsg.type === "error" ? " error" : "")}>{backupMsg.text}</div>}
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <h3>Danger zone</h3>
          <p>Reset clears all data for this client and starts fresh. This cannot be undone.</p>
        </div>
        <div className="settings-actions">
          <button className="settings-btn danger" onClick={onResetWorkbook}><RotateCcw size={15} /> Reset workbook</button>
        </div>
      </div>

      {onSignOut && (
        <div className="settings-section">
          <div className="settings-section-head">
            <h3>Account</h3>
            <p>Sign out of Haki on this device.</p>
          </div>
          <div className="settings-actions">
            <button className="settings-btn" onClick={onSignOut}><LogOut size={15} /> Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== DASHBOARD ============================== */

function Dashboard({ data, postings, coaMap, onLoadSample }) {
  const [year, setYear] = useState(2026);
  const isEmpty = data.sales.length === 0 && data.purchases.length === 0 && data.disbursements.length === 0 && data.receipts.length === 0;

  const monthly = useMemo(() => {
    return MONTHS.map((m, idx) => {
      const start = new Date(year, idx, 1), end = monthEnd(year, idx);
      let sales = 0, outputVat = 0, inputVat = 0, expenses = 0;
      postings.forEach((p) => {
        if (!inRange(p.date, start, end)) return;
        if (p.code === "4000") sales += p.credit - p.debit;
        if (p.code === "2200") outputVat += p.credit - p.debit;
        if (p.code === "1400") inputVat += p.debit - p.credit;
        const acct = coaMap[p.code];
        if (acct && acct.type === "Expense") expenses += p.debit - p.credit;
      });
      return { month: m.slice(0,3), sales: round2(sales), outputVat: round2(outputVat), inputVat: round2(inputVat), expenses: round2(expenses) };
    });
  }, [postings, year, coaMap]);

  const expenseBreakdown = useMemo(() => {
    const byCat = {};
    const start = new Date(year, 0, 1), end = monthEnd(year, 11);
    postings.forEach((p) => {
      if (!inRange(p.date, start, end)) return;
      const acct = coaMap[p.code];
      if (!acct || acct.type !== "Expense") return;
      const net = p.debit - p.credit;
      byCat[acct.name] = (byCat[acct.name] || 0) + net;
    });
    return Object.entries(byCat).filter(([,v]) => v > 0.004).map(([name, value]) => ({ name, value: round2(value) })).sort((a,b) => b.value - a.value).slice(0, 8);
  }, [postings, year, coaMap]);

  const ytd = useMemo(() => {
    let sales = 0, expenses = 0, output = 0, input = 0;
    const start = new Date(year, 0, 1), end = monthEnd(year, 11);
    postings.forEach((p) => {
      if (!inRange(p.date, start, end)) return;
      if (p.code === "4000") sales += p.credit - p.debit;
      if (p.code === "2200") output += p.credit - p.debit;
      if (p.code === "1400") input += p.debit - p.credit;
      const acct = coaMap[p.code];
      if (acct && acct.type === "Expense") expenses += p.debit - p.credit;
    });
    return { sales: round2(sales), expenses: round2(expenses), vatPayable: round2(output - input) };
  }, [postings, year, coaMap]);

  const tc = useThemeColors();
  const PIE_COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => tc["chart-" + i]);
  const tipStyle = { fontSize: 12, borderRadius: 6, border: "1px solid " + tc["border-strong"], background: tc["bg-surface-raised"], color: tc["text-primary"] };

  return (
    <div>
      <SectionHeader icon={LayoutDashboard} title="Dashboard" subtitle="At a glance — sales, expenses, and VAT position for the year"
        right={
          <select className="year-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        } />

      {isEmpty && (
        <div className="callout">
          <Info size={16} />
          <div>
            <div className="callout-title">This workbook is empty.</div>
            <div className="callout-body">Start logging transactions in the Journals, or load a few sample entries to see how the reports come together.</div>
          </div>
          <button className="primary-btn" onClick={onLoadSample}>Load sample data</button>
        </div>
      )}

      <div className="kpi-row">
        <div className="kpi-card">
          <div className="kpi-label">Sales — {year}</div>
          <div className="kpi-value">{fmt(ytd.sales)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Expenses — {year}</div>
          <div className="kpi-value">{fmt(ytd.expenses)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Net VAT Payable — {year}</div>
          <div className={"kpi-value" + (ytd.vatPayable < 0 ? " neg" : "")}>{fmt(ytd.vatPayable)}</div>
        </div>
      </div>

      <div className="chart-grid">
        <div className="chart-card span2">
          <div className="chart-title">Monthly Sales Trend</div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={tc["chart-grid"]} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: tc["chart-axis"] }} axisLine={{ stroke: tc["border-strong"] }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: tc["chart-axis"] }} axisLine={false} tickLine={false} tickFormatter={(v) => `₱${(v/1000).toFixed(0)}k`} />
              <Tooltip formatter={(v) => fmt(v)} contentStyle={tipStyle} />
              <Bar dataKey="sales" fill={tc["chart-1"]} radius={[3,3,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="chart-card">
          <div className="chart-title">Expense Breakdown</div>
          {expenseBreakdown.length === 0 ? <div className="chart-empty">No expenses recorded for {year} yet.</div> : (
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={expenseBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label={(e) => e.name}>
                {expenseBreakdown.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
              </Pie>
              <Tooltip formatter={(v) => fmt(v)} contentStyle={tipStyle} />
            </PieChart>
          </ResponsiveContainer>
          )}
        </div>

        <div className="chart-card wide">
          <div className="chart-title">VAT Position — Output vs Input</div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={tc["chart-grid"]} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: tc["chart-axis"] }} axisLine={{ stroke: tc["border-strong"] }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: tc["chart-axis"] }} axisLine={false} tickLine={false} tickFormatter={(v) => `₱${(v/1000).toFixed(0)}k`} />
              <Tooltip formatter={(v) => fmt(v)} contentStyle={tipStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="outputVat" name="Output VAT" stroke={tc["chart-2"]} strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="inputVat" name="Input VAT" stroke={tc["chart-3"]} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

/* ============================== COMPANY DETAILS ============================== */

function CompanyPage({ data, setData, saveState }) {
  // Company Details is the one page that does NOT autosave on every keystroke. Edits update a
  // local draft; nothing is written to Firestore until "Save changes" is clicked, which commits
  // the draft into `data` (the app's normal debounced Firestore save then picks it up).
  const [draft, setDraft] = useState(data.company);
  const savedJson = JSON.stringify(data.company);
  // Follow the underlying company object if it changes out from under us — a client switch or a
  // live update from another device — rather than stranding a stale draft.
  useEffect(() => { setDraft(data.company); }, [savedJson]);
  const c = draft;
  const set = (k, v) => setDraft((p) => ({ ...p, [k]: v }));
  const isIndividual = c.taxpayerType === "Individual";
  const dirty = JSON.stringify(draft) !== savedJson;

  // Post-write confirmation: after committing, wait for the app's global save state to actually
  // reach "saved" before showing "Saved" — not just optimistically on click.
  const [savePhase, setSavePhase] = useState("idle"); // idle | pending | writing | done
  useEffect(() => {
    setSavePhase((p) => {
      if (p === "pending" && saveState === "saving") return "writing";
      if (p === "writing" && saveState === "saved") return "done";
      return p;
    });
  }, [saveState]);
  useEffect(() => {
    if (savePhase !== "done") return;
    const t = setTimeout(() => setSavePhase("idle"), 2500);
    return () => clearTimeout(t);
  }, [savePhase]);
  // Fallback so the button never stays stuck on "Saving…" if the global save state
  // transition is missed (e.g. an unchanged commit).
  useEffect(() => {
    if (savePhase !== "pending" && savePhase !== "writing") return;
    const t = setTimeout(() => setSavePhase((p) => (p === "pending" || p === "writing") ? "done" : p), 4000);
    return () => clearTimeout(t);
  }, [savePhase]);
  const handleSave = () => { setData((d) => ({ ...d, company: draft })); setSavePhase("pending"); };
  const saving = savePhase === "pending" || savePhase === "writing";

  return (
    <div>
      <SectionHeader icon={Building2} title="Company Details" subtitle="Single source of company info — every report and journal header pulls from here. Changes here are saved only when you click Save changes." />
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Business / Trade Name"><Field value={c.name} onChange={(v) => set("name", v)} placeholder="Your Company Name Inc." /></LabeledField>
          <LabeledField label="Registered Name"><Field value={c.registeredName} onChange={(v) => set("registeredName", v)} /></LabeledField>
          <LabeledField label="Registered Address" wide><Field value={c.address} onChange={(v) => set("address", v)} /></LabeledField>
          <LabeledField label="Zip Code"><Field value={c.zipCode} onChange={(v) => set("zipCode", v)} placeholder="0000" /></LabeledField>
          <LabeledField label="TIN"><Field value={c.tin} onChange={(v) => set("tin", v)} placeholder="000-000-000-000" /></LabeledField>
          <LabeledField label="RDO Code"><Field value={c.rdo} onChange={(v) => set("rdo", v)} /></LabeledField>
          <LabeledField label="Line of Business"><Field value={c.lineOfBusiness} onChange={(v) => set("lineOfBusiness", v)} /></LabeledField>
          <LabeledField label="Permit to Use No. (ATP)"><Field value={c.atp} onChange={(v) => set("atp", v)} /></LabeledField>
          <LabeledField label="Date Registered / ATP Effective"><Field type="date" value={c.dateRegistered} onChange={(v) => set("dateRegistered", v)} /></LabeledField>
          <LabeledField label="Prepared By"><Field value={c.preparedBy} onChange={(v) => set("preparedBy", v)} /></LabeledField>
          <LabeledField label="Taxpayer Type">
            <Field type="select" value={c.taxpayerType} options={PARTY_TYPES} onChange={(v) => set("taxpayerType", v)} />
          </LabeledField>
          <LabeledField label="VAT Status">
            <Field type="select" value={c.vatStatus} options={["VAT Registered","Non-VAT"]} onChange={(v) => set("vatStatus", v)} />
          </LabeledField>
          {isIndividual && (<>
            <LabeledField label="Surname"><Field value={c.surname} onChange={(v) => set("surname", v)} /></LabeledField>
            <LabeledField label="First Name"><Field value={c.firstName} onChange={(v) => set("firstName", v)} /></LabeledField>
            <LabeledField label="Middle Name"><Field value={c.middleName} onChange={(v) => set("middleName", v)} /></LabeledField>
          </>)}
        </div>
        <p className="section-head-note" style={{ marginTop: 12, marginBottom: 0 }}>VAT Status determines how Cash Receipts computes CWT and how SAWT computes its tax base: if VAT Registered, amounts are treated as VAT-inclusive (divided by 1.12 before applying the withholding rate); if Non-VAT, the full amount is used as-is.</p>
      </div>

      <div className="sub-block-title" style={{ marginTop: 28 }}>Tax Compliance Filing Details</div>
      <p className="section-head-note">Used by the Tax Compliance tab (SLSPI, QAP, SAWT) when generating BIR .dat files — address is split into two lines since that's how the RELIEF/Alphalist format expects it. The Authorized Signatory block fills in the Payor's signature on generated BIR Form 2307 certificates.</p>
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Branch Code"><Field value={c.branchCode} onChange={(v) => set("branchCode", v)} placeholder="0000" /></LabeledField>
          <LabeledField label="Trade Name (if different)"><Field value={c.tradeName} onChange={(v) => set("tradeName", v)} placeholder="Defaults to Business Name" /></LabeledField>
          <LabeledField label="Address Line 1" wide><Field value={c.addr1} onChange={(v) => set("addr1", v)} placeholder="Street / Barangay" /></LabeledField>
          <LabeledField label="Address Line 2" wide><Field value={c.addr2} onChange={(v) => set("addr2", v)} placeholder="City / Province" /></LabeledField>
          <LabeledField label="Authorized Signatory"><Field value={c.authorizedSignatory} onChange={(v) => set("authorizedSignatory", v)} placeholder="Name of the person signing 2307s" /></LabeledField>
          <LabeledField label="Position"><Field value={c.signatoryPosition} onChange={(v) => set("signatoryPosition", v)} placeholder="e.g. Finance Manager, President" /></LabeledField>
          <LabeledField label="Signatory's TIN"><Field value={c.signatoryTin} onChange={(v) => set("signatoryTin", v)} placeholder="000-000-000 (the signatory's own TIN)" /></LabeledField>
          <LabeledField label="E-Signature" wide>
            <SignatureUploadField value={c.signatureImage} onChange={(v) => set("signatureImage", v)} />
          </LabeledField>
        </div>
      </div>

      <div className="sub-block-title" style={{ marginTop: 28 }}>BIR Return Details</div>
      <p className="section-head-note">Part I of the BIR return worksheets (1601-C, 2550Q / 2551Q, 0619-E / 1601-EQ, 1701Q / 1702Q, 1701 / 1702-RT, 1604-C / 1604-E) reads these fields. The signatory above signs the returns.</p>
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Contact Number"><Field value={c.contactNumber} onChange={(v) => set("contactNumber", v)} /></LabeledField>
          <LabeledField label="Email Address"><Field value={c.email} onChange={(v) => set("email", v)} /></LabeledField>
          <LabeledField label="Category of Withholding Agent"><Field type="select" value={c.withholdingCategory} options={["Private", "Government"]} onChange={(v) => set("withholdingCategory", v)} /></LabeledField>
          <LabeledField label="Top Withholding Agent?"><Field type="select" value={c.topWithholdingAgent} options={["No", "Yes"]} onChange={(v) => set("topWithholdingAgent", v)} /></LabeledField>
          <LabeledField label="Fiscal Year-End Month"><Field type="select" value={c.fiscalYearEndMonth} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} onChange={(v) => set("fiscalYearEndMonth", Number(v) || 12)} /></LabeledField>
          <LabeledField label="Year Business Started"><Field value={c.yearBusinessStarted} onChange={(v) => set("yearBusinessStarted", v.replace(/\D/g, "").slice(0, 4))} placeholder="YYYY (for MCIT)" /></LabeledField>
          <LabeledField label="Income exempt from income tax?"><Field type="select" value={c.incomeExempt} options={["No", "Yes"]} onChange={(v) => set("incomeExempt", v)} /></LabeledField>
          <LabeledField label="Income subject to special / preferential rate?"><Field type="select" value={c.incomeSpecialRate} options={["No", "Yes"]} onChange={(v) => set("incomeSpecialRate", v)} /></LabeledField>
          <LabeledField label="Tax relief under special law / treaty?"><Field type="select" value={c.taxRelief} options={["No", "Yes"]} onChange={(v) => set("taxRelief", v)} /></LabeledField>
          {c.taxRelief === "Yes" && <LabeledField label="Tax relief (specify)"><Field value={c.taxReliefSpecify} onChange={(v) => set("taxReliefSpecify", v)} placeholder="e.g. PEZA, BOI" /></LabeledField>}
          {isIndividual ? (<>
            <LabeledField label="Filer Kind"><Field type="select" value={c.filerKind} options={["Business", "Professional", "Mixed income"]} onChange={(v) => set("filerKind", v)} /></LabeledField>
            <LabeledField label="Income Tax Rate / Deduction Election"><Field type="select" value={c.taxRateElection} options={["Graduated + Itemized", "Graduated + OSD", "8%"]} onChange={(v) => set("taxRateElection", v)} /></LabeledField>
            <LabeledField label="Date of Birth"><Field type="date" value={c.dateOfBirth} onChange={(v) => set("dateOfBirth", v)} /></LabeledField>
            <LabeledField label="Citizenship"><Field value={c.citizenship} onChange={(v) => set("citizenship", v)} /></LabeledField>
            <LabeledField label="Foreign Tax Number (if any)"><Field value={c.foreignTaxNumber} onChange={(v) => set("foreignTaxNumber", v)} /></LabeledField>
            <LabeledField label="Claiming Foreign Tax Credits?"><Field type="select" value={c.claimsForeignTaxCredit} options={["No", "Yes"]} onChange={(v) => set("claimsForeignTaxCredit", v)} /></LabeledField>
            <LabeledField label="Civil Status"><Field type="select" value={c.civilStatus} options={["Single", "Married", "Legally Separated", "Widow(er)"]} onChange={(v) => set("civilStatus", v)} /></LabeledField>
            {c.civilStatus === "Married" && (<>
              <LabeledField label="Spouse has income?"><Field type="select" value={c.spouseHasIncome} options={["No", "Yes"]} onChange={(v) => set("spouseHasIncome", v)} /></LabeledField>
              <LabeledField label="Spouse Name"><Field value={c.spouseName} onChange={(v) => set("spouseName", v)} /></LabeledField>
              <LabeledField label="Spouse TIN"><Field value={c.spouseTin} onChange={(v) => set("spouseTin", v)} /></LabeledField>
              <LabeledField label="Spouse Employer"><Field value={c.spouseEmployer} onChange={(v) => set("spouseEmployer", v)} /></LabeledField>
            </>)}
          </>) : (<>
            <LabeledField label="Date of Incorporation"><Field type="date" value={c.dateIncorporation} onChange={(v) => set("dateIncorporation", v)} /></LabeledField>
            <LabeledField label="Method of Deduction"><Field type="select" value={c.deductionMethod} options={["Itemized", "OSD"]} onChange={(v) => set("deductionMethod", v)} /></LabeledField>
            <LabeledField label="Income Tax Regime"><Field type="select" value={c.incomeTaxRegime} options={["Regular 25%", "Regular 20%", "Special rate"]} onChange={(v) => set("incomeTaxRegime", v)} /></LabeledField>
            <LabeledField label="Treasurer / Asst. Treasurer"><Field value={c.treasurerName} onChange={(v) => set("treasurerName", v)} /></LabeledField>
            <LabeledField label="Treasurer's Title"><Field value={c.treasurerTitle} onChange={(v) => set("treasurerTitle", v)} /></LabeledField>
            <LabeledField label="Treasurer's TIN"><Field value={c.treasurerTin} onChange={(v) => set("treasurerTin", v)} /></LabeledField>
          </>)}
        </div>
        <div className="sub-block-title">Tax Agent (optional)</div>
        <div className="form-grid">
          <LabeledField label="Tax Agent Accreditation No."><Field value={c.taxAgentAccreditationNo} onChange={(v) => set("taxAgentAccreditationNo", v)} /></LabeledField>
          <LabeledField label="Date of Issue"><Field type="date" value={c.taxAgentIssueDate} onChange={(v) => set("taxAgentIssueDate", v)} /></LabeledField>
          <LabeledField label="Date of Expiry"><Field type="date" value={c.taxAgentExpiryDate} onChange={(v) => set("taxAgentExpiryDate", v)} /></LabeledField>
          <LabeledField label="Tax Agent TIN (CPA / GPP)"><Field value={c.taxAgentTin} onChange={(v) => set("taxAgentTin", v)} /></LabeledField>
          <LabeledField label="Attorney's Roll No."><Field value={c.taxAgentRollNo} onChange={(v) => set("taxAgentRollNo", v)} /></LabeledField>
          <LabeledField label="MCLE Compliance No."><Field value={c.taxAgentMcle} onChange={(v) => set("taxAgentMcle", v)} /></LabeledField>
        </div>
      </div>

      <div className="company-save-bar">
        {savePhase === "done" && <span className="save-confirm"><Check size={14} /> Saved</span>}
        {dirty && savePhase === "idle" && <span className="save-pending-note">Unsaved changes</span>}
        <button className="primary-btn" disabled={!dirty || saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
      <ImportationSettingsCard data={data} setData={setData} />
      <TaxAccountsCard data={data} setData={setData} />
      <DefaultAccountsCard data={data} setData={setData} />
    </div>
  );
}

function SignatureUploadField({ value, onChange }) {
  const fileInputRef = useRef(null);
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(reader.result); // already a data: URL
    reader.readAsDataURL(file);
  };
  return (
    <div className="signature-upload">
      {value ? (
        <>
          <img src={value} alt="Signature preview" style={{ maxHeight: 60, maxWidth: 200, border: "1px solid var(--line)", borderRadius: 6, background: "#fff", padding: 4 }} />
          <button type="button" className="io-btn" onClick={() => onChange("")}>Remove</button>
        </>
      ) : (
        <button type="button" className="io-btn" onClick={() => fileInputRef.current?.click()}><FileUp size={13} /> Upload signature image</button>
      )}
      <input ref={fileInputRef} type="file" accept="image/png,image/jpeg" style={{ display: "none" }} onChange={handleFileChange} />
    </div>
  );
}
export function LabeledField({ label, children, wide }) {
  return <div className={"form-field" + (wide ? " wide" : "")}><label>{label}</label>{children}</div>;
}

/* ============================== CHART OF ACCOUNTS ============================== */

function CoaPage({ data, setData }) {
  const cols = [
    { key: "code", label: "Code", width: 80 },
    { key: "name", label: "Account Name", width: 260 },
    { key: "type", label: "Class", type: "select", options: COA_TYPES, width: 130 },
    { key: "category", label: "Subclass", type: "combo", options: COA_SUBCLASSES, width: 170 },
    { key: "accountType", label: "Account Type", type: "combo", options: COA_ACCOUNT_TYPES, width: 170 },
    { key: "itrLine", label: "ITR Deduction Line (expenses)", type: "select", options: ITR_LINE_OPTIONS, width: 240 },
    { key: "finalTax", label: "Subject to Final Tax (income)", type: "select", options: ["Yes"], width: 130 },
    { key: "notes", label: "Notes", width: 220 },
  ];
  const onChange = (id, key, v) => setData((d) => ({ ...d, coa: d.coa.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const sortByCode = (arr) => [...arr].sort((a, b) => String(a.code || "").localeCompare(String(b.code || ""), undefined, { numeric: true, sensitivity: "base" }));
  const onCreate = (row) => setData((d) => ({ ...d, coa: sortByCode([...d.coa, row]) }));
  const onBulkAdd = (rows) => setData((d) => ({ ...d, coa: sortByCode([...d.coa, ...rows]) }));
  const onDelete = (id) => setData((d) => ({ ...d, coa: d.coa.filter((r) => r.id !== id) }));
  return (
    <div>
      <SectionHeader icon={BookOpenText} title="Chart of Accounts" subtitle="Account codes and names referenced across every journal. Add rows as needed. ITR Deduction Line maps each expense account to the 1701 Schedule 4 / 1702-RT Schedule I line (Non-deductible = excluded from itemized deductions); Subject to Final Tax keeps an income account out of the income tax returns." />
      <MasterTable title="Chart of Accounts" columns={cols} rows={data.coa} data={data} onChange={onChange} onCreate={onCreate} onBulkAdd={onBulkAdd} onDelete={onDelete}
        addLabel="Add account" initialValues={{ type: "Expense" }} />
    </div>
  );
}

/* ============================== CUSTOMERS / SUPPLIERS ============================== */

function CustomersPage({ data, setData }) {
  const cols = [
    { key: "tin", label: "TIN", width: 130 },
    { key: "name", label: "Customers Name", width: 200 },
    { key: "registeredName", label: "Registered Name", width: 180 },
    { key: "firstName", label: "First Name", width: 120 },
    { key: "middleName", label: "Middle Name", width: 120 },
    { key: "surname", label: "Surname", width: 120 },
    { key: "address", label: "Address", width: 200 },
    { key: "type", label: "Type", type: "select", options: PARTY_TYPES, width: 130 },
    { key: "government", label: "Government", type: "select", options: ["No", "Yes"], width: 110 },
    { key: "account", label: "Account", width: 110 },
    { key: "taxCode", label: "Tax Code", type: "percent", align: "right", width: 90 },
  ];
  const onChange = (id, key, v) => setData((d) => ({ ...d, customers: d.customers.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const sortByName = (arr) => [...arr].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }));
  const onCreate = (row) => setData((d) => ({ ...d, customers: sortByName([...d.customers, row]) }));
  const onBulkAdd = (rows) => setData((d) => ({ ...d, customers: sortByName([...d.customers, ...rows]) }));
  const onDelete = (id) => setData((d) => ({ ...d, customers: d.customers.filter((r) => r.id !== id) }));
  return (
    <div>
      <SectionHeader icon={Users} title="Customers Master" subtitle="Add every customer once. The Sales Journal looks up TIN and Address automatically by name." />
      <MasterTable title="Customers Master" columns={cols} rows={data.customers} data={data} onChange={onChange} onCreate={onCreate} onBulkAdd={onBulkAdd} onDelete={onDelete}
        addLabel="Add customer" initialValues={{ type: "Non-Individual", account: "SALES", taxCode: 0.12, government: "No" }} />
    </div>
  );
}

function SuppliersPage({ data, setData }) {
  const itemOptions = data.items.map((i) => ({ value: i.item, label: i.item }));
  const acctOptions = data.coa.map((a) => ({ value: a.name, label: `${a.code} · ${a.name}` }));
  const cols = [
    { key: "tin", label: "TIN", width: 130 },
    { key: "name", label: "Suppliers Name", width: 200 },
    { key: "registeredName", label: "Registered Name", width: 180 },
    { key: "firstName", label: "First Name", width: 120 },
    { key: "middleName", label: "Middle Name", width: 120 },
    { key: "surname", label: "Surname", width: 120 },
    { key: "address", label: "Address", width: 200 },
    { key: "zipCode", label: "Zip Code", width: 90 },
    { key: "itemCode", label: "Item Code", type: "combo", options: itemOptions, width: 160 },
    { key: "accountTitle", label: "Account Title", type: "combo", options: acctOptions, width: 220 },
    { key: "type", label: "Type", type: "select", options: PARTY_TYPES, width: 130 },
    { key: "taxCode", label: "Tax Code", width: 90 },
    { key: "businessStyle", label: "Business Style", width: 140 },
    { key: "exemptFromWht", label: "Exempt from Withholding", type: "select", options: ["No", "Yes"], width: 150 },
  ];
  const onChange = (id, key, v) => setData((d) => ({ ...d, suppliers: d.suppliers.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const sortByName = (arr) => [...arr].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }));
  const onCreate = (row) => setData((d) => ({ ...d, suppliers: sortByName([...d.suppliers, row]) }));
  const onBulkAdd = (rows) => setData((d) => ({ ...d, suppliers: sortByName([...d.suppliers, ...rows]) }));
  const onDelete = (id) => setData((d) => ({ ...d, suppliers: d.suppliers.filter((r) => r.id !== id) }));
  return (
    <div>
      <SectionHeader icon={Truck} title="Suppliers Master" subtitle="Add every supplier once. The Purchase Journal looks up TIN, Address, and Description automatically by name." />
      <MasterTable title="Suppliers Master" columns={cols} rows={data.suppliers} data={data} onChange={onChange} onCreate={onCreate} onBulkAdd={onBulkAdd} onDelete={onDelete}
        addLabel="Add supplier" initialValues={{ type: "Non-Individual", taxCode: "VAT" }} />
    </div>
  );
}

/* ============================== ITEM RECORD + ATC REFERENCE ============================== */

function ItemRecordPage({ data, setData }) {
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const itemCols = [
    { key: "item", label: "Item", width: 180 },
    { key: "account", label: "Default Account", type: "combo", options: acctOptions, width: 220 },
    { key: "type", label: "Type", type: "select", options: ITEM_TYPES, width: 180 },
  ];
  const sortItems = (arr) => [...arr].sort((a, b) => (a.item || "").localeCompare(b.item || "", undefined, { sensitivity: "base" }));
  const onItemChange = (id, key, v) => setData((d) => ({ ...d, items: d.items.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const onItemCreate = (row) => setData((d) => ({ ...d, items: sortItems([...d.items, row]) }));
  const onItemBulkAdd = (rows) => setData((d) => ({ ...d, items: sortItems([...d.items, ...rows]) }));
  const onItemDelete = (id) => setData((d) => ({ ...d, items: d.items.filter((r) => r.id !== id) }));

  return (
    <div>
      <SectionHeader icon={ListChecks} title="Item Record" subtitle="Maps purchase items to a default account. Item Code fields in the Purchase Journal pull directly from here." />
      <MasterTable title="Item Record" columns={itemCols} rows={data.items} data={data} onChange={onItemChange} onCreate={onItemCreate} onBulkAdd={onItemBulkAdd} onDelete={onItemDelete}
        addLabel="Add item" initialValues={{ type: "Services" }} />
    </div>
  );
}

function AtcReferencePage({ data, setData }) {
  const atcCols = [
    { key: "code", label: "ATC Code", width: 100 },
    { key: "rate", label: "Rate", type: "percent", align: "center", width: 90 },
    { key: "desc", label: "Description", width: 420 },
    { key: "ewtGroup", label: "EWT Group", type: "select", options: EWT_GROUPS, width: 160 },
  ];
  const onAtcChange = (id, key, v) => setData((d) => ({ ...d, atc: d.atc.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const onAtcCreate = (row) => setData((d) => ({ ...d, atc: [...d.atc, row] }));
  const onAtcBulkAdd = (rows) => setData((d) => ({ ...d, atc: [...d.atc, ...rows] }));
  const onAtcDelete = (id) => setData((d) => ({ ...d, atc: d.atc.filter((r) => r.id !== id) }));

  return (
    <div>
      <SectionHeader icon={ListChecks} title="ATC Reference" subtitle="Alphanumeric Tax Code table — the BIR withholding-tax codes used across QAP and SAWT. EWT Group sets the column each code falls in on the EWT Schedule (blank = Other)." />
      <AtcRateReviewNotice data={data} setData={setData} />
      <MasterTable title="ATC Reference" columns={atcCols} rows={data.atc} data={data} onChange={onAtcChange} onCreate={onAtcCreate} onBulkAdd={onAtcBulkAdd} onDelete={onAtcDelete}
        addLabel="Add ATC code" />
    </div>
  );
}

/* ============================== VAT TYPE ============================== */

function VatTypesPage({ data, setData }) {
  const cols = [
    { key: "vatType", label: "VAT Type", width: 260 },
    { key: "books", label: "Books", type: "select", options: VAT_TYPE_BOOKS, width: 160 },
    { key: "slspiField", label: "SLSPI Field", type: "select", options: VAT_TYPE_SLSPI_FIELDS, width: 190 },
  ];
  const onChange = (id, key, v) => setData((d) => ({ ...d, vatTypes: d.vatTypes.map((r) => r.id === id ? { ...r, [key]: v } : r) }));
  const onCreate = (row) => setData((d) => ({ ...d, vatTypes: [...d.vatTypes, row] }));
  const onBulkAdd = (rows) => setData((d) => ({ ...d, vatTypes: [...d.vatTypes, ...rows] }));
  const onDelete = (id) => setData((d) => ({ ...d, vatTypes: d.vatTypes.filter((r) => r.id !== id) }));
  return (
    <div>
      <SectionHeader icon={Scale} title="VAT Type" subtitle="Edit the names or add rows as needed. Codes are referenced by the journals." />
      <MasterTable title="VAT Type" columns={cols} rows={data.vatTypes} data={data} onChange={onChange} onCreate={onCreate} onBulkAdd={onBulkAdd} onDelete={onDelete}
        addLabel="Add VAT type" initialValues={{ books: "Purchase journal" }} />
    </div>
  );
}

/* ============================== SALES JOURNAL ============================== */

function QuickAddPartyModal({ kind, initialName, onCancel, onSubmit }) {
  const isSupplier = kind === "supplier";
  const label = isSupplier ? "Supplier" : "Customer";
  const [v, setV] = useState({ name: initialName || "", tin: "", address: "", type: "Non-Individual" });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const handleSubmit = () => {
    const base = { id: uid(), name: v.name, registeredName: "", firstName: "", middleName: "", surname: "", address: v.address, tin: v.tin, type: v.type, taxCode: isSupplier ? "VAT" : 0.12 };
    onSubmit(isSupplier ? { ...base, itemCode: "", accountTitle: "", businessStyle: "" } : { ...base, account: "" });
  };
  return (
    <EntryModalShell title={`Add New ${label}`} submitLabel={`Add ${label.toLowerCase()}`} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label={`${label} Name`} wide><Field value={v.name} onChange={(x) => set("name", x)} /></LabeledField>
      <LabeledField label="TIN"><Field value={v.tin} onChange={(x) => set("tin", x)} /></LabeledField>
      <LabeledField label="Type"><Field type="select" options={PARTY_TYPES} value={v.type} onChange={(x) => set("type", x)} /></LabeledField>
      <LabeledField label="Address" wide><Field value={v.address} onChange={(x) => set("address", x)} /></LabeledField>
      <div className="qf-hint">This creates a new record in the {label}s Master with just the essentials — add Surname/First/Middle Name, Business Style, and other details there later if needed.</div>
    </EntryModalShell>
  );
}

function ConfirmModal({ title, message, confirmLabel, danger, onCancel, onConfirm }) {
  const overlay = useOverlayClose(onCancel);
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box confirm-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title || "Are you sure?"}</h2>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <div className="modal-body confirm-body"><p>{message}</p></div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onCancel}>Cancel</button>
          <button className={"primary-btn" + (danger ? " danger" : "")} onClick={onConfirm}>{confirmLabel || "Confirm"}</button>
        </div>
      </div>
    </div>
  );
}

// lockDates: the entry's dates (new and, when editing, original) — submit is disabled if any falls in the lock period.
export function EntryModalShell({ title, onCancel, onSubmit, submitLabel, children, lockDates }) {
  const overlay = useOverlayClose(onCancel);
  const lock = React.useContext(LockPeriodContext);
  const locked = (lockDates || []).some((d) => isDateLocked(d, lock));
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {locked && <LockedPeriodNotice dates={lockDates} />}
        <div className="modal-foot">
          <button className="btn-outline" onClick={onCancel}>Cancel</button>
          <button className="primary-btn" onClick={onSubmit} disabled={locked}>{submitLabel || "Add"}</button>
        </div>
      </div>
    </div>
  );
}

function ComputedPreview({ items }) {
  return (
    <div className="computed-preview">
      {items.map(([label, value]) => (
        <div key={label} className="computed-preview-item"><span>{label}</span><strong>{value}</strong></div>
      ))}
    </div>
  );
}

// Multi-line entries are stored as one journal row per line. Rows saved from an entry form share an
// entryId; older rows are recognised by the "(i/n)" suffix the form appends to their reference number,
// together with the same date and party. Editing an entry swaps the whole group for the re-saved rows.
const MULTI_LINE_REF_SUFFIX = /\s*\(\d+\/\d+\)$/;
const stripLineRefSuffix = (ref) => String(ref || "").replace(MULTI_LINE_REF_SUFFIX, "");
const lineRef = (ref, i, n) => n > 1 ? `${ref}${ref ? " " : ""}(${i + 1}/${n})` : ref;

function findEntryGroup(rows, row, refKey, partyKey) {
  if (row.entryId) return rows.filter((r) => r.entryId === row.entryId);
  if (!MULTI_LINE_REF_SUFFIX.test(row[refKey] || "")) return [row];
  const base = stripLineRefSuffix(row[refKey]);
  return rows.filter((r) => !r.entryId && r.date === row.date && r[partyKey] === row[partyKey]
    && MULTI_LINE_REF_SUFFIX.test(r[refKey] || "") && stripLineRefSuffix(r[refKey]) === base);
}

// Puts newRows where the first of the old rows sat, so an edited entry keeps its place in the journal.
function replaceEntryRows(rows, oldIds, newRows) {
  const ids = new Set(oldIds);
  const at = rows.findIndex((r) => ids.has(r.id));
  const kept = rows.filter((r) => !ids.has(r.id));
  if (at < 0) return [...kept, ...newRows];
  return [...kept.slice(0, at), ...newRows, ...kept.slice(at)];
}

// Line ids double as row ids, so rows that other books point at (e.g. Applied to Invoice) stay linked
// through an edit. Fields the form doesn't show are carried over from the original row.
function expandEntryLines(lines, initialRows, build) {
  const byId = Object.fromEntries((initialRows || []).map((r) => [r.id, r]));
  const entryId = (initialRows && initialRows[0] && initialRows[0].entryId) || uid();
  return lines.map((l, i) => ({ ...(byId[l.id] || {}), ...build(l, i, lines.length), id: l.id, entryId }));
}

function LinesCard({ index, count, onRemove, foot, children }) {
  return (
    <div className="ml-line-card">
      <div className="ml-line-head">
        <span>Line {index + 1}</span>
        {count > 1 && <button type="button" className="del-btn" onClick={onRemove}><X size={13} /></button>}
      </div>
      <div className="ml-line-grid">{children}</div>
      {foot && <div className="ml-line-foot">{foot}</div>}
    </div>
  );
}

const entrySubmitLabel = (editing, n, noun) => editing ? (n > 1 ? `Save ${n} lines` : "Save changes") : (n > 1 ? `Add ${n} lines` : `Add ${noun}`);

const mkSalesLine = () => ({ id: uid(), desc: "", vatable: 0, exempt: 0, zeroRated: 0, coaCode: "4000" });

function SalesEntryModal({ data, setData, initialRows, onCancel, onSubmit }) {
  const editing = !!(initialRows && initialRows.length);
  const first = editing ? initialRows[0] : null;
  const [h, setH] = useState(first
    ? { date: first.date, siNo: stripLineRefSuffix(first.siNo), customer: first.customer, tin: first.tin, address: first.address, terms: first.terms, bankAccount: first.bankAccount }
    : { date: todayMDY(), siNo: "", customer: "", tin: "", address: "", terms: "Cash", bankAccount: "Cash on Hand" });
  const [lines, setLines] = useState(editing
    ? initialRows.map((r) => ({ id: r.id, desc: r.desc, vatable: r.vatable, exempt: r.exempt, zeroRated: r.zeroRated, coaCode: r.coaCode }))
    : [mkSalesLine()]);
  const setHeader = (k, val) => setH((p) => ({ ...p, [k]: val }));
  const updateLine = (id, patch) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, ...patch } : l));
  const addLine = () => setLines((ls) => [...ls, mkSalesLine()]);
  const removeLine = (id) => setLines((ls) => ls.length > 1 ? ls.filter((l) => l.id !== id) : ls);
  const acctOptions = data.coa.filter((a) => a.type === "Revenue").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const custOptions = data.customers.map((c) => c.name).filter(Boolean);
  const [quickAdd, setQuickAdd] = useState(null); // typed name string, or null
  const onCustomer = (name) => {
    const c = data.customers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    setH((p) => ({ ...p, customer: name, ...(c ? { tin: c.tin, address: c.address } : {}) }));
  };
  const onQuickAddSubmit = (customer) => {
    setData((d) => ({ ...d, customers: [...d.customers, customer].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    setH((p) => ({ ...p, customer: customer.name, tin: customer.tin, address: customer.address }));
    setQuickAdd(null);
  };
  const computedLines = lines.map((l) => computeSalesRow(l, isVatCompany(data)));
  const totals = computedLines.reduce((a, c) => ({ outputVat: a.outputVat + num(c.outputVat), total: a.total + num(c.total) }), { outputVat: 0, total: 0 });
  const handleSubmit = () => onSubmit(expandEntryLines(lines, initialRows, (l, i, n) => computeSalesRow({
    date: h.date, siNo: lineRef(h.siNo, i, n), customer: h.customer, tin: h.tin, address: h.address, terms: h.terms, bankAccount: h.bankAccount,
    desc: l.desc, vatable: num(l.vatable), exempt: num(l.exempt), zeroRated: num(l.zeroRated), coaCode: l.coaCode,
  }, isVatCompany(data))));
  return (
    <EntryModalShell title={editing ? "Edit Sale" : "Add Sale"} lockDates={[h.date, first && first.date]} submitLabel={entrySubmitLabel(editing, lines.length, "sale")} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label="Date"><Field type="date" value={h.date} onChange={(x) => setHeader("date", x)} /></LabeledField>
      <LabeledField label="SI/OR No."><Field value={h.siNo} onChange={(x) => setHeader("siNo", x)} placeholder="SI-0001" /></LabeledField>
      <LabeledField label="Customer Name"><Field type="combo" options={custOptions} value={h.customer} onChange={onCustomer}
        onAddNew={(typed) => setQuickAdd(typed)} addNewLabel="customer" /></LabeledField>
      <LabeledField label="TIN"><Field value={h.tin} onChange={(x) => setHeader("tin", x)} /></LabeledField>
      <LabeledField label="Address" wide><Field value={h.address} onChange={(x) => setHeader("address", x)} /></LabeledField>
      <LabeledField label="Terms"><Field type="select" options={TERMS} value={h.terms} onChange={(x) => setHeader("terms", x)} /></LabeledField>
      <LabeledField label="Bank Account"><Field type="select" options={BANK_ACCOUNTS} value={h.bankAccount} onChange={(x) => setHeader("bankAccount", x)} disabled={h.terms === "Credit"} /></LabeledField>
      <div className="modal-lines">
        <div className="ml-lines-label">Line items</div>
        {lines.map((l, i) => (
          <LinesCard key={l.id} index={i} count={lines.length} onRemove={() => removeLine(l.id)}
            foot={`Output VAT ${fmt(computedLines[i].outputVat)} · Line total ${fmt(computedLines[i].total)}`}>
            <LabeledField label="Description" wide><Field value={l.desc} onChange={(x) => updateLine(l.id, { desc: x })} /></LabeledField>
            <LabeledField label="Account" wide><Field type="combo" options={acctOptions} value={l.coaCode} onChange={(x) => updateLine(l.id, { coaCode: x })} /></LabeledField>
            <LabeledField label="VATable Sales"><Field type="number" align="right" value={l.vatable} onChange={(x) => updateLine(l.id, { vatable: x })} /></LabeledField>
            <LabeledField label="VAT-Exempt"><Field type="number" align="right" value={l.exempt} onChange={(x) => updateLine(l.id, { exempt: x })} /></LabeledField>
            <LabeledField label="Zero-Rated"><Field type="number" align="right" value={l.zeroRated} onChange={(x) => updateLine(l.id, { zeroRated: x })} /></LabeledField>
          </LinesCard>
        ))}
        <AddRowBtn onClick={addLine}>Add another line</AddRowBtn>
      </div>
      <ComputedPreview items={[["Lines", String(lines.length)], ["Output VAT", fmt(totals.outputVat)], ["Total", fmt(totals.total)]]} />
      {quickAdd !== null && (
        <QuickAddPartyModal kind="customer" initialName={quickAdd} onCancel={() => setQuickAdd(null)} onSubmit={onQuickAddSubmit} />
      )}
    </EntryModalShell>
  );
}

// One transaction, one or more account lines. Shared header fields are entered once; on save the
// entry is expanded into one stored Purchase Journal row per line (the same one-account-per-row
// shape as a single manual entry), so every downstream computation, export and report is unchanged.
const mkPurchaseLine = () => ({ id: uid(), itemCode: "", desc: "", vatType: "", atc: "", atcRate: 0, vatable: 0, nonvat: 0, coaCode: "5001" });

function PurchaseEntryModal({ data, setData, initialRows, onCancel, onSubmit }) {
  const editing = !!(initialRows && initialRows.length);
  const first = editing ? initialRows[0] : null;
  const [h, setH] = useState(first
    ? { date: first.date, invNo: stripLineRefSuffix(first.invNo), supplier: first.supplier, tin: first.tin, address: first.address, terms: first.terms, bankAccount: first.bankAccount }
    : { date: todayMDY(), invNo: "", supplier: "", tin: "", address: "", terms: "Cash", bankAccount: "Cash on Hand" });
  const [lines, setLines] = useState(editing
    ? initialRows.map((r) => ({ id: r.id, itemCode: r.itemCode, desc: r.desc, vatType: r.vatType, atc: r.atc, atcRate: r.atcRate, vatable: r.vatable, nonvat: r.nonvat, coaCode: r.coaCode, importEntryNo: r.importEntryNo || "" }))
    : [mkPurchaseLine()]);
  const setHeader = (k, val) => setH((p) => ({ ...p, [k]: val }));
  const updateLine = (id, patch) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, ...patch } : l));
  const addLine = () => setLines((ls) => [...ls, mkPurchaseLine()]);
  const removeLine = (id) => setLines((ls) => ls.length > 1 ? ls.filter((l) => l.id !== id) : ls);

  const acctOptions = data.coa.filter((a) => ["Cost of Sales","Expense","Asset"].includes(a.type)).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const itemOptions = data.items.map((i) => ({ value: i.item, label: i.item }));
  const suppOptions = data.suppliers.map((s) => s.name).filter(Boolean);
  const vatTypeOptions = data.vatTypes.filter((vt) => vt.books === "Purchase journal").map((vt) => ({ value: vt.vatType, label: vt.vatType }));
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const [quickAdd, setQuickAdd] = useState(null);

  const applySupplier = (name) => {
    const s = data.suppliers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    if (!s) { setHeader("supplier", name); return; }
    const item = data.items.find((i) => i.item === s.itemCode);
    setH((p) => ({ ...p, supplier: name, tin: s.tin, address: s.address }));
    // Seed a still-blank first line from the supplier's default item/account.
    setLines((ls) => ls.map((l, i) => (i === 0 && !l.itemCode && !l.desc && !num(l.vatable) && !num(l.nonvat))
      ? { ...l, itemCode: s.itemCode || l.itemCode, desc: item ? item.item : l.desc, coaCode: item ? item.account : l.coaCode }
      : l));
  };
  const onQuickAddSubmit = (supplier) => {
    setData((d) => ({ ...d, suppliers: [...d.suppliers, supplier].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    setH((p) => ({ ...p, supplier: supplier.name, tin: supplier.tin, address: supplier.address }));
    setQuickAdd(null);
  };
  const onLineItemCode = (id, code) => {
    const item = data.items.find((i) => i.item === code);
    updateLine(id, item ? { itemCode: code, desc: item.item, coaCode: item.account } : { itemCode: code });
  };
  const onLineAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    updateLine(id, { atc: code, atcRate: atc ? num(atc.rate) : 0 });
  };

  const computedLines = lines.map((l) => computePurchaseRow(l));
  const totals = computedLines.reduce((a, c) => ({
    vatable: a.vatable + num(c.vatable), nonvat: a.nonvat + num(c.nonvat), inputVat: a.inputVat + num(c.inputVat),
    total: a.total + num(c.total), ewt: a.ewt + num(c.ewt), net: a.net + num(c.net),
  }), { vatable: 0, nonvat: 0, inputVat: 0, total: 0, ewt: 0, net: 0 });

  const handleSubmit = () => onSubmit(expandEntryLines(lines, initialRows, (l, i, n) => computePurchaseRow({
    date: h.date, invNo: lineRef(h.invNo, i, n),
    supplier: h.supplier, tin: h.tin, address: h.address, terms: h.terms, bankAccount: h.bankAccount,
    itemCode: l.itemCode, desc: l.desc, vatType: l.vatType, atc: l.atc, atcRate: num(l.atcRate),
    vatable: num(l.vatable), nonvat: num(l.nonvat), coaCode: l.coaCode, importEntryNo: l.importEntryNo || "",
  })));

  return (
    <EntryModalShell title={editing ? "Edit Purchase" : "Add Purchase"} lockDates={[h.date, first && first.date]} submitLabel={entrySubmitLabel(editing, lines.length, "purchase")} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label="Date"><Field type="date" value={h.date} onChange={(x) => setHeader("date", x)} /></LabeledField>
      <LabeledField label="Supplier Inv./OR"><Field value={h.invNo} onChange={(x) => setHeader("invNo", x)} /></LabeledField>
      <LabeledField label="Supplier Name"><Field type="combo" options={suppOptions} value={h.supplier} onChange={applySupplier}
        onAddNew={(typed) => setQuickAdd(typed)} addNewLabel="supplier" /></LabeledField>
      <LabeledField label="TIN"><Field value={h.tin} onChange={(x) => setHeader("tin", x)} /></LabeledField>
      <LabeledField label="Address" wide><Field value={h.address} onChange={(x) => setHeader("address", x)} /></LabeledField>
      <LabeledField label="Terms"><Field type="select" options={TERMS} value={h.terms} onChange={(x) => setHeader("terms", x)} /></LabeledField>
      <LabeledField label="Bank Account"><Field type="select" options={BANK_ACCOUNTS} value={h.bankAccount} onChange={(x) => setHeader("bankAccount", x)} disabled={h.terms === "Credit"} /></LabeledField>

      <div className="modal-lines">
        <div className="ml-lines-label">Line items</div>
        {lines.map((l, i) => {
          const c = computedLines[i];
          return (
            <div key={l.id} className="ml-line-card">
              <div className="ml-line-head">
                <span>Line {i + 1}</span>
                {lines.length > 1 && <button type="button" className="del-btn" onClick={() => removeLine(l.id)}><X size={13} /></button>}
              </div>
              <div className="ml-line-grid">
                <LabeledField label="Item Code"><Field type="combo" options={itemOptions} value={l.itemCode} onChange={(x) => onLineItemCode(l.id, x)} /></LabeledField>
                <LabeledField label="Description"><Field value={l.desc} onChange={(x) => updateLine(l.id, { desc: x })} /></LabeledField>
                <LabeledField label="VAT Type" wide><Field type="combo" options={vatTypeOptions} value={l.vatType} onChange={(x) => updateLine(l.id, { vatType: x })} /></LabeledField>
                <LabeledField label="Account" wide><Field type="combo" options={acctOptions} value={l.coaCode} onChange={(x) => updateLine(l.id, { coaCode: x })} /></LabeledField>
                <LabeledField label="ATC"><Field type="combo" options={atcOptions} value={l.atc} onChange={(x) => onLineAtc(l.id, x)} /></LabeledField>
                <LabeledField label="Rate"><ReadCell align="center">{l.atc ? `${round2(num(l.atcRate) * 100)}%` : "—"}</ReadCell></LabeledField>
                <LabeledField label="VATable"><Field type="number" align="right" value={l.vatable} onChange={(x) => updateLine(l.id, { vatable: x })} /></LabeledField>
                <LabeledField label="Non-VAT"><Field type="number" align="right" value={l.nonvat} onChange={(x) => updateLine(l.id, { nonvat: x })} /></LabeledField>
                <LabeledField label="Import Entry No. (optional)" wide><Field value={l.importEntryNo} onChange={(x) => updateLine(l.id, { importEntryNo: x })} placeholder="Links this cost to a shipment" /></LabeledField>
              </div>
              <div className="ml-line-foot">Input VAT {fmt(c.inputVat)} · Line total {fmt(c.total)} · EWT {fmt(c.ewt)} · Net {fmt(c.net)}</div>
            </div>
          );
        })}
        <AddRowBtn onClick={addLine}>Add another line</AddRowBtn>
      </div>

      <ComputedPreview items={[
        ["Lines", String(lines.length)],
        ["VATable", fmt(totals.vatable)], ["Non-VAT", fmt(totals.nonvat)], ["Input VAT", fmt(totals.inputVat)],
        ["Total", fmt(totals.total)], ["EWT", fmt(totals.ewt)], ["Net Amount", fmt(totals.net)],
      ]} />
      {quickAdd !== null && (
        <QuickAddPartyModal kind="supplier" initialName={quickAdd} onCancel={() => setQuickAdd(null)} onSubmit={onQuickAddSubmit} />
      )}
    </EntryModalShell>
  );
}

const mkDisbLine = () => ({ id: uid(), desc: "", atc: "", atcRate: 0, amount: 0, coaCode: "6170", appliedToPurchaseId: "" });

function DisbEntryModal({ data, setData, initialRows, onCancel, onSubmit }) {
  const editing = !!(initialRows && initialRows.length);
  const first = editing ? initialRows[0] : null;
  const [h, setH] = useState(first
    ? { date: first.date, tin: first.tin, vendor: first.vendor, cvNo: stripLineRefSuffix(first.cvNo), bankAccount: first.bankAccount, birRemittance: first.birRemittance || "" }
    : { date: todayMDY(), tin: "", vendor: "", cvNo: "", bankAccount: "Cash on Hand", birRemittance: "" });
  const [lines, setLines] = useState(editing
    ? initialRows.map((r) => ({ id: r.id, desc: r.desc, atc: r.atc, atcRate: r.atcRate, amount: r.amount, coaCode: r.coaCode, appliedToPurchaseId: r.appliedToPurchaseId || "", importEntryNo: r.importEntryNo || "" }))
    : [mkDisbLine()]);
  const setHeader = (k, val) => setH((p) => ({ ...p, [k]: val }));
  const updateLine = (id, patch) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, ...patch } : l));
  const addLine = () => setLines((ls) => [...ls, mkDisbLine()]);
  const removeLine = (id) => setLines((ls) => ls.length > 1 ? ls.filter((l) => l.id !== id) : ls);

  const acctOptions = data.coa.filter((a) => a.type === "Expense" || a.type === "Asset" || a.type === "Liability").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const suppOptions = data.suppliers.map((s) => s.name).filter(Boolean);
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const invoiceOptions = useMemo(() => openInvoiceOptions(AGING_SIDES.AP, data, h.vendor), [data, h.vendor]);
  const [quickAdd, setQuickAdd] = useState(null);

  const applySupplier = (name) => {
    const s = data.suppliers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    setH((p) => ({ ...p, vendor: name, ...(s ? { tin: s.tin } : {}) }));
    setLines((ls) => ls.map((l) => ({ ...l, appliedToPurchaseId: "" })));
  };
  const onQuickAddSubmit = (supplier) => {
    setData((d) => ({ ...d, suppliers: [...d.suppliers, supplier].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    setH((p) => ({ ...p, vendor: supplier.name, tin: supplier.tin }));
    setQuickAdd(null);
  };
  const onLineAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    updateLine(id, { atc: code, atcRate: atc ? num(atc.rate) : 0 });
  };

  const computedLines = lines.map((l) => computeDisbRow(l));
  const totals = computedLines.reduce((a, c) => ({ amount: a.amount + num(c.amount), ewt: a.ewt + num(c.ewt), net: a.net + num(c.net) }), { amount: 0, ewt: 0, net: 0 });

  const handleSubmit = () => onSubmit(expandEntryLines(lines, initialRows, (l, i, n) => computeDisbRow({
    date: h.date, tin: h.tin, vendor: h.vendor, bankAccount: h.bankAccount, cvNo: lineRef(h.cvNo, i, n), birRemittance: h.birRemittance || "",
    desc: l.desc, atc: l.atc, atcRate: num(l.atcRate), amount: num(l.amount), coaCode: l.coaCode,
    appliedToPurchaseId: l.appliedToPurchaseId || "", importEntryNo: l.importEntryNo || "",
  })));

  return (
    <EntryModalShell title={editing ? "Edit Disbursement" : "Add Disbursement"} lockDates={[h.date, first && first.date]} submitLabel={entrySubmitLabel(editing, lines.length, "disbursement")} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label="Date"><Field type="date" value={h.date} onChange={(x) => setHeader("date", x)} /></LabeledField>
      <LabeledField label="TIN"><Field value={h.tin} onChange={(x) => setHeader("tin", x)} /></LabeledField>
      <LabeledField label="Suppliers Name"><Field type="combo" options={suppOptions} value={h.vendor} onChange={applySupplier}
        onAddNew={(typed) => setQuickAdd(typed)} addNewLabel="supplier" /></LabeledField>
      <LabeledField label="Payment Ref."><Field value={h.cvNo} onChange={(x) => setHeader("cvNo", x)} placeholder="CV-001" /></LabeledField>
      <LabeledField label="Bank Account"><Field type="select" options={BANK_ACCOUNTS} value={h.bankAccount} onChange={(x) => setHeader("bankAccount", x)} /></LabeledField>
      <LabeledField label="Tax payment"><Field type="select" options={[{ value: "EWT", label: "BIR remittance – EWT (0619-E / 1601-EQ)" }]} value={h.birRemittance} onChange={(x) => setHeader("birRemittance", x)} /></LabeledField>

      <div className="modal-lines">
        <div className="ml-lines-label">Line items</div>
        {lines.map((l, i) => {
          const c = computedLines[i];
          return (
            <div key={l.id} className="ml-line-card">
              <div className="ml-line-head">
                <span>Line {i + 1}</span>
                {lines.length > 1 && <button type="button" className="del-btn" onClick={() => removeLine(l.id)}><X size={13} /></button>}
              </div>
              <div className="ml-line-grid">
                <LabeledField label="Description" wide><Field value={l.desc} onChange={(x) => updateLine(l.id, { desc: x })} /></LabeledField>
                <LabeledField label="Account" wide><Field type="combo" options={acctOptions} value={l.coaCode} onChange={(x) => updateLine(l.id, { coaCode: x })} /></LabeledField>
                <LabeledField label="ATC"><Field type="combo" options={atcOptions} value={l.atc} onChange={(x) => onLineAtc(l.id, x)} /></LabeledField>
                <LabeledField label="Rate"><ReadCell align="center">{l.atc ? `${round2(num(l.atcRate) * 100)}%` : "—"}</ReadCell></LabeledField>
                <LabeledField label="Amount"><Field type="number" align="right" value={l.amount} onChange={(x) => updateLine(l.id, { amount: x })} /></LabeledField>
                <LabeledField label="Import Entry No. (optional)" wide><Field value={l.importEntryNo} onChange={(x) => updateLine(l.id, { importEntryNo: x })} placeholder="Links this cost to a shipment" /></LabeledField>
                {(invoiceOptions.length > 1 || l.appliedToPurchaseId) && (
                  <LabeledField label="Applied to Invoice" wide><Field type="combo" options={openInvoiceOptions(AGING_SIDES.AP, data, h.vendor, l.appliedToPurchaseId)} value={l.appliedToPurchaseId} onChange={(x) => updateLine(l.id, { appliedToPurchaseId: x })} /></LabeledField>
                )}
              </div>
              <div className="ml-line-foot">EWT {fmt(c.ewt)} · Net {fmt(c.net)}</div>
            </div>
          );
        })}
        <AddRowBtn onClick={addLine}>Add another line</AddRowBtn>
      </div>

      <ComputedPreview items={[["Lines", String(lines.length)], ["Amount", fmt(totals.amount)], ["EWT", fmt(totals.ewt)], ["Net Amount", fmt(totals.net)]]} />
      {quickAdd !== null && (
        <QuickAddPartyModal kind="supplier" initialName={quickAdd} onCancel={() => setQuickAdd(null)} onSubmit={onQuickAddSubmit} />
      )}
    </EntryModalShell>
  );
}

const mkReceiptLine = () => ({ id: uid(), desc: "", atc: "", atcRate: 0, amount: 0, cwt: 0, coaCode: "1200", appliedToSalesId: "" });

function ReceiptEntryModal({ data, setData, initialRows, onCancel, onSubmit }) {
  const editing = !!(initialRows && initialRows.length);
  const first = editing ? initialRows[0] : null;
  const [h, setH] = useState(first
    ? { date: first.date, from: first.from, orNo: stripLineRefSuffix(first.orNo), bankAccount: first.bankAccount }
    : { date: todayMDY(), from: "", orNo: "", bankAccount: "Cash on Hand" });
  const [lines, setLines] = useState(editing
    ? initialRows.map((r) => ({ id: r.id, desc: r.desc, atc: r.atc, atcRate: r.atcRate, amount: r.amount, cwt: r.cwt, coaCode: r.coaCode, appliedToSalesId: r.appliedToSalesId || "" }))
    : [mkReceiptLine()]);
  const setHeader = (k, val) => setH((p) => ({ ...p, [k]: val }));
  const updateLine = (id, patch) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, ...patch } : l));
  const addLine = () => setLines((ls) => [...ls, mkReceiptLine()]);
  const removeLine = (id) => setLines((ls) => ls.length > 1 ? ls.filter((l) => l.id !== id) : ls);
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const custOptions = data.customers.map((c) => c.name).filter(Boolean);
  const invoiceOptions = useMemo(() => openInvoiceOptions(AGING_SIDES.AR, data, h.from), [data, h.from]);
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const [quickAdd, setQuickAdd] = useState(null);
  const onFrom = (name) => {
    setH((p) => ({ ...p, from: name }));
    setLines((ls) => ls.map((l) => ({ ...l, appliedToSalesId: "" })));
  };
  const onQuickAddSubmit = (customer) => {
    setData((d) => ({ ...d, customers: [...d.customers, customer].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    onFrom(customer.name);
    setQuickAdd(null);
  };
  const onLineAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    const rate = atc ? num(atc.rate) : 0;
    setLines((ls) => ls.map((l) => l.id === id ? { ...l, atc: code, atcRate: rate, cwt: round2(cwtTaxBase(data, l.amount) * rate) } : l));
  };
  const onLineAmount = (id, val) => {
    setLines((ls) => ls.map((l) => l.id === id ? { ...l, amount: val, cwt: l.atc ? round2(cwtTaxBase(data, val) * num(l.atcRate)) : l.cwt } : l));
  };
  const computedLines = lines.map((l) => computeReceiptRow(l));
  const totals = computedLines.reduce((a, c) => ({ amount: a.amount + num(c.amount), cwt: a.cwt + num(c.cwt), net: a.net + num(c.net) }), { amount: 0, cwt: 0, net: 0 });
  const handleSubmit = () => onSubmit(expandEntryLines(lines, initialRows, (l, i, n) => computeReceiptRow({
    date: h.date, from: h.from, orNo: lineRef(h.orNo, i, n), bankAccount: h.bankAccount,
    desc: l.desc, atc: l.atc, atcRate: num(l.atcRate), amount: num(l.amount), cwt: num(l.cwt), coaCode: l.coaCode,
    appliedToSalesId: l.appliedToSalesId || "",
  })));
  return (
    <EntryModalShell title={editing ? "Edit Receipt" : "Add Receipt"} lockDates={[h.date, first && first.date]} submitLabel={entrySubmitLabel(editing, lines.length, "receipt")} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label="Date"><Field type="date" value={h.date} onChange={(x) => setHeader("date", x)} /></LabeledField>
      <LabeledField label="Received From"><Field type="combo" options={custOptions} value={h.from} onChange={onFrom}
        onAddNew={(typed) => setQuickAdd(typed)} addNewLabel="customer" /></LabeledField>
      <LabeledField label="OR/Ref No."><Field value={h.orNo} onChange={(x) => setHeader("orNo", x)} placeholder="OR-001" /></LabeledField>
      <LabeledField label="Bank Account"><Field type="select" options={BANK_ACCOUNTS} value={h.bankAccount} onChange={(x) => setHeader("bankAccount", x)} /></LabeledField>
      <div className="modal-lines">
        <div className="ml-lines-label">Line items</div>
        {lines.map((l, i) => (
          <LinesCard key={l.id} index={i} count={lines.length} onRemove={() => removeLine(l.id)} foot={`Net ${fmt(computedLines[i].net)}`}>
            <LabeledField label="Description" wide><Field value={l.desc} onChange={(x) => updateLine(l.id, { desc: x })} /></LabeledField>
            <LabeledField label="Account" wide><Field type="combo" options={acctOptions} value={l.coaCode} onChange={(x) => updateLine(l.id, { coaCode: x })} /></LabeledField>
            <LabeledField label="ATC"><Field type="combo" options={atcOptions} value={l.atc} onChange={(x) => onLineAtc(l.id, x)} /></LabeledField>
            <LabeledField label="Rate"><ReadCell align="center">{l.atc ? `${round2(num(l.atcRate) * 100)}%` : "—"}</ReadCell></LabeledField>
            <LabeledField label="Amount"><Field type="number" align="right" value={l.amount} onChange={(x) => onLineAmount(l.id, x)} /></LabeledField>
            <LabeledField label="CWT"><Field type="number" align="right" value={l.cwt} onChange={(x) => updateLine(l.id, { cwt: x })} /></LabeledField>
            {(invoiceOptions.length > 1 || l.appliedToSalesId) && (
              <LabeledField label="Applied to Invoice" wide><Field type="combo" options={openInvoiceOptions(AGING_SIDES.AR, data, h.from, l.appliedToSalesId)} value={l.appliedToSalesId} onChange={(x) => updateLine(l.id, { appliedToSalesId: x })} /></LabeledField>
            )}
          </LinesCard>
        ))}
        <AddRowBtn onClick={addLine}>Add another line</AddRowBtn>
      </div>
      <ComputedPreview items={[["Lines", String(lines.length)], ["Amount", fmt(totals.amount)], ["CWT", fmt(totals.cwt)], ["Net Amount", fmt(totals.net)]]} />
      <div className="qf-hint">CWT auto-fills from ATC × Amount, but stays fully editable — type over it (formulas work too) for non-VAT books or special cases.</div>
      {quickAdd !== null && (
        <QuickAddPartyModal kind="customer" initialName={quickAdd} onCancel={() => setQuickAdd(null)} onSubmit={onQuickAddSubmit} />
      )}
    </EntryModalShell>
  );
}

// Default JV No. format: JV-YYYY-001, where YYYY is the year of the entry's own Date and the
// trailing number is a chronological sequence within that year (one past the highest already used).
// This is a suggestion only — the field stays editable.
function suggestNextJvNo(generalJournal, dateStr) {
  const d = parseAppDate(dateStr);
  const year = d ? d.getFullYear() : new Date().getFullYear();
  const prefix = `JV-${year}-`;
  const existingSeqs = (generalJournal || [])
    .filter((jv) => (jv.jvNo || "").startsWith(prefix))
    .map((jv) => parseInt(jv.jvNo.slice(prefix.length), 10))
    .filter((n) => !isNaN(n));
  const next = existingSeqs.length ? Math.max(...existingSeqs) + 1 : 1;
  return `${prefix}${String(next).padStart(3, "0")}`;
}

function JournalVoucherModal({ data, onCancel, onSubmit, nextJvNo, initial, title, submitLabel }) {
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const [date, setDate] = useState(initial?.date || todayMDY());
  const [jvNo, setJvNo] = useState(initial?.jvNo || nextJvNo || suggestNextJvNo(data.generalJournal, initial?.date || todayMDY()));
  // Auto-fill the JV No. from the entry's date until the user types over it directly. Once they've
  // edited the field, stop re-suggesting so an externally-assigned number isn't clobbered.
  const [jvNoTouched, setJvNoTouched] = useState(false);
  useEffect(() => {
    if (jvNoTouched || initial?.jvNo) return;
    setJvNo(suggestNextJvNo(data.generalJournal, date));
  }, [date, jvNoTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  const [particulars, setParticulars] = useState(initial?.particulars || "");
  const [lines, setLines] = useState(
    initial?.lines && initial.lines.length
      ? initial.lines.map((l) => ({ id: uid(), account: l.account, debit: l.debit, credit: l.credit }))
      : [{ id: uid(), account: "", debit: 0, credit: 0 }, { id: uid(), account: "", debit: 0, credit: 0 }]
  );
  const updateLine = (id, patch) => setLines((ls) => ls.map((l) => l.id === id ? { ...l, ...patch } : l));
  const addLine = () => setLines((ls) => [...ls, { id: uid(), account: "", debit: 0, credit: 0 }]);
  const deleteLine = (id) => setLines((ls) => ls.filter((l) => l.id !== id));
  const debitSum = round2(lines.reduce((a, l) => a + num(l.debit), 0));
  const creditSum = round2(lines.reduce((a, l) => a + num(l.credit), 0));
  const balanced = debitSum === creditSum && debitSum > 0;
  return (
    <EntryModalShell title={title || "Add Journal Voucher"} submitLabel={submitLabel || "Add voucher"} onCancel={onCancel} lockDates={[date, initial && initial.id && initial.date]}
      onSubmit={() => onSubmit({ id: uid(), jvNo, date, particulars, lines: lines.map((l) => ({ id: uid(), account: l.account, debit: num(l.debit), credit: num(l.credit) })) })}>
      <LabeledField label="JV No."><Field value={jvNo} onChange={(v) => { setJvNo(v); setJvNoTouched(true); }} placeholder="JV-2026-001" /></LabeledField>
      <LabeledField label="Date"><Field type="date" value={date} onChange={setDate} /></LabeledField>
      <LabeledField label="Particulars" wide><Field value={particulars} onChange={setParticulars} placeholder="Particulars / description of entry" /></LabeledField>
      <div className="modal-lines">
        <table className="ledger-table">
          <thead><tr><th style={{minWidth:200}}>Account</th><th className="num-head" style={{minWidth:110}}>Debit</th><th className="num-head" style={{minWidth:110}}>Credit</th><th style={{width:32}}></th></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td><Field type="combo" options={acctOptions} value={l.account} onChange={(v) => updateLine(l.id, { account: v })} /></td>
                <td><Field type="number" align="right" value={l.debit} onChange={(v) => updateLine(l.id, { debit: v, credit: v ? 0 : l.credit })} /></td>
                <td><Field type="number" align="right" value={l.credit} onChange={(v) => updateLine(l.id, { credit: v, debit: v ? 0 : l.debit })} /></td>
                <td className="text-center"><DelBtn onClick={() => deleteLine(l.id)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <AddRowBtn onClick={addLine}>Add line</AddRowBtn>
      </div>
      <ComputedPreview items={[["Debit total", fmt(debitSum)], ["Credit total", fmt(creditSum)], ["Status", debitSum === 0 && creditSum === 0 ? "Empty" : balanced ? "Balanced ✓" : "Out of balance ⚠"]]} />
    </EntryModalShell>
  );
}

function JournalPreviewModal({ voucher, coaByCode, onClose, onCopy }) {
  const debitSum = round2(voucher.lines.reduce((a, l) => a + num(l.debit), 0));
  const creditSum = round2(voucher.lines.reduce((a, l) => a + num(l.credit), 0));
  const overlay = useOverlayClose(onClose);
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{voucher.jvNo || "Journal Entry"}</h2>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <LabeledField label="Date"><ReadCell>{voucher.date || "—"}</ReadCell></LabeledField>
          <LabeledField label="JV No."><ReadCell>{voucher.jvNo || "—"}</ReadCell></LabeledField>
          <LabeledField label="Particulars" wide><ReadCell>{voucher.particulars || "—"}</ReadCell></LabeledField>
          <div className="modal-lines">
            <table className="ledger-table">
              <thead><tr><th style={{minWidth:220}}>Account</th><th className="num-head" style={{minWidth:110}}>Debit</th><th className="num-head" style={{minWidth:110}}>Credit</th></tr></thead>
              <tbody>
                {voucher.lines.map((l) => {
                  const acct = coaByCode[l.account];
                  return (
                    <tr key={l.id}>
                      <td>{l.account}{acct ? ` · ${acct.name}` : ""}</td>
                      <td className="num">{l.debit ? fmt(l.debit) : "—"}</td>
                      <td className="num">{l.credit ? fmt(l.credit) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td className="totals-label">Total</td><td className="num">{fmt(debitSum)}</td><td className="num">{fmt(creditSum)}</td></tr></tfoot>
            </table>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onClose}>Close</button>
          <button className="primary-btn" onClick={onCopy}>Make a copy</button>
        </div>
      </div>
    </div>
  );
}

/* ============================== PERIOD FILTER + ROW SELECTION ============================== */

function matchesPeriod(dateStr, filter) {
  if (filter.mode === "All") return true;
  const d = parseAppDate(dateStr);
  if (!d) return false;
  if (filter.mode === "Year") return d.getFullYear() === filter.year;
  if (filter.mode === "Month") return d.getFullYear() === filter.year && d.getMonth() === filter.monthIdx;
  if (filter.mode === "Quarter") {
    const q = QUARTERS[filter.quarterIdx];
    return d.getFullYear() === filter.year && q.months.includes(d.getMonth());
  }
  return true;
}

function usePeriodFilter() {
  const [filter, setFilter] = useState({ mode: "All", year: 2026, monthIdx: 0, quarterIdx: 0 });
  return [filter, setFilter];
}

function PeriodFilterBar({ filter, setFilter, years }) {
  return (
    <div className="period-filter-bar">
      <select className="io-select" value={filter.mode} onChange={(e) => setFilter((f) => ({ ...f, mode: e.target.value }))}>
        <option value="All">All dates</option>
        <option value="Month">Monthly</option>
        <option value="Quarter">Quarterly</option>
        <option value="Year">Yearly</option>
      </select>
      {filter.mode !== "All" && (
        <select className="io-select" value={filter.year} onChange={(e) => setFilter((f) => ({ ...f, year: Number(e.target.value) }))}>
          {(years || getAvailableYears(null)).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      )}
      {filter.mode === "Month" && (
        <select className="io-select" value={filter.monthIdx} onChange={(e) => setFilter((f) => ({ ...f, monthIdx: Number(e.target.value) }))}>
          {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
        </select>
      )}
      {filter.mode === "Quarter" && (
        <select className="io-select" value={filter.quarterIdx} onChange={(e) => setFilter((f) => ({ ...f, quarterIdx: Number(e.target.value) }))}>
          {QUARTERS.map((q, i) => <option key={q.label} value={i}>{q.label}</option>)}
        </select>
      )}
    </div>
  );
}

function matchesSearch(row, fields, query) {
  if (!query || !query.trim()) return true;
  const q = query.trim().toLowerCase();
  return fields.some((f) => String(row[f] ?? "").toLowerCase().includes(q));
}

function SearchBar({ value, onChange, placeholder }) {
  return (
    <div className="search-bar">
      <Search size={14} />
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || "Search…"} />
      {value && <button className="search-clear" onClick={() => onChange("")}><X size={13} /></button>}
    </div>
  );
}

function useRowSelection() {
  const [selected, setSelected] = useState(() => new Set());
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = (ids) => setSelected((s) => {
    const allSelected = ids.length > 0 && ids.every((id) => s.has(id));
    return allSelected ? new Set() : new Set(ids);
  });
  const clear = () => setSelected(new Set());
  return { selected, toggle, toggleAll, clear };
}

function SelectAllCheckbox({ ids, selected, toggleAll }) {
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  return <input type="checkbox" className="row-check" checked={allSelected} onChange={() => toggleAll(ids)} disabled={ids.length === 0} title="Select all" />;
}

function RowCheckbox({ id, selected, toggle }) {
  return <input type="checkbox" className="row-check" checked={selected.has(id)} onChange={() => toggle(id)} />;
}

function SelectionBar({ count, onClear, children }) {
  return (
    <div className="selection-bar">
      <span>{count} selected</span>
      <div className="selection-actions">{children}</div>
      <button className="io-btn" onClick={onClear}>Clear</button>
    </div>
  );
}

/* ============================== PAGINATION ============================== */

// Slices an already-filtered/searched array down to one page for rendering. Totals, exports and
// selection all keep operating on the full filtered array — only the rendered rows are sliced.
function usePagination(filteredRows, defaultPageSize = 100) {
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [page, setPage] = useState(1);
  const total = filteredRows.length;
  // Back to page 1 whenever the filtered set size or the page size changes (filter / search / page-size edits).
  useEffect(() => { setPage(1); }, [total, pageSize]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages); // guard a stale page landing past the end
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = filteredRows.slice(startIdx, startIdx + pageSize);
  return {
    pageRows, page: safePage, setPage, totalPages, pageSize, setPageSize, total,
    rangeStart: total === 0 ? 0 : startIdx + 1,
    rangeEnd: startIdx + pageRows.length,
  };
}

function PageSizeSelect({ pg }) {
  return (
    <select className="io-select" value={pg.pageSize} onChange={(e) => pg.setPageSize(Number(e.target.value))} title="Rows per page">
      <option value={25}>25 / page</option>
      <option value={50}>50 / page</option>
      <option value={100}>100 / page</option>
    </select>
  );
}

function PaginationBar({ pg, className }) {
  if (pg.totalPages <= 1) return null;
  return (
    <div className={"pagination-bar" + (className ? " " + className : "")}>
      <span className="pagination-range">Showing {pg.rangeStart.toLocaleString()}–{pg.rangeEnd.toLocaleString()} of {pg.total.toLocaleString()}</span>
      <div className="pagination-nav">
        <button className="io-btn" disabled={pg.page === 1} onClick={() => pg.setPage(pg.page - 1)}>Previous</button>
        <span className="pagination-page">Page {pg.page} of {pg.totalPages}</span>
        <button className="io-btn" disabled={pg.page === pg.totalPages} onClick={() => pg.setPage(pg.page + 1)}>Next</button>
      </div>
    </div>
  );
}

// Optional second action: shown only once every row on the current page is selected, so bulk
// actions on rows the user can't see are always a deliberate extra click, never the default.
function SelectAllMatching({ sel, filteredRows, pageRows }) {
  const pageFull = pageRows.length > 0 && pageRows.every((r) => sel.selected.has(r.id));
  if (!pageFull || sel.selected.size >= filteredRows.length) return null;
  return (
    <button className="io-btn" onClick={() => sel.toggleAll(filteredRows.map((r) => r.id))}>
      Select all {filteredRows.length.toLocaleString()} matching
    </button>
  );
}

function QuickFixModal({ data, count, onCancel, onApply }) {
  const acctOptions = data.coa.filter((a) => ["Cost of Sales","Expense","Asset"].includes(a.type)).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const vatTypeOptions = data.vatTypes.filter((v) => v.books === "Purchase journal").map((vt) => vt.vatType);
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const [applyAccount, setApplyAccount] = useState(false);
  const [coaCode, setCoaCode] = useState("");
  const [applyTerms, setApplyTerms] = useState(false);
  const [terms, setTerms] = useState("Cash");
  const [applyBank, setApplyBank] = useState(false);
  const [bankAccount, setBankAccount] = useState("Cash on Hand");
  const [applySupplier, setApplySupplier] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [applyVatType, setApplyVatType] = useState(false);
  const [vatType, setVatType] = useState("");
  const [applyAtc, setApplyAtc] = useState(false);
  const [atc, setAtc] = useState("");
  const [error, setError] = useState("");
  const suppNames = data.suppliers.map((s) => s.name).filter(Boolean);

  const handleApply = () => {
    const patch = {};
    if (applyAccount && coaCode) patch.coaCode = coaCode;
    if (applyTerms) patch.terms = terms;
    if (applyBank) patch.bankAccount = bankAccount;
    if (applyVatType) patch.vatType = vatType;
    if (applyAtc) {
      const a = data.atc.find((x) => x.code === atc);
      patch.atc = atc;
      patch.atcRate = a ? num(a.rate) : 0;
    }
    if (applySupplier && supplier) {
      const s = data.suppliers.find((x) => x.name.toLowerCase() === supplier.toLowerCase());
      patch.supplier = supplier;
      if (s) { patch.tin = s.tin; patch.address = s.address; }
    }
    if (Object.keys(patch).length === 0) { setError("Choose at least one field to update."); return; }
    onApply(patch);
  };

  return (
    <EntryModalShell title={`Quick Fix — ${count} transaction${count === 1 ? "" : "s"}`} submitLabel="Apply changes" onCancel={onCancel} onSubmit={handleApply}>
      <datalist id="qf-supp-list">{suppNames.map((n) => <option key={n} value={n} />)}</datalist>
      {error && <div className="qf-error">{error}</div>}
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applyAccount} onChange={(e) => setApplyAccount(e.target.checked)} /> Update Account</label>
        <Field type="combo" options={acctOptions} value={coaCode} onChange={setCoaCode} disabled={!applyAccount} />
      </div>
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applySupplier} onChange={(e) => setApplySupplier(e.target.checked)} /> Update Supplier</label>
        <Field value={supplier} list="qf-supp-list" onChange={setSupplier} disabled={!applySupplier} />
      </div>
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applyVatType} onChange={(e) => setApplyVatType(e.target.checked)} /> Update VAT Type</label>
        <Field type="combo" options={vatTypeOptions} value={vatType} onChange={setVatType} disabled={!applyVatType} />
      </div>
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applyAtc} onChange={(e) => setApplyAtc(e.target.checked)} /> Update ATC</label>
        <Field type="combo" options={atcOptions} value={atc} onChange={setAtc} disabled={!applyAtc} />
      </div>
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applyTerms} onChange={(e) => setApplyTerms(e.target.checked)} /> Update Terms</label>
        <Field type="select" options={TERMS} value={terms} onChange={setTerms} disabled={!applyTerms} />
      </div>
      <div className="qf-row">
        <label className="qf-check"><input type="checkbox" checked={applyBank} onChange={(e) => setApplyBank(e.target.checked)} /> Update Bank Account</label>
        <Field type="select" options={BANK_ACCOUNTS} value={bankAccount} onChange={setBankAccount} disabled={!applyBank} />
      </div>
      <div className="qf-hint">Only checked fields are applied to the {count} selected transaction{count === 1 ? "" : "s"} — everything else on those rows stays as-is.</div>
    </EntryModalShell>
  );
}

function SalesPage({ data, setData }) {
  const acctOptions = data.coa.filter((a) => a.type === "Revenue").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const custOptions = data.customers.map((c) => c.name).filter(Boolean);
  const importHook = useJournalImport("sales", data, ({ newRows }) => setData((d) => ({ ...d, sales: [...d.sales, ...newRows] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [editRows, setEditRows] = useState(null); // rows of the entry open in the edit form, or null
  const [quickAddCustomer, setQuickAddCustomer] = useState(null); // { rowId } | null
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();

  const update = (id, patch) => setData((d) => ({
    ...d, sales: d.sales.map((r) => r.id === id ? computeSalesRow({ ...r, ...patch }, isVatCompany(d)) : r),
  }));
  const onCustomer = (id, name) => {
    const c = data.customers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    update(id, c ? { customer: name, tin: c.tin, address: c.address } : { customer: name });
  };
  const onQuickAddCustomer = (rowId, typedName) => setQuickAddCustomer({ rowId, typedName });
  const onQuickAddCustomerSubmit = (customer) => {
    setData((d) => ({ ...d, customers: [...d.customers, customer].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    onCustomer(quickAddCustomer.rowId, customer.name);
    setQuickAddCustomer(null);
  };
  const onAdd = () => setModalOpen(true);
  const onDelete = (id) => setData((d) => ({ ...d, sales: d.sales.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, sales: d.sales.filter((r) => !sel.selected.has(r.id)) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };

  const filteredRows = useMemo(() => data.sales.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["siNo","customer","tin","address","desc"], search)), [data.sales, filter, search]);
  const totals = filteredRows.reduce((a, r) => ({
    vatable: a.vatable + num(r.vatable), exempt: a.exempt + num(r.exempt), zeroRated: a.zeroRated + num(r.zeroRated),
    outputVat: a.outputVat + num(r.outputVat), total: a.total + num(r.total),
  }), { vatable: 0, exempt: 0, zeroRated: 0, outputVat: 0, total: 0 });
  const emptyMsg = data.sales.length === 0 ? "No sales logged yet — add your first row above." : "No sales match this filter.";
  const exportHook = useJournalExport("sales", data, filteredRows, coaByCode);
  const pg = usePagination(filteredRows);

  return (
    <div>
      <SectionHeader icon={Receipt} title="Sales Journal" subtitle="Log every sale / Official Receipt or Sales Invoice issued. Output VAT computes automatically."
        right={<div className="header-actions"><ImportExportBar journalKey="sales" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <SelectAllMatching sel={sel} filteredRows={filteredRows} pageRows={pg.pageRows} />
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search SI No., customer, TIN, description…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <AddRowBtn onClick={onAdd}>Add sale</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{width:32}}><SelectAllCheckbox ids={pg.pageRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
                <th style={{minWidth:88}}>Date</th><th style={{minWidth:74}}>SI/OR No.</th><th style={{minWidth:120,width:"14%"}}>Customer Name</th>
                <th style={{minWidth:100}}>TIN</th><th style={{minWidth:90,width:"10%"}}>Address</th><th style={{minWidth:90,width:"10%"}}>Description</th>
                <th style={{minWidth:86}} className="num-head">VATable</th><th style={{minWidth:72}} className="num-head">Exempt</th>
                <th style={{minWidth:72}} className="num-head">Zero-Rated</th><th style={{minWidth:80}} className="num-head">Output VAT</th>
                <th style={{minWidth:96}} className="num-head">Total</th><th style={{minWidth:64}}>Terms</th>
                <th style={{minWidth:110,width:"9%"}}>Account</th><th style={{minWidth:100}}>Bank</th><th style={{width:52}}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={16} className="empty-row">{emptyMsg}</td></tr>}
              {pg.pageRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><Field type="date" value={r.date} onChange={(v) => update(r.id, { date: v })} /></td>
                  <td><Field value={r.siNo} onChange={(v) => update(r.id, { siNo: v })} placeholder="SI-0001" /></td>
                  <td><Field type="combo" options={custOptions} value={r.customer} onChange={(v) => onCustomer(r.id, v)}
                    onAddNew={(typed) => onQuickAddCustomer(r.id, typed)} addNewLabel="customer" /></td>
                  <td><Field value={r.tin} onChange={(v) => update(r.id, { tin: v })} /></td>
                  <td><Field value={r.address} onChange={(v) => update(r.id, { address: v })} /></td>
                  <td><Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} /></td>
                  <td><Field type="number" align="right" value={r.vatable} onChange={(v) => update(r.id, { vatable: v })} /></td>
                  <td><Field type="number" align="right" value={r.exempt} onChange={(v) => update(r.id, { exempt: v })} /></td>
                  <td><Field type="number" align="right" value={r.zeroRated} onChange={(v) => update(r.id, { zeroRated: v })} /></td>
                  <td><ReadCell align="right">{fmtPlain(r.outputVat)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.total)}</ReadCell></td>
                  <td><Field type="select" options={TERMS} value={r.terms} onChange={(v) => update(r.id, { terms: v })} /></td>
                  <td><Field type="combo" options={acctOptions} value={r.coaCode} onChange={(v) => update(r.id, { coaCode: v })} /></td>
                  <td><Field type="select" options={BANK_ACCOUNTS} value={r.bankAccount} onChange={(v) => update(r.id, { bankAccount: v })} disabled={r.terms === "Credit"} /></td>
                  <td className="text-center"><span className="row-actions"><EditBtn onClick={() => setEditRows(findEntryGroup(data.sales, r, "siNo", "customer"))} /><DelBtn onClick={() => onDelete(r.id)} /></span></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={7} className="totals-label">Totals</td>
                <td className="num">{fmtPlain(totals.vatable)}</td><td className="num">{fmtPlain(totals.exempt)}</td>
                <td className="num">{fmtPlain(totals.zeroRated)}</td><td className="num">{fmtPlain(totals.outputVat)}</td>
                <td className="num">{fmt(totals.total)}</td><td colSpan={4}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {modalOpen && (
        <SalesEntryModal data={data} setData={setData} onCancel={() => setModalOpen(false)}
          onSubmit={(rows) => { setData((d) => ({ ...d, sales: [...d.sales, ...rows] })); setModalOpen(false); }} />
      )}
      {editRows && (
        <SalesEntryModal data={data} setData={setData} initialRows={editRows} onCancel={() => setEditRows(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, sales: replaceEntryRows(d.sales, editRows.map((r) => r.id), rows) })); setEditRows(null); }} />
      )}
      {quickAddCustomer && (
        <QuickAddPartyModal kind="customer" initialName={quickAddCustomer.typedName}
          onCancel={() => setQuickAddCustomer(null)} onSubmit={onQuickAddCustomerSubmit} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected sale${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== PURCHASE JOURNAL ============================== */

function PurchasesPage({ data, setData, onNavigate }) {
  const acctOptions = data.coa.filter((a) => ["Cost of Sales","Expense","Asset"].includes(a.type)).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const suppNames = data.suppliers.map((s) => s.name).filter(Boolean);
  const itemOptions = data.items.map((i) => ({ value: i.item, label: i.item }));
  const vatTypeOptions = data.vatTypes.filter((vt) => vt.books === "Purchase journal").map((vt) => ({ value: vt.vatType, label: vt.vatType }));
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const importHook = useJournalImport("purchases", data, ({ newRows }) => setData((d) => ({ ...d, purchases: [...d.purchases, ...newRows] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [editRows, setEditRows] = useState(null); // rows of the entry open in the edit form, or null
  const [quickFixOpen, setQuickFixOpen] = useState(false);
  const [quickAddSupplier, setQuickAddSupplier] = useState(null); // { rowId, typedName } | null
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const update = (id, patch) => setData((d) => ({ ...d, purchases: d.purchases.map((r) => r.id === id ? computePurchaseRow({ ...r, ...patch }) : r) }));
  const onSupplier = (id, name) => {
    const s = data.suppliers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    if (!s) return update(id, { supplier: name });
    const item = data.items.find((i) => i.item === s.itemCode);
    update(id, { supplier: name, tin: s.tin, address: s.address, itemCode: s.itemCode || "", desc: item ? item.item : "", coaCode: item ? item.account : "" });
  };
  const onQuickAddSupplierSubmit = (supplier) => {
    setData((d) => ({ ...d, suppliers: [...d.suppliers, supplier].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    onSupplier(quickAddSupplier.rowId, supplier.name);
    setQuickAddSupplier(null);
  };
  const onItemCode = (id, code) => {
    const item = data.items.find((i) => i.item === code);
    update(id, item ? { itemCode: code, desc: item.item, coaCode: item.account } : { itemCode: code });
  };
  const onAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    update(id, { atc: code, atcRate: atc ? num(atc.rate) : 0 });
  };
  const onAdd = () => setModalOpen(true);
  const onDelete = (id) => setData((d) => ({ ...d, purchases: d.purchases.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, purchases: d.purchases.filter((r) => !sel.selected.has(r.id) || r.importationId) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };
  const onQuickFixApply = (patch) => {
    setData((d) => ({ ...d, purchases: d.purchases.map((r) => sel.selected.has(r.id) ? computePurchaseRow({ ...r, ...patch }) : r) }));
    setQuickFixOpen(false);
    sel.clear();
  };

  const filteredRows = useMemo(() => data.purchases.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["invNo","supplier","tin","address","desc","itemCode","vatType"], search)), [data.purchases, filter, search]);
  const totals = filteredRows.reduce((a, r) => ({
    vatable: a.vatable + num(r.vatable), nonvat: a.nonvat + num(r.nonvat), inputVat: a.inputVat + num(r.inputVat),
    total: a.total + num(r.total), ewt: a.ewt + num(r.ewt), net: a.net + num(r.net),
  }), { vatable: 0, nonvat: 0, inputVat: 0, total: 0, ewt: 0, net: 0 });
  const emptyMsg = data.purchases.length === 0 ? "No purchases logged yet — add your first row above." : "No purchases match this filter.";
  const exportHook = useJournalExport("purchases", data, filteredRows, coaByCode);
  const gen2307 = useGenerate2307(data, "purchases");
  const generate2307Selected = () => gen2307.generate(data.purchases.filter((r) => sel.selected.has(r.id)));
  const pg = usePagination(filteredRows);

  return (
    <div>
      <SectionHeader icon={Wallet} title="Purchase Journal" subtitle="Log every supplier purchase. Item Code, Account, and VAT Type feed the SLP generator. Input VAT computes automatically."
        right={<div className="header-actions"><ImportExportBar journalKey="purchases" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <ExportStatus status={gen2307.status} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <SelectAllMatching sel={sel} filteredRows={filteredRows} pageRows={pg.pageRows} />
          <button className="io-btn accent" onClick={() => setQuickFixOpen(true)}>Quick Fix</button>
          <button className="io-btn" onClick={generate2307Selected} disabled={gen2307.status?.type === "pending"}><FileDown size={13} /> Generate 2307</button>
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search invoice no., supplier, TIN, description…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <AddRowBtn onClick={onAdd}>Add purchase</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{width:32}}><SelectAllCheckbox ids={pg.pageRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
                <th style={{minWidth:120}}>Date</th><th style={{minWidth:110}}>Supplier Inv./OR</th><th style={{minWidth:190}}>Supplier Name</th>
                <th style={{minWidth:120}}>TIN</th><th style={{minWidth:160}}>Address</th>
                <th style={{minWidth:150}}>Item Code</th><th style={{minWidth:160}}>Description</th><th style={{minWidth:200}}>VAT Type</th>
                <th style={{minWidth:180}}>ATC</th><th style={{minWidth:80}} className="num-head">Rate</th>
                <th style={{minWidth:110}} className="num-head">VATable</th><th style={{minWidth:110}} className="num-head">Non-VAT</th>
                <th style={{minWidth:100}} className="num-head">Input VAT</th><th style={{minWidth:110}} className="num-head">Total</th>
                <th style={{minWidth:100}} className="num-head">EWT</th><th style={{minWidth:110}} className="num-head">Net Amount</th>
                <th style={{minWidth:90}}>Terms</th><th style={{minWidth:190}}>Account</th><th style={{minWidth:130}}>Bank Account</th><th style={{width:36}}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={21} className="empty-row">{emptyMsg}</td></tr>}
              {pg.pageRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><Field type="date" value={r.date} onChange={(v) => update(r.id, { date: v })} /></td>
                  <td><Field value={r.invNo} onChange={(v) => update(r.id, { invNo: v })} /></td>
                  <td><Field type="combo" options={suppNames} value={r.supplier} onChange={(v) => onSupplier(r.id, v)}
                    onAddNew={(typed) => setQuickAddSupplier({ rowId: r.id, typedName: typed })} addNewLabel="supplier" /></td>
                  <td><Field value={r.tin} onChange={(v) => update(r.id, { tin: v })} /></td>
                  <td><Field value={r.address} onChange={(v) => update(r.id, { address: v })} /></td>
                  <td><Field type="combo" options={itemOptions} value={r.itemCode} onChange={(v) => onItemCode(r.id, v)} /></td>
                  <td>{r.importationId
                    ? <div className="pc-desc-cell"><Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} /><ImportationBadge row={r} onNavigate={onNavigate} /></div>
                    : <Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} />}</td>
                  <td><Field type="combo" options={vatTypeOptions} value={r.vatType} onChange={(v) => update(r.id, { vatType: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="combo" options={atcOptions} value={r.atc} onChange={(v) => onAtc(r.id, v)} disabled={!!r.importationId} /></td>
                  <td><ReadCell align="center">{r.atc ? `${round2(num(r.atcRate) * 100)}%` : "—"}</ReadCell></td>
                  <td><Field type="number" align="right" value={r.vatable} onChange={(v) => update(r.id, { vatable: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="number" align="right" value={r.nonvat} onChange={(v) => update(r.id, { nonvat: v })} disabled={!!r.importationId} /></td>
                  <td><ReadCell align="right">{fmt(r.inputVat)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.total)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.ewt)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.net)}</ReadCell></td>
                  <td><Field type="select" options={TERMS} value={r.terms} onChange={(v) => update(r.id, { terms: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="combo" options={acctOptions} value={r.coaCode} onChange={(v) => update(r.id, { coaCode: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="select" options={BANK_ACCOUNTS} value={r.bankAccount} onChange={(v) => update(r.id, { bankAccount: v })} disabled={r.terms === "Credit" || !!r.importationId} /></td>
                  <td className="text-center"><span className="row-actions"><EditBtn disabled={!!r.importationId} title={r.importationId ? "From the Importation Ledger — edit it there" : undefined} onClick={() => setEditRows(findEntryGroup(data.purchases, r, "invNo", "supplier"))} />{r.importationId ? <DelBtnLocked title="Delete it from the Importation Ledger" /> : <DelBtn onClick={() => onDelete(r.id)} />}</span></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={11} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.vatable)}</td><td className="num">{fmt(totals.nonvat)}</td>
                <td className="num">{fmt(totals.inputVat)}</td><td className="num">{fmt(totals.total)}</td>
                <td className="num">{fmt(totals.ewt)}</td><td className="num">{fmt(totals.net)}</td><td colSpan={4}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {modalOpen && (
        <PurchaseEntryModal data={data} setData={setData} onCancel={() => setModalOpen(false)}
          onSubmit={(rows) => { setData((d) => ({ ...d, purchases: [...d.purchases, ...rows] })); setModalOpen(false); }} />
      )}
      {editRows && (
        <PurchaseEntryModal data={data} setData={setData} initialRows={editRows} onCancel={() => setEditRows(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, purchases: replaceEntryRows(d.purchases, editRows.map((r) => r.id), rows) })); setEditRows(null); }} />
      )}
      {quickAddSupplier && (
        <QuickAddPartyModal kind="supplier" initialName={quickAddSupplier.typedName}
          onCancel={() => setQuickAddSupplier(null)} onSubmit={onQuickAddSupplierSubmit} />
      )}
      {quickFixOpen && (
        <QuickFixModal data={data} count={sel.selected.size} onCancel={() => setQuickFixOpen(false)} onApply={onQuickFixApply} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected purchase${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== CASH DISBURSEMENTS ============================== */

function DisbursementsPage({ data, setData, onNavigate }) {
  const acctOptions = data.coa.filter((a) => a.type === "Expense" || a.type === "Asset" || a.type === "Liability").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const suppOptions = data.suppliers.map((s) => s.name).filter(Boolean);
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const importHook = useJournalImport("disbursements", data, ({ newRows }) => setData((d) => ({ ...d, disbursements: [...d.disbursements, ...newRows] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [editRows, setEditRows] = useState(null); // rows of the entry open in the edit form, or null
  const [quickAddSupplier, setQuickAddSupplier] = useState(null); // { rowId, typedName } | null
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const update = (id, patch) => setData((d) => ({ ...d, disbursements: d.disbursements.map((r) => r.id === id ? computeDisbRow({ ...r, ...patch }) : r) }));
  const onSupplier = (id, name) => {
    const s = data.suppliers.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
    update(id, s ? { vendor: name, tin: s.tin } : { vendor: name });
  };
  const onQuickAddSupplierSubmit = (supplier) => {
    setData((d) => ({ ...d, suppliers: [...d.suppliers, supplier].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    onSupplier(quickAddSupplier.rowId, supplier.name);
    setQuickAddSupplier(null);
  };
  const onAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    update(id, { atc: code, atcRate: atc ? num(atc.rate) : 0 });
  };
  const onAdd = () => setModalOpen(true);
  const onDelete = (id) => setData((d) => ({ ...d, disbursements: d.disbursements.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, disbursements: d.disbursements.filter((r) => !sel.selected.has(r.id) || r.importationId) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };
  const filteredRows = useMemo(() => data.disbursements.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["cvNo","vendor","desc","tin"], search)), [data.disbursements, filter, search]);
  const totals = filteredRows.reduce((a, r) => ({ amount: a.amount + num(r.amount), ewt: a.ewt + num(r.ewt), net: a.net + num(r.net) }), { amount: 0, ewt: 0, net: 0 });
  const emptyMsg = data.disbursements.length === 0 ? "No disbursements logged yet — add your first row above." : "No disbursements match this filter.";
  const exportHook = useJournalExport("disbursements", data, filteredRows, coaByCode);
  const gen2307 = useGenerate2307(data, "disbursements");
  const generate2307Selected = () => gen2307.generate(data.disbursements.filter((r) => sel.selected.has(r.id)));
  const pg = usePagination(filteredRows);

  return (
    <div>
      <SectionHeader icon={ArrowUpFromLine} title="Cash Disbursements" subtitle="Log all cash/bank/check payments — operating expenses, not just purchases. ATC feeds the QAP generator whenever EWT applies."
        right={<div className="header-actions"><ImportExportBar journalKey="disbursements" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <ExportStatus status={gen2307.status} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <SelectAllMatching sel={sel} filteredRows={filteredRows} pageRows={pg.pageRows} />
          <button className="io-btn" onClick={generate2307Selected} disabled={gen2307.status?.type === "pending"}><FileDown size={13} /> Generate 2307</button>
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search ref. no., supplier, TIN, description…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <AddRowBtn onClick={onAdd}>Add disbursement</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{width:32}}><SelectAllCheckbox ids={pg.pageRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{minWidth:120}}>Date</th><th style={{minWidth:120}}>TIN</th><th style={{minWidth:190}}>Suppliers Name</th><th style={{minWidth:110}}>Payment Ref.</th>
              <th style={{minWidth:200}}>Description</th><th style={{minWidth:180}}>ATC</th><th style={{minWidth:80}} className="num-head">Rate</th>
              <th style={{minWidth:110}} className="num-head">Amount</th>
              <th style={{minWidth:100}} className="num-head">EWT</th><th style={{minWidth:110}} className="num-head">Net Amount</th>
              <th style={{minWidth:130}}>Bank Account</th><th style={{minWidth:190}}>Account</th>
              <th style={{minWidth:230}}>Applied to Invoice</th><th style={{width:36}}></th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={15} className="empty-row">{emptyMsg}</td></tr>}
              {pg.pageRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><Field type="date" value={r.date} onChange={(v) => update(r.id, { date: v })} /></td>
                  <td><Field value={r.tin} onChange={(v) => update(r.id, { tin: v })} /></td>
                  <td><Field type="combo" options={suppOptions} value={r.vendor} onChange={(v) => onSupplier(r.id, v)}
                    onAddNew={(typed) => setQuickAddSupplier({ rowId: r.id, typedName: typed })} addNewLabel="supplier" /></td>
                  <td><Field value={r.cvNo} onChange={(v) => update(r.id, { cvNo: v })} placeholder="CV-001" /></td>
                  <td>{r.pettyCashId
                    ? <div className="pc-desc-cell"><Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} /><span className="td-tag system" title="Posted from the Petty Cash Journal">Petty cash</span></div>
                    : r.importationId
                    ? <div className="pc-desc-cell"><Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} /><ImportationBadge row={r} onNavigate={onNavigate} /></div>
                    : <Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} />}</td>
                  <td><Field type="combo" options={atcOptions} value={r.atc} onChange={(v) => onAtc(r.id, v)} disabled={!!r.importationId} /></td>
                  <td><ReadCell align="center">{r.atc ? `${round2(num(r.atcRate) * 100)}%` : "—"}</ReadCell></td>
                  <td><Field type="number" align="right" value={r.amount} onChange={(v) => update(r.id, { amount: v })} disabled={!!r.importationId} /></td>
                  <td><ReadCell align="right">{fmt(r.ewt)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.net)}</ReadCell></td>
                  <td><Field type="select" options={BANK_ACCOUNTS} value={r.bankAccount} onChange={(v) => update(r.id, { bankAccount: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="combo" options={acctOptions} value={r.coaCode} onChange={(v) => update(r.id, { coaCode: v })} disabled={!!r.importationId} /></td>
                  <td><Field type="combo" options={openInvoiceOptions(AGING_SIDES.AP, data, r.vendor, r.appliedToPurchaseId)} value={r.appliedToPurchaseId || ""} onChange={(v) => update(r.id, { appliedToPurchaseId: v })} /></td>
                  <td className="text-center"><span className="row-actions">
                    <EditBtn disabled={!!r.pettyCashId || !!r.importationId} title={r.pettyCashId ? "Posted from the Petty Cash Journal — edit it there" : r.importationId ? "From the Importation Ledger — edit it there" : undefined}
                      onClick={() => setEditRows(findEntryGroup(data.disbursements, r, "cvNo", "vendor"))} />
                    {r.importationId ? <DelBtnLocked title="Delete it from the Importation Ledger" /> : <DelBtn onClick={() => onDelete(r.id)} />}</span></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr><td colSpan={8} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.amount)}</td><td className="num">{fmt(totals.ewt)}</td><td className="num">{fmt(totals.net)}</td><td colSpan={4}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {modalOpen && (
        <DisbEntryModal data={data} setData={setData} onCancel={() => setModalOpen(false)}
          onSubmit={(rows) => { setData((d) => ({ ...d, disbursements: [...d.disbursements, ...rows] })); setModalOpen(false); }} />
      )}
      {editRows && (
        <DisbEntryModal data={data} setData={setData} initialRows={editRows} onCancel={() => setEditRows(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, disbursements: replaceEntryRows(d.disbursements, editRows.map((r) => r.id), rows) })); setEditRows(null); }} />
      )}
      {quickAddSupplier && (
        <QuickAddPartyModal kind="supplier" initialName={quickAddSupplier.typedName}
          onCancel={() => setQuickAddSupplier(null)} onSubmit={onQuickAddSupplierSubmit} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected disbursement${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== PETTY CASH JOURNAL ============================== */
// A holding journal for cash purchases with no invoice/OR. Lines are Drafts that never touch the
// books; Posting creates a linked Cash Disbursements row (pettyCashId -> line.id), and only that
// row reaches postings, the GL and reports. Status is derived from the link, never stored.

// Supplier names compare ignoring case and extra spaces, so "aling rosa " and "Aling Rosa" match.
function supplierKey(name) { return String(name ?? "").trim().replace(/\s+/g, " ").toLowerCase(); }

// Suggestions for the Suppliers Name combo: Suppliers Master first, then names already used on
// petty cash lines (the "remembered" names), de-duplicated by supplierKey. History is the source,
// so nothing new is stored and nothing is ever written to Suppliers Master.
function pettySupplierNames(data) {
  const seen = new Set(); const out = [];
  const add = (n) => { const k = supplierKey(n); if (k && !seen.has(k)) { seen.add(k); out.push(String(n).trim()); } };
  (data.suppliers || []).forEach((s) => add(s.name));
  (data.pettyCash || []).map((l) => String(l.supplier || "")).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })).forEach(add);
  return out;
}

// Snaps typed text to an existing spelling when it matches ignoring case/spacing; otherwise keeps
// the (tidied) text as a new free-text name.
function snapSupplierName(names, typed) {
  const k = supplierKey(typed);
  if (!k) return "";
  return names.find((n) => supplierKey(n) === k) || String(typed).trim().replace(/\s+/g, " ");
}

function masterTinFor(data, name) {
  const k = supplierKey(name);
  const s = k ? (data.suppliers || []).find((x) => supplierKey(x.name) === k) : null;
  return s ? (s.tin || "") : "";
}

function pettyMissingFields(l) {
  const missing = [];
  if (!parseAppDate(l.date)) missing.push("Date");
  if (!(num(l.amount) > 0)) missing.push("Amount");
  if (!l.coaCode) missing.push("Chart of Accounts");
  if (!l.bankAccount) missing.push("Bank Account");
  return missing;
}

function postedPettyIds(d) {
  return new Set((d.disbursements || []).map((r) => r.pettyCashId).filter(Boolean));
}

// No ATC and no EWT, ever, so these rows never feed QAP, 2307 or SAWT.
function pettyCashToDisbursement(data, l) {
  return computeDisbRow({
    id: uid(), date: l.date, tin: masterTinFor(data, l.supplier), vendor: l.supplier, cvNo: l.refNo || "", desc: l.desc || "",
    atc: "", atcRate: 0, amount: round2(num(l.amount)), bankAccount: l.bankAccount, coaCode: l.coaCode,
    appliedToPurchaseId: "", pettyCashId: l.id,
  });
}

const dateSortKey = (s) => { const d = parseAppDate(s); return d ? d.getTime() : Infinity; };

// Inserts `incoming` into `rows` at date-sorted positions in one merge pass. Equal dates go AFTER
// the existing rows, and the existing rows keep their (possibly deliberate) relative order.
function insertByDate(rows, incoming) {
  const queue = incoming.map((r, i) => ({ r, i, t: dateSortKey(r.date) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : (a.t < b.t ? -1 : 1)));
  const out = []; let q = 0;
  rows.forEach((e) => {
    const et = dateSortKey(e.date);
    while (q < queue.length && queue[q].t < et) out.push(queue[q++].r);
    out.push(e);
  });
  while (q < queue.length) out.push(queue[q++].r);
  return out;
}

// Inline date cell that commits on blur, so the date-sorted table doesn't reorder (and steal
// focus) on every keystroke.
function CommitOnBlurDate({ value, onCommit }) {
  const [v, setV] = useState(value || "");
  useEffect(() => { setV(value || ""); }, [value]);
  return (
    <div onBlur={(e) => { const next = e.target.value ? toMDY(e.target.value) : ""; if (next !== (value || "")) onCommit(next); }}>
      <Field type="date" value={v} onChange={setV} />
    </div>
  );
}

function PettyCashEntryModal({ line, supplierNames, acctOptions, onCancel, onSubmit }) {
  const [v, setV] = useState(() => line
    ? { date: line.date || "", supplier: line.supplier || "", refNo: line.refNo || "", desc: line.desc || "", amount: line.amount ?? 0, bankAccount: line.bankAccount || "Cash on Hand", coaCode: line.coaCode || "", remarks: line.remarks || "" }
    : { date: todayMDY(), supplier: "", refNo: "", desc: "", amount: 0, bankAccount: "Cash on Hand", coaCode: "", remarks: "" });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const handleSubmit = () => onSubmit({ ...v, date: v.date ? toMDY(v.date) : "", supplier: snapSupplierName(supplierNames, v.supplier), amount: round2(num(v.amount)) });
  return (
    <EntryModalShell title={line ? "Edit petty cash entry" : "Add petty cash entry"} submitLabel={line ? "Save changes" : "Add entry"} onCancel={onCancel} onSubmit={handleSubmit}>
      <LabeledField label="Date"><Field type="date" value={v.date} onChange={(x) => set("date", x)} /></LabeledField>
      <LabeledField label="Suppliers Name"><Field type="combo" freeText options={supplierNames} value={v.supplier} onChange={(x) => set("supplier", snapSupplierName(supplierNames, x))} placeholder="Type or pick a name…" /></LabeledField>
      <LabeledField label="Payment Ref No."><Field value={v.refNo} onChange={(x) => set("refNo", x)} /></LabeledField>
      <LabeledField label="Amount"><Field type="number" align="right" value={v.amount} onChange={(x) => set("amount", x)} /></LabeledField>
      <LabeledField label="Description" wide><Field value={v.desc} onChange={(x) => set("desc", x)} /></LabeledField>
      <LabeledField label="Bank Account"><Field type="select" options={BANK_ACCOUNTS} value={v.bankAccount} onChange={(x) => set("bankAccount", x)} /></LabeledField>
      <LabeledField label="Chart of Accounts"><Field type="combo" options={acctOptions} value={v.coaCode} onChange={(x) => set("coaCode", x)} /></LabeledField>
      <LabeledField label="Remarks" wide><Field value={v.remarks} onChange={(x) => set("remarks", x)} /></LabeledField>
      <div className="qf-hint">Saved as a Draft. It reaches Cash Disbursements and the books only when you Post it.</div>
    </EntryModalShell>
  );
}

function PettyMassUpdateModal({ count, supplierNames, acctOptions, onCancel, onApply }) {
  const [on, setOn] = useState({});
  const [v, setV] = useState({ coaCode: "", bankAccount: "Cash on Hand", date: todayMDY(), supplier: "", remarks: "", desc: "" });
  const [error, setError] = useState("");
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const handleApply = () => {
    const patch = {};
    if (on.coaCode) { if (!v.coaCode) { setError("Pick a Chart of Accounts code."); return; } patch.coaCode = v.coaCode; }
    if (on.bankAccount) { if (!v.bankAccount) { setError("Pick a Bank Account."); return; } patch.bankAccount = v.bankAccount; }
    if (on.date) { if (!parseAppDate(v.date)) { setError("Enter a valid date (MM/DD/YYYY)."); return; } patch.date = toMDY(v.date); }
    if (on.supplier) { const s = snapSupplierName(supplierNames, v.supplier); if (!s) { setError("Enter a supplier name."); return; } patch.supplier = s; }
    if (on.remarks) patch.remarks = v.remarks;
    if (on.desc) patch.desc = v.desc;
    if (Object.keys(patch).length === 0) { setError("Choose at least one field to update."); return; }
    onApply(patch);
  };
  const row = (key, label, input) => (
    <div className="qf-row">
      <label className="qf-check"><input type="checkbox" checked={!!on[key]} onChange={(e) => setOn((o) => ({ ...o, [key]: e.target.checked }))} /> Update {label}</label>
      {input}
    </div>
  );
  return (
    <EntryModalShell title={`Mass update — ${count} line${count === 1 ? "" : "s"}`} submitLabel="Apply changes" onCancel={onCancel} onSubmit={handleApply}>
      {error && <div className="qf-error">{error}</div>}
      {row("coaCode", "Chart of Accounts", <Field type="combo" options={acctOptions} value={v.coaCode} onChange={(x) => set("coaCode", x)} disabled={!on.coaCode} />)}
      {row("bankAccount", "Bank Account", <Field type="select" options={BANK_ACCOUNTS} value={v.bankAccount} onChange={(x) => set("bankAccount", x)} disabled={!on.bankAccount} />)}
      {row("date", "Date", <Field type="date" value={v.date} onChange={(x) => set("date", x)} disabled={!on.date} />)}
      {row("supplier", "Supplier", <Field type="combo" freeText options={supplierNames} value={v.supplier} onChange={(x) => set("supplier", snapSupplierName(supplierNames, x))} disabled={!on.supplier} />)}
      {row("remarks", "Remarks", <Field value={v.remarks} onChange={(x) => set("remarks", x)} disabled={!on.remarks} />)}
      {row("desc", "Description", <Field value={v.desc} onChange={(x) => set("desc", x)} disabled={!on.desc} />)}
      <div className="qf-hint">Only checked fields change, and only on Draft lines. Posted lines among the {count} selected are skipped.</div>
    </EntryModalShell>
  );
}

// Fixes a misspelled supplier on every Draft line in one go. Posted lines are locked, so they keep
// their name until unposted.
function PettyRenameSupplierModal({ draftNames, supplierNames, onCancel, onApply }) {
  const [from, setFrom] = useState(draftNames[0] || "");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const handleApply = () => {
    const fromKey = supplierKey(from);
    const typed = String(to || "").trim().replace(/\s+/g, " ");
    if (!fromKey) { setError("Pick the name to rename."); return; }
    if (!typed) { setError("Enter the corrected name."); return; }
    // Snap to an existing spelling, but never back onto the name being replaced (a case-only fix
    // like "aling rosa" -> "Aling Rosa" must keep the new spelling).
    const target = supplierNames.filter((n) => supplierKey(n) !== fromKey).find((n) => supplierKey(n) === supplierKey(typed)) || typed;
    if (target === from) { setError("The new name is the same as the old one."); return; }
    onApply(from, target);
  };
  return (
    <EntryModalShell title="Rename supplier" submitLabel="Rename" onCancel={onCancel} onSubmit={handleApply}>
      {error && <div className="qf-error">{error}</div>}
      <LabeledField label="Current name" wide><Field type="select" options={draftNames} value={from} onChange={setFrom} /></LabeledField>
      <LabeledField label="New name" wide><Field type="combo" freeText options={supplierNames} value={to} onChange={setTo} placeholder="Type or pick a name…" /></LabeledField>
      <div className="qf-hint">Updates the Suppliers Name on every Draft line that uses the current name. Posted lines are not changed.</div>
    </EntryModalShell>
  );
}

function PettyCashPage({ data, setData }) {
  const acctOptions = data.coa.filter((a) => a.type === "Expense" || a.type === "Asset" || a.type === "Liability").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const acctLabel = (code) => { const a = coaByCode[code]; return a ? `${code} · ${a.name}` : (code || "—"); };
  const supplierNames = useMemo(() => pettySupplierNames(data), [data.suppliers, data.pettyCash]);
  const snap = (typed) => snapSupplierName(supplierNames, typed);
  // pettyCashId -> disbursement. A line is Posted iff it has an entry here.
  const postedMap = useMemo(() => {
    const m = new Map();
    (data.disbursements || []).forEach((r) => { if (r.pettyCashId) m.set(r.pettyCashId, r); });
    return m;
  }, [data.disbursements]);
  const importHook = useJournalImport("pettycash", data, ({ newRows }) => setData((d) => ({ ...d, pettyCash: [...(d.pettyCash || []), ...newRows] })));
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const sel = useRowSelection();
  const [entryModal, setEntryModal] = useState(null); // null | { line } (line undefined when adding)
  const [confirmDelete, setConfirmDelete] = useState(null); // null | { ids, skipped, bulk }
  const [massOpen, setMassOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [msg, setMsg] = useState(null);
  const flash = (type, text) => { setMsg({ type, text }); setTimeout(() => setMsg(null), 6000); };
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // Every write re-checks the posted state inside the updater, so a locked line can't be changed
  // even if the UI is a render behind.
  const updateLines = (ids, patch) => {
    const idSet = new Set(ids);
    setData((d) => {
      const posted = postedPettyIds(d);
      return { ...d, pettyCash: (d.pettyCash || []).map((l) => (idSet.has(l.id) && !posted.has(l.id) ? { ...l, ...patch } : l)) };
    });
  };
  const update = (id, patch) => updateLines([id], patch);

  const planPost = (d, idSet) => {
    const posted = postedPettyIds(d);
    const toPost = []; let alreadyPosted = 0, incomplete = 0;
    (d.pettyCash || []).forEach((l) => {
      if (!idSet.has(l.id)) return;
      if (posted.has(l.id)) alreadyPosted++;
      else if (pettyMissingFields(l).length > 0) incomplete++;
      else toPost.push(l);
    });
    return { toPost, alreadyPosted, incomplete };
  };
  // One setData and one merge pass for the whole batch, however many lines.
  const postPettyCash = (ids) => {
    const idSet = new Set(ids);
    const result = planPost(data, idSet);
    setData((d) => {
      const { toPost } = planPost(d, idSet);
      if (toPost.length === 0) return d;
      return { ...d, disbursements: insertByDate(d.disbursements || [], toPost.map((l) => pettyCashToDisbursement(d, l))) };
    });
    return result;
  };
  const unpost = (id) => setData((d) => ({ ...d, disbursements: (d.disbursements || []).filter((r) => r.pettyCashId !== id) }));

  const postSelected = () => {
    const { toPost, alreadyPosted, incomplete } = postPettyCash([...sel.selected]);
    const parts = [`Posted ${plural(toPost.length, "line")} to Cash Disbursements.`];
    if (alreadyPosted) parts.push(`Skipped ${plural(alreadyPosted, "line")} already posted.`);
    if (incomplete) parts.push(`Skipped ${plural(incomplete, "incomplete line")} (needs Date, Amount, Chart of Accounts and Bank Account).`);
    flash(toPost.length ? "success" : "error", parts.join(" "));
    sel.clear();
  };

  const requestDelete = (id) => {
    if (postedMap.has(id)) { flash("error", "Unpost this line first."); return; }
    setConfirmDelete({ ids: [id], skipped: 0, bulk: false });
  };
  const requestDeleteSelected = () => {
    const ids = [...sel.selected];
    const drafts = ids.filter((id) => !postedMap.has(id));
    if (drafts.length === 0) { flash("error", `All ${plural(ids.length, "selected line")} are posted. Unpost them first.`); return; }
    setConfirmDelete({ ids: drafts, skipped: ids.length - drafts.length, bulk: true });
  };
  const confirmDeleteLines = () => {
    const { ids, skipped, bulk } = confirmDelete;
    const idSet = new Set(ids);
    setData((d) => {
      const posted = postedPettyIds(d);
      return { ...d, pettyCash: (d.pettyCash || []).filter((l) => !(idSet.has(l.id) && !posted.has(l.id))) };
    });
    if (bulk) {
      flash("success", `Deleted ${plural(ids.length, "draft line")}.${skipped ? ` Skipped ${plural(skipped, "posted line")}.` : ""}`);
      sel.clear();
    } else if (sel.selected.has(ids[0])) sel.toggle(ids[0]);
    setConfirmDelete(null);
  };

  const applyMassUpdate = (patch) => {
    const ids = [...sel.selected];
    const drafts = ids.filter((id) => !postedMap.has(id));
    const skipped = ids.length - drafts.length;
    updateLines(drafts, patch);
    flash(drafts.length ? "success" : "error", `Updated ${plural(drafts.length, "draft line")}.${skipped ? ` Skipped ${plural(skipped, "posted line")}.` : ""}`);
    sel.clear();
    setMassOpen(false);
  };

  const draftSupplierNames = useMemo(() => {
    const seen = new Set(); const out = [];
    (data.pettyCash || []).forEach((l) => {
      const k = supplierKey(l.supplier);
      if (k && !postedMap.has(l.id) && !seen.has(k)) { seen.add(k); out.push(String(l.supplier).trim()); }
    });
    return out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [data.pettyCash, postedMap]);
  const applyRename = (from, to) => {
    const fromKey = supplierKey(from);
    const count = (data.pettyCash || []).filter((l) => !postedMap.has(l.id) && supplierKey(l.supplier) === fromKey).length;
    setData((d) => {
      const posted = postedPettyIds(d);
      return { ...d, pettyCash: (d.pettyCash || []).map((l) => (!posted.has(l.id) && supplierKey(l.supplier) === fromKey ? { ...l, supplier: to } : l)) };
    });
    flash("success", `Renamed "${from}" to "${to}" on ${plural(count, "draft line")}.`);
    setRenameOpen(false);
  };

  const submitEntry = (values) => {
    const editing = entryModal && entryModal.line;
    if (editing) update(editing.id, values);
    else setData((d) => ({ ...d, pettyCash: [...(d.pettyCash || []), { id: uid(), ...values }] }));
    setEntryModal(null);
  };

  // Stored in entry order; the view sorts by date ascending (stable, undated lines last).
  const sortedLines = useMemo(() => (data.pettyCash || []).map((l, i) => ({ l, i, t: dateSortKey(l.date) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : (a.t < b.t ? -1 : 1))).map((x) => x.l), [data.pettyCash]);
  const filteredRows = useMemo(() => sortedLines.filter((l) =>
    matchesPeriod(l.date, filter)
    && matchesSearch(l, ["refNo", "supplier", "desc", "remarks"], search)
    && (statusFilter === "All" || (statusFilter === "Posted") === postedMap.has(l.id))
  ), [sortedLines, filter, search, statusFilter, postedMap]);
  const totals = filteredRows.reduce((a, l) => {
    const amt = num(l.amount);
    return postedMap.has(l.id) ? { ...a, all: a.all + amt, posted: a.posted + amt } : { ...a, all: a.all + amt, draft: a.draft + amt };
  }, { all: 0, draft: 0, posted: 0 });
  const exportRows = useMemo(() => filteredRows.map((l) => ({ ...l, status: postedMap.has(l.id) ? "Posted" : "Draft" })), [filteredRows, postedMap]);
  const exportHook = useJournalExport("pettycash", data, exportRows, coaByCode);
  const pg = usePagination(filteredRows);
  const emptyMsg = (data.pettyCash || []).length === 0 ? "No petty cash lines yet. Add your first one above." : "No petty cash lines match this filter.";

  return (
    <div>
      <SectionHeader icon={Coins} title="Petty Cash Journal" subtitle="Cash purchases with no invoice or official receipt (wet-market buys, tips, small errands). Lines stay here as Drafts until you Post them."
        right={<div className="header-actions"><ImportExportBar journalKey="pettycash" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <div className="pc-hint"><Info size={13} /> Unsupported by invoices. Review before posting. Posted lines enter Cash Disbursements and the books.</div>
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <ExportStatus status={msg} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <SelectAllMatching sel={sel} filteredRows={filteredRows} pageRows={pg.pageRows} />
          <button className="io-btn accent" onClick={postSelected}><Check size={13} /> Post selected</button>
          <button className="io-btn" onClick={() => setMassOpen(true)}><Pencil size={13} /> Mass update</button>
          <button className="io-btn danger" onClick={requestDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <select className="io-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} title="Status">
              <option value="All">All statuses</option>
              <option value="Draft">Draft</option>
              <option value="Posted">Posted</option>
            </select>
            <SearchBar value={search} onChange={setSearch} placeholder="Search ref. no., supplier, description, remarks…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <div className="header-actions">
            {draftSupplierNames.length > 0 && <button className="io-btn" onClick={() => setRenameOpen(true)}><Pencil size={13} /> Rename supplier</button>}
            <AddRowBtn onClick={() => setEntryModal({})}>Add petty cash entry</AddRowBtn>
          </div>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{width:32}}><SelectAllCheckbox ids={pg.pageRows.map((l) => l.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{minWidth:120}}>DATE</th><th style={{minWidth:190}}>SUPPLIERS NAME</th><th style={{minWidth:120}}>PAYMENT REF NO.</th>
              <th style={{minWidth:200}}>DESCRIPTION</th><th style={{minWidth:110}} className="num-head">AMOUNT</th>
              <th style={{minWidth:130}}>BANK ACCOUNT</th><th style={{minWidth:190}}>CHART OF ACCOUNTS</th><th style={{minWidth:180}}>REMARKS</th>
              <th style={{minWidth:80}}>Status</th><th style={{minWidth:210}}>Actions</th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={11} className="empty-row">{emptyMsg}</td></tr>}
              {pg.pageRows.map((l) => {
                const posted = postedMap.has(l.id);
                const missing = posted ? [] : pettyMissingFields(l);
                return (
                  <tr key={l.id} className={sel.selected.has(l.id) ? "row-selected" : ""}>
                    <td className="text-center"><RowCheckbox id={l.id} selected={sel.selected} toggle={sel.toggle} /></td>
                    {posted ? (<>
                      <td><ReadCell>{l.date || "—"}</ReadCell></td>
                      <td><ReadCell>{l.supplier || "—"}</ReadCell></td>
                      <td><ReadCell>{l.refNo || "—"}</ReadCell></td>
                      <td><ReadCell>{l.desc || "—"}</ReadCell></td>
                      <td><ReadCell align="right">{fmt(l.amount)}</ReadCell></td>
                      <td><ReadCell>{l.bankAccount || "—"}</ReadCell></td>
                      <td><ReadCell>{acctLabel(l.coaCode)}</ReadCell></td>
                      <td><ReadCell>{l.remarks || "—"}</ReadCell></td>
                    </>) : (<>
                      <td><CommitOnBlurDate value={l.date} onCommit={(v) => update(l.id, { date: v })} /></td>
                      <td><Field type="combo" freeText options={supplierNames} value={l.supplier} onChange={(v) => update(l.id, { supplier: snap(v) })} placeholder="Type or pick…" /></td>
                      <td><Field value={l.refNo} onChange={(v) => update(l.id, { refNo: v })} /></td>
                      <td><Field value={l.desc} onChange={(v) => update(l.id, { desc: v })} /></td>
                      <td><Field type="number" align="right" value={l.amount} onChange={(v) => update(l.id, { amount: v })} /></td>
                      <td><Field type="select" options={BANK_ACCOUNTS} value={l.bankAccount} onChange={(v) => update(l.id, { bankAccount: v })} /></td>
                      <td><Field type="combo" options={acctOptions} value={l.coaCode} onChange={(v) => update(l.id, { coaCode: v })} /></td>
                      <td><Field value={l.remarks} onChange={(v) => update(l.id, { remarks: v })} /></td>
                    </>)}
                    <td className="text-center"><span className={"td-tag " + (posted ? "reclass" : "system")}>{posted ? "Posted" : "Draft"}</span></td>
                    <td>
                      <div className="pc-actions">
                        {posted ? (
                          <button className="io-btn" onClick={() => unpost(l.id)} title="Remove the linked Cash Disbursements row and return this line to Draft"><Undo2 size={13} /> Unpost</button>
                        ) : (
                          <span title={missing.length ? `Fill in first: ${missing.join(", ")}` : "Post to Cash Disbursements"}>
                            <button className="io-btn accent" disabled={missing.length > 0} onClick={() => postPettyCash([l.id])}><Check size={13} /> Post</button>
                          </span>
                        )}
                        <span title={posted ? "Unpost this line first." : "Edit this line"}>
                          <button className="io-btn" disabled={posted} onClick={() => setEntryModal({ line: l })}><Pencil size={13} /> Edit</button>
                        </span>
                        <span title={posted ? "Unpost this line first." : "Delete this line"}>
                          <button className="io-btn danger" disabled={posted} onClick={() => requestDelete(l.id)}><Trash2 size={13} /></button>
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={5} className="totals-label">Totals ({plural(filteredRows.length, "line")})</td>
                <td className="num">{fmt(totals.all)}</td>
                <td colSpan={5} className="pc-split">Draft {fmt(totals.draft)} · Posted {fmt(totals.posted)}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {entryModal && (
        <PettyCashEntryModal line={entryModal.line} supplierNames={supplierNames} acctOptions={acctOptions}
          onCancel={() => setEntryModal(null)} onSubmit={submitEntry} />
      )}
      {massOpen && (
        <PettyMassUpdateModal count={sel.selected.size} supplierNames={supplierNames} acctOptions={acctOptions}
          onCancel={() => setMassOpen(false)} onApply={applyMassUpdate} />
      )}
      {renameOpen && (
        <PettyRenameSupplierModal draftNames={draftSupplierNames} supplierNames={supplierNames}
          onCancel={() => setRenameOpen(false)} onApply={applyRename} />
      )}
      {confirmDelete && (
        <ConfirmModal title={confirmDelete.bulk ? "Delete selected" : "Delete line"} danger confirmLabel="Delete"
          message={confirmDelete.bulk
            ? `Delete ${plural(confirmDelete.ids.length, "draft line")}?${confirmDelete.skipped ? ` ${plural(confirmDelete.skipped, "posted line")} will be skipped.` : ""} This cannot be undone.`
            : "Delete this petty cash line? This cannot be undone."}
          onCancel={() => setConfirmDelete(null)} onConfirm={confirmDeleteLines} />
      )}
    </div>
  );
}

/* ============================== CASH RECEIPTS ============================== */

function ReceiptsPage({ data, setData }) {
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const custOptions = data.customers.map((c) => c.name).filter(Boolean);
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const importHook = useJournalImport("receipts", data, ({ newRows }) => setData((d) => ({ ...d, receipts: [...d.receipts, ...newRows] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [editRows, setEditRows] = useState(null); // rows of the entry open in the edit form, or null
  const [quickAddCustomer, setQuickAddCustomer] = useState(null); // { rowId, typedName } | null
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const update = (id, patch) => setData((d) => ({ ...d, receipts: d.receipts.map((r) => r.id === id ? computeReceiptRow({ ...r, ...patch }) : r) }));
  const onAmount = (id, val) => {
    const row = data.receipts.find((r) => r.id === id);
    const patch = { amount: val };
    if (row && row.atc) patch.cwt = round2(cwtTaxBase(data, val) * num(row.atcRate));
    update(id, patch);
  };
  const onAtc = (id, code) => {
    const row = data.receipts.find((r) => r.id === id);
    const atc = data.atc.find((a) => a.code === code);
    const rate = atc ? num(atc.rate) : 0;
    update(id, { atc: code, atcRate: rate, cwt: round2(cwtTaxBase(data, row ? row.amount : 0) * rate) });
  };
  const onQuickAddCustomerSubmit = (customer) => {
    setData((d) => ({ ...d, customers: [...d.customers, customer].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })) }));
    update(quickAddCustomer.rowId, { from: customer.name });
    setQuickAddCustomer(null);
  };
  const onAdd = () => setModalOpen(true);
  const onDelete = (id) => setData((d) => ({ ...d, receipts: d.receipts.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, receipts: d.receipts.filter((r) => !sel.selected.has(r.id)) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };
  const filteredRows = useMemo(() => data.receipts.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["orNo","from","desc"], search)), [data.receipts, filter, search]);
  const totals = filteredRows.reduce((a, r) => ({ amount: a.amount + num(r.amount), cwt: a.cwt + num(r.cwt), net: a.net + num(r.net) }), { amount: 0, cwt: 0, net: 0 });
  const emptyMsg = data.receipts.length === 0 ? "No receipts logged yet — add your first row above." : "No receipts match this filter.";
  const exportHook = useJournalExport("receipts", data, filteredRows, coaByCode);
  const pg = usePagination(filteredRows);

  return (
    <div>
      <SectionHeader icon={ArrowDownToLine} title="Cash Receipts" subtitle="Log cash/bank collections that are NOT a sale. CWT auto-fills from ATC × Amount but stays editable — feeds QAP whenever CWT applies."
        right={<div className="header-actions"><ImportExportBar journalKey="receipts" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <SelectAllMatching sel={sel} filteredRows={filteredRows} pageRows={pg.pageRows} />
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search OR no., received from, description…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <AddRowBtn onClick={onAdd}>Add receipt</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{width:32}}><SelectAllCheckbox ids={pg.pageRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{minWidth:120}}>Date</th><th style={{minWidth:170}}>Received From</th><th style={{minWidth:110}}>OR/Ref No.</th>
              <th style={{minWidth:200}}>Description</th><th style={{minWidth:180}}>ATC</th><th style={{minWidth:80}} className="num-head">Rate</th>
              <th style={{minWidth:110}} className="num-head">Amount</th>
              <th style={{minWidth:100}} className="num-head">CWT</th><th style={{minWidth:110}} className="num-head">Net Amount</th>
              <th style={{minWidth:130}}>Bank Account</th><th style={{minWidth:190}}>Account</th>
              <th style={{minWidth:230}}>Applied to Invoice</th><th style={{width:36}}></th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={14} className="empty-row">{emptyMsg}</td></tr>}
              {pg.pageRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><Field type="date" value={r.date} onChange={(v) => update(r.id, { date: v })} /></td>
                  <td><Field type="combo" options={custOptions} value={r.from} onChange={(v) => update(r.id, { from: v, appliedToSalesId: "" })}
                    onAddNew={(typed) => setQuickAddCustomer({ rowId: r.id, typedName: typed })} addNewLabel="customer" /></td>
                  <td><Field value={r.orNo} onChange={(v) => update(r.id, { orNo: v })} placeholder="OR-001" /></td>
                  <td><Field value={r.desc} onChange={(v) => update(r.id, { desc: v })} /></td>
                  <td><Field type="combo" options={atcOptions} value={r.atc} onChange={(v) => onAtc(r.id, v)} /></td>
                  <td><ReadCell align="center">{r.atc ? `${round2(num(r.atcRate) * 100)}%` : "—"}</ReadCell></td>
                  <td><Field type="number" align="right" value={r.amount} onChange={(v) => onAmount(r.id, v)} /></td>
                  <td><Field type="number" align="right" value={r.cwt} onChange={(v) => update(r.id, { cwt: v })} /></td>
                  <td><ReadCell align="right">{fmt(r.net)}</ReadCell></td>
                  <td><Field type="select" options={BANK_ACCOUNTS} value={r.bankAccount} onChange={(v) => update(r.id, { bankAccount: v })} /></td>
                  <td><Field type="combo" options={acctOptions} value={r.coaCode} onChange={(v) => update(r.id, { coaCode: v })} /></td>
                  <td><Field type="combo" options={openInvoiceOptions(AGING_SIDES.AR, data, r.from, r.appliedToSalesId)} value={r.appliedToSalesId || ""} onChange={(v) => update(r.id, { appliedToSalesId: v })} /></td>
                  <td className="text-center"><span className="row-actions"><EditBtn onClick={() => setEditRows(findEntryGroup(data.receipts, r, "orNo", "from"))} /><DelBtn onClick={() => onDelete(r.id)} /></span></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr><td colSpan={7} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.amount)}</td><td className="num">{fmt(totals.cwt)}</td><td className="num">{fmt(totals.net)}</td><td colSpan={4}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {modalOpen && (
        <ReceiptEntryModal data={data} setData={setData} onCancel={() => setModalOpen(false)}
          onSubmit={(rows) => { setData((d) => ({ ...d, receipts: [...d.receipts, ...rows] })); setModalOpen(false); }} />
      )}
      {editRows && (
        <ReceiptEntryModal data={data} setData={setData} initialRows={editRows} onCancel={() => setEditRows(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, receipts: replaceEntryRows(d.receipts, editRows.map((r) => r.id), rows) })); setEditRows(null); }} />
      )}
      {quickAddCustomer && (
        <QuickAddPartyModal kind="customer" initialName={quickAddCustomer.typedName}
          onCancel={() => setQuickAddCustomer(null)} onSubmit={onQuickAddCustomerSubmit} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected receipt${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== GENERAL JOURNAL ============================== */

function GeneralJournalPage({ data, setData, onNavigate }) {
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const importHook = useJournalImport("generaljournal", data, ({ newVouchers }) => setData((d) => ({ ...d, generalJournal: [...d.generalJournal, ...newVouchers] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const [previewVoucher, setPreviewVoucher] = useState(null);
  const [copySource, setCopySource] = useState(null);
  const [editJv, setEditJv] = useState(null);
  const sel = useRowSelection();

  const updateJv = (id, patch) => setData((d) => ({ ...d, generalJournal: d.generalJournal.map((jv) => jv.id === id ? { ...jv, ...patch } : jv) }));
  const updateLine = (jvId, lineId, patch) => setData((d) => ({
    ...d, generalJournal: d.generalJournal.map((jv) => jv.id === jvId ? { ...jv, lines: jv.lines.map((l) => l.id === lineId ? { ...l, ...patch } : l) } : jv),
  }));
  const addLine = (jvId) => setData((d) => ({ ...d, generalJournal: d.generalJournal.map((jv) => jv.id === jvId ? { ...jv, lines: [...jv.lines, { id: uid(), account: "", debit: 0, credit: 0 }] } : jv) }));
  const deleteLine = (jvId, lineId) => setData((d) => ({ ...d, generalJournal: d.generalJournal.map((jv) => jv.id === jvId ? { ...jv, lines: jv.lines.filter((l) => l.id !== lineId) } : jv) }));
  const addJv = () => setModalOpen(true);
  const deleteJv = (jvId) => setData((d) => ({ ...d, generalJournal: d.generalJournal.filter((jv) => jv.id !== jvId) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, generalJournal: d.generalJournal.filter((jv) => !sel.selected.has(jv.id) || jv.creditMemoId) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };

  const filteredVouchers = useMemo(() => data.generalJournal.filter((jv) => matchesPeriod(jv.date, filter)), [data.generalJournal, filter]);
  const emptyMsg = data.generalJournal.length === 0 ? "No journal vouchers yet — add one above." : "No vouchers match this filter.";
  const exportHook = useJournalExport("generaljournal", data, filteredVouchers, coaByCode);
  const pg = usePagination(filteredVouchers);

  const searchResults = useMemo(() => {
    if (!search.trim()) return [];
    const q = search.trim().toLowerCase();
    return data.generalJournal.filter((jv) => {
      if ((jv.jvNo || "").toLowerCase().includes(q)) return true;
      if ((jv.particulars || "").toLowerCase().includes(q)) return true;
      if ((jv.date || "").toLowerCase().includes(q)) return true;
      return jv.lines.some((l) => {
        const acct = coaByCode[l.account];
        return `${l.account} ${acct ? acct.name : ""}`.toLowerCase().includes(q);
      });
    });
  }, [data.generalJournal, search, coaByCode]);

  const onMakeCopy = () => {
    setCopySource(previewVoucher);
    setPreviewVoucher(null);
  };
  const onPostCopy = (jv) => {
    setData((d) => ({ ...d, generalJournal: [...d.generalJournal, jv] }));
    setCopySource(null);
    setSearch("");
  };

  return (
    <div>
      <SectionHeader icon={ScrollText} title="General Journal" subtitle="Adjusting/correcting entries that don't belong in the other journals — depreciation, accruals, opening balances."
        right={<div className="header-actions"><ImportExportBar journalKey="generaljournal" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /><AddRowBtn onClick={addJv}>Add journal voucher</AddRowBtn></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <div className="gj-search-bar-wrap"><SearchBar value={search} onChange={setSearch} placeholder="Search JV No., date, particulars, or account…" /></div>

      {search.trim() ? (
        <div className="gj-search-results">
          {searchResults.length === 0 && <div className="empty-panel">No journal entries match "{search}".</div>}
          {searchResults.map((jv) => {
            const debitSum = round2(jv.lines.reduce((a, l) => a + num(l.debit), 0));
            return (
              <div key={jv.id} className="gj-search-row" onClick={() => setPreviewVoucher(jv)}>
                <span className="gj-search-jvno">{jv.jvNo || "—"}</span>
                <span className="gj-search-date">{jv.date}</span>
                <span className="gj-search-particulars">{jv.particulars || "—"}</span>
                <span className="gj-search-amount">{fmt(debitSum)}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="table-toolbar gj-filter-bar">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
            {filteredVouchers.length > 0 && (
              <label className="qf-check gj-select-all">
                <SelectAllCheckbox ids={pg.pageRows.map((jv) => jv.id)} selected={sel.selected} toggleAll={sel.toggleAll} /> Select all shown
              </label>
            )}
          </div>
          {sel.selected.size > 0 && (
            <SelectionBar count={sel.selected.size} onClear={sel.clear}>
              <SelectAllMatching sel={sel} filteredRows={filteredVouchers} pageRows={pg.pageRows} />
              <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
            </SelectionBar>
          )}
          {filteredVouchers.length === 0 && <div className="empty-panel">{emptyMsg}</div>}
          {pg.pageRows.map((jv) => {
            const debitSum = round2(jv.lines.reduce((a, l) => a + num(l.debit), 0));
            const creditSum = round2(jv.lines.reduce((a, l) => a + num(l.credit), 0));
            const balanced = debitSum === creditSum && debitSum > 0;
            return (
              <div key={jv.id} className={"jv-card" + (sel.selected.has(jv.id) ? " row-selected" : "")}>
                <div className="jv-head">
                  <RowCheckbox id={jv.id} selected={sel.selected} toggle={sel.toggle} />
                  <Field value={jv.jvNo} onChange={(v) => updateJv(jv.id, { jvNo: v })} placeholder="JV-001" />
                  <Field type="date" value={jv.date} onChange={(v) => updateJv(jv.id, { date: v })} disabled={!!jv.creditMemoId} />
                  <Field value={jv.particulars} onChange={(v) => updateJv(jv.id, { particulars: v })} placeholder="Particulars / description of entry" />
                  <span className={"jv-status" + (balanced ? " ok" : "")}>{debitSum === 0 && creditSum === 0 ? "Empty" : balanced ? "Balanced" : "Out of balance"}</span>
                  <EditBtn onClick={() => setEditJv(jv)} title={jv.creditMemoId ? "From a credit memo — unpost it there to change amounts" : "Edit in form"} disabled={!!jv.creditMemoId} />
                  {jv.creditMemoId ? <DelBtnLocked title="Unpost the credit memo instead" /> : <button className="del-btn" onClick={() => deleteJv(jv.id)}><Trash2 size={14} /></button>}
                </div>
                {jv.creditMemoId ? (
                  <div className="table-toolbar"><button className="td-tag system imp-badge" onClick={() => onNavigate && onNavigate("creditmemos")}>From Credit Memo {jv.creditMemoNo} — Open credit memo</button></div>
                ) : (
                <div className="table-toolbar">
                  <AddRowBtn onClick={() => addLine(jv.id)}>Add line</AddRowBtn>
                </div>
                )}
                <table className="ledger-table">
                  <thead><tr><th style={{minWidth:220}}>Account</th><th className="num-head" style={{minWidth:120}}>Debit</th><th className="num-head" style={{minWidth:120}}>Credit</th><th style={{width:36}}></th></tr></thead>
                  <tbody>
                    {jv.lines.map((l) => (
                      <tr key={l.id}>
                        <td><Field type="combo" options={acctOptions} value={l.account} onChange={(v) => updateLine(jv.id, l.id, { account: v })} disabled={!!jv.creditMemoId} /></td>
                        <td><Field type="number" align="right" value={l.debit} onChange={(v) => updateLine(jv.id, l.id, { debit: v, credit: v ? 0 : l.credit })} disabled={!!jv.creditMemoId} /></td>
                        <td><Field type="number" align="right" value={l.credit} onChange={(v) => updateLine(jv.id, l.id, { credit: v, debit: v ? 0 : l.debit })} disabled={!!jv.creditMemoId} /></td>
                        <td className="text-center">{jv.creditMemoId ? null : <DelBtn onClick={() => deleteLine(jv.id, l.id)} />}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td className="totals-label">Line totals</td><td className="num">{fmt(debitSum)}</td><td className="num">{fmt(creditSum)}</td><td></td></tr></tfoot>
                </table>
              </div>
            );
          })}
          <PaginationBar pg={pg} className="gj-pagination-bar" />
        </>
      )}

      {modalOpen && (
        <JournalVoucherModal data={data} nextJvNo={suggestNextJvNo(data.generalJournal, todayMDY())}
          onCancel={() => setModalOpen(false)}
          onSubmit={(jv) => { setData((d) => ({ ...d, generalJournal: [...d.generalJournal, jv] })); setModalOpen(false); }} />
      )}
      {previewVoucher && (
        <JournalPreviewModal voucher={previewVoucher} coaByCode={coaByCode} onClose={() => setPreviewVoucher(null)} onCopy={onMakeCopy} />
      )}
      {copySource && (
        <JournalVoucherModal data={data} nextJvNo={suggestNextJvNo(data.generalJournal, todayMDY())}
          initial={{ date: todayMDY(), particulars: copySource.particulars, lines: copySource.lines }}
          title={`Copy of ${copySource.jvNo || "Journal Entry"}`} submitLabel="Post"
          onCancel={() => setCopySource(null)} onSubmit={onPostCopy} />
      )}
      {editJv && (
        <JournalVoucherModal data={data} initial={editJv} title={`Edit ${editJv.jvNo || "Journal Voucher"}`} submitLabel="Save changes"
          onCancel={() => setEditJv(null)}
          onSubmit={(jv) => { setData((d) => ({ ...d, generalJournal: d.generalJournal.map((x) => x.id === editJv.id ? { ...x, ...jv, id: x.id } : x) })); setEditJv(null); }} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected voucher${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== GENERAL LEDGER (DETAILED, PER-ACCOUNT) ============================== */

const TRANSACTION_TYPE_LABELS = {
  "Sales Journal": "Sales",
  "Purchase Journal": "Purchase",
  "Cash Disbursements": "Disbursement",
  "Cash Receipts": "Receipt",
  "General Journal": "Journal Entry",
};

function GeneralLedgerDetailPage({ data, postings, coaMap }) {
  const [year, setYear] = useState(2026);
  const start = new Date(year, 0, 1), end = monthEnd(year, 11);
  const priorCutoff = new Date(year - 1, 11, 31);

  const groups = useMemo(() => {
    const openingByCode = {};
    postings.forEach((p) => {
      if (upTo(p.date, priorCutoff)) openingByCode[p.code] = round2((openingByCode[p.code] || 0) + p.debit - p.credit);
    });

    const byCode = {};
    postings.forEach((p) => {
      if (!inRange(p.date, start, end)) return;
      if (!byCode[p.code]) byCode[p.code] = [];
      byCode[p.code].push(p);
    });

    const codes = new Set([
      ...Object.keys(openingByCode).filter((c) => openingByCode[c] !== 0),
      ...Object.keys(byCode),
    ]);

    return Array.from(codes).sort().map((code) => {
      const acct = coaMap[code];
      const opening = openingByCode[code] || 0;
      const txns = (byCode[code] || []).slice().sort((a, b) => {
        const da = parseAppDate(a.date), db = parseAppDate(b.date);
        return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
      });
      let running = opening;
      const rows = txns.map((p) => {
        running = round2(running + p.debit - p.credit);
        const acctRow = coaMap[p.code];
        return { ...p, acctName: acctRow ? acctRow.name : p.code, runningBalance: running };
      });
      return { code, name: acct ? acct.name : code, opening, rows, closing: running };
    });
  }, [postings, coaMap, year, priorCutoff, start, end]);

  const totals = groups.reduce((a, g) => g.rows.reduce((b, r) => ({ debit: b.debit + r.debit, credit: b.credit + r.credit }), a), { debit: 0, credit: 0 });
  const exportHook = useGeneralLedgerExport(data, groups, year);

  // Flatten the grouped ledger into one list of display rows so pagination can slice at a fixed
  // row count regardless of how the transactions are distributed across accounts.
  const displayRows = useMemo(() => {
    const out = [];
    groups.forEach((g) => {
      out.push({ kind: "header", g });
      out.push({ kind: "opening", g });
      g.rows.forEach((r) => out.push({ kind: "txn", r, g }));
      out.push({ kind: "closing", g });
    });
    return out;
  }, [groups]);
  const pg = usePagination(displayRows);

  return (
    <div>
      <SectionHeader icon={BookOpenText} title="General Ledger" subtitle="Every transaction posted to every account for the selected year, with opening/closing balances and a running balance per account."
        right={<div className="header-actions">
          <ExportBar exportHook={exportHook} />
          <select className="year-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>{getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>} />
      <ExportStatus status={exportHook.status} />
      <div className="form-card gl-info-card">
        <div className="form-grid">
          <LabeledField label="Business Name"><ReadCell>{data.company.name || "Your Company Name Inc."}</ReadCell></LabeledField>
          <LabeledField label="Business Address"><ReadCell>{data.company.address || "—"}</ReadCell></LabeledField>
          <LabeledField label="Prepared By"><ReadCell>{data.company.preparedBy || "—"}</ReadCell></LabeledField>
          <LabeledField label="TIN"><ReadCell>{data.company.tin || "—"}</ReadCell></LabeledField>
          <LabeledField label="Period" wide><ReadCell>{formatDMY(start)} – {formatDMY(end)}</ReadCell></LabeledField>
        </div>
      </div>

      <div className="ledger-wrap">
        {pg.total > 25 && (
          <div className="table-toolbar"><div className="toolbar-left"><PageSizeSelect pg={pg} /></div></div>
        )}
        <div className="table-scroll">
          <table className="ledger-table report-table">
            <thead>
              <tr>
                <th style={{minWidth:110}}>Date</th><th style={{minWidth:120}}>Transaction Type</th><th style={{minWidth:200}}>Description</th>
                <th style={{minWidth:120}}>Reference</th><th style={{minWidth:220}}>Account Name</th><th style={{minWidth:90}}>Account Code</th>
                <th style={{minWidth:110}} className="num-head">Debit (PHP)</th><th style={{minWidth:110}} className="num-head">Credit (PHP)</th>
                <th style={{minWidth:130}} className="num-head">Running Balance (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {groups.length === 0 && <tr><td colSpan={9} className="empty-row">No transactions or balances for {year} yet.</td></tr>}
              {pg.pageRows.map((row) => {
                const g = row.g;
                if (row.kind === "header") return <tr className="gl-group-header" key={"h-" + g.code}><td colSpan={9}>{g.code} {g.name}</td></tr>;
                if (row.kind === "opening") return (
                  <tr className="gl-open-close" key={"o-" + g.code}>
                    <td colSpan={8}>{g.code} {g.name} Opening Balances</td>
                    <td className="num">{fmt(g.opening)}</td>
                  </tr>
                );
                if (row.kind === "closing") return (
                  <tr className="gl-open-close closing" key={"c-" + g.code}>
                    <td colSpan={8}>{g.code} {g.name} Closing Balances</td>
                    <td className="num">{fmt(g.closing)}</td>
                  </tr>
                );
                const r = row.r;
                return (
                  <tr key={r.id}>
                    <td>{r.date}</td>
                    <td>{TRANSACTION_TYPE_LABELS[r.source] || r.source}</td>
                    <td>{r.desc || "—"}</td>
                    <td>{r.ref || "—"}</td>
                    <td>{r.acctName}</td>
                    <td>{r.code}</td>
                    <td className="num">{r.debit ? fmt(r.debit) : "—"}</td>
                    <td className="num">{r.credit ? fmt(r.credit) : "—"}</td>
                    <td className="num">{fmt(r.runningBalance)}</td>
                  </tr>
                );
              })}
            </tbody>
            {groups.length > 0 && (
              <tfoot><tr>
                <td colSpan={6} className="totals-label">Total movement — {year}</td>
                <td className="num">{fmt(totals.debit)}</td><td className="num">{fmt(totals.credit)}</td><td></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
    </div>
  );
}

/* ============================== VAT SCHEDULE ============================== */
// Mirrors the user's sample_vat_sched.xlsx: one row per month, a subtotal row per quarter, and a
// TOTAL row, built from the journals' tax bases (not the GL). Column letters in comments are the
// template's (B = MONTH ... W = VAT PAYABLE). The only typed inputs are the opening input carry-over
// and the Amount Paid per quarter, stored in data.vatSchedule[year].

const VS_BASE_KEYS = ["vatable", "outputVat", "exempt", "zeroRated", "otherBase", "otherVat", "servBase", "servVat", "capBase", "capVat", "impBase", "impVat"];
const VS_QUARTER_LABELS = ["1st Quarter", "2nd Quarter", "3rd Quarter", "4th Quarter"];
// Display/export column order, template columns C..W.
const VS_COLS = [
  ["C", "vatable"], ["D", "outputVat"], ["E", "exempt"], ["F", "zeroRated"], ["G", "totalSales"], ["H", "totalOutputVat"],
  ["I", "otherBase"], ["J", "otherVat"], ["K", "servBase"], ["L", "servVat"], ["M", "capBase"], ["N", "capVat"], ["O", "impBase"], ["P", "impVat"],
  ["Q", "totalPurchases"], ["R", "totalInputVat"], ["S", "S"], ["T", "T"], ["U", "U"], ["V", "V"], ["W", "W"],
];

const vsEmpty = () => Object.fromEntries(VS_BASE_KEYS.map((k) => [k, 0]));
function vsWithTotals(o) {
  return {
    ...o,
    totalSales: o.vatable + o.exempt + o.zeroRated,
    totalOutputVat: o.outputVat,
    totalPurchases: o.otherBase + o.servBase + o.capBase + o.impBase,
    totalInputVat: o.otherVat + o.servVat + o.capVat + o.impVat, // actual input VAT, not base × 12%
  };
}
const vsAllocable = (o) => (o.totalSales ? (o.exempt / o.totalSales) * o.totalInputVat : 0);

// One pass over the journals: year -> 12 monthly base/VAT buckets. Signed sums, so credit memos
// reduce the month; rows with an unparseable date are skipped.
function aggregateVatByYear(data) {
  const byYear = new Map();
  const bucket = (dateStr) => {
    const d = parseAppDate(dateStr);
    if (!d) return null;
    const y = d.getFullYear();
    if (!byYear.has(y)) byYear.set(y, Array.from({ length: 12 }, vsEmpty));
    return byYear.get(y)[d.getMonth()];
  };
  (data.sales || []).forEach((r) => {
    const m = bucket(r.date); if (!m) return;
    m.vatable += num(r.vatable); m.outputVat += num(r.outputVat); m.exempt += num(r.exempt); m.zeroRated += num(r.zeroRated);
  });
  (data.purchases || []).forEach((r) => {
    const field = purchaseSlspiField(data, r);
    const key = field === "Other than capital goods" ? "other" : field === "Services" ? "serv" : field === "Capital goods" ? "cap" : null;
    if (!key) return; // Exempt, Zero-Rated and Non-VAT purchases are not part of the schedule
    const m = bucket(r.date); if (!m) return;
    m[key + "Base"] += num(r.vatable) + num(r.nonvat); m[key + "Vat"] += num(r.inputVat);
  });
  // Posted credit memos (their GJ entries) reduce sales and output VAT in the month of the CM date.
  postedCreditMemoEntries(data).forEach((jv) => {
    const m = bucket(jv.date); if (!m) return;
    jv.cmLines.forEach((l) => {
      const net = num(l.net), vat = num(l.vat);
      const k = l.vatClass === "Exempt" ? "exempt" : l.vatClass === "Zero-Rated" ? "zeroRated" : "vatable";
      m[k] -= net; m.outputVat -= vat;
      m.cm = m.cm || { vatable: 0, exempt: 0, zeroRated: 0, outputVat: 0, count: 0 };
      m.cm[k] -= net; m.cm.outputVat -= vat; m.cm.count += 1;
    });
  });
  (data.importation || []).forEach((r) => {
    if (r.vatStatus === "VAT not creditable") return; // not creditable: the VAT is part of cost, not input VAT
    const m = bucket(r.date); if (!m) return;
    m.impBase += num(r.dutiableValue); m.impVat += num(r.vatPaid);
  });
  return byYear;
}

// Settlement chain, exactly as the template's formulas:
//   T = exempt / totalSales × totalInputVat (3rd month takes the quarter's balancing amount)
//   U = totalOutputVat − totalInputVat − S + T,  W = U − V,  next S = −W
// Months carry month to month; the first month of a quarter carries the previous QUARTER row's W.
function computeVatSchedule(data, year, byYear, depth = 0) {
  const cfg = (data.vatSchedule || {})[year] || {};
  const hasOverride = cfg.openingCarryOver !== undefined && cfg.openingCarryOver !== null && cfg.openingCarryOver !== "";
  let opening = 0;
  if (hasOverride) opening = num(cfg.openingCarryOver);
  else if (depth < 50 && byYear.has(year - 1)) opening = round2(-computeVatSchedule(data, year - 1, byYear, depth + 1).total.W);
  const paid = [0, 1, 2, 3].map((q) => num((cfg.paid || [])[q]));
  const monthly = (byYear.get(year) || Array.from({ length: 12 }, vsEmpty)).map(vsWithTotals);

  let carry = opening;
  const months = [], quarters = [];
  for (let q = 0; q < 4; q++) {
    const ms = monthly.slice(q * 3, q * 3 + 3);
    const qBase = vsEmpty();
    ms.forEach((m) => VS_BASE_KEYS.forEach((k) => { qBase[k] += m[k]; }));
    const Q = vsWithTotals(qBase);
    Q.T = vsAllocable(Q);
    Q.S = carry;
    const rows = ms.map((m) => ({ ...m }));
    rows.forEach((m, k) => {
      m.S = carry;
      m.T = k < 2 ? vsAllocable(m) : Q.T - rows[0].T - rows[1].T;
      m.U = m.totalOutputVat - m.totalInputVat - m.S + m.T;
      m.V = 0;
      m.W = m.U - m.V;
      carry = -m.W;
    });
    Q.U = Q.totalOutputVat - Q.totalInputVat - Q.S + Q.T;
    Q.V = paid[q];
    Q.W = Q.U - Q.V;
    carry = -Q.W;
    months.push(...rows);
    quarters.push(Q);
  }
  const tBase = vsEmpty();
  quarters.forEach((Q) => VS_BASE_KEYS.forEach((k) => { tBase[k] += Q[k]; }));
  const total = vsWithTotals(tBase);
  total.S = opening;
  total.T = quarters.reduce((a, Q) => a + Q.T, 0);
  total.U = total.totalOutputVat - total.totalInputVat - total.S + total.T;
  total.V = quarters.reduce((a, Q) => a + Q.V, 0);
  total.W = total.U - total.V;
  return { year, opening, openingAuto: !hasOverride, paid, months, quarters, total };
}

// Accounting display: zero as "-", negatives in parentheses.
function fmtAcct(v) {
  const r = round2(Number(v) || 0);
  if (Math.abs(r) < 0.005) return "-";
  return r < 0 ? `(${fmtPlain(-r)})` : fmtPlain(r);
}

// Display order: the opening row, then 3 months + quarter row per quarter, then TOTAL.
function vatScheduleRows(s) {
  const rows = [{ kind: "opening", label: "Opening carry-over" }];
  for (let q = 0; q < 4; q++) {
    for (let k = 0; k < 3; k++) {
      const mv = s.months[q * 3 + k];
      rows.push({ kind: "month", label: MONTHS[q * 3 + k], v: mv });
      if (mv.cm && mv.cm.count) {
        const c = mv.cm;
        rows.push({ kind: "cm", label: `${MONTHS[q * 3 + k]} cm`, m: q * 3 + k,
          v: { vatable: c.vatable, outputVat: c.outputVat, exempt: c.exempt, zeroRated: c.zeroRated, totalSales: c.vatable + c.exempt + c.zeroRated, totalOutputVat: c.outputVat } });
      }
    }
    rows.push({ kind: "quarter", q, label: VS_QUARTER_LABELS[q], v: s.quarters[q] });
  }
  rows.push({ kind: "total", label: "TOTAL", v: s.total });
  return rows;
}

async function exportVatScheduleExcel(data, s) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("VAT");
  const NUMFMT = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)';
  const FONT = { name: "Calibri", size: 8 };
  const thin = { style: "thin", color: { argb: "FF000000" } };
  const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
  const YELLOW = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
  const ORANGE = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC000" } };

  // Column widths copied from the sample (A is the narrow spacer column).
  [1.82, 8.54, 12.82, 11.27, 12.82, 13.45, 12.73, 13.54, 11.73, 11.73, 11.73, 11.73, 11.73, 9.82, 11.73, 11.73, 13, 13.18, 12, 11.18, 12.27, 10, 12.54]
    .forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  const put = (addr, value, opts = {}) => {
    const c = ws.getCell(addr);
    c.value = value;
    c.font = { ...FONT, bold: !!opts.bold, ...(opts.size ? { size: opts.size } : {}) };
    if (opts.num) c.numFmt = NUMFMT;
    if (opts.border) c.border = BORDER;
    if (opts.fill) c.fill = opts.fill;
    if (opts.align) c.alignment = opts.align;
    return c;
  };
  const f = (formula, result) => ({ formula, result: round2(result || 0) });

  put("B1", data.company.name || "COMPANY NAME", { bold: true });
  put("B2", `Vat Schedule ${s.year}`, { bold: true });

  // Two-row header (rows 5/6), merged exactly as the template.
  const HC = { horizontal: "center", vertical: "middle", wrapText: true };
  const groupFill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const header5 = { B: "MONTH", C: "VATABLE SALES", D: "VATABLE SALES", E: "VAT EXEMPT SALES", F: "ZERO RATED SALES", G: "TOTAL SALES", H: "TOTAL OUTPUT VAT",
    I: "OTHER THAN CAPITAL GOODS", J: "OTHER THAN CAPITAL GOODS", K: "DOMESTIC SERVICES", L: "DOMESTIC SERVICES", M: "CAPITAL GOODS", N: "CAPITAL GOODS",
    O: "IMPORTATIONS", P: "IMPORTATIONS", Q: "TOTAL PURCHASES", R: "TOTAL INPUT VAT", S: "INPUT CARRY- OVER", T: "INPUT ALLOCABLE TO EXEMPT SALES",
    U: "PAYABLE / (EXCESS)", V: "AMOUNT PAID", W: "VAT PAYABLE" };
  const header6 = { ...header5, C: "TAX BASE", D: "OUTPUT VAT", E: "TAX BASE", F: "TAX BASE", I: "TAX BASE", J: "INPUT VAT", K: "TAX BASE", L: "INPUT VAT",
    M: "TAX BASE", N: "INPUT VAT", O: "TAX BASE", P: "INPUT VAT" };
  const fill5 = { C: "FFB4C6E7", D: "FFB4C6E7", I: "FFC9C9C9", J: "FFC9C9C9", K: "FFC9C9C9", L: "FFC9C9C9", M: "FFBFBFBF", N: "FFBFBFBF", O: "FFBFBFBF", P: "FFBFBFBF" };
  Object.entries(header5).forEach(([col, text]) => put(`${col}5`, text, { bold: true, border: true, align: HC, size: col === "T" ? 7 : undefined, fill: fill5[col] ? groupFill(fill5[col]) : undefined }));
  Object.entries(header6).forEach(([col, text]) => put(`${col}6`, text, { bold: true, border: true, align: HC, size: col === "T" ? 7 : undefined }));
  ["B5:B6", "C5:D5", "G5:G6", "H5:H6", "I5:J5", "K5:L5", "M5:N5", "O5:P5", "Q5:Q6", "R5:R6", "S5:S6", "T5:T6", "U5:U6", "V5:V6", "W5:W6"].forEach((r) => ws.mergeCells(r));
  ws.getRow(5).height = 12.75;
  ws.getRow(6).height = 26.25;

  // Row 7: the opening input carry-over (replaces the template's #REF!-prone prior-year row).
  put("B7", "Opening carry-over", { border: true });
  VS_COLS.forEach(([col]) => put(`${col}7`, col === "S" ? round2(s.opening) : null, { num: true, border: true }));

  const BASE_COLS = ["C", "D", "E", "F", "I", "J", "K", "L", "M", "N", "O", "P"]; // values, never formulas
  const valueKey = Object.fromEntries(VS_COLS);
  const quarterRow = (q) => 8 + q * 4 + 3;
  for (let q = 0; q < 4; q++) {
    const qr = quarterRow(q);
    for (let k = 0; k < 3; k++) {
      const r = 8 + q * 4 + k;
      const v = s.months[q * 3 + k];
      put(`B${r}`, MONTHS[q * 3 + k], { border: true });
      BASE_COLS.forEach((col) => put(`${col}${r}`, round2(v[valueKey[col]]), { num: true, border: true }));
      put(`G${r}`, f(`C${r}+E${r}+F${r}`, v.totalSales), { num: true, border: true });
      put(`H${r}`, f(`D${r}`, v.totalOutputVat), { num: true, border: true });
      put(`Q${r}`, f(`I${r}+K${r}+O${r}+M${r}`, v.totalPurchases), { num: true, border: true });
      put(`R${r}`, f(`J${r}+L${r}+N${r}+P${r}`, v.totalInputVat), { num: true, border: true });
      const sFormula = q === 0 && k === 0 ? "S7" : (k === 0 ? `-W${quarterRow(q - 1)}` : `-W${r - 1}`);
      put(`S${r}`, f(sFormula, v.S), { num: true, border: true });
      put(`T${r}`, f(k < 2 ? `IF(G${r}=0,0,E${r}/G${r}*R${r})` : `T${qr}-SUM(T${r - 2}:T${r - 1})`, v.T), { num: true, border: true });
      put(`U${r}`, f(`H${r}-R${r}-S${r}+T${r}`, v.U), { num: true, border: true });
      put(`V${r}`, null, { num: true, border: true });
      put(`W${r}`, f(`U${r}-V${r}`, v.W), { num: true, border: true });
    }
    const Q = s.quarters[q];
    const r1 = qr - 3, r3 = qr - 1;
    const qOpts = { num: true, border: true, bold: true, fill: YELLOW };
    put(`B${qr}`, VS_QUARTER_LABELS[q], { border: true, bold: true, fill: YELLOW });
    ["C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R"].forEach((col) => put(`${col}${qr}`, f(`SUM(${col}${r1}:${col}${r3})`, Q[valueKey[col]]), qOpts));
    put(`S${qr}`, f(`S${r1}`, Q.S), qOpts);
    put(`T${qr}`, f(`IF(G${qr}=0,0,E${qr}/G${qr}*R${qr})`, Q.T), qOpts);
    put(`U${qr}`, f(`H${qr}-R${qr}-S${qr}+T${qr}`, Q.U), qOpts);
    put(`V${qr}`, round2(Q.V), qOpts); // the amount actually paid with the 2550Q — a typed value
    put(`W${qr}`, f(`U${qr}-V${qr}`, Q.W), qOpts);
  }

  // Row 25: TOTAL (row 24 left blank as in the template); row 26: the template's tie-out checks.
  const T = s.total;
  const tOpts = { num: true, border: true, bold: true, fill: ORANGE };
  const qSum = (col) => [0, 1, 2, 3].map((q) => `${col}${quarterRow(q)}`).join("+");
  put("B25", "TOTAL", { border: true, bold: true, fill: ORANGE });
  BASE_COLS.forEach((col) => put(`${col}25`, f(qSum(col), T[valueKey[col]]), tOpts));
  put("G25", f("C25+E25+F25", T.totalSales), tOpts);
  put("H25", f("D25", T.totalOutputVat), tOpts);
  put("Q25", f("I25+O25+K25+M25", T.totalPurchases), tOpts);
  put("R25", f("J25+L25+N25+P25", T.totalInputVat), tOpts);
  put("S25", f("S8", T.S), tOpts);
  put("T25", f(qSum("T"), T.T), tOpts);
  put("U25", f("H25-R25-S25+T25", T.U), tOpts);
  put("V25", f(qSum("V"), T.V), tOpts);
  put("W25", f("U25-V25", T.W), tOpts);
  ["G", "H", "Q", "R"].forEach((col) => put(`${col}26`, f(`${qSum(col)}-${col}25`, 0), { num: true }));

  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: "B1:W26",
    margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } };
  await saveExcelBuffer(wb, `VAT-Schedule-${s.year}-${todayFileStamp()}.xlsx`);
}

async function exportVatSchedulePDF(data, s) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(11); doc.setFont(undefined, "bold");
  doc.text(data.company.name || "Your Company Name Inc.", 8, 11);
  doc.setFontSize(9); doc.setFont(undefined, "normal");
  doc.text(`Vat Schedule ${s.year} — Printed ${todayMDY()}`, 8, 16);
  const rs2 = (content) => ({ content, rowSpan: 2 });
  const cs2 = (content) => ({ content, colSpan: 2 });
  const head = [
    [rs2("MONTH"), cs2("VATABLE SALES"), "VAT EXEMPT SALES", "ZERO RATED SALES", rs2("TOTAL SALES"), rs2("TOTAL OUTPUT VAT"),
      cs2("OTHER THAN CAPITAL GOODS"), cs2("DOMESTIC SERVICES"), cs2("CAPITAL GOODS"), cs2("IMPORTATIONS"),
      rs2("TOTAL PURCHASES"), rs2("TOTAL INPUT VAT"), rs2("INPUT CARRY-OVER"), rs2("INPUT ALLOCABLE TO EXEMPT SALES"), rs2("PAYABLE / (EXCESS)"), rs2("AMOUNT PAID"), rs2("VAT PAYABLE")],
    ["TAX BASE", "OUTPUT VAT", "TAX BASE", "TAX BASE", "TAX BASE", "INPUT VAT", "TAX BASE", "INPUT VAT", "TAX BASE", "INPUT VAT", "TAX BASE", "INPUT VAT"],
  ];
  const rows = vatScheduleRows(s);
  const body = rows.map((row) => row.kind === "opening"
    ? [row.label, ...VS_COLS.map(([, key]) => (key === "S" ? fmtAcct(s.opening) : ""))]
    : [row.label, ...VS_COLS.map(([, key]) => (row.kind === "month" && key === "V" ? "" : fmtAcct(row.v[key])))]);
  doc.autoTable({
    head, body, startY: 20, margin: { left: 6, right: 6 }, theme: "grid",
    styles: { fontSize: 4.8, cellPadding: 0.7, overflow: "linebreak", halign: "right", lineWidth: 0.1 },
    headStyles: { fillColor: [31, 95, 168], textColor: 255, fontStyle: "bold", halign: "center", valign: "middle", fontSize: 4.6 },
    columnStyles: { 0: { halign: "left", cellWidth: 15 } },
    didParseCell: (h) => {
      if (h.section !== "body") return;
      const kind = rows[h.row.index].kind;
      if (kind === "quarter") { h.cell.styles.fillColor = [255, 243, 160]; h.cell.styles.fontStyle = "bold"; }
      if (kind === "total") { h.cell.styles.fillColor = [255, 214, 150]; h.cell.styles.fontStyle = "bold"; }
    },
  });
  doc.save(`VAT-Schedule-${s.year}-A4-${todayFileStamp()}.pdf`);
}

function VatSchedulePage({ data, setData, postings, onNavigate }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const byYear = useMemo(() => aggregateVatByYear(data), [data.sales, data.purchases, data.importation, data.vatTypes]);
  const sched = useMemo(() => computeVatSchedule(data, year, byYear), [data.vatSchedule, year, byYear]);
  const rows = vatScheduleRows(sched);

  const setCfg = (patch) => setData((d) => {
    const all = d.vatSchedule || {};
    return { ...d, vatSchedule: { ...all, [year]: { ...(all[year] || {}), ...patch } } };
  });
  const setPaid = (q, v) => {
    const paid = [0, 1, 2, 3].map((i) => (((data.vatSchedule || {})[year] || {}).paid || [])[i] ?? "");
    paid[q] = v;
    setCfg({ paid });
  };
  const storedPaid = (q) => ((((data.vatSchedule || {})[year] || {}).paid || [])[q] ?? "");

  const reportExport = useReportExport(() => exportVatSchedulePDF(data, sched), () => exportVatScheduleExcel(data, sched));
  const exportHook = { exportPDF: reportExport.exportPDF, exportExcel: reportExport.exportExcel };

  const cell = (row, key) => {
    if (row.kind === "cm") {
      return ["vatable", "outputVat", "exempt", "zeroRated", "totalSales", "totalOutputVat"].includes(key)
        ? <td key={key} className="num">{fmtAcct(row.v[key])}</td> : <td key={key}></td>;
    }
    if (row.kind === "opening") {
      if (key !== "S") return <td key={key}></td>;
      return (
        <td key={key} className="vs-input">
          <Field type="number" align="right" value={sched.opening}
            onChange={(v) => setCfg({ openingCarryOver: v })} />
          <div className="vs-input-note">
            {sched.openingAuto
              ? <span title={`Closing balance of the ${year - 1} schedule, or 0 when ${year - 1} has no VAT data`}>auto</span>
              : <button className="vs-link" onClick={() => setCfg({ openingCarryOver: null })}>reset to auto</button>}
          </div>
        </td>
      );
    }
    if (key === "V" && row.kind === "quarter") {
      return <td key={key} className="vs-input"><Field type="number" align="right" value={storedPaid(row.q)} onChange={(v) => setPaid(row.q, v)} /></td>;
    }
    if (key === "V" && row.kind === "month") return <td key={key} className="num"></td>;
    return <td key={key} className="num">{fmtAcct(row.v[key])}</td>;
  };

  return (
    <div>
      <SectionHeader icon={Scale} title="VAT Schedule" subtitle="Monthly output and input VAT by tax base, quarter subtotals and settlement, built from the Sales Journal, Purchase Journal (by VAT Type SLSPI Field) and Importation Ledger."
        right={<div className="header-actions">
          <ExportBar exportHook={exportHook} />
          <select className="year-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>{getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>} />
      <ExportStatus status={reportExport.status} />
      <div className="pc-hint"><Info size={13} /> Type the opening input carry-over and the Amount Paid with each 2550Q. Everything else is computed. Excess input VAT shows in parentheses and carries forward.</div>
      <div className="ledger-wrap">
        <div className="table-scroll vs-scroll">
          <table className="ledger-table report-table vs-table">
            <thead>
              <tr>
                <th rowSpan={2} className="vs-sticky">Month</th>
                <th colSpan={2} className="vs-grp vs-grp-sales">Vatable Sales</th><th className="vs-grp">VAT Exempt Sales</th><th className="vs-grp">Zero Rated Sales</th>
                <th rowSpan={2} className="num-head">Total Sales</th><th rowSpan={2} className="num-head">Total Output VAT</th>
                <th colSpan={2} className="vs-grp vs-grp-purch">Other Than Capital Goods</th><th colSpan={2} className="vs-grp vs-grp-purch">Domestic Services</th>
                <th colSpan={2} className="vs-grp vs-grp-cap">Capital Goods</th><th colSpan={2} className="vs-grp vs-grp-cap">Importations</th>
                <th rowSpan={2} className="num-head">Total Purchases</th><th rowSpan={2} className="num-head">Total Input VAT</th>
                <th rowSpan={2} className="num-head">Input Carry-Over</th><th rowSpan={2} className="num-head vs-wrap">Input Allocable to Exempt Sales</th>
                <th rowSpan={2} className="num-head">Payable / (Excess)</th><th rowSpan={2} className="num-head">Amount Paid</th><th rowSpan={2} className="num-head">VAT Payable</th>
              </tr>
              <tr>
                {["Tax Base", "Output VAT", "Tax Base", "Tax Base", "Tax Base", "Input VAT", "Tax Base", "Input VAT", "Tax Base", "Input VAT", "Tax Base", "Input VAT"]
                  .map((h, i) => <th key={i} className="num-head">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className={row.kind === "quarter" ? "vs-quarter" : row.kind === "total" ? "vs-total" : row.kind === "opening" ? "vs-opening" : row.kind === "cm" ? "vs-cm" : ""}>
                  <td className="vs-sticky">{row.kind === "cm"
                    ? <button className="vs-link vs-cm-link" onClick={() => onNavigate && onNavigate("creditmemos")} title="Open the Credit Memos register">Less: Sales returns / allowances (credit memos)</button>
                    : <>{row.label}{row.kind === "opening" ? ` (${year - 1})` : ""}</>}</td>
                  {VS_COLS.map(([, key]) => cell(row, key))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <VatTieOut data={data} setData={setData} postings={postings} sched={sched} year={year} onNavigate={onNavigate} />
    </div>
  );
}

/* ============================== VAT SCHEDULE — GL TIE-OUT BY PERIOD ============================== */
// The year-level comparison (schedule Total Output VAT vs 2200 credit − debit, Total Input VAT vs
// 1400 debit − credit) generalized to any date range. Schedule figures come straight from the
// schedule's own month buckets (computeVatSchedule), so the 12 months always add up to the year.

const VT_PERIOD_OPTIONS = [
  { key: "Y", label: "Full year" },
  ...[0, 1, 2, 3].map((q) => ({ key: "Q" + q, label: "Q" + (q + 1) })),
  ...MONTHS.map((m, i) => ({ key: "M" + i, label: m })),
];
function vatPeriod(year, key) {
  if (key && key[0] === "M") { const m = Number(key.slice(1)); return { key, months: [m], start: new Date(year, m, 1), end: monthEnd(year, m), label: `${MONTHS[m]} ${year}` }; }
  if (key && key[0] === "Q") { const q = Number(key.slice(1)); return { key, months: [q * 3, q * 3 + 1, q * 3 + 2], start: new Date(year, q * 3, 1), end: monthEnd(year, q * 3 + 2), label: `Q${q + 1} ${year}` }; }
  return { key: "Y", months: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], start: new Date(year, 0, 1), end: monthEnd(year, 11), label: `${year}` };
}
// GL side of the comparison for a date range — the same rule the year box has always used.
function vatGlForRange(postings, start, end) {
  let output = 0, input = 0;
  postings.forEach((p) => {
    if (!inRange(p.date, start, end)) return;
    if (p.code === "2200") output += p.credit - p.debit;
    if (p.code === "1400") input += p.debit - p.credit;
  });
  return { output: round2(output), input: round2(input) };
}
function vatTieOutFor(sched, postings, year, key) {
  const per = vatPeriod(year, key);
  const src = per.key === "Y" ? sched.total : null;
  const schedOut = round2(src ? src.totalOutputVat : per.months.reduce((a, m) => a + sched.months[m].totalOutputVat, 0));
  const schedIn = round2(src ? src.totalInputVat : per.months.reduce((a, m) => a + sched.months[m].totalInputVat, 0));
  const gl = vatGlForRange(postings, per.start, per.end);
  const outDiff = round2(schedOut - gl.output), inDiff = round2(schedIn - gl.input);
  return { ...per, schedOut, schedIn, glOut: gl.output, glIn: gl.input, outDiff, inDiff, ties: Math.abs(outDiff) < 0.01 && Math.abs(inDiff) < 0.01 };
}

const VT_REASONS = {
  1: "Manual General Journal entry",
  2: "Exempt / Zero-Rated / Non-VAT transaction that posted VAT",
  3: "VAT Type with a blank SLSPI field",
  4: "Other / unmatched GL line",
  5: "Importation VAT not in the GL",
  6: "Schedule line with no GL posting",
};
const VT_SCHED_PURCHASE_FIELDS = ["Other than capital goods", "Services", "Capital goods"];

// Line-level trace for a date range: every schedule source line and every 2200 / 1400 posting, keyed
// by the transaction they come from. Lines where schedule ≠ GL are the ones behind the difference.
function vatTieOutLines(data, postings, start, end) {
  const inP = (d) => inRange(d, start, end);
  const sides = { output: new Map(), input: new Map() };
  const get = (side, key, base) => {
    const m = sides[side];
    if (!m.has(key)) m.set(key, { key, side, sched: 0, gl: 0, glDebit: 0, glCredit: 0, ...base });
    return m.get(key);
  };
  (data.sales || []).forEach((r) => {
    const v = num(r.outputVat);
    if (!v || !inP(r.date)) return;
    get("output", "sales:" + r.id, { date: r.date, source: "Sales Journal", ref: r.siNo, party: r.customer, tin: r.tin, vatType: r.vatType || "", journalKey: "sales", rowId: r.id }).sched += v;
  });
  (data.purchases || []).forEach((r) => {
    if (!VT_SCHED_PURCHASE_FIELDS.includes(purchaseSlspiField(data, r))) return;
    const v = num(r.inputVat);
    if (!v || !inP(r.date)) return;
    get("input", "purchases:" + r.id, { date: r.date, source: "Purchase Journal", ref: r.invNo, party: r.supplier, tin: r.tin, vatType: r.vatType || "", journalKey: "purchases", rowId: r.id }).sched += v;
  });
  (data.importation || []).forEach((r) => {
    const v = num(r.vatPaid);
    if (!v || !inP(r.date) || r.vatStatus === "VAT not creditable") return;
    get("input", "importation:" + r.id, { date: r.date, source: "Importation Ledger", ref: r.importEntryNo, party: r.supplier, tin: "", vatType: "Importation", journalKey: "importation", rowId: r.id, importationId: r.id }).sched += v;
  });
  (data.generalJournal || []).forEach((jv) => {
    // Posted credit memos are schedule transactions, not manual entries (see Credit Memos).
    if (!jv.creditMemoId || !inP(jv.date)) return;
    (jv.lines || []).forEach((l) => {
      if (l.account !== "2200") return;
      const v = num(l.credit) - num(l.debit);
      if (v) get("output", "generaljournal:" + jv.id, { date: jv.date, source: "Credit Memo", ref: jv.creditMemoNo || jv.jvNo, party: jv.customer || "", tin: jv.customerTin || "", vatType: (l.vatType || ""), journalKey: "generaljournal", rowId: jv.id, creditMemoId: jv.creditMemoId, origInvoice: jv.origInvoiceNo }).sched += v;
    });
  });
  const importLink = {};
  ["purchases", "disbursements"].forEach((k) => (data[k] || []).forEach((x) => { if (x.importationId) importLink[k + ":" + x.id] = x.importationId; }));
  (data.generalJournal || []).forEach((jv) => { if (jv.importationId && !jv.receiptOfGoods) importLink["generaljournal:" + jv.id] = jv.importationId; });
  postings.forEach((p) => {
    if ((p.code !== "2200" && p.code !== "1400") || !inP(p.date)) return;
    const side = p.code === "2200" ? "output" : "input";
    const amt = side === "output" ? p.credit - p.debit : p.debit - p.credit;
    // A linked importation entry carries the importation's key, so its 1400 line matches the ledger row.
    let key = p.journalKey + ":" + p.rowId;
    if (side === "input" && importLink[key]) key = "importation:" + importLink[key];
    const it = get(side, key, { date: p.date, source: p.source, ref: p.ref, party: p.party, desc: p.desc, journalKey: p.journalKey, rowId: p.rowId });
    it.gl += amt; it.glDebit += p.debit; it.glCredit += p.credit;
    if (!it.desc) it.desc = p.desc;
  });

  const classify = (it) => {
    if (it.sched === 0) {
      if (it.journalKey === "generaljournal") return 1;
      if (it.journalKey === "purchases") {
        const r = (data.purchases || []).find((x) => x.id === it.rowId);
        const field = r ? purchaseSlspiField(data, r) : "";
        it.vatType = r ? r.vatType || "" : "";
        if (/exempt|zero|non[- ]?vat/i.test(`${it.vatType} ${field}`)) return 2;
        if (!field) return 3;
      }
      return 4;
    }
    if (it.gl === 0) return it.journalKey === "importation" ? 5 : 6;
    return 4;
  };
  const out = {};
  ["output", "input"].forEach((side) => {
    out[side] = [...sides[side].values()]
      .map((it) => ({ ...it, sched: round2(it.sched), gl: round2(it.gl), diff: round2(it.sched - it.gl) }))
      .filter((it) => Math.abs(it.diff) >= 0.005)
      .map((it) => ({ ...it, reason: classify(it) }))
      .sort((a, b) => a.reason - b.reason || (parseAppDate(a.date) || 0) - (parseAppDate(b.date) || 0));
  });
  return out;
}
function groupByReason(lines) {
  const groups = [];
  [1, 2, 3, 4, 5, 6].forEach((r) => {
    const ls = lines.filter((l) => l.reason === r);
    if (ls.length) groups.push({ reason: r, label: VT_REASONS[r], lines: ls, subtotal: round2(ls.reduce((a, l) => a + l.diff, 0)) });
  });
  return groups;
}

async function exportVatTieOutExcel(data, tie, lines, monthly) {
  const wb = await newWorkbook();
  const c = data.company || {};
  const generated = new Date().toLocaleString("en-US");
  const sum = wb.addWorksheet("Summary");
  const groupsOut = groupByReason(lines.output), groupsIn = groupByReason(lines.input);
  const unexplained = (diff, gs) => round2(diff - gs.reduce((a, g) => a + g.subtotal, 0));
  writeBlock(sum, [
    { cells: [c.registeredName || c.name || "Client"], bold: true },
    { cells: [`TIN: ${c.tin || "—"}`] },
    { cells: [`VAT Schedule — General Ledger tie-out — ${tie.key === "Y" ? `Full year ${tie.label}` : tie.label}`] },
    { cells: [`Generated ${generated} by ${currentUserLabel()}`] },
    { cells: [] },
    { cells: ["", "Schedule", "General Ledger", "Difference"], bold: true, fill: "gray" },
    { cells: ["Output VAT vs 2200 (credit − debit)", tie.schedOut, tie.glOut, tie.outDiff] },
    { cells: ["Input VAT vs 1400 (debit − credit)", tie.schedIn, tie.glIn, tie.inDiff] },
    { cells: [] },
    { cells: ["Difference by reason", "Output VAT – 2200", "Input VAT – 1400"], bold: true, fill: "gray" },
    ...[1, 2, 3, 4, 5, 6].map((r) => ({ cells: [VT_REASONS[r], (groupsOut.find((g) => g.reason === r) || {}).subtotal || 0, (groupsIn.find((g) => g.reason === r) || {}).subtotal || 0] })),
    { cells: ["Unexplained", unexplained(tie.outDiff, groupsOut), unexplained(tie.inDiff, groupsIn)] },
  ]);
  sum.getColumn(1).width = 58; [2, 3, 4].forEach((i) => { sum.getColumn(i).width = 18; });

  const cols = [
    { header: "Date", type: "date" }, { header: "Source", type: "text" }, { header: "Ref No.", type: "text" },
    { header: "Customer / Payee", type: "text" }, { header: "TIN", type: "text" }, { header: "VAT Type", type: "text" },
    { header: "Account", type: "text" }, { header: "Debit", type: "num" }, { header: "Credit", type: "num" },
    { header: "Net Amount (Sched − GL)", type: "num" }, { header: "Reason", type: "text" },
  ];
  const sheet = (name, side, acct) => {
    const gs = groupByReason(lines[side]);
    addReportSheet(wb, name, {
      headerLines: [c.registeredName || c.name || "Client", `${name} — ${tie.label}`],
      columns: cols, labelCol: 6,
      groups: gs.map((g) => ({ title: g.label, subtotalLabel: `Subtotal — ${g.label}`,
        rows: g.lines.map((l) => [l.date, l.source, l.ref || "", l.party || "", l.tin || "", l.vatType || "", acct, l.glDebit || null, l.glCredit || null, l.diff, g.label]) })),
      grandTotalLabel: "Total difference",
      emptyMessage: "No differences for this period",
    });
  };
  sheet("Output VAT – 2200", "output", "2200");
  sheet("Input VAT – 1400", "input", "1400");

  if (tie.key !== "Y" && tie.key[0] !== "Q") { /* month: no breakdown sheet */ }
  else {
    const ms = tie.months;
    const qs = [...new Set(ms.map((m) => Math.floor(m / 3)))];
    addReportSheet(wb, "Monthly breakdown", {
      headerLines: [c.registeredName || c.name || "Client", `Monthly breakdown — ${tie.label}`],
      columns: [{ header: "Month", type: "text" }, { header: "Output VAT (Schedule)", type: "num" }, { header: "2200 (GL)", type: "num" }, { header: "Difference", type: "num" },
        { header: "Input VAT (Schedule)", type: "num" }, { header: "1400 (GL)", type: "num" }, { header: "Difference", type: "num" }],
      labelCol: 0,
      groups: qs.map((q) => ({ subtotalLabel: `Q${q + 1} subtotal`,
        rows: [0, 1, 2].map((k) => monthly[q * 3 + k]).map((t) => [MONTHS[t.months[0]], t.schedOut, t.glOut, t.outDiff, t.schedIn, t.glIn, t.inDiff]) })),
      grandTotalLabel: "Total",
    });
  }
  const fname = safeFilename(`${c.name || c.registeredName || "Client"} - VAT GL Tie-out - ${tie.key === "Y" ? `Full year ${tie.label}` : tie.label}`) + ".xlsx";
  await downloadWorkbook(wb, fname);
}

function VatTieOut({ data, setData, postings, sched, year, onNavigate }) {
  const lock = React.useContext(LockPeriodContext);
  const [periodKey, setPeriodKey] = useState("Y");
  const tie = useMemo(() => vatTieOutFor(sched, postings, year, periodKey), [sched, postings, year, periodKey]);
  const yearTie = useMemo(() => vatTieOutFor(sched, postings, year, "Y"), [sched, postings, year]);
  const monthly = useMemo(() => MONTHS.map((_, m) => vatTieOutFor(sched, postings, year, "M" + m)), [sched, postings, year]);
  const quarterly = useMemo(() => [0, 1, 2, 3].map((q) => vatTieOutFor(sched, postings, year, "Q" + q)), [sched, postings, year]);
  const [showMonthly, setShowMonthly] = useState(null); // null = follow the default (expanded when the year doesn't tie)
  const monthlyOpen = showMonthly == null ? !yearTie.ties : showMonthly;
  const drillRef = useRef(null);
  const [focusDrill, setFocusDrill] = useState(0);

  // Dev check: the 12 months must add up to the full-year figures exactly.
  useEffect(() => {
    const so = round2(monthly.reduce((a, t) => a + t.outDiff, 0)), si = round2(monthly.reduce((a, t) => a + t.inDiff, 0));
    if (Math.abs(so - yearTie.outDiff) >= 0.01 || Math.abs(si - yearTie.inDiff) >= 0.01) {
      console.warn("[VAT tie-out] monthly differences don't add up to the full year", { so, si, year: yearTie });
    }
  }, [monthly, yearTie]);

  const lines = useMemo(() => vatTieOutLines(data, postings, tie.start, tie.end), [data, postings, tie.start, tie.end]);
  const showDrill = tie.key !== "Y" && !tie.ties;
  const [sel, setSel] = useState(() => new Set());
  useEffect(() => { setSel(new Set()); }, [periodKey, year]);
  const toggle = (k) => setSel((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  // Modals: { kind: "gj", initial, title, onSubmit } | { kind: "purchases"|"sales"|"disbursements"|"receipts", rows } | { kind: "confirm", ... }
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const pendingToast = useRef(null);
  const toastTimer = useRef(null);
  useEffect(() => {
    const p = pendingToast.current;
    if (!p) return;
    pendingToast.current = null;
    const t = vatTieOutFor(sched, postings, year, p.periodKey);
    const left = p.side === "output" ? t.outDiff : t.inDiff;
    setToast(`${p.verb} — ${t.label} ${p.side === "output" ? "Output" : "Input"} VAT difference now ${fmtParen(left)}`);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, [sched, postings, year]);
  const afterSave = (side, verb = "Adjustment posted") => { pendingToast.current = { side, verb, periodKey }; };

  const periodLocked = isDateLocked(toMDY(`${pad2(tie.end.getMonth() + 1)}/${pad2(tie.end.getDate())}/${tie.end.getFullYear()}`), lock);
  const lockTip = lock ? `The books are locked through ${lockLabel(lock)} — move the lock period in Settings to make changes.` : "";
  const endMDY = `${pad2(tie.end.getMonth() + 1)}/${pad2(tie.end.getDate())}/${tie.end.getFullYear()}`;
  const vatAcct = (side) => (side === "output" ? "2200" : "1400");
  // Line on the VAT account that closes `diff` (Schedule − GL) for that side.
  const closingLine = (side, diff) => {
    const up = side === "input" ? diff > 0 : diff < 0; // debit when the GL figure must rise on 1400 / fall on 2200
    const amt = round2(Math.abs(diff));
    return { account: vatAcct(side), debit: up ? amt : 0, credit: up ? 0 : amt };
  };

  const openAdjusting = (items) => {
    const side = items[0].side;
    const refs = items.map((l) => l.ref || l.source).filter(Boolean);
    setModal({
      kind: "gj", title: "Create adjusting entry", submitLabel: "Post adjusting entry", side,
      initial: {
        date: endMDY,
        particulars: `VAT tie-out adjustment – ${tie.label} – ref ${refs.join(", ")}`,
        lines: [...items.map((l) => closingLine(l.side, l.diff)), { account: "", debit: 0, credit: 0 }],
      },
      onSubmit: (jv) => { setData((d) => ({ ...d, generalJournal: [...d.generalJournal, jv] })); afterSave(side); setModal(null); setSel(new Set()); },
    });
  };
  // Same create-linked-entry function the Importation Ledger uses (CDJ, or PJ through a broker).
  const openPostImportation = (l) => {
    const r = (data.importation || []).find((x) => x.id === l.rowId);
    if (!r) return;
    setModal({ kind: "importation", row: r, side: "input" });
  };
  const openEditGj = (l) => {
    const jv = data.generalJournal.find((x) => x.id === l.rowId);
    if (!jv) return;
    setModal({
      kind: "gj", title: `Edit ${jv.jvNo || "Journal Voucher"}`, submitLabel: "Save changes", side: l.side, initial: jv,
      onSubmit: (nv) => { setData((d) => ({ ...d, generalJournal: d.generalJournal.map((x) => (x.id === jv.id ? { ...x, ...nv, id: x.id } : x)) })); afterSave(l.side, "Entry saved"); setModal(null); },
    });
  };
  const reverseGj = (l) => {
    const jv = data.generalJournal.find((x) => x.id === l.rowId);
    if (!jv) return;
    setModal({
      kind: "confirm", title: `Reverse ${jv.jvNo || "entry"}`, confirmLabel: "Create reversing entry",
      message: `Create a General Journal entry dated ${jv.date} that reverses ${jv.jvNo || "this entry"} (debits and credits swapped)?`,
      onConfirm: () => {
        setData((d) => ({ ...d, generalJournal: [...d.generalJournal, {
          id: uid(), jvNo: suggestNextJvNo(d.generalJournal, jv.date), date: jv.date,
          particulars: `Reversal of ${jv.jvNo || "entry"} – ${jv.particulars || ""}`.trim(),
          lines: (jv.lines || []).map((x) => ({ id: uid(), account: x.account, debit: num(x.credit), credit: num(x.debit) })),
        }] }));
        afterSave(l.side, "Reversing entry posted");
        setModal(null);
      },
    });
  };
  const SRC_CFG = { purchases: ["purchases", "invNo", "supplier"], sales: ["sales", "siNo", "customer"], disbursements: ["disbursements", "cvNo", "vendor"], receipts: ["receipts", "orNo", "from"] };
  const openEditTxn = (l) => {
    if (l.journalKey === "generaljournal") return openEditGj(l);
    if (l.journalKey === "importation") { onNavigate && onNavigate("importation"); return; }
    const cfg = SRC_CFG[l.journalKey];
    if (!cfg) return;
    const row = (data[cfg[0]] || []).find((r) => r.id === l.rowId);
    if (!row) return;
    setModal({ kind: l.journalKey, rows: findEntryGroup(data[cfg[0]], row, cfg[1], cfg[2]), side: l.side });
  };
  const fixVatType = (l) => {
    setModal({
      kind: "confirm", title: "Fix VAT Type setup", confirmLabel: "Open VAT Types",
      message: `“${l.vatType || "This VAT Type"}” has a blank SLSPI Field, so its input VAT posts to 1400 but stays out of the schedule. Changing the VAT Type affects every transaction that uses it.`,
      onConfirm: () => { setModal(null); onNavigate && onNavigate("vattypes"); },
    });
  };
  const lineLocked = (l) => periodLocked || isDateLocked(l.date, lock);
  const actionsFor = (l) => {
    const dis = lineLocked(l);
    const B = (label, fn, extra) => <button key={label} className="io-btn vt-act" disabled={dis} title={dis ? lockTip : extra} onClick={() => fn(l)}>{label}</button>;
    const acts = [];
    if (l.reason === 1) acts.push(B("Edit entry", openEditGj), B("Reverse", reverseGj));
    else if (l.reason === 2) acts.push(B("Edit transaction", openEditTxn));
    else if (l.reason === 3) acts.push(B("Edit transaction", openEditTxn), B("Fix VAT Type setup", fixVatType, "Affects every transaction using this VAT Type"));
    else if (l.reason === 4) acts.push(B("Edit entry", openEditTxn));
    else if (l.reason === 5) acts.push(B("Post to GL", openPostImportation));
    else if (l.reason === 6) acts.push(B("Edit transaction", openEditTxn));
    acts.push(B("Create adjusting entry", (x) => openAdjusting([x])));
    return acts;
  };

  const goPeriod = (key, drill) => { setPeriodKey(key); if (drill) setFocusDrill((n) => n + 1); };
  useEffect(() => {
    if (!focusDrill || !drillRef.current) return;
    const first = drillRef.current.querySelector(".vt-group");
    (first || drillRef.current).scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusDrill, periodKey]);

  const allLines = [...lines.output, ...lines.input];
  const selected = allLines.filter((l) => sel.has(l.key));
  const exportLines = sel.size ? { output: lines.output.filter((l) => sel.has(l.key)), input: lines.input.filter((l) => sel.has(l.key)) } : lines;
  const [exporting, setExporting] = useState(false);
  const runExport = async () => {
    setExporting(true); await nextFrame();
    try { await exportVatTieOutExcel(data, tie, exportLines, monthly); }
    catch (e) { console.error(e); setToast("Couldn't generate the Excel file."); }
    setExporting(false);
  };

  const D = (v) => (Math.abs(v) >= 0.01
    ? <span className="vt-diff"><AlertTriangle size={11} /> {fmtParen(v)}</span>
    : <span className="vt-zero">0.00</span>);
  const monthRow = (t, m) => {
    const bad = !t.ties;
    return (
      <tr key={"m" + m} className={"vt-mrow" + (bad ? " bad" : "") + (periodKey === "M" + m ? " current" : "")} onClick={() => goPeriod("M" + m, bad)}>
        <td>{MONTHS[m]}</td>
        <td className="num">{fmtPlain(t.schedOut)}</td><td className="num">{fmtPlain(t.glOut)}</td><td className="num">{D(t.outDiff)}</td>
        <td className="num">{fmtPlain(t.schedIn)}</td><td className="num">{fmtPlain(t.glIn)}</td><td className="num">{D(t.inDiff)}</td>
        <td>{bad && <button className="io-btn vt-view" onClick={(e) => { e.stopPropagation(); goPeriod("M" + m, true); }}>View transactions with difference</button>}</td>
      </tr>
    );
  };
  const qRow = (t, q) => (
    <tr key={"q" + q} className={"vt-qrow" + (!t.ties ? " bad" : "") + (periodKey === "Q" + q ? " current" : "")} onClick={() => goPeriod("Q" + q, !t.ties)}>
      <td>Q{q + 1} subtotal</td>
      <td className="num">{fmtPlain(t.schedOut)}</td><td className="num">{fmtPlain(t.glOut)}</td><td className="num">{D(t.outDiff)}</td>
      <td className="num">{fmtPlain(t.schedIn)}</td><td className="num">{fmtPlain(t.glIn)}</td><td className="num">{D(t.inDiff)}</td>
      <td>{!t.ties && <button className="io-btn vt-view" onClick={(e) => { e.stopPropagation(); goPeriod("Q" + q, true); }}>View transactions with difference</button>}</td>
    </tr>
  );

  const sideBlock = (side, title, diff) => {
    const gs = groupByReason(lines[side]);
    const unexplained = round2(diff - gs.reduce((a, g) => a + g.subtotal, 0));
    const glOnly = gs.filter((g) => g.reason <= 4), schedOnly = gs.filter((g) => g.reason >= 5);
    const renderGroups = (list) => list.map((g) => (
      <div key={g.reason} className={"vt-group" + (Math.abs(g.subtotal) >= 0.01 ? " nonzero" : "")}>
        <table className="ledger-table vt-lines">
          <thead><tr>
            <th style={{ width: 28 }}></th><th style={{ width: 90 }}>Date</th><th style={{ width: 130 }}>Source</th><th style={{ width: 100 }}>Ref No.</th>
            <th>Description / Payee</th><th style={{ width: 150 }}>VAT Type</th><th className="num-head" style={{ width: 120 }}>Amount (Sched − GL)</th><th>Actions</th>
          </tr></thead>
          <tbody>
            <tr className="vt-reason"><td colSpan={8}>{g.reason}. {g.label}</td></tr>
            {g.lines.map((l) => (
              <tr key={l.key} className={sel.has(l.key) ? "row-selected" : ""}>
                <td className="text-center"><input type="checkbox" className="row-check" checked={sel.has(l.key)} onChange={() => toggle(l.key)} disabled={lineLocked(l)} /></td>
                <td>{l.date}</td><td>{l.source}{l.origInvoice ? <div className="vt-sub">re Invoice {l.origInvoice}</div> : null}</td>
                <td>{l.ref || "—"}</td>
                <td><div className="vt-desc" title={[l.party, l.desc].filter(Boolean).join(" — ")}>{[l.party, l.desc].filter(Boolean).join(" — ") || "—"}</div></td>
                <td>{l.vatType || "—"}</td>
                <td className="num">{fmtParen(l.diff)}</td>
                <td><div className="vt-actions">{actionsFor(l)}</div></td>
              </tr>
            ))}
            <tr className="vt-subtotal"><td colSpan={6}>Subtotal — {g.label}</td><td className="num">{fmtParen(g.subtotal)}</td><td></td></tr>
          </tbody>
        </table>
      </div>
    ));
    return (
      <div className="vt-side">
        <div className="vt-side-head"><strong>{title}</strong><span>Difference {fmtParen(diff)}</span></div>
        {!gs.length && Math.abs(diff) < 0.01 && <div className="vt-empty">Ties for {tie.label}.</div>}
        {glOnly.length > 0 && <div className="vt-sub-title">What's in the GL but not in the schedule</div>}
        {renderGroups(glOnly)}
        {schedOnly.length > 0 && <div className="vt-sub-title">In the schedule but not in the GL</div>}
        {renderGroups(schedOnly)}
        {Math.abs(unexplained) >= 0.01 && <div className="vt-unexplained">Unexplained: {fmtParen(unexplained)}</div>}
      </div>
    );
  };

  const draftCMs = (data.creditMemos || []).filter((cm) => cm.status !== "Posted" && inRange(cm.date, tie.start, tie.end));

  return (
    <div className={"vs-check " + (tie.ties ? "ok" : "warn")}>
      <div className="vs-check-head vt-head">
        <span className="vt-title">{tie.ties ? <><Check size={14} /> Ties to the General Ledger</> : <><Info size={14} /> Doesn't tie to the General Ledger</>}{tie.key !== "Y" && <> — {tie.label}</>}</span>
        <label className="vt-period">Period:
          <select className="io-select" value={periodKey} onChange={(e) => setPeriodKey(e.target.value)}>
            {VT_PERIOD_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
      </div>
      <div className="vs-check-grid">
        <span></span><span className="vs-check-col">Schedule</span><span className="vs-check-col">General Ledger</span><span className="vs-check-col">Difference</span>
        <span>Total Output VAT vs 2200 (credit − debit)</span><span className="num">{fmtPlain(tie.schedOut)}</span><span className="num">{fmtPlain(tie.glOut)}</span><span className="num">{fmtParen(tie.outDiff)}</span>
        <span>Total Input VAT vs 1400 (debit − credit)</span><span className="num">{fmtPlain(tie.schedIn)}</span><span className="num">{fmtPlain(tie.glIn)}</span><span className="num">{fmtParen(tie.inDiff)}</span>
      </div>
      {tie.key === "Y" && !tie.ties && (
        <div className="vs-check-causes">
          Likely causes: manual General Journal entries to 2200 / 1400; input VAT on Exempt, Zero-Rated or Non-VAT purchases, or on a VAT Type with a blank SLSPI Field (they post to 1400 but aren't in the schedule); importation VAT not yet posted to the books; or entries dated outside {year}. Use the monthly breakdown to find the month.
        </div>
      )}

      <div className="vt-monthly">
        <button className="vt-toggle" onClick={() => setShowMonthly(!monthlyOpen)}><ChevronDown size={14} className={monthlyOpen ? "" : "vt-rot"} /> Monthly breakdown</button>
        {monthlyOpen && (
          <div className="table-scroll vt-mscroll">
            <table className="ledger-table vt-mtable">
              <thead><tr>
                <th>Month</th><th className="num-head">Output VAT (Schedule)</th><th className="num-head">2200 (GL)</th><th className="num-head">Difference</th>
                <th className="num-head">Input VAT (Schedule)</th><th className="num-head">1400 (GL)</th><th className="num-head">Difference</th><th></th>
              </tr></thead>
              <tbody>
                {[0, 1, 2, 3].flatMap((q) => [...[0, 1, 2].map((k) => monthRow(monthly[q * 3 + k], q * 3 + k)), qRow(quarterly[q], q)])}
                <tr className="vt-trow" onClick={() => goPeriod("Y")}>
                  <td>Total</td>
                  <td className="num">{fmtPlain(yearTie.schedOut)}</td><td className="num">{fmtPlain(yearTie.glOut)}</td><td className="num">{D(yearTie.outDiff)}</td>
                  <td className="num">{fmtPlain(yearTie.schedIn)}</td><td className="num">{fmtPlain(yearTie.glIn)}</td><td className="num">{D(yearTie.inDiff)}</td><td></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(showDrill || tie.key !== "Y") && (
        <div className="vt-drill" ref={drillRef}>
          <div className="vt-drill-head">
            <h4>{showDrill ? `What's behind the difference — ${tie.label}` : `Transaction details — ${tie.label}`}</h4>
            <div className="io-toolbar">
              {showDrill && <button className="io-btn accent" onClick={() => setFocusDrill((n) => n + 1)}>View transactions with difference</button>}
              <button className="io-btn" onClick={runExport} disabled={exporting}>{exporting ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} Export to Excel</button>
            </div>
          </div>
          {draftCMs.length > 0 && (
            <div className="vt-info"><Info size={13} /> Draft credit memos not yet posted: {draftCMs.length}, {fmtPlain(draftCMs.reduce((a, cm) => a + computeCreditMemo(cm, data).totalVat, 0))} VAT.
              {onNavigate && <button className="vs-link" onClick={() => onNavigate("creditmemos")}>Post them</button>}</div>
          )}
          {sel.size > 0 && (
            <div className="selection-bar">
              {sel.size} selected
              <div className="selection-actions">
                <button className="io-btn accent" disabled={new Set(selected.map((l) => l.side)).size > 1}
                  title={new Set(selected.map((l) => l.side)).size > 1 ? "Select lines from one side (Output or Input) at a time" : undefined}
                  onClick={() => openAdjusting(selected)}>Create one adjusting entry for selected</button>
              </div>
              <button className="io-btn" onClick={() => setSel(new Set())}>Clear</button>
            </div>
          )}
          {showDrill ? (
            <>
              {sideBlock("output", "Output VAT – 2200", tie.outDiff)}
              {sideBlock("input", "Input VAT – 1400", tie.inDiff)}
            </>
          ) : <div className="vt-empty">No differences for {tie.label} — the schedule ties to the General Ledger.</div>}
        </div>
      )}

      {modal && modal.kind === "gj" && (
        <JournalVoucherModal data={data} initial={modal.initial} title={modal.title} submitLabel={modal.submitLabel}
          onCancel={() => setModal(null)} onSubmit={modal.onSubmit} />
      )}
      {modal && modal.kind === "importation" && (
        <ImportationEntryModal data={data} initial={modal.row} onCancel={() => setModal(null)}
          onSubmit={(row) => { setData((d) => applyImportation(d, row)); afterSave("input", "Importation posted"); setModal(null); }} />
      )}
      {modal && modal.kind === "confirm" && (
        <ConfirmModal title={modal.title} message={modal.message} confirmLabel={modal.confirmLabel} onCancel={() => setModal(null)} onConfirm={modal.onConfirm} />
      )}
      {modal && modal.kind === "purchases" && (
        <PurchaseEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, purchases: replaceEntryRows(d.purchases, modal.rows.map((r) => r.id), rows) })); afterSave(modal.side, "Transaction saved"); setModal(null); }} />
      )}
      {modal && modal.kind === "sales" && (
        <SalesEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, sales: replaceEntryRows(d.sales, modal.rows.map((r) => r.id), rows) })); afterSave(modal.side, "Transaction saved"); setModal(null); }} />
      )}
      {modal && modal.kind === "disbursements" && (
        <DisbEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, disbursements: replaceEntryRows(d.disbursements, modal.rows.map((r) => r.id), rows) })); afterSave(modal.side, "Transaction saved"); setModal(null); }} />
      )}
      {modal && modal.kind === "receipts" && (
        <ReceiptEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
          onSubmit={(rows) => { setData((d) => ({ ...d, receipts: replaceEntryRows(d.receipts, modal.rows.map((r) => r.id), rows) })); afterSave(modal.side, "Transaction saved"); setModal(null); }} />
      )}
      {toast && (
        <div className="vt-toast" role="status"><Check size={15} /><span>{toast}</span>
          <button className="modal-close" onClick={() => setToast(null)}><X size={14} /></button></div>
      )}
    </div>
  );
}

/* ============================== EWT SCHEDULE ============================== */
// Mirrors the user's EWT_sched_SAMPLE.xlsx: tax base and EWT per rate group by month, quarter
// subtotals, a TOTAL row, the settlement block (paid / payable / filing details), and a Summary per
// ATC. Figures come from ewtSourceRows (the QAP's own source rows). Only the settlement block is typed,
// stored in data.ewtSchedule[year][monthIdx]. A monitoring tool: it doesn't generate 0619-E / 1601-EQ.

const EWT_QUARTER_LABELS = ["1st Qtr", "2nd Qtr", "3rd Qtr", "4th Qtr"];
const EWT_SUMMARY_FIXED_ATCS = ["WC100", "WC158", "WC160", "WC120", "WI158", "WI160", "WI120", "WI010", "WI011", "WC010", "WC011"];
const ewtGroupHeader = (g) => (g === "Other" ? "Other / unmapped ATC" : g.replace(/ (\d+%)$/, " - $1"));
const atcKey = (code) => String(code || "").trim().toUpperCase();

function ewtGroupOf(atcByCode, code) {
  const g = (atcByCode.get(atcKey(code)) || {}).ewtGroup;
  return EWT_GROUPS.includes(g) ? g : "Other";
}

function computeEwtSchedule(data, year) {
  const atcByCode = new Map((data.atc || []).map((a) => [atcKey(a.code), a]));
  const blank = () => ({ base: Object.fromEntries(EWT_GROUPS.map((g) => [g, 0])), ewt: Object.fromEntries(EWT_GROUPS.map((g) => [g, 0])) });
  const monthly = Array.from({ length: 12 }, blank);
  const perAtc = new Map();
  ewtSourceRows(data).forEach((e) => {
    const d = parseAppDate(e.date);
    if (!d || d.getFullYear() !== year) return;
    const g = ewtGroupOf(atcByCode, e.atc);
    const m = monthly[d.getMonth()];
    m.base[g] += e.taxBase; m.ewt[g] += e.ewt;
    const k = atcKey(e.atc);
    const a = perAtc.get(k) || { taxBase: 0, ewt: 0 };
    a.taxBase += e.taxBase; a.ewt += e.ewt;
    perAtc.set(k, a);
  });
  const cfg = (data.ewtSchedule || {})[year] || {};
  const finish = (o, paid) => {
    const totalBase = EWT_GROUPS.reduce((s, g) => s + o.base[g], 0);
    const totalEwt = EWT_GROUPS.reduce((s, g) => s + o.ewt[g], 0);
    return { ...o, totalBase, totalEwt, paid, payable: totalEwt - paid };
  };
  const months = monthly.map((m, i) => ({ ...finish(m, num((cfg[i] || {}).paid)), idx: i, input: cfg[i] || {} }));
  const sumOf = (rows) => {
    const o = blank();
    rows.forEach((r) => EWT_GROUPS.forEach((g) => { o.base[g] += r.base[g]; o.ewt[g] += r.ewt[g]; }));
    return finish(o, rows.reduce((s, r) => s + r.paid, 0));
  };
  const quarters = [0, 1, 2, 3].map((q) => ({ ...sumOf(months.slice(q * 3, q * 3 + 3)), q }));
  const total = sumOf(quarters);
  // "Other" only shows when it carries an amount, so an ATC without a group is never silently dropped.
  const showOther = months.some((m) => Math.abs(m.base.Other) >= 0.005 || Math.abs(m.ewt.Other) >= 0.005);
  const groups = EWT_GROUPS.filter((g) => g !== "Other" || showOther);
  const codes = [...new Set([...EWT_SUMMARY_FIXED_ATCS, ...perAtc.keys()])].sort();
  const summary = codes.map((code) => ({ code, desc: (atcByCode.get(code) || {}).desc || "", group: ewtGroupOf(atcByCode, code), ...(perAtc.get(code) || { taxBase: 0, ewt: 0 }) }));
  const summaryTotal = summary.reduce((a, r) => ({ taxBase: a.taxBase + r.taxBase, ewt: a.ewt + r.ewt }), { taxBase: 0, ewt: 0 });
  return { year, groups, months, quarters, total, summary, summaryTotal };
}

// Display order: 3 months + quarter row per quarter, then TOTAL.
function ewtScheduleRows(s) {
  const rows = [];
  for (let q = 0; q < 4; q++) {
    for (let k = 0; k < 3; k++) rows.push({ kind: "month", label: MONTHS[q * 3 + k], v: s.months[q * 3 + k] });
    rows.push({ kind: "quarter", label: EWT_QUARTER_LABELS[q], v: s.quarters[q] });
  }
  rows.push({ kind: "total", label: "TOTAL", v: s.total });
  return rows;
}

// Professional-fee transactions recorded while the ATC defaults were swapped keep the old rate/EWT on
// their own row; this lists rows whose rate differs from the (corrected) ATC Reference rate.
function profFeeRateMismatches(data) {
  const refRate = new Map((data.atc || []).map((a) => [atcKey(a.code), num(a.rate)]));
  const out = [];
  const check = (journal, r, party, ref, withheld) => {
    const code = atcKey(r.atc);
    if (!PROF_FEE_ATCS.includes(code) || !refRate.has(code)) return;
    if (Math.abs(num(r.atcRate) - refRate.get(code)) < 1e-9) return;
    out.push({ id: `${journal}:${r.id}`, journal, date: r.date, party, ref, atc: code, rowRate: num(r.atcRate), refRate: refRate.get(code), withheld });
  };
  (data.purchases || []).forEach((r) => check("Purchase Journal", r, r.supplier, r.invNo, num(r.ewt)));
  (data.disbursements || []).forEach((r) => check("Cash Disbursements", r, r.vendor, r.cvNo, num(r.ewt)));
  (data.receipts || []).forEach((r) => check("Cash Receipts", r, r.from, r.orNo, num(r.cwt)));
  return out.sort((a, b) => dateSortKey(a.date) - dateSortKey(b.date) || a.journal.localeCompare(b.journal));
}

function AtcRateReviewNotice({ data, setData }) {
  const rows = useMemo(() => profFeeRateMismatches(data), [data.atc, data.purchases, data.disbursements, data.receipts]);
  const [open, setOpen] = useState(false);
  if (rows.length === 0 || (data.dismissedNotices || {}).atcProfFeeRates) return null;
  const pct = (r) => `${round2(r * 100)}%`;
  const dismiss = () => setData((d) => ({ ...d, dismissedNotices: { ...(d.dismissedNotices || {}), atcProfFeeRates: true } }));
  return (
    <div className="vs-check warn ewt-notice">
      <div className="vs-check-head"><Info size={14} /> Review {rows.length} professional-fee transaction{rows.length === 1 ? "" : "s"} recorded at a different rate than the ATC Reference</div>
      <div className="vs-check-causes">
        The default rates for WI010, WI011, WC010 and WC011 were swapped in earlier versions and have now been corrected. Transactions already entered keep the rate and EWT they were saved with, so check each one below and fix it on its journal page if needed (and any 2307 already issued).
      </div>
      <div className="ewt-notice-actions">
        <button className="io-btn" onClick={() => setOpen((o) => !o)}>{open ? "Hide list" : "Show list"}</button>
        <button className="io-btn" onClick={dismiss}>Dismiss</button>
      </div>
      {open && (
        <div className="table-scroll ewt-notice-table">
          <table className="ledger-table report-table">
            <thead><tr><th>Date</th><th>Journal</th><th>Payee / Payor</th><th>Ref.</th><th>ATC</th><th className="num-head">Row rate</th><th className="num-head">ATC rate now</th><th className="num-head">EWT / CWT on row</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}><td>{r.date || "—"}</td><td>{r.journal}</td><td>{r.party || "—"}</td><td>{r.ref || "—"}</td><td>{r.atc}</td>
                  <td className="num">{pct(r.rowRate)}</td><td className="num">{pct(r.refRate)}</td><td className="num">{fmtPlain(r.withheld)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const ewtDate = (s) => { const d = parseAppDate(s); return d ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) : null; };

async function exportEwtScheduleExcel(data, s) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("EWT");
  const NUMFMT = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)';
  const DATEFMT = "[$-3409]dd-mmm-yy;@";
  const FONT = { name: "Calibri", size: 9 };
  const thin = { style: "thin", color: { argb: "FF000000" } };
  const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
  const QFILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFA9D08E" } }; // template: accent 6, 40% tint
  const TFILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC6E0B4" } }; // template: accent 6, 60% tint
  const L = (n) => excelColLetter(n);

  // Column plan (template: A month, B..M six groups, N..O TOTAL, P PAID, Q PAYABLE, R..U filing details).
  // The optional Other pair slots in before TOTAL and shifts everything after it.
  const GROUP_WIDTHS = { "Rentals 5%": [11.82, 12.45], "Goods 1%": [14.54, 11], "Services 2%": [13.82, 10.73], "Professional 5%": [10.54, 10.54],
    "Professional 10%": [10, 10], "Professional 15%": [10.82, 10.45], Other: [11, 11] };
  let col = 2;
  const gCols = s.groups.map((g) => { const c = { g, base: L(col), ewt: L(col + 1) }; col += 2; return c; });
  const tot = { base: L(col), ewt: L(col + 1) }; col += 2;
  const C = { paid: L(col), payable: L(col + 1), dateFiled: L(col + 2), datePaid: L(col + 3), bank: L(col + 4), refNo: L(col + 5) };
  const lastCol = col + 5;
  ws.getColumn(1).width = 13.18;
  gCols.forEach((c) => { const [wb1, we] = GROUP_WIDTHS[c.g]; ws.getColumn(c.base).width = wb1; ws.getColumn(c.ewt).width = we; });
  ws.getColumn(tot.base).width = 14.45; ws.getColumn(tot.ewt).width = 10.73;
  [12.45, 11.27, 10.82, 11, 11, 11].forEach((w, i) => { ws.getColumn(col + i).width = w; });

  const put = (addr, value, opts = {}) => {
    const c = ws.getCell(addr);
    c.value = value;
    c.font = { ...(opts.font || FONT), bold: !!opts.bold };
    if (opts.fmt) c.numFmt = opts.fmt;
    if (opts.border) c.border = BORDER;
    if (opts.fill) c.fill = opts.fill;
    if (opts.align) c.alignment = opts.align;
  };
  const f = (formula, result) => ({ formula, result: round2(result || 0) });
  const HC = { horizontal: "center", vertical: "middle", wrapText: true };

  put("A1", data.company.name || "COMPANY NAME");
  put("A2", `SCHEDULE OF EWT ${s.year}`);
  // Row 4: merged group headers; row 5: sub-headers (template has no row-4 header over PAID..REF. NO.).
  [...gCols.map((c) => [c, ewtGroupHeader(c.g)]), [tot, "TOTAL"]].forEach(([c, label]) => {
    put(`${c.base}4`, label, { bold: true, border: true, align: HC });
    put(`${c.ewt}4`, label, { bold: true, border: true, align: HC });
    ws.mergeCells(`${c.base}4:${c.ewt}4`);
    put(`${c.base}5`, "Tax Base", { bold: true, border: true, align: HC });
    put(`${c.ewt}5`, "EWT", { bold: true, border: true, align: HC });
  });
  put("A5", "Month", { bold: true, border: true, align: HC });
  [["paid", "PAID"], ["payable", "PAYABLE"], ["dateFiled", "DATE FILED"], ["datePaid", "DATE PAID"], ["bank", "BANK"], ["refNo", "REF. NO."]]
    .forEach(([k, label]) => put(`${C[k]}5`, label, { bold: true, border: true, align: HC }));

  // Rows 6..: Jan-Mar, 1st Qtr, ... (the template's prior-year row 6 with wrong rates is dropped).
  const FIRST = 6;
  const monthRow = (i) => FIRST + Math.floor(i / 3) * 4 + (i % 3);
  const qRow = (q) => FIRST + q * 4 + 3;
  const totalRow = FIRST + 16;
  const totalsFormulas = (r) => ({
    base: gCols.map((c) => `${c.base}${r}`).join("+"),
    ewt: gCols.map((c) => `${c.ewt}${r}`).join("+"),
  });
  s.months.forEach((m, i) => {
    const r = monthRow(i);
    const o = { fmt: NUMFMT, border: true };
    put(`A${r}`, MONTHS[i], { border: true });
    gCols.forEach((c) => { put(`${c.base}${r}`, round2(m.base[c.g]), o); put(`${c.ewt}${r}`, round2(m.ewt[c.g]), o); });
    const tf = totalsFormulas(r);
    put(`${tot.base}${r}`, f(tf.base, m.totalBase), o);
    put(`${tot.ewt}${r}`, f(tf.ewt, m.totalEwt), o);
    const paidRaw = m.input.paid;
    put(`${C.paid}${r}`, paidRaw === undefined || paidRaw === "" || paidRaw === null ? null : round2(num(paidRaw)), o);
    put(`${C.payable}${r}`, f(`${tot.ewt}${r}-${C.paid}${r}`, m.payable), o);
    put(`${C.dateFiled}${r}`, ewtDate(m.input.dateFiled), { fmt: DATEFMT, border: true });
    put(`${C.datePaid}${r}`, ewtDate(m.input.datePaid), { fmt: DATEFMT, border: true });
    put(`${C.bank}${r}`, m.input.bank || null, { border: true });
    put(`${C.refNo}${r}`, m.input.refNo || null, { border: true });
  });
  s.quarters.forEach((Q, q) => {
    const r = qRow(q), r1 = monthRow(q * 3), r3 = r1 + 2;
    const o = { fmt: NUMFMT, border: true, fill: QFILL };
    const sum3 = (cl) => `${cl}${r1}+${cl}${r1 + 1}+${cl}${r3}`;
    put(`A${r}`, EWT_QUARTER_LABELS[q], { border: true, fill: QFILL });
    gCols.forEach((c) => { put(`${c.base}${r}`, f(sum3(c.base), Q.base[c.g]), o); put(`${c.ewt}${r}`, f(sum3(c.ewt), Q.ewt[c.g]), o); });
    const tf = totalsFormulas(r);
    put(`${tot.base}${r}`, f(tf.base, Q.totalBase), o);
    put(`${tot.ewt}${r}`, f(tf.ewt, Q.totalEwt), o);
    put(`${C.paid}${r}`, f(`SUM(${C.paid}${r1}:${C.paid}${r3})`, Q.paid), o);
    put(`${C.payable}${r}`, f(`${tot.ewt}${r}-${C.paid}${r}`, Q.payable), o);
    ["dateFiled", "datePaid", "bank", "refNo"].forEach((k) => put(`${C[k]}${r}`, null, { border: true, fill: QFILL }));
  });
  {
    const r = totalRow, T = s.total;
    const o = { fmt: NUMFMT, border: true, fill: TFILL, bold: true, font: { name: "Arial", size: 9 } };
    const qSum = (cl) => [0, 1, 2, 3].map((q) => `${cl}${qRow(q)}`).join("+");
    put(`A${r}`, "TOTAL", { ...o, fmt: undefined });
    gCols.forEach((c) => { put(`${c.base}${r}`, f(qSum(c.base), T.base[c.g]), o); put(`${c.ewt}${r}`, f(qSum(c.ewt), T.ewt[c.g]), o); });
    put(`${tot.base}${r}`, f(qSum(tot.base), T.totalBase), o);
    put(`${tot.ewt}${r}`, f(qSum(tot.ewt), T.totalEwt), o);
    put(`${C.paid}${r}`, f(qSum(C.paid), T.paid), o);
    put(`${C.payable}${r}`, f(`${tot.ewt}${r}-${C.paid}${r}`, T.payable), o);
    ["dateFiled", "datePaid", "bank", "refNo"].forEach((k) => put(`${C[k]}${r}`, null, { border: true, fill: TFILL }));
  }

  // Summary per ATC, below the main table (same relative spacing as the template).
  const sTitle = totalRow + 4, sHead = sTitle + 2, sFirst = sHead + 1, sLast = sFirst + s.summary.length - 1;
  put(`A${sTitle}`, "SUMMARY PER ATC", { bold: true });
  [["A", "ATC"], ["B", "TAX BASE"], ["C", "EWT"], ["D", "DESCRIPTION"]].forEach(([cl, label]) => put(`${cl}${sHead}`, label, { bold: true, border: true, align: HC }));
  s.summary.forEach((a, i) => {
    const r = sFirst + i;
    put(`A${r}`, a.code, { border: true });
    put(`B${r}`, round2(a.taxBase), { fmt: NUMFMT, border: true });
    put(`C${r}`, round2(a.ewt), { fmt: NUMFMT, border: true });
    put(`D${r}`, a.desc, { border: true });
  });
  put(`A${sLast + 1}`, "TOTAL", { bold: true, border: true });
  put(`B${sLast + 1}`, f(`SUM(B${sFirst}:B${sLast})`, s.summaryTotal.taxBase), { fmt: NUMFMT, border: true, bold: true });
  put(`C${sLast + 1}`, f(`SUM(C${sFirst}:C${sLast})`, s.summaryTotal.ewt), { fmt: NUMFMT, border: true, bold: true });

  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: `A1:${L(lastCol)}${sLast + 1}`,
    margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } };
  await saveExcelBuffer(wb, `EWT-Schedule-${s.year}-${todayFileStamp()}.xlsx`);
}

async function exportEwtSchedulePDF(data, s) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(11); doc.setFont(undefined, "bold");
  doc.text(data.company.name || "Your Company Name Inc.", 8, 11);
  doc.setFontSize(9); doc.setFont(undefined, "normal");
  doc.text(`Schedule of EWT ${s.year} — Printed ${todayMDY()}`, 8, 16);
  const head = [
    [{ content: "MONTH", rowSpan: 2 }, ...s.groups.map((g) => ({ content: ewtGroupHeader(g), colSpan: 2 })), { content: "TOTAL", colSpan: 2 },
      ...["PAID", "PAYABLE", "DATE FILED", "DATE PAID", "BANK", "REF. NO."].map((h) => ({ content: h, rowSpan: 2 }))],
    [...s.groups.flatMap(() => ["Tax Base", "EWT"]), "Tax Base", "EWT"],
  ];
  const rows = ewtScheduleRows(s);
  const body = rows.map((row) => {
    const v = row.v, inp = row.kind === "month" ? v.input : {};
    return [row.label, ...s.groups.flatMap((g) => [fmtAcct(v.base[g]), fmtAcct(v.ewt[g])]), fmtAcct(v.totalBase), fmtAcct(v.totalEwt),
      row.kind === "month" && (inp.paid === undefined || inp.paid === "") ? "" : fmtAcct(v.paid), fmtAcct(v.payable),
      inp.dateFiled || "", inp.datePaid || "", inp.bank || "", inp.refNo || ""];
  });
  const numericEnd = 1 + s.groups.length * 2 + 2 + 2; // MONTH + groups + TOTAL + PAID/PAYABLE
  doc.autoTable({
    head, body, startY: 20, margin: { left: 6, right: 6 }, theme: "grid",
    styles: { fontSize: 5.6, cellPadding: 0.8, overflow: "linebreak", lineWidth: 0.1 },
    headStyles: { fillColor: [31, 95, 168], textColor: 255, fontStyle: "bold", halign: "center", valign: "middle" },
    columnStyles: Object.fromEntries(Array.from({ length: numericEnd }, (_, i) => [i, { halign: i === 0 ? "left" : "right" }])),
    didParseCell: (h) => {
      if (h.section !== "body") return;
      const kind = rows[h.row.index].kind;
      if (kind === "quarter") { h.cell.styles.fillColor = [255, 243, 160]; h.cell.styles.fontStyle = "bold"; }
      if (kind === "total") { h.cell.styles.fillColor = [255, 214, 150]; h.cell.styles.fontStyle = "bold"; }
    },
  });
  doc.setFontSize(9); doc.setFont(undefined, "bold");
  let y = doc.lastAutoTable.finalY + 8;
  if (y > 180) { doc.addPage(); y = 14; }
  doc.text("SUMMARY PER ATC", 8, y);
  doc.setFont(undefined, "normal");
  doc.autoTable({
    head: [["ATC", "Description", "Tax Base", "EWT"]],
    body: s.summary.map((a) => [a.code, a.desc, fmtAcct(a.taxBase), fmtAcct(a.ewt)]),
    foot: [["TOTAL", "", fmtAcct(s.summaryTotal.taxBase), fmtAcct(s.summaryTotal.ewt)]],
    startY: y + 3, margin: { left: 6, right: 6 }, tableWidth: 190, theme: "grid",
    styles: { fontSize: 6.5, cellPadding: 1 },
    headStyles: { fillColor: [31, 95, 168], textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: [255, 214, 150], textColor: [61, 38, 0], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 18 }, 2: { halign: "right", cellWidth: 32 }, 3: { halign: "right", cellWidth: 28 } },
  });
  doc.save(`EWT-Schedule-${s.year}-A4-${todayFileStamp()}.pdf`);
}

function EwtSchedulePage({ data, setData, postings, onNavigate }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [periodKey, setPeriodKey] = useState("Y");
  const sched = useMemo(() => computeEwtSchedule(data, year),
    [data.purchases, data.disbursements, data.atc, data.ewtSchedule, year]);
  const rows = ewtScheduleRows(sched);

  const setMonth = (i, patch) => setData((d) => {
    const all = d.ewtSchedule || {};
    const yr = all[year] || {};
    return { ...d, ewtSchedule: { ...all, [year]: { ...yr, [i]: { ...(yr[i] || {}), ...patch } } } };
  });
  // Fills PAID with the row's own EWT (one setData for all months of a quarter).
  const markPaid = (idxs) => setData((d) => {
    const all = d.ewtSchedule || {};
    const yr = { ...(all[year] || {}) };
    idxs.forEach((i) => { yr[i] = { ...(yr[i] || {}), paid: round2(sched.months[i].totalEwt) }; });
    return { ...d, ewtSchedule: { ...all, [year]: yr } };
  });


  const reportExport = useReportExport(() => exportEwtSchedulePDF(data, sched), () => exportEwtScheduleExcel(data, sched));
  const exportHook = { exportPDF: reportExport.exportPDF, exportExcel: reportExport.exportExcel };

  const paidCell = (row) => {
    const v = row.v;
    if (row.kind === "month") {
      const canMark = Math.abs(v.totalEwt) >= 0.005 && Math.abs(v.payable) >= 0.005;
      return (
        <td className="vs-input">
          <Field type="number" align="right" value={v.input.paid ?? ""} onChange={(x) => setMonth(v.idx, { paid: x })} />
          {canMark && <div className="vs-input-note"><button className="vs-link" onClick={() => markPaid([v.idx])} title="Fill PAID with this month's EWT">mark paid in full</button></div>}
        </td>
      );
    }
    const canMark = row.kind === "quarter" && Math.abs(v.payable) >= 0.005 && Math.abs(v.totalEwt) >= 0.005;
    return (
      <td className="num">
        {fmtAcct(v.paid)}
        {canMark && <div className="vs-input-note"><button className="vs-link" onClick={() => markPaid([0, 1, 2].map((k) => v.q * 3 + k))} title="Fill PAID on each month of this quarter with that month's EWT">mark quarter paid</button></div>}
      </td>
    );
  };
  const inputCell = (row, key, type) => {
    if (row.kind !== "month") return <td key={key}></td>;
    const v = row.v;
    return (
      <td key={key} className="vs-input ewt-detail">
        <Field type={type} options={type === "select" ? BANK_ACCOUNTS : undefined} value={v.input[key] || ""} onChange={(x) => setMonth(v.idx, { [key]: x })} />
      </td>
    );
  };

  return (
    <div>
      <SectionHeader icon={Percent} title="EWT Schedule" subtitle="Expanded withholding tax by rate group, per month and quarter, from the same rows as the QAP (Purchase Journal and Cash Disbursements with an ATC). A monitoring schedule for the 0619-E and 1601-EQ; it doesn't generate those forms."
        right={<div className="header-actions">
          <ExportBar exportHook={exportHook} />
          <label className="vt-period">Year <select className="year-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>{getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
          <label className="vt-period">Period <select className="year-select" value={periodKey} onChange={(e) => setPeriodKey(e.target.value)}>{VT_PERIOD_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
        </div>} />
      <ExportStatus status={reportExport.status} />
      <AtcRateReviewNotice data={data} setData={setData} />
      <div className="pc-hint"><Info size={13} /> Type PAID and the filing details per month. PAID starts blank, so PAYABLE shows what is still outstanding. Rate groups come from each code's EWT Group in ATC Reference.</div>
      <div className="ledger-wrap">
        <div className="table-scroll vs-scroll">
          <table className="ledger-table report-table vs-table">
            <thead>
              <tr>
                <th rowSpan={2} className="vs-sticky">Month</th>
                {sched.groups.map((g) => <th key={g} colSpan={2} className={"vs-grp" + (g === "Other" ? " ewt-grp-other" : "")}>{ewtGroupHeader(g)}</th>)}
                <th colSpan={2} className="vs-grp vs-grp-sales">Total</th>
                <th rowSpan={2} className="num-head">Paid</th><th rowSpan={2} className="num-head">Payable</th>
                <th rowSpan={2}>Date Filed</th><th rowSpan={2}>Date Paid</th><th rowSpan={2}>Bank</th><th rowSpan={2}>Ref. No.</th>
              </tr>
              <tr>
                {[...sched.groups, "TOTAL"].flatMap((g) => [<th key={g + "b"} className="num-head">Tax Base</th>, <th key={g + "e"} className="num-head">EWT</th>])}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className={row.kind === "quarter" ? "vs-quarter" : row.kind === "total" ? "vs-total" : ""}>
                  <td className="vs-sticky">{row.label}</td>
                  {sched.groups.flatMap((g) => [<td key={g + "b"} className="num">{fmtAcct(row.v.base[g])}</td>, <td key={g + "e"} className="num">{fmtAcct(row.v.ewt[g])}</td>])}
                  <td className="num">{fmtAcct(row.v.totalBase)}</td><td className="num">{fmtAcct(row.v.totalEwt)}</td>
                  {paidCell(row)}
                  <td className="num">{fmtAcct(row.v.payable)}</td>
                  {inputCell(row, "dateFiled", "date")}
                  {inputCell(row, "datePaid", "date")}
                  {inputCell(row, "bank", "select")}
                  {inputCell(row, "refNo", "text")}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <EwtRecon data={data} setData={setData} postings={postings} year={year} periodKey={periodKey} setPeriodKey={setPeriodKey} onNavigate={onNavigate} />
    </div>
  );
}

/* ============================== EWT — ATC SUMMARY & RECONCILIATION (Schedule vs QAP vs GL) ============================== */
// Schedule = ewtSourceRows (the QAP's own source rows). QAP = the snapshot saved when the QAP was last
// generated for that quarter (the QAP is otherwise rebuilt live from the same rows, so comparing against
// a live rebuild would always tie). GL = credits − debits on the EWT Payable account(s), excluding BIR
// remittance entries, which show only as information.

const EWT_NO_ATC = "No ATC (GL only)";
function ewtPayableAccounts(data) {
  const s = (data.taxAccounts || {}).ewtPayable;
  return Array.isArray(s) && s.length ? s : ["2300"];
}
function isEwtRemittanceRow(r, accts) {
  return r.birRemittance === "EWT" || (/bureau of internal revenue|^\s*bir\b/i.test(r.vendor || "") && accts.includes(r.coaCode));
}
// TIN key for matching: digits only, the 9-digit core plus the branch code padded to 5 digits.
function ewtTinKey(tin) {
  const d = String(tin || "").replace(/\D/g, "");
  if (!d) return "";
  return d.slice(0, 9) + d.slice(9).padStart(5, "0").slice(-5);
}
function ewtPayeeOf(data, e) {
  const supp = (data.suppliers || []).find((s) => (s.name || "").toLowerCase() === (e.party || "").toLowerCase());
  const tin = (supp && supp.tin) || e.row.tin || "";
  const name = supp ? (supp.type === "Individual" ? [supp.surname, supp.firstName].filter(Boolean).join(", ") || supp.name : supp.name || supp.registeredName) : e.party;
  return { tin, name: name || e.party || "", rowTin: e.row.tin || "", masterTin: supp ? supp.tin || "" : "" };
}
const ewtLineKey = (tin, name, atc) => `${ewtTinKey(tin) || "name:" + String(name || "").trim().toLowerCase()}|${atcKey(atc)}`;

// Snapshot of the QAP as generated for a quarter: one line per payee + ATC with the three monthly columns.
function buildQapSnapshot(data, quarter, year) {
  const lines = new Map();
  buildQapRows(data, quarter, year).forEach((r) => {
    const name = r.partyName || [r.surname, r.firstName].filter(Boolean).join(", ");
    const key = ewtLineKey(r.tin, name, r.atc);
    const l = lines.get(key) || { key, tin: r.tin, name, atc: r.atc, rate: r.rate, base: [0, 0, 0], ewt: [0, 0, 0] };
    const k = r.monthInfo.month - ((quarter - 1) * 3 + 1);
    if (k >= 0 && k < 3) { l.base[k] = round2(l.base[k] + num(r.taxBase)); l.ewt[k] = round2(l.ewt[k] + num(r.ewt)); }
    lines.set(key, l);
  });
  return { generatedAt: new Date().toISOString(), by: currentUserLabel(), lines: [...lines.values()] };
}
function saveQapSnapshot(setData, data, quarter, year) {
  const snap = buildQapSnapshot(data, quarter, year);
  setData((d) => ({ ...d, qapSnapshots: { ...(d.qapSnapshots || {}), [`${year}-Q${quarter}`]: snap } }));
}

const EWT_SQ_REASONS = { 1: "In schedule, not in QAP", 2: "In QAP, not in schedule", 3: "Amount differs", 4: "ATC differs", 5: "TIN / payee mismatch" };
const EWT_SG_REASONS = { 1: "Manual General Journal entry to EWT Payable", 2: "GL line with no ATC / payee", 3: "EWT on the transaction but posted to another account", 4: "Dated in another period", 5: "Other / unmatched" };

function computeEwtRecon(data, postings, year, key) {
  const per = vatPeriod(year, key);
  const accts = ewtPayableAccounts(data);
  const atcByCode = new Map((data.atc || []).map((a) => [atcKey(a.code), a]));
  const snaps = data.qapSnapshots || {};
  const quartersIn = [...new Set(per.months.map((m) => Math.floor(m / 3)))];
  const missingQ = quartersIn.filter((q) => !snaps[`${year}-Q${q + 1}`]);
  const coveredMonths = per.months.filter((m) => !missingQ.includes(Math.floor(m / 3)));
  const monthOf = (dstr) => { const d = parseAppDate(dstr); return d && d.getFullYear() === year ? d.getMonth() : -1; };

  // Schedule transactions in the period.
  const sched = [];
  ewtSourceRows(data).forEach((e) => {
    const m = monthOf(e.date);
    if (!per.months.includes(m)) return;
    const p = ewtPayeeOf(data, e);
    sched.push({ ...e, m, key: `${e.source}:${e.row.id}`, tin: p.tin, name: p.name, rowTin: p.rowTin, masterTin: p.masterTin, atcK: atcKey(e.atc) });
  });

  // GL lines (EWT Payable), remittances separated out.
  const rowLookup = {};
  ["purchases", "disbursements"].forEach((k) => (data[k] || []).forEach((r) => { rowLookup[`${k}:${r.id}`] = r; }));
  const remitIds = new Set((data.disbursements || []).filter((r) => isEwtRemittanceRow(r, accts)).map((r) => "disbursements:" + r.id));
  const glMap = new Map();
  let remitted = 0;
  const outsideKeys = new Set();
  postings.forEach((p) => {
    if (!accts.includes(p.code)) return;
    const k = `${p.journalKey}:${p.rowId}`;
    const m = monthOf(p.date);
    if (!per.months.includes(m)) { outsideKeys.add(k); return; }
    if (remitIds.has(k)) { remitted += p.debit - p.credit; return; }
    const r = rowLookup[k];
    const g = glMap.get(k) || { key: k, date: p.date, m, source: p.source, ref: p.ref, party: p.party, desc: p.desc, journalKey: p.journalKey, rowId: p.rowId, atc: r && r.atc ? r.atc : "", gl: 0 };
    g.gl += p.credit - p.debit;
    glMap.set(k, g);
  });

  const sum = (arr, f) => round2(arr.reduce((a, x) => a + f(x), 0));
  const schedEwt = sum(sched, (x) => x.ewt), schedBase = sum(sched, (x) => x.taxBase);
  const glEwt = sum([...glMap.values()], (x) => x.gl);

  // QAP lines (snapshot) in the covered months.
  const qapLines = new Map();
  coveredMonths.forEach((m) => {
    const snap = snaps[`${year}-Q${Math.floor(m / 3) + 1}`];
    (snap ? snap.lines : []).forEach((l) => {
      const k = l.key || ewtLineKey(l.tin, l.name, l.atc);
      const o = qapLines.get(k) || { key: k, tin: l.tin, name: l.name, atc: l.atc, rate: l.rate, base: 0, ewt: 0 };
      o.base = round2(o.base + num(l.base[m % 3])); o.ewt = round2(o.ewt + num(l.ewt[m % 3]));
      qapLines.set(k, o);
    });
  });
  const schedCovered = sched.filter((x) => coveredMonths.includes(x.m));
  const qapEwt = sum([...qapLines.values()], (x) => x.ewt), qapBase = sum([...qapLines.values()], (x) => x.base);
  const schedCovEwt = sum(schedCovered, (x) => x.ewt), schedCovBase = sum(schedCovered, (x) => x.taxBase);

  // ---- per ATC summary ----
  const atcRows = new Map();
  const atcRow = (code) => {
    const k = code || EWT_NO_ATC;
    if (!atcRows.has(k)) {
      const a = atcByCode.get(atcKey(code)) || {};
      atcRows.set(k, { atc: k, desc: code ? a.desc || "" : "Manual / untagged EWT Payable postings", rate: code ? num(a.rate) : null, payees: new Set(), base: 0, sched: 0, qap: 0, gl: 0, schedCov: 0 });
    }
    return atcRows.get(k);
  };
  sched.forEach((x) => { const r = atcRow(x.atcK); r.base += x.taxBase; r.sched += x.ewt; r.payees.add(ewtTinKey(x.tin) || x.name); if (coveredMonths.includes(x.m)) r.schedCov += x.ewt; });
  qapLines.forEach((l) => { atcRow(atcKey(l.atc)).qap += l.ewt; });
  glMap.forEach((g) => { atcRow(g.atc ? atcKey(g.atc) : "").gl += g.gl; });
  const atcList = [...atcRows.values()].map((r) => {
    const o = { ...r, payees: r.payees.size, base: round2(r.base), sched: round2(r.sched), qap: round2(r.qap), gl: round2(r.gl), schedCov: round2(r.schedCov) };
    o.diffQap = round2(o.schedCov - o.qap); o.diffGl = round2(o.sched - o.gl);
    o.rateExpected = o.rate != null ? round2(o.base * o.rate) : null;
    o.rateFlag = o.rate != null && Math.abs(o.rateExpected - o.sched) > 1;
    return o;
  }).sort((a, b) => (a.atc === EWT_NO_ATC) - (b.atc === EWT_NO_ATC) || a.atc.localeCompare(b.atc));

  // ---- Schedule vs QAP lines (payee + ATC) ----
  const sq = new Map();
  schedCovered.forEach((x) => {
    const k = ewtLineKey(x.tin, x.name, x.atc);
    const o = sq.get(k) || { key: "sq:" + k, tin: x.tin, name: x.name, atc: x.atc, sched: 0, schedBase: 0, qap: 0, qapBase: 0, txns: [], rowTinMismatch: false };
    o.sched += x.ewt; o.schedBase += x.taxBase; o.txns.push(x);
    if (x.masterTin && x.rowTin && ewtTinKey(x.masterTin) !== ewtTinKey(x.rowTin)) o.rowTinMismatch = true;
    sq.set(k, o);
  });
  qapLines.forEach((l, k) => {
    const o = sq.get(k) || { key: "sq:" + k, tin: l.tin, name: l.name, atc: l.atc, sched: 0, schedBase: 0, qap: 0, qapBase: 0, txns: [] };
    o.qap += l.ewt; o.qapBase += l.base;
    sq.set(k, o);
  });
  let sqLines = [...sq.values()].map((o) => ({ ...o, sched: round2(o.sched), qap: round2(o.qap), schedBase: round2(o.schedBase), qapBase: round2(o.qapBase), diff: round2(o.sched - o.qap), date: o.txns[0] ? o.txns[0].date : "", ref: o.txns.map((t) => t.row.invNo || t.row.cvNo).filter(Boolean).join(", ") }))
    .filter((o) => Math.abs(o.diff) >= 0.005 || Math.abs(o.schedBase - o.qapBase) >= 0.005 || o.rowTinMismatch);
  sqLines.forEach((o) => {
    o.reason = o.rowTinMismatch ? 5 : o.qap === 0 && o.qapBase === 0 ? 1 : o.sched === 0 && o.schedBase === 0 ? 2 : 3;
  });
  // Pair a schedule-only line with a QAP-only line: same TIN + amount → ATC differs; same name + ATC → TIN / payee mismatch.
  const only1 = sqLines.filter((o) => o.reason === 1), only2 = sqLines.filter((o) => o.reason === 2);
  only1.forEach((a) => {
    const b = only2.find((x) => x.reason === 2 && ewtTinKey(x.tin) && ewtTinKey(x.tin) === ewtTinKey(a.tin) && Math.abs(x.qap - a.sched) < 0.01);
    if (b) { a.reason = 4; b.reason = 4; return; }
    const c = only2.find((x) => x.reason === 2 && atcKey(x.atc) === atcKey(a.atc) && String(x.name || "").trim().toLowerCase() === String(a.name || "").trim().toLowerCase());
    if (c) { a.reason = 5; c.reason = 5; }
  });
  sqLines = sqLines.sort((a, b) => a.reason - b.reason || String(a.name).localeCompare(String(b.name)));

  // ---- Schedule vs GL lines (per transaction) ----
  const sg = new Map();
  sched.forEach((x) => {
    const o = sg.get(x.key) || { key: x.key, date: x.date, source: x.source === "purchases" ? "Purchase Journal" : "Cash Disbursements", ref: x.row.invNo || x.row.cvNo, name: x.name, tin: x.tin, atc: x.atc, rate: x.rate, base: 0, sched: 0, gl: 0, journalKey: x.source, rowId: x.row.id };
    o.sched += x.ewt; o.base += x.taxBase; sg.set(x.key, o);
  });
  glMap.forEach((g, k) => {
    const o = sg.get(k) || { key: k, date: g.date, source: g.source, ref: g.ref, name: g.party || g.desc, tin: "", atc: g.atc, rate: 0, base: 0, sched: 0, gl: 0, journalKey: g.journalKey, rowId: g.rowId };
    o.gl += g.gl; sg.set(k, o);
  });
  const sgLines = [...sg.values()].map((o) => ({ ...o, sched: round2(o.sched), gl: round2(o.gl), diff: round2(o.sched - o.gl) }))
    .filter((o) => Math.abs(o.diff) >= 0.005)
    .map((o) => ({ ...o, reason: o.sched === 0 ? (o.journalKey === "generaljournal" ? 1 : 2) : o.gl === 0 ? (outsideKeys.has(o.key) ? 4 : 3) : 5 }))
    .sort((a, b) => a.reason - b.reason || (parseAppDate(a.date) || 0) - (parseAppDate(b.date) || 0));

  const diffQap = round2(schedCovEwt - qapEwt), diffGl = round2(schedEwt - glEwt);
  return {
    ...per, accts, missingQ, coveredMonths, schedEwt, schedBase, schedCovEwt, schedCovBase, qapEwt, qapBase, glEwt, remitted: round2(remitted),
    diffQap, diffQapBase: round2(schedCovBase - qapBase), diffGl, atcList, sqLines, sgLines,
    qapAvailable: coveredMonths.length > 0,
    ties: Math.abs(diffGl) < 0.01 && (coveredMonths.length === 0 || Math.abs(diffQap) < 0.01),
    snapshotInfo: quartersIn.map((q) => ({ q, snap: snaps[`${year}-Q${q + 1}`] })),
  };
}
function groupLines(lines, labels) {
  return Object.keys(labels).map(Number).map((r) => {
    const ls = lines.filter((l) => l.reason === r);
    return ls.length ? { reason: r, label: labels[r], lines: ls, subtotal: round2(ls.reduce((a, l) => a + l.diff, 0)) } : null;
  }).filter(Boolean);
}

async function exportEwtReconExcel(data, rc, monthly, quarterly) {
  const wb = await newWorkbook();
  const c = data.company || {};
  const plabel = rc.key === "Y" ? `Full year ${rc.label}` : rc.label;
  const sum = wb.addWorksheet("Summary");
  writeBlock(sum, [
    { cells: [c.registeredName || c.name || "Client"], bold: true },
    { cells: [`TIN: ${c.tin || "—"}`] },
    { cells: [`EWT reconciliation — ${plabel}`] },
    { cells: [`Generated ${new Date().toLocaleString("en-US")} by ${currentUserLabel()}`] },
    { cells: [] },
    { cells: ["", "Schedule", "QAP", "General Ledger", "Sched − QAP", "Sched − GL"], bold: true, fill: "gray" },
    { cells: ["Income payments", rc.schedBase, rc.qapAvailable ? rc.qapBase : "Not generated", "n/a", rc.qapAvailable ? rc.diffQapBase : "", "n/a"] },
    { cells: ["Tax withheld", rc.schedEwt, rc.qapAvailable ? rc.qapEwt : "Not generated", rc.glEwt, rc.qapAvailable ? rc.diffQap : "", rc.diffGl] },
    { cells: [] },
    { cells: ["Remitted per GL in period", rc.remitted] },
    { cells: ["Withheld per Schedule", rc.schedEwt] },
    { cells: ["Unremitted", round2(rc.schedEwt - rc.remitted)] },
    ...(rc.missingQ.length ? [{ cells: [`QAP not generated for ${rc.missingQ.map((q) => "Q" + (q + 1)).join(", ")} — excluded from the QAP comparison.`] }] : []),
  ]);
  sum.getColumn(1).width = 34; [2, 3, 4, 5, 6].forEach((i) => { sum.getColumn(i).width = 18; });

  addReportSheet(wb, "Per ATC", {
    headerLines: [c.registeredName || c.name || "Client", `Summary per ATC — ${plabel}`],
    columns: [{ header: "ATC", type: "text" }, { header: "Nature of income payment", type: "text" }, { header: "Rate", type: "text" }, { header: "No. of payees", type: "text" },
      { header: "Income payments", type: "num" }, { header: "Tax withheld – Schedule", type: "num" }, { header: "Tax withheld – QAP", type: "num" }, { header: "Diff (Sched − QAP)", type: "num" },
      { header: "Tax withheld – GL", type: "num" }, { header: "Diff (Sched − GL)", type: "num" }],
    labelCol: 3,
    groups: [{ rows: rc.atcList.map((a) => [a.atc, a.desc, a.rate != null ? `${round2(a.rate * 100)}%` : "", String(a.payees || ""), a.base, a.sched, a.qap, a.diffQap, a.gl, a.diffGl]) }],
    grandTotalLabel: "Total",
  });
  if (rc.key === "Y" || rc.key[0] === "Q") {
    const qs = [...new Set(rc.months.map((m) => Math.floor(m / 3)))];
    addReportSheet(wb, "Monthly breakdown", {
      headerLines: [c.registeredName || c.name || "Client", `Monthly breakdown — ${plabel}`],
      columns: [{ header: "Month", type: "text" }, { header: "Schedule", type: "num" }, { header: "QAP", type: "num" }, { header: "GL", type: "num" }, { header: "Sched − QAP", type: "num" }, { header: "Sched − GL", type: "num" }],
      labelCol: 0,
      groups: qs.map((q) => ({ subtotalLabel: `Q${q + 1} subtotal`, rows: [0, 1, 2].map((k) => monthly[q * 3 + k]).map((t) => [MONTHS[t.months[0]], t.schedEwt, t.qapAvailable ? t.qapEwt : null, t.glEwt, t.qapAvailable ? t.diffQap : null, t.diffGl]) })),
      grandTotalLabel: "Total",
    });
  }
  const sqCols = [{ header: "Date", type: "date" }, { header: "Ref No.", type: "text" }, { header: "Payee", type: "text" }, { header: "TIN", type: "text" }, { header: "ATC", type: "text" },
    { header: "Tax withheld – Schedule", type: "num" }, { header: "QAP", type: "num" }, { header: "Difference", type: "num" }, { header: "Reason", type: "text" }];
  addReportSheet(wb, "Sched vs QAP", {
    headerLines: [c.registeredName || c.name || "Client", `Schedule vs QAP — ${plabel}`], columns: sqCols, labelCol: 4,
    groups: groupLines(rc.sqLines, EWT_SQ_REASONS).map((g) => ({ title: g.label, subtotalLabel: `Subtotal — ${g.label}`, rows: g.lines.map((l) => [l.date, l.ref, l.name, l.tin, l.atc, l.sched, l.qap, l.diff, g.label]) })),
    grandTotalLabel: "Total difference", emptyMessage: rc.qapAvailable ? "No differences for this period" : "QAP not generated for this period",
  });
  const sgCols = [{ header: "Date", type: "date" }, { header: "Source", type: "text" }, { header: "Ref No.", type: "text" }, { header: "Payee", type: "text" }, { header: "TIN", type: "text" }, { header: "ATC", type: "text" },
    { header: "Income payment", type: "num" }, { header: "Tax withheld", type: "num" }, { header: "GL amount", type: "num" }, { header: "Difference", type: "num" }, { header: "Reason", type: "text" }];
  addReportSheet(wb, "Sched vs GL", {
    headerLines: [c.registeredName || c.name || "Client", `Schedule vs General Ledger — ${plabel}`], columns: sgCols, labelCol: 5,
    groups: groupLines(rc.sgLines, EWT_SG_REASONS).map((g) => ({ title: g.label, subtotalLabel: `Subtotal — ${g.label}`, rows: g.lines.map((l) => [l.date, l.source, l.ref, l.name, l.tin, l.atc, l.base || null, l.sched || null, l.gl || null, l.diff, g.label]) })),
    grandTotalLabel: "Total difference", emptyMessage: "No differences for this period",
  });
  await downloadWorkbook(wb, safeFilename(`${c.name || c.registeredName || "Client"} - EWT Reconciliation - ${plabel}`) + ".xlsx");
}

function EwtRecon({ data, setData, postings, year, periodKey, setPeriodKey, onNavigate }) {
  const lock = React.useContext(LockPeriodContext);
  const rc = useMemo(() => computeEwtRecon(data, postings, year, periodKey), [data, postings, year, periodKey]);
  const monthly = useMemo(() => MONTHS.map((_, m) => computeEwtRecon(data, postings, year, "M" + m)), [data, postings, year]);
  const quarterly = useMemo(() => [0, 1, 2, 3].map((q) => computeEwtRecon(data, postings, year, "Q" + q)), [data, postings, year]);
  const [atcFilter, setAtcFilter] = useState("");
  useEffect(() => { setAtcFilter(""); }, [periodKey, year]);
  const [tab, setTab] = useState("gl");
  const [drillOpen, setDrillOpen] = useState(false);
  const drillRef = useRef(null);
  const [focus, setFocus] = useState(0);
  useEffect(() => { if (focus && drillRef.current) drillRef.current.scrollIntoView({ behavior: "smooth", block: "start" }); }, [focus]);
  const [showMonthly, setShowMonthly] = useState(null);
  const monthlyOpen = showMonthly == null ? (periodKey === "Y" || periodKey[0] === "Q") && !rc.ties : showMonthly;
  const [sel, setSel] = useState(() => new Set());
  useEffect(() => { setSel(new Set()); }, [periodKey, year, tab]);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const pending = useRef(null);
  useEffect(() => {
    const p = pending.current; if (!p) return; pending.current = null;
    const r2 = computeEwtRecon(data, postings, year, p.periodKey);
    const a = p.atc ? r2.atcList.find((x) => x.atc === p.atc) : null;
    const left = p.tab === "qap" ? (a ? a.diffQap : r2.diffQap) : (a ? a.diffGl : r2.diffGl);
    setToast(`${p.verb} — ${r2.label}${p.atc ? " " + p.atc : ""} difference now ${fmtParen(left)}`);
    setTimeout(() => setToast(null), 6000);
  }, [data, postings, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const afterSave = (verb, atc) => { pending.current = { verb, atc: atc || atcFilter, periodKey, tab }; };

  const ewtAcct = rc.accts[0] || "2300";
  const endMDY = `${pad2(rc.end.getMonth() + 1)}/${pad2(rc.end.getDate())}/${rc.end.getFullYear()}`;
  const periodLocked = isDateLocked(endMDY, lock);
  const lockTip = lock ? `The books are locked through ${lockLabel(lock)} — move the lock period in Settings to make changes.` : "";
  const lineLocked = (l) => periodLocked || (l.date && isDateLocked(l.date, lock));
  const closing = (diff) => ({ account: ewtAcct, debit: diff < 0 ? round2(-diff) : 0, credit: diff > 0 ? round2(diff) : 0 });
  const openAdjusting = (items) => {
    const atcs = [...new Set(items.map((l) => l.atc).filter(Boolean))].join(", ");
    setModal({ kind: "gj", title: "Create adjusting entry", submitLabel: "Post adjusting entry",
      initial: { date: endMDY, particulars: `EWT reconciliation adjustment – ${rc.label}${atcs ? " – " + atcs : ""} – ref ${items.map((l) => l.ref || l.source).filter(Boolean).join(", ")}`,
        lines: [...items.map((l) => closing(l.diff)), { account: "", debit: 0, credit: 0 }] },
      onSubmit: (jv) => { setData((d) => ({ ...d, generalJournal: [...d.generalJournal, jv] })); afterSave("Adjustment posted", items.length === 1 ? items[0].atc : ""); setModal(null); setSel(new Set()); } });
  };
  const SRC = { purchases: ["purchases", "invNo", "supplier"], disbursements: ["disbursements", "cvNo", "vendor"] };
  const openTxn = (journalKey, rowId) => {
    if (journalKey === "generaljournal") {
      const jv = data.generalJournal.find((x) => x.id === rowId); if (!jv) return;
      setModal({ kind: "gj", title: `Edit ${jv.jvNo || "Journal Voucher"}`, submitLabel: "Save changes", initial: jv,
        onSubmit: (nv) => { setData((d) => ({ ...d, generalJournal: d.generalJournal.map((x) => (x.id === jv.id ? { ...x, ...nv, id: x.id } : x)) })); afterSave("Entry saved"); setModal(null); } });
      return;
    }
    const cfg = SRC[journalKey]; if (!cfg) return;
    const row = (data[cfg[0]] || []).find((r) => r.id === rowId); if (!row) return;
    if (row.importationId) { onNavigate && onNavigate("importation"); return; }
    setModal({ kind: journalKey, rows: findEntryGroup(data[cfg[0]], row, cfg[1], cfg[2]) });
  };
  const reverse = (l) => {
    const jv = data.generalJournal.find((x) => x.id === l.rowId); if (!jv) return;
    setModal({ kind: "confirm", title: `Reverse ${jv.jvNo || "entry"}`, confirmLabel: "Create reversing entry",
      message: `Create a General Journal entry dated ${jv.date} that reverses ${jv.jvNo || "this entry"} (debits and credits swapped)?`,
      onConfirm: () => {
        setData((d) => ({ ...d, generalJournal: [...d.generalJournal, { id: uid(), jvNo: suggestNextJvNo(d.generalJournal, jv.date), date: jv.date,
          particulars: `Reversal of ${jv.jvNo || "entry"} – ${jv.particulars || ""}`.trim(),
          lines: (jv.lines || []).map((x) => ({ id: uid(), account: x.account, debit: num(x.credit), credit: num(x.debit) })) }] }));
        afterSave("Reversing entry posted"); setModal(null);
      } });
  };
  const regenerate = (quarters) => {
    const qs = quarters.length ? quarters : [];
    const filed = qs.some((q) => (data.qapSnapshots || {})[`${year}-Q${q + 1}`]);
    const go = () => { qs.forEach((q) => saveQapSnapshot(setData, data, q + 1, year)); afterSave("QAP regenerated"); setModal(null); };
    if (!filed) { go(); return; }
    setModal({ kind: "confirm", title: "Regenerate QAP", confirmLabel: "Regenerate",
      message: `This replaces the stored QAP for ${qs.map((q) => `Q${q + 1}`).join(", ")} ${year}. If the QAP has already been filed, you'll need to file an amended 1601-EQ/QAP.`, onConfirm: go });
  };
  const findTxn = (l) => {
    const q = Math.floor(rc.months[0] / 3);
    const start = new Date(year, q * 3, 1), end = monthEnd(year, q * 3 + 2);
    const hits = [];
    [["purchases", "invNo", "supplier", "Purchase Journal"], ["disbursements", "cvNo", "vendor", "Cash Disbursements"], ["receipts", "orNo", "from", "Cash Receipts"]].forEach(([k, ref, party, label]) => {
      (data[k] || []).forEach((r) => {
        if (!inRange(r.date, start, end)) return;
        const amt = num(r.ewt || r.cwt);
        const tinHit = ewtTinKey(l.tin) && ewtTinKey(r.tin) === ewtTinKey(l.tin);
        if (tinHit || Math.abs(amt - l.qap) < 0.01) hits.push({ journalKey: k, rowId: r.id, label, ref: r[ref], party: r[party], date: r.date, amt, atc: r.atc || "" });
      });
    });
    setModal({ kind: "find", line: l, hits });
  };
  const editPayee = () => setModal({ kind: "confirm", title: "Edit payee", confirmLabel: "Open Suppliers Master",
    message: "Changing the payee's TIN in the Suppliers Master affects all of that payee's transactions and their QAP lines.", onConfirm: () => { setModal(null); onNavigate && onNavigate("suppliers"); } });

  const quarterOfPeriod = [...new Set(rc.months.map((m) => Math.floor(m / 3)))];
  const B = (l, label, fn, tip) => <button key={label} className="io-btn vt-act" disabled={lineLocked(l) && label !== "Regenerate QAP for the quarter" && label !== "Find transaction"} title={lineLocked(l) ? lockTip : tip} onClick={() => fn(l)}>{label}</button>;
  const sqActions = (l) => {
    const acts = [];
    if (l.reason === 2) acts.push(B(l, "Find transaction", findTxn));
    else (l.txns || []).slice(0, 3).forEach((t, i) => acts.push(<button key={"e" + i} className="io-btn vt-act" disabled={lineLocked(t)} title={lineLocked(t) ? lockTip : undefined} onClick={() => openTxn(t.source, t.row.id)}>Edit {t.row.invNo || t.row.cvNo || "transaction"}</button>));
    if (l.reason === 5) acts.push(B(l, "Edit payee", editPayee, "Affects all of the payee's transactions"));
    acts.push(B(l, "Regenerate QAP for the quarter", () => regenerate(quarterOfPeriod)));
    return acts;
  };
  const sgActions = (l) => {
    const acts = [];
    if (l.reason === 1) acts.push(B(l, "Edit entry", () => openTxn("generaljournal", l.rowId)), B(l, "Reverse", reverse));
    else if (l.reason === 2) acts.push(B(l, "Edit entry", () => openTxn(l.journalKey, l.rowId)));
    else acts.push(B(l, "Edit transaction", () => openTxn(l.journalKey, l.rowId)));
    acts.push(B(l, "Create adjusting entry", (x) => openAdjusting([x])));
    return acts;
  };

  const filt = (lines) => (atcFilter ? lines.filter((l) => (l.atc ? atcKey(l.atc) : EWT_NO_ATC) === atcFilter) : lines);
  const sqShown = filt(rc.sqLines), sgShown = filt(rc.sgLines);
  const D = (v) => (v == null ? <span className="vt-zero" title="QAP not generated">—</span> : Math.abs(v) >= 0.01 ? <span className="vt-diff"><AlertTriangle size={11} /> {fmtParen(v)}</span> : <span className="vt-zero">0.00</span>);
  const goPeriod = (k, open) => { setPeriodKey(k); if (open) { setDrillOpen(true); setFocus((n) => n + 1); } };
  const openDrill = (atc) => { if (atc !== undefined) setAtcFilter(atc); setDrillOpen(true); setFocus((n) => n + 1); };
  const [exporting, setExporting] = useState(false);
  const runExport = async () => { setExporting(true); await nextFrame(); try { await exportEwtReconExcel(data, rc, monthly, quarterly); } catch (e) { console.error(e); setToast("Couldn't generate the Excel file."); } setExporting(false); };

  const totals = rc.atcList.reduce((a, r) => ({ payees: a.payees, base: a.base + r.base, sched: a.sched + r.sched, qap: a.qap + r.qap, gl: a.gl + r.gl, dq: a.dq + r.diffQap, dg: a.dg + r.diffGl }), { base: 0, sched: 0, qap: 0, gl: 0, dq: 0, dg: 0 });
  const mRow = (t, label, k, cls) => (
    <tr key={k} className={cls + (!t.ties ? " bad" : "") + (periodKey === k ? " current" : "")} onClick={() => goPeriod(k, !t.ties)}>
      <td>{label}</td><td className="num">{fmtPlain(t.schedEwt)}</td><td className="num">{t.qapAvailable ? fmtPlain(t.qapEwt) : <span className="vt-zero" title="QAP not generated">Not generated</span>}</td>
      <td className="num">{fmtPlain(t.glEwt)}</td><td className="num">{D(t.qapAvailable ? t.diffQap : null)}</td><td className="num">{D(t.diffGl)}</td>
      <td>{!t.ties && <button className="io-btn vt-view" onClick={(e) => { e.stopPropagation(); goPeriod(k, true); }}>View transactions with difference</button>}</td>
    </tr>
  );
  const notGenerated = rc.missingQ.length > 0;

  return (
    <>
      <div className="ewt-summary ewt-summary-wide">
        <div className="ewt-summary-head">
          <h3>Summary per ATC — {rc.key === "Y" ? `Full year ${year}` : rc.label}</h3>
          <div className="io-toolbar"><button className="io-btn" onClick={runExport} disabled={exporting}>{exporting ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} Export to Excel</button></div>
        </div>
        <div className="table-scroll">
          <table className="ledger-table report-table ewt-summary-table ewt-atc-table">
            <thead><tr><th>ATC</th><th>Nature of income payment</th><th className="num-head">Rate</th><th className="num-head">Payees</th><th className="num-head">Income payments</th>
              <th className="num-head">Withheld – Schedule</th><th className="num-head">Withheld – QAP</th><th className="num-head">Sched − QAP</th><th className="num-head">Withheld – GL</th><th className="num-head">Sched − GL</th></tr></thead>
            <tbody>
              {rc.atcList.length === 0 && <tr><td colSpan={10} className="empty-row">No EWT in this period.</td></tr>}
              {rc.atcList.map((a) => (
                <tr key={a.atc} className={"ewt-atc-row" + (atcFilter === a.atc ? " current" : "")} onClick={() => openDrill(a.atc === atcFilter ? "" : a.atc)} title="Show this ATC's transactions with difference">
                  <td>{a.atc}</td><td className="ewt-desc">{a.desc || "—"}</td>
                  <td className="num">{a.rate != null ? `${round2(a.rate * 100)}%` : "—"}{a.rateFlag && <span className="vt-diff" title={`Income payments × rate = ${fmtPlain(a.rateExpected)}; withheld ${fmtPlain(a.sched)}`}> <AlertTriangle size={11} /> rate</span>}</td>
                  <td className="num">{a.payees || "—"}</td><td className="num">{fmtPlain(a.base)}</td><td className="num">{fmtPlain(a.sched)}</td>
                  <td className="num">{rc.qapAvailable ? fmtPlain(a.qap) : "—"}</td><td className="num">{D(rc.qapAvailable ? a.diffQap : null)}</td>
                  <td className="num">{fmtPlain(a.gl)}</td><td className="num">{D(a.diffGl)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4} className="totals-label">Total</td><td className="num">{fmtPlain(totals.base)}</td><td className="num">{fmtPlain(totals.sched)}</td>
              <td className="num">{rc.qapAvailable ? fmtPlain(totals.qap) : "—"}</td><td className="num">{rc.qapAvailable ? fmtParen(totals.dq) : "—"}</td><td className="num">{fmtPlain(totals.gl)}</td><td className="num">{fmtParen(totals.dg)}</td></tr></tfoot>
          </table>
        </div>
      </div>

      <div className={"vs-check " + (rc.ties ? "ok" : "warn")}>
        <div className="vs-check-head vt-head">
          <span className="vt-title">{rc.ties ? <><Check size={14} /> Ties to the QAP and General Ledger</> : <><Info size={14} /> Doesn't tie</>} — {rc.key === "Y" ? `Full year ${year}` : rc.label}</span>
          <span className="ewt-snapinfo">{rc.snapshotInfo.map(({ q, snap }) => snap
            ? <span key={q}>Q{q + 1}: QAP as generated on {new Date(snap.generatedAt).toLocaleDateString("en-US")}</span>
            : <span key={q}>Q{q + 1}: Not generated <button className="vs-link" onClick={() => saveQapSnapshot(setData, data, q + 1, year)}>Generate QAP</button></span>)}</span>
        </div>
        <div className="vs-check-grid ewt-grid">
          <span></span><span className="vs-check-col">Schedule</span><span className="vs-check-col">QAP</span><span className="vs-check-col">General Ledger</span><span className="vs-check-col">Sched − QAP</span><span className="vs-check-col">Sched − GL</span>
          <span>Income payments</span><span className="num">{fmtPlain(rc.schedBase)}</span><span className="num">{rc.qapAvailable ? fmtPlain(rc.qapBase) : "Not generated"}</span><span className="num">n/a</span><span className="num">{rc.qapAvailable ? fmtParen(rc.diffQapBase) : "—"}</span><span className="num">n/a</span>
          <span>Tax withheld</span><span className="num">{fmtPlain(rc.schedEwt)}</span><span className="num">{rc.qapAvailable ? fmtPlain(rc.qapEwt) : "Not generated"}</span><span className="num">{fmtPlain(rc.glEwt)}</span><span className="num">{rc.qapAvailable ? fmtParen(rc.diffQap) : "—"}</span><span className="num">{fmtParen(rc.diffGl)}</span>
        </div>
        {notGenerated && rc.qapAvailable && <div className="vs-check-causes">QAP not generated for {rc.missingQ.map((q) => "Q" + (q + 1)).join(", ")} — those months are left out of the Sched − QAP comparison.</div>}
        <div className="ewt-remit">Remitted per GL in period: <strong>{fmtPlain(rc.remitted)}</strong> · Withheld per Schedule: <strong>{fmtPlain(rc.schedEwt)}</strong> · Unremitted: <strong>{fmtParen(round2(rc.schedEwt - rc.remitted))}</strong>
          <span className="vt-sub"> (EWT Payable: {rc.accts.join(", ")}; BIR remittances excluded from the GL figure)</span></div>
        {!rc.ties && <div className="io-toolbar" style={{ marginTop: 8 }}><button className="io-btn accent" onClick={() => openDrill()}>View transactions with difference</button></div>}

        {(periodKey === "Y" || periodKey[0] === "Q") && (
          <div className="vt-monthly">
            <button className="vt-toggle" onClick={() => setShowMonthly(!monthlyOpen)}><ChevronDown size={14} className={monthlyOpen ? "" : "vt-rot"} /> Monthly breakdown</button>
            {monthlyOpen && (
              <div className="table-scroll vt-mscroll">
                <table className="ledger-table vt-mtable">
                  <thead><tr><th>Month</th><th className="num-head">Schedule</th><th className="num-head">QAP</th><th className="num-head">GL</th><th className="num-head">Sched − QAP</th><th className="num-head">Sched − GL</th><th></th></tr></thead>
                  <tbody>
                    {[0, 1, 2, 3].filter((q) => periodKey === "Y" || periodKey === "Q" + q).flatMap((q) => [
                      ...[0, 1, 2].map((k) => mRow(monthly[q * 3 + k], MONTHS[q * 3 + k], "M" + (q * 3 + k), "vt-mrow")),
                      mRow(quarterly[q], `Q${q + 1} subtotal`, "Q" + q, "vt-qrow"),
                    ])}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {drillOpen && (
          <div className="vt-drill" ref={drillRef}>
            <div className="vt-drill-head">
              <h4>Transactions with difference — {rc.key === "Y" ? `Full year ${year}` : rc.label}{atcFilter ? ` · ${atcFilter}` : ""}</h4>
              <div className="io-toolbar">
                {atcFilter && <button className="io-btn" onClick={() => setAtcFilter("")}>All ATCs</button>}
                <button className="io-btn" onClick={runExport} disabled={exporting}>{exporting ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} Export to Excel</button>
                <button className="io-btn" onClick={() => setDrillOpen(false)}>Close</button>
              </div>
            </div>
            <div className="ewt-tabs">
              <button className={"ewt-tab" + (tab === "gl" ? " active" : "")} onClick={() => setTab("gl")}>Schedule vs GL ({fmtParen(rc.diffGl)})</button>
              <button className={"ewt-tab" + (tab === "qap" ? " active" : "")} onClick={() => setTab("qap")}>Schedule vs QAP ({rc.qapAvailable ? fmtParen(rc.diffQap) : "not generated"})</button>
            </div>
            {tab === "gl" && sel.size > 0 && (
              <div className="selection-bar">{sel.size} selected
                <div className="selection-actions"><button className="io-btn accent" onClick={() => openAdjusting(sgShown.filter((l) => sel.has(l.key)))}>Create one adjusting entry for selected</button></div>
                <button className="io-btn" onClick={() => setSel(new Set())}>Clear</button>
              </div>
            )}
            {tab === "gl" ? (
              <EwtLineTable groups={groupLines(sgShown, EWT_SG_REASONS)} total={atcFilter ? null : rc.diffGl} sel={sel} setSel={setSel} lineLocked={lineLocked}
                cols={["Date", "Source", "Ref No.", "Payee", "TIN", "ATC", "Income payment", "Rate", "Tax withheld", "GL amount", "Difference"]}
                cells={(l) => [l.date, l.source, l.ref || "—", l.name || "—", l.tin || "—", l.atc || "—", l.base ? fmtPlain(l.base) : "—", l.rate ? `${round2(l.rate * 100)}%` : "—", fmtPlain(l.sched), fmtPlain(l.gl), fmtParen(l.diff)]}
                actions={sgActions} />
            ) : !rc.qapAvailable ? (
              <div className="vt-empty">The QAP hasn't been generated for this period. <button className="vs-link" onClick={() => regenerate(quarterOfPeriod)}>Generate QAP</button></div>
            ) : (
              <EwtLineTable groups={groupLines(sqShown, EWT_SQ_REASONS)} total={atcFilter ? null : rc.diffQap}
                cols={["Date", "Ref No.", "Payee", "TIN", "ATC", "Income payment", "Tax withheld", "QAP amount", "Difference"]}
                cells={(l) => [l.date || "—", l.ref || "—", l.name || "—", l.tin ? reliefFormatTIN(String(l.tin).replace(/\D/g, "")) : "—", l.atc, fmtPlain(l.schedBase), fmtPlain(l.sched), fmtPlain(l.qap), fmtParen(l.diff)]}
                actions={sqActions} />
            )}
          </div>
        )}
      </div>

      {modal && modal.kind === "gj" && <JournalVoucherModal data={data} initial={modal.initial} title={modal.title} submitLabel={modal.submitLabel} onCancel={() => setModal(null)} onSubmit={modal.onSubmit} />}
      {modal && modal.kind === "confirm" && <ConfirmModal title={modal.title} message={modal.message} confirmLabel={modal.confirmLabel} onCancel={() => setModal(null)} onConfirm={modal.onConfirm} />}
      {modal && modal.kind === "purchases" && <PurchaseEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
        onSubmit={(rows) => { setData((d) => ({ ...d, purchases: replaceEntryRows(d.purchases, modal.rows.map((r) => r.id), rows) })); afterSave("Transaction saved"); setModal(null); }} />}
      {modal && modal.kind === "disbursements" && <DisbEntryModal data={data} setData={setData} initialRows={modal.rows} onCancel={() => setModal(null)}
        onSubmit={(rows) => { setData((d) => ({ ...d, disbursements: replaceEntryRows(d.disbursements, modal.rows.map((r) => r.id), rows) })); afterSave("Transaction saved"); setModal(null); }} />}
      {modal && modal.kind === "find" && (
        <EntryModalShell title={`Find transaction — ${modal.line.name || modal.line.tin}`} submitLabel="Close" onCancel={() => setModal(null)} onSubmit={() => setModal(null)}>
          <div className="modal-lines">
            {modal.hits.length === 0 ? <p className="rc-note">No transaction in the quarter matches this TIN or amount ({fmtPlain(modal.line.qap)}).</p> : (
              <table className="ledger-table"><thead><tr><th>Date</th><th>Journal</th><th>Ref</th><th>Party</th><th>ATC</th><th className="num-head">EWT</th><th></th></tr></thead>
                <tbody>{modal.hits.map((h) => <tr key={h.journalKey + h.rowId}><td>{h.date}</td><td>{h.label}</td><td>{h.ref}</td><td>{h.party}</td><td>{h.atc || "—"}</td><td className="num">{fmtPlain(h.amt)}</td>
                  <td>{SRC[h.journalKey] && <button className="io-btn vt-act" onClick={() => openTxn(h.journalKey, h.rowId)}>Open</button>}</td></tr>)}</tbody></table>
            )}
          </div>
        </EntryModalShell>
      )}
      {toast && <div className="vt-toast" role="status"><Check size={15} /><span>{toast}</span><button className="modal-close" onClick={() => setToast(null)}><X size={14} /></button></div>}
    </>
  );
}

function EwtLineTable({ groups, total, cols, cells, actions, sel, setSel, lineLocked }) {
  const toggle = (k) => setSel((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const unexplained = total == null ? 0 : round2(total - groups.reduce((a, g) => a + g.subtotal, 0));
  if (!groups.length && Math.abs(unexplained) < 0.01) return <div className="vt-empty">No differences.</div>;
  const n = cols.length + (sel ? 2 : 1);
  return (
    <div className="table-scroll">
      <table className="ledger-table vt-lines">
        <thead><tr>{sel && <th style={{ width: 28 }}></th>}{cols.map((c) => <th key={c} className={/amount|withheld|payment|Difference|Rate/i.test(c) ? "num-head" : ""}>{c}</th>)}<th>Actions</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <React.Fragment key={g.reason}>
              <tr className="vt-reason"><td colSpan={n}>{g.reason}. {g.label}</td></tr>
              {g.lines.map((l) => (
                <tr key={l.key} className={sel && sel.has(l.key) ? "row-selected" : ""}>
                  {sel && <td className="text-center"><input type="checkbox" className="row-check" checked={sel.has(l.key)} disabled={lineLocked(l)} onChange={() => toggle(l.key)} /></td>}
                  {cells(l).map((v, i) => <td key={i} className={/amount|withheld|payment|Difference|Rate/i.test(cols[i]) ? "num" : ""}><div className="vt-desc" title={String(v)}>{v}</div></td>)}
                  <td><div className="vt-actions">{actions(l)}</div></td>
                </tr>
              ))}
              <tr className="vt-subtotal"><td colSpan={n - 2}>Subtotal — {g.label}</td><td className="num">{fmtParen(g.subtotal)}</td><td></td></tr>
            </React.Fragment>
          ))}
          {Math.abs(unexplained) >= 0.01 && <tr className="vt-subtotal"><td colSpan={n - 2}>Unexplained</td><td className="num">{fmtParen(unexplained)}</td><td></td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// Company Details → Tax accounts: which liability accounts are EWT Payable.
function TaxAccountsCard({ data, setData }) {
  const accts = ewtPayableAccounts(data);
  const liab = (data.coa || []).filter((a) => a.type === "Liability");
  const toggle = (code) => setData((d) => {
    const cur = ewtPayableAccounts(d);
    const next = cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code];
    return { ...d, taxAccounts: { ...(d.taxAccounts || {}), ewtPayable: next.length ? next : ["2300"] } };
  });
  return (
    <div className="form-card imp-settings">
      <div className="sub-block-title">Tax accounts</div>
      <p className="rc-note">EWT Payable account(s) the EWT Schedule reconciles to. Pick more than one if your chart splits EWT Payable by type.</p>
      <div className="tax-acct-list">
        {liab.map((a) => (
          <label key={a.code} className="qf-check"><input type="checkbox" checked={accts.includes(a.code)} onChange={() => toggle(a.code)} /> {a.code} · {a.name}</label>
        ))}
      </div>
    </div>
  );
}

/* ============================== CREDIT MEMOS (register; posts through the General Journal) ============================== */
// A working register, not a book of accounts. A credit memo reaches the books only when posted, which
// creates one General Journal entry dated on the CM date and tagged with creditMemoId. The VAT Schedule,
// SLS and AR aging read the posted GJ entries (or the posted CM), never drafts.

const CM_TYPES = ["Sales return", "Sales allowance"];
const CM_SETTLE_AR = "Apply to open AR", CM_SETTLE_REFUND = "Refund to customer", CM_SETTLE_CREDIT = "Credit for future invoices";
const CM_SETTLEMENTS = [CM_SETTLE_AR, CM_SETTLE_REFUND, CM_SETTLE_CREDIT];
const CM_CLASSES = ["Taxable", "Zero-Rated", "Exempt"];

const CM_ACCOUNT_DEFS = [
  ["salesReturns", "Sales Returns and Allowances", /sales returns?/i, ["4003", "Sales Returns and Allowances", "Revenue", "Revenue", "Revenue", "Contra-revenue"]],
  ["salesAllowances", "Sales Allowances", /sales (returns? and )?allowances?/i, null],
  ["refundPayable", "Refund Payable – Customers", /refund payable/i, ["2110", "Refund Payable – Customers", "Liability", "Current Liabilities", "Current Liabilities", ""]],
  ["customerCredits", "Customer Deposits / Credits", /customer (deposits?|credits?)/i, ["2120", "Customer Deposits / Credits", "Liability", "Current Liabilities", "Current Liabilities", ""]],
  ["lossOnReturns", "Loss on Returns", /loss on (sales )?returns?/i, ["6180", "Loss on Sales Returns", "Expense", "Operating expense", "Operating expense", ""]],
  ["inventory", "Inventory", /^inventor/i, null],
  ["costOfSales", "Cost of Sales", /^cost of (goods )?sales|^purchases$/i, null],
];
function cmAccounts(data) {
  const s = data.cmAccounts || {};
  const find = (re) => { const a = (data.coa || []).find((x) => re.test(x.name || "")); return a ? a.code : ""; };
  const out = {};
  CM_ACCOUNT_DEFS.forEach(([k, , re]) => { out[k] = s[k] || find(re); });
  if (!out.salesAllowances) out.salesAllowances = out.salesReturns;
  if (!out.inventory) out.inventory = "1300";
  if (!out.costOfSales) out.costOfSales = "5001";
  out.ar = "1200"; out.outputVat = "2200";
  return out;
}
const cmSettleAccount = (acc, settlement) => (settlement === CM_SETTLE_REFUND ? acc.refundPayable : settlement === CM_SETTLE_CREDIT ? acc.customerCredits : acc.ar);

// Classes the original invoice carries (its "VAT Type"): a CM line can only credit those.
function invoiceClasses(inv) {
  if (!inv) return [];
  const c = [];
  if (num(inv.vatable)) c.push("Taxable");
  if (num(inv.zeroRated)) c.push("Zero-Rated");
  if (num(inv.exempt)) c.push("Exempt");
  return c.length ? c : ["Taxable"];
}
function computeCmLine(l, isVat) {
  const net = round2(num(l.amount));
  const computedVat = l.vatClass === "Taxable" && isVat ? round2(net * 0.12) : 0;
  const has = l.vatOverride !== undefined && l.vatOverride !== null && l.vatOverride !== "";
  const vat = has ? round2(num(l.vatOverride)) : computedVat;
  return { ...l, net, computedVat, vat };
}
function computeCreditMemo(cm, data) {
  const isVat = isVatCompany(data);
  const lines = (cm.lines || []).map((l) => computeCmLine(l, isVat));
  const totalNet = round2(lines.reduce((a, l) => a + l.net, 0));
  const totalVat = round2(lines.reduce((a, l) => a + l.vat, 0));
  return { ...cm, lines, totalNet, totalVat, total: round2(totalNet + totalVat) };
}
function cmPostedJv(data, cm) {
  return cm.jvId ? (data.generalJournal || []).find((jv) => jv.id === cm.jvId) || null : null;
}
const cmStatus = (data, cm) => (cmPostedJv(data, cm) ? "Posted" : "Draft");
function cmOriginalInvoice(data, cm) {
  return cm.invoiceMode === "external" ? null : (data.sales || []).find((s) => s.id === cm.origInvoiceId) || null;
}
// Already credited on an invoice by other CMs (draft or posted), in gross (net + VAT).
function creditedOnInvoice(data, invoiceId, exceptId) {
  return round2((data.creditMemos || []).filter((x) => x.id !== exceptId && x.origInvoiceId === invoiceId && x.invoiceMode !== "external")
    .reduce((a, x) => a + computeCreditMemo(x, data).total, 0));
}
function suggestNextCmNo(data, dateStr) {
  const d = parseAppDate(dateStr);
  const y = d ? d.getFullYear() : new Date().getFullYear();
  const prefix = `CM-${y}-`;
  const seqs = (data.creditMemos || []).map((x) => String(x.cmNo || "")).filter((n) => n.startsWith(prefix)).map((n) => parseInt(n.slice(prefix.length), 10)).filter((n) => !isNaN(n));
  return `${prefix}${String((seqs.length ? Math.max(...seqs) : 0) + 1).padStart(3, "0")}`;
}

// The General Journal entry a credit memo posts as.
function buildCreditMemoJv(data, cmIn, jvNo) {
  const cm = computeCreditMemo(cmIn, data);
  const acc = cmAccounts(data);
  const revAcct = cm.type === "Sales allowance" ? acc.salesAllowances : acc.salesReturns;
  const lines = [];
  cm.lines.forEach((l) => { if (l.net) lines.push({ id: uid(), account: l.account || revAcct, debit: l.net, credit: 0, vatClass: l.vatClass }); });
  if (cm.totalVat) lines.push({ id: uid(), account: acc.outputVat, debit: cm.totalVat, credit: 0, vatClass: "Taxable" });
  lines.push({ id: uid(), account: cmSettleAccount(acc, cm.settlement), debit: 0, credit: cm.total });
  const g = cm.goods || {};
  if (cm.type === "Sales return" && g.enabled && num(g.cost)) {
    lines.push({ id: uid(), account: g.notResaleable ? (g.lossAccount || acc.lossOnReturns) : (g.inventoryAccount || acc.inventory), debit: round2(num(g.cost)), credit: 0 });
    lines.push({ id: uid(), account: g.cosAccount || acc.costOfSales, debit: 0, credit: round2(num(g.cost)) });
  }
  return {
    id: uid(), jvNo: jvNo || suggestNextJvNo(data.generalJournal, cm.date), date: cm.date,
    particulars: `Credit Memo ${cm.cmNo} – ${cm.customer} – re Invoice ${cm.origInvoiceNo || "—"} dated ${cm.origInvoiceDate || "—"} – ${cm.reason}`,
    lines,
    creditMemoId: cm.id, creditMemoNo: cm.cmNo, customer: cm.customer, customerTin: cm.tin,
    origInvoiceNo: cm.origInvoiceNo, origInvoiceDate: cm.origInvoiceDate, settlement: cm.settlement,
    cmLines: cm.lines.map((l) => ({ vatClass: l.vatClass, net: l.net, vat: l.vat })),
  };
}
function postCreditMemos(d, ids) {
  let next = d;
  ids.forEach((id) => {
    const cm = (next.creditMemos || []).find((x) => x.id === id);
    if (!cm || cmPostedJv(next, cm)) return;
    const jv = buildCreditMemoJv(next, cm);
    next = { ...next, generalJournal: [...next.generalJournal, jv], creditMemos: next.creditMemos.map((x) => (x.id === id ? { ...x, jvId: jv.id, status: "Posted" } : x)) };
  });
  return next;
}
function unpostCreditMemo(d, id) {
  const cm = (d.creditMemos || []).find((x) => x.id === id);
  if (!cm) return d;
  return { ...d, generalJournal: d.generalJournal.filter((jv) => jv.id !== cm.jvId), creditMemos: d.creditMemos.map((x) => (x.id === id ? { ...x, jvId: "", status: "Draft" } : x)) };
}
// Posted credit memos, read from their GJ entries (date, customer, per-class net/VAT).
function postedCreditMemoEntries(data) {
  return (data.generalJournal || []).filter((jv) => jv.creditMemoId && Array.isArray(jv.cmLines));
}
function cmCwtNote(data, inv) {
  if (!inv) return null;
  const rs = (data.receipts || []).filter((r) => r.appliedToSalesId === inv.id && num(r.cwt));
  if (!rs.length) return null;
  return { cwt: round2(rs.reduce((a, r) => a + num(r.cwt), 0)), atc: [...new Set(rs.map((r) => r.atc).filter(Boolean))].join(", ") };
}

async function printCreditMemoPdf(data, cmIn) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 10000);
  const cm = computeCreditMemo(cmIn, data);
  const c = data.company || {};
  const doc = new jsPDFCtor({ unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  let y = 16;
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text(c.registeredName || c.name || "", W / 2, y, { align: "center" }); y += 5;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(`TIN: ${c.tin || "—"}`, W / 2, y, { align: "center" }); y += 4.5;
  doc.text([c.addr1 || c.address, c.addr2].filter(Boolean).join(", ") || "", W / 2, y, { align: "center", maxWidth: W - 40 }); y += 9;
  doc.setFillColor(222, 222, 222); doc.rect(14, y - 5, W - 28, 8, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text("CREDIT MEMO", W / 2, y, { align: "center" }); y += 9;
  doc.setFontSize(9);
  const kv = (k, v, x, yy) => { doc.setFont("helvetica", "bold"); doc.text(k, x, yy); doc.setFont("helvetica", "normal"); doc.text(String(v || "—"), x + 32, yy, { maxWidth: 62 }); };
  kv("CM No.", cm.cmNo, 14, y); kv("CM Date", cm.date, 110, y); y += 5.5;
  kv("Customer", cm.customer, 14, y); kv("TIN", cm.tin, 110, y); y += 5.5;
  kv("Address", cm.address, 14, y); kv("Type", cm.type, 110, y); y += 5.5;
  kv("Original invoice", cm.origInvoiceNo, 14, y); kv("Invoice date", cm.origInvoiceDate, 110, y); y += 5.5;
  kv("Reason", cm.reason, 14, y); y += 9;
  doc.autoTable({
    startY: y, margin: { left: 14, right: 14 }, theme: "grid",
    head: [["Description", "Qty", "VAT class", "Amount (net of VAT)", "VAT"]],
    body: cm.lines.map((l) => [l.desc || "", l.qty || "", l.vatClass, fmtPlain(l.net), fmtPlain(l.vat)]),
    headStyles: { fillColor: [222, 222, 222], textColor: 0, fontStyle: "bold" },
    styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: [180, 180, 180] },
    columnStyles: { 1: { halign: "right", cellWidth: 16 }, 3: { halign: "right", cellWidth: 36 }, 4: { halign: "right", cellWidth: 28 } },
  });
  y = doc.lastAutoTable.finalY + 6;
  const by = (cls) => round2(cm.lines.filter((l) => l.vatClass === cls).reduce((a, l) => a + l.net, 0));
  [["VATable sales", by("Taxable")], ["Zero-rated sales", by("Zero-Rated")], ["VAT-exempt sales", by("Exempt")], ["VAT", cm.totalVat], ["TOTAL", cm.total]].forEach(([k, v], i) => {
    doc.setFont("helvetica", i === 4 ? "bold" : "normal");
    if (i === 4) { doc.setFillColor(222, 222, 222); doc.rect(W - 84, y - 4, 70, 6, "F"); }
    doc.text(k, W - 82, y); doc.text(fmtPlain(v), W - 16, y, { align: "right" }); y += 5.5;
  });
  y += 18;
  doc.setFont("helvetica", "normal");
  ["Prepared by", "Approved by", "Received by customer"].forEach((label, i) => {
    const x = 14 + i * ((W - 28) / 3);
    doc.line(x + 4, y, x + (W - 28) / 3 - 4, y);
    doc.text(label, x + ((W - 28) / 3) / 2, y + 4.5, { align: "center" });
  });
  doc.save(safeFilename(`${c.name || "Client"} - Credit Memo ${cm.cmNo}`) + ".pdf");
}

const blankCmLine = (cls) => ({ id: uid(), desc: "", qty: "", amount: 0, vatClass: cls || "Taxable", vatOverride: "", account: "" });

function CreditMemoModal({ data, initial, onCancel, onSubmit }) {
  const editing = !!(initial && initial.id);
  const [v, setV] = useState(() => initial ? { ...initial, lines: (initial.lines || []).map((l) => ({ ...l })) } : {
    id: uid(), cmNo: suggestNextCmNo(data, todayMDY()), date: todayMDY(), customer: "", tin: "", address: "",
    invoiceMode: "haki", origInvoiceId: "", origInvoiceNo: "", origInvoiceDate: "", origVatClass: "Taxable", origAmount: 0,
    type: "Sales return", reason: "", settlement: CM_SETTLE_AR, lines: [blankCmLine()], goods: { enabled: false, cost: 0, notResaleable: false }, status: "Draft",
  });
  const [cmNoTouched, setCmNoTouched] = useState(editing);
  const set = (k, val) => setV((p) => {
    const n = { ...p, [k]: val };
    if (k === "date" && !cmNoTouched) n.cmNo = suggestNextCmNo(data, val);
    return n;
  });
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const custOptions = data.customers.map((c) => c.name).filter(Boolean);
  const inv = v.invoiceMode === "haki" ? (data.sales || []).find((s) => s.id === v.origInvoiceId) : null;
  const custInvoices = (data.sales || []).filter((s) => (s.customer || "").trim().toLowerCase() === (v.customer || "").trim().toLowerCase())
    .sort((a, b) => (parseAppDate(b.date) || 0) - (parseAppDate(a.date) || 0));
  const invOptions = custInvoices.map((s) => {
    const done = creditedOnInvoice(data, s.id, v.id);
    return { value: s.id, label: `${s.siNo || "—"} · ${s.date} · ${fmtPlain(s.total)} · ${invoiceClasses(s).join("/")}${done ? ` · credited ${fmtPlain(done)}` : ""}` };
  });
  const classes = v.invoiceMode === "external" ? CM_CLASSES : invoiceClasses(inv);
  const pickCustomer = (name) => {
    const c = data.customers.find((x) => (x.name || "").toLowerCase() === (name || "").toLowerCase());
    setV((p) => ({ ...p, customer: name, tin: c ? c.tin : p.tin, address: c ? c.address : p.address, origInvoiceId: "", origInvoiceNo: "", origInvoiceDate: "" }));
  };
  const pickInvoice = (id) => {
    const s = (data.sales || []).find((x) => x.id === id);
    if (!s) { set("origInvoiceId", ""); return; }
    const cls = invoiceClasses(s);
    const ar = s.terms === "Credit" ? getOutstandingBalance(s, agingPayments(AGING_SIDES.AR, data, v.id), "appliedToSalesId") : 0;
    setV((p) => ({ ...p, origInvoiceId: id, origInvoiceNo: s.siNo || "", origInvoiceDate: s.date, origAmount: num(s.total), tin: p.tin || s.tin, address: p.address || s.address,
      lines: p.lines.map((l) => (cls.includes(l.vatClass) ? l : { ...l, vatClass: cls[0], vatOverride: "" })),
      settlement: ar > 0.01 ? CM_SETTLE_AR : (p.settlement === CM_SETTLE_AR ? CM_SETTLE_REFUND : p.settlement) }));
  };
  const updLine = (id, patch) => setV((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const c = computeCreditMemo(v, data);
  const invBalance = inv && inv.terms === "Credit" ? getOutstandingBalance(inv, agingPayments(AGING_SIDES.AR, data, v.id), "appliedToSalesId") : 0;
  const arDisabled = v.invoiceMode === "haki" && (!inv || invBalance <= 0.01);
  const remaining = v.invoiceMode === "haki" ? (inv ? round2(num(inv.total) - creditedOnInvoice(data, inv.id, v.id)) : 0) : round2(num(v.origAmount) - creditedOnInvoice(data, null, v.id));
  const errors = [];
  if (!String(v.cmNo || "").trim()) errors.push("CM No. is required.");
  else if ((data.creditMemos || []).some((x) => x.id !== v.id && String(x.cmNo).trim().toLowerCase() === String(v.cmNo).trim().toLowerCase())) errors.push(`CM No. ${v.cmNo} is already used.`);
  if (!parseAppDate(v.date)) errors.push("CM date is required.");
  if (!v.customer) errors.push("Pick the customer.");
  if (v.invoiceMode === "haki" && !inv) errors.push("Pick the original invoice, or choose “Invoice not in Haki”.");
  if (v.invoiceMode === "external" && (!v.origInvoiceNo || !parseAppDate(v.origInvoiceDate) || !num(v.origAmount))) errors.push("Enter the invoice no., date and original amount.");
  if (!String(v.reason || "").trim()) errors.push("The reason is required.");
  const invDate = parseAppDate(inv ? inv.date : v.origInvoiceDate), cmDate = parseAppDate(v.date);
  if (invDate && cmDate && cmDate < invDate) errors.push("The CM date can't be earlier than the original invoice date.");
  if (inv && ewtTinKey(inv.tin) && ewtTinKey(v.tin) && ewtTinKey(inv.tin).slice(0, 9) !== ewtTinKey(v.tin).slice(0, 9)) errors.push("The customer's TIN differs from the original invoice — a credit memo must go to the same customer.");
  if (c.total > remaining + 0.005) errors.push(`Exceeds remaining creditable amount of ${fmtPlain(remaining)}.`);
  if (v.settlement === CM_SETTLE_AR && arDisabled) errors.push("Invoice fully paid — use Refund or Credit for future invoices.");
  if (!c.total) errors.push("Enter at least one line amount.");
  const cwt = cmCwtNote(data, inv);
  const vatWarn = c.lines.filter((l) => Math.abs(l.vat - l.computedVat) > 1);
  const submit = () => { if (!errors.length) onSubmit({ ...c, status: initial && initial.status === "Posted" ? "Posted" : "Draft" }); };
  return (
    <EntryModalShell title={editing ? `Edit credit memo ${initial.cmNo}` : "New credit memo"} submitLabel={editing ? "Save changes" : "Save as draft"} onCancel={onCancel} onSubmit={submit} lockDates={[]}>
      <LabeledField label="CM No."><Field value={v.cmNo} onChange={(x) => { setCmNoTouched(true); set("cmNo", x); }} placeholder="CM-2026-001" /></LabeledField>
      <LabeledField label="CM Date (posting & VAT period)"><Field type="date" value={v.date} onChange={(x) => set("date", x)} /></LabeledField>
      <LabeledField label="Customer"><Field type="combo" options={custOptions} value={v.customer} onChange={pickCustomer} /></LabeledField>
      <LabeledField label="TIN"><Field value={v.tin} onChange={(x) => set("tin", x)} /></LabeledField>
      <LabeledField label="Address" wide><Field value={v.address} onChange={(x) => set("address", x)} /></LabeledField>
      <LabeledField label="Original invoice" wide>
        <div className="cm-inv-row">
          <select className="io-select" value={v.invoiceMode} onChange={(e) => set("invoiceMode", e.target.value)}>
            <option value="haki">From the Sales Journal</option><option value="external">Invoice not in Haki</option>
          </select>
          {v.invoiceMode === "haki"
            ? <Field type="combo" options={invOptions} value={v.origInvoiceId} onChange={pickInvoice} placeholder={v.customer ? "Search invoice no." : "Pick the customer first"} />
            : <span className="cm-ext"><Field value={v.origInvoiceNo} onChange={(x) => set("origInvoiceNo", x)} placeholder="Invoice No." /><Field type="date" value={v.origInvoiceDate} onChange={(x) => set("origInvoiceDate", x)} /><Field type="number" align="right" value={v.origAmount} onChange={(x) => set("origAmount", x)} placeholder="Original amount" /></span>}
        </div>
      </LabeledField>
      <LabeledField label="Type"><Field type="select" options={CM_TYPES} value={v.type} onChange={(x) => set("type", x || "Sales return")} /></LabeledField>
      <LabeledField label="Settlement">
        <select className="ledger-field" value={v.settlement} onChange={(e) => set("settlement", e.target.value)}>
          {CM_SETTLEMENTS.map((s) => <option key={s} value={s} disabled={s === CM_SETTLE_AR && arDisabled}>{s}{s === CM_SETTLE_AR && arDisabled ? " — invoice fully paid" : ""}</option>)}
        </select>
      </LabeledField>
      <LabeledField label="Reason (printed on the CM)" wide><Field value={v.reason} onChange={(x) => set("reason", x)} /></LabeledField>
      {cwt && <div className="qf-hint">The customer withheld {fmtPlain(cwt.cwt)} on this invoice{cwt.atc ? ` (ATC ${cwt.atc})` : ""}. If this return reduces the income payment, the customer may need to adjust their 2307 / QAP. The CWT log isn't changed.</div>}
      <div className="modal-lines">
        <div className="ml-lines-label">Lines</div>
        {v.lines.map((l, i) => {
          const cl = c.lines[i];
          return (
            <div key={l.id} className="ml-line-card">
              <div className="ml-line-head"><span>Line {i + 1}</span>{v.lines.length > 1 && <button type="button" className="del-btn" onClick={() => setV((p) => ({ ...p, lines: p.lines.filter((x) => x.id !== l.id) }))}><X size={13} /></button>}</div>
              <div className="ml-line-grid">
                <LabeledField label="Description / item" wide><Field value={l.desc} onChange={(x) => updLine(l.id, { desc: x })} /></LabeledField>
                <LabeledField label="Qty (optional)"><Field value={l.qty} onChange={(x) => updLine(l.id, { qty: x })} /></LabeledField>
                <LabeledField label="Amount (net of VAT)"><Field type="number" align="right" value={l.amount} onChange={(x) => updLine(l.id, { amount: x })} /></LabeledField>
                <LabeledField label={classes.length === 1 && v.invoiceMode === "haki" ? "VAT Type (locked to the invoice)" : "VAT Type"}>
                  <select className="ledger-field" value={l.vatClass} disabled={classes.length === 1 && v.invoiceMode === "haki"} onChange={(e) => updLine(l.id, { vatClass: e.target.value, vatOverride: "" })}>
                    {classes.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </LabeledField>
                <LabeledField label={`Output VAT (computed ${fmtPlain(cl.computedVat)})`}><Field type="number" align="right" value={l.vatOverride === "" || l.vatOverride == null ? cl.computedVat : l.vatOverride} onChange={(x) => updLine(l.id, { vatOverride: x })} disabled={l.vatClass !== "Taxable"} /></LabeledField>
                <LabeledField label="Account (default from settings)"><Field type="combo" options={acctOptions} value={l.account || (v.type === "Sales allowance" ? cmAccounts(data).salesAllowances : cmAccounts(data).salesReturns)} onChange={(x) => updLine(l.id, { account: x })} /></LabeledField>
              </div>
            </div>
          );
        })}
        <AddRowBtn onClick={() => setV((p) => ({ ...p, lines: [...p.lines, blankCmLine(classes[0])] }))}>Add another line</AddRowBtn>
      </div>
      {vatWarn.length > 0 && <div className="qf-hint imp-warn">Output VAT differs from 12% of the amount by more than ₱1.00 on {vatWarn.length} line{vatWarn.length === 1 ? "" : "s"}.</div>}
      {v.type === "Sales return" && (
        <div className="modal-lines cm-goods">
          <label className="qf-check"><input type="checkbox" checked={!!(v.goods && v.goods.enabled)} onChange={(e) => set("goods", { ...(v.goods || {}), enabled: e.target.checked })} /> Goods returned to stock</label>
          {v.goods && v.goods.enabled && (
            <div className="ml-line-grid" style={{ marginTop: 8 }}>
              <LabeledField label="Cost amount"><Field type="number" align="right" value={v.goods.cost} onChange={(x) => set("goods", { ...v.goods, cost: x })} /></LabeledField>
              <LabeledField label=" "><label className="qf-check"><input type="checkbox" checked={!!v.goods.notResaleable} onChange={(e) => set("goods", { ...v.goods, notResaleable: e.target.checked })} /> Not resaleable (Loss on Returns)</label></LabeledField>
              <LabeledField label={v.goods.notResaleable ? "Loss on Returns account" : "Inventory account"}><Field type="combo" options={acctOptions} value={(v.goods.notResaleable ? v.goods.lossAccount : v.goods.inventoryAccount) || (v.goods.notResaleable ? cmAccounts(data).lossOnReturns : cmAccounts(data).inventory)} onChange={(x) => set("goods", { ...v.goods, [v.goods.notResaleable ? "lossAccount" : "inventoryAccount"]: x })} /></LabeledField>
              <LabeledField label="Cost of Sales account"><Field type="combo" options={acctOptions} value={v.goods.cosAccount || cmAccounts(data).costOfSales} onChange={(x) => set("goods", { ...v.goods, cosAccount: x })} /></LabeledField>
            </div>
          )}
        </div>
      )}
      <ComputedPreview items={[["Net", fmt(c.totalNet)], ["Output VAT", fmt(c.totalVat)], ["Total credit", fmt(c.total)], ["Remaining creditable", fmt(remaining)]]} />
      {errors.length > 0 && <div className="qf-error">{errors.join(" ")}</div>}
    </EntryModalShell>
  );
}

function CreditMemosPage({ data, setData, onNavigate }) {
  const lock = React.useContext(LockPeriodContext);
  const [modal, setModal] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const flash = (text, type = "success") => { setMsg({ type, text }); setTimeout(() => setMsg(null), 6000); };
  const importHook = useJournalImport("creditmemos", data, ({ newRows }) => setData((d) => ({ ...d, creditMemos: [...(d.creditMemos || []), ...newRows] })));
  const all = (data.creditMemos || []).map((x) => ({ ...computeCreditMemo(x, data), status: cmStatus(data, x), jv: cmPostedJv(data, x) }));
  const rows = all.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["cmNo", "customer", "tin", "origInvoiceNo", "reason"], search))
    .sort((a, b) => (parseAppDate(a.date) || 0) - (parseAppDate(b.date) || 0));
  const exportHook = useJournalExport("creditmemos", data, rows, Object.fromEntries(data.coa.map((a) => [a.code, a])));
  const pg = usePagination(rows);
  const totals = rows.reduce((a, r) => ({ net: a.net + r.totalNet, vat: a.vat + r.totalVat, total: a.total + r.total }), { net: 0, vat: 0, total: 0 });
  const acc = cmAccounts(data);
  const acctName = (code) => { const a = data.coa.find((x) => x.code === code); return a ? `${code} ${a.name}` : code || "—"; };

  const askPost = (ids) => {
    const list = all.filter((r) => ids.includes(r.id) && r.status === "Draft");
    if (!list.length) return;
    const locked = list.filter((r) => isDateLocked(r.date, lock));
    if (locked.length) { flash(`Can't post ${locked.map((r) => r.cmNo).join(", ")} — the books are locked through ${lockLabel(lock)}.`, "error"); return; }
    const missing = [...new Set(list.flatMap((r) => cmMissingAccounts(data, r)))];
    if (missing.length) {
      const labels = missing.map((k) => (CM_ACCOUNT_DEFS.find((x) => x[0] === k) || [])[1]).join(", ");
      setConfirm({ title: "Missing accounts", confirmLabel: "Create and continue",
        message: `Posting needs these accounts, which aren't in the Chart of Accounts yet: ${labels}. Create them now? (You can change them in Company Details → Default accounts.)`,
        onConfirm: () => { setData((d) => missing.reduce((acc2, k) => createCmAccount(acc2, k), d)); setConfirm(null); flash("Accounts created — click Post again."); } });
      return;
    }
    const one = list.length === 1 ? buildCreditMemoJv(data, list[0]) : null;
    setConfirm({
      title: list.length === 1 ? `Post ${list[0].cmNo}` : `Post ${list.length} credit memos`, confirmLabel: "Post to General Journal",
      message: one
        ? `Creates General Journal entry ${one.jvNo} dated ${one.date}: ${one.lines.map((l) => `${l.debit ? "Dr" : "Cr"} ${acctName(l.account)} ${fmtPlain(l.debit || l.credit)}`).join(" · ")}.`
        : `Creates ${list.length} General Journal entries, each dated on its CM date: ${list.map((r) => `${r.cmNo} (${r.date})`).join(", ")}.`,
      onConfirm: () => { setData((d) => postCreditMemos(d, list.map((r) => r.id))); setConfirm(null); sel.clear(); flash(`Posted ${list.length} credit memo${list.length === 1 ? "" : "s"} to the General Journal.`); },
    });
  };
  const askUnpost = (r) => {
    if (isDateLocked(r.date, lock)) { flash(`Can't unpost ${r.cmNo} — the books are locked through ${lockLabel(lock)}.`, "error"); return; }
    const applied = [...(data.receipts || []), ...(data.disbursements || [])].some((x) => x.appliedToCreditMemoId === r.id);
    if (applied) { flash(`Can't unpost ${r.cmNo} — it has been applied to a payment or refund.`, "error"); return; }
    setConfirm({ title: `Unpost ${r.cmNo}`, danger: true, confirmLabel: "Unpost", message: `Deletes General Journal entry ${r.jv ? r.jv.jvNo : ""} and returns ${r.cmNo} to Draft.`,
      onConfirm: () => { setData((d) => unpostCreditMemo(d, r.id)); setConfirm(null); } });
  };
  const askDelete = (ids) => {
    const posted = all.filter((r) => ids.includes(r.id) && r.status === "Posted");
    if (posted.length) { flash(`Unpost ${posted.map((r) => r.cmNo).join(", ")} before deleting.`, "error"); return; }
    setConfirm({ title: "Delete credit memo", danger: true, confirmLabel: "Delete", message: `Delete ${ids.length} draft credit memo${ids.length === 1 ? "" : "s"}? This cannot be undone.`,
      onConfirm: () => { setData((d) => ({ ...d, creditMemos: d.creditMemos.filter((x) => !ids.includes(x.id)) })); sel.clear(); setConfirm(null); } });
  };
  const missingKeys = CM_ACCOUNT_DEFS.filter(([k, , , def]) => def && !acc[k]).map(([k]) => k);
  const missingAccts = missingKeys.map((k) => (CM_ACCOUNT_DEFS.find((x) => x[0] === k) || [])[1]);

  return (
    <div>
      <SectionHeader icon={Undo2} title="Credit Memos"
        subtitle="Register of sales returns and allowances — not a book of accounts. A credit memo reaches the books only when you post it, as a General Journal entry dated on the CM date."
        right={<div className="header-actions"><ImportExportBar journalKey="creditmemos" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      {msg && <div className={"import-msg" + (msg.type === "error" ? " error" : "")}>{msg.text}</div>}
      {missingAccts.length > 0 && (
        <div className="pc-hint"><Info size={13} /> Missing default accounts: {missingAccts.join(", ")}.
          <button className="vs-link" onClick={() => setData((d) => missingKeys.reduce((a, k) => createCmAccount(a, k), d))}>Create them</button>
          {onNavigate && <button className="vs-link" onClick={() => onNavigate("company")}>Choose existing accounts</button>}</div>
      )}
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <button className="io-btn accent" onClick={() => askPost([...sel.selected])}>Post selected</button>
          <button className="io-btn danger" onClick={() => askDelete([...sel.selected])}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search CM no., customer, invoice, reason…" />
            {pg.total > 25 && <PageSizeSelect pg={pg} />}
          </div>
          <AddRowBtn onClick={() => setModal({})}>New credit memo</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{ width: 32 }}><SelectAllCheckbox ids={pg.pageRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{ minWidth: 100 }}>CM No.</th><th style={{ minWidth: 90 }}>CM Date</th><th style={{ minWidth: 160 }}>Customer</th>
              <th style={{ minWidth: 130 }}>Original invoice</th><th style={{ minWidth: 100 }}>Type</th><th style={{ minWidth: 140 }}>Settlement</th>
              <th className="num-head" style={{ minWidth: 100 }}>Net</th><th className="num-head" style={{ minWidth: 90 }}>VAT</th><th className="num-head" style={{ minWidth: 100 }}>Total</th>
              <th style={{ minWidth: 120 }}>Status</th><th style={{ minWidth: 170 }}></th>
            </tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={12} className="empty-row">{all.length ? "No credit memos match this filter." : "No credit memos yet — add one above."}</td></tr>}
              {pg.pageRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td>{r.cmNo}</td><td>{r.date}</td><td><div className="vt-desc" title={r.customer}>{r.customer}</div></td>
                  <td>{r.origInvoiceNo || "—"}<div className="vt-sub">{r.origInvoiceDate}{r.invoiceMode === "external" ? " · not in Haki" : ""}</div></td>
                  <td>{r.type}</td><td>{r.settlement}</td>
                  <td className="num">{fmtPlain(r.totalNet)}</td><td className="num">{fmtPlain(r.totalVat)}</td><td className="num">{fmtPlain(r.total)}</td>
                  <td>{r.status === "Posted"
                    ? <button className="td-tag imp-received imp-badge" onClick={() => onNavigate && onNavigate("generaljournal")} title="Open the General Journal">Posted · {r.jv.jvNo}</button>
                    : <span className="td-tag imp-unposted">Draft</span>}</td>
                  <td><div className="vt-actions">
                    {r.status === "Draft" ? <button className="io-btn vt-act accent" onClick={() => askPost([r.id])}>Post</button> : <button className="io-btn vt-act" onClick={() => askUnpost(r)}>Unpost</button>}
                    <button className="io-btn vt-act" onClick={() => printCreditMemoPdf(data, r).catch(() => flash("Couldn't build the PDF — it needs an internet connection the first time.", "error"))}>Print</button>
                    <EditBtn disabled={r.status === "Posted"} title={r.status === "Posted" ? "Unpost first to change the amounts" : undefined} onClick={() => setModal({ row: (data.creditMemos || []).find((x) => x.id === r.id) })} />
                    {r.status === "Posted" ? <DelBtnLocked title="Unpost it first" /> : <DelBtn onClick={() => askDelete([r.id])} />}
                  </div></td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && <tfoot><tr><td colSpan={7} className="totals-label">Totals</td><td className="num">{fmtPlain(totals.net)}</td><td className="num">{fmtPlain(totals.vat)}</td><td className="num">{fmtPlain(totals.total)}</td><td colSpan={2}></td></tr></tfoot>}
          </table>
        </div>
        <PaginationBar pg={pg} />
      </div>
      {modal && (
        <CreditMemoModal data={data} initial={modal.row} onCancel={() => setModal(null)}
          onSubmit={(cm) => { setData((d) => ({ ...d, creditMemos: upsertById(d.creditMemos || [], cm) })); setModal(null); }} />
      )}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger={confirm.danger} onCancel={() => setConfirm(null)} onConfirm={confirm.onConfirm} />}
    </div>
  );
}

// Adds a missing default account to the COA (next free code from the suggested one) and selects it.
function createCmAccount(d, k) {
  const def = (CM_ACCOUNT_DEFS.find((x) => x[0] === k) || [])[3];
  if (!def) return d;
  const used = new Set((d.coa || []).map((a) => String(a.code)));
  let code = Number(def[0]);
  while (used.has(String(code))) code++;
  const [, name, type, category, accountType, notes] = def;
  const coa = [...d.coa, { id: String(code), code: String(code), name, type, category, accountType, notes }].sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  return { ...d, coa, cmAccounts: { ...(d.cmAccounts || {}), [k]: String(code) } };
}
// Accounts a credit memo needs before it can post.
function cmMissingAccounts(data, cm) {
  const acc = cmAccounts(data);
  const need = [cm.type === "Sales allowance" ? "salesAllowances" : "salesReturns", { [CM_SETTLE_REFUND]: "refundPayable", [CM_SETTLE_CREDIT]: "customerCredits" }[cm.settlement]].filter(Boolean);
  if (cm.goods && cm.goods.enabled && cm.goods.notResaleable && !cm.goods.lossAccount) need.push("lossOnReturns");
  const codes = new Set((data.coa || []).map((a) => a.code));
  return need.filter((k) => !acc[k] || !codes.has(acc[k]));
}

// Company Details → Default accounts (credit memos).
function DefaultAccountsCard({ data, setData }) {
  const acc = cmAccounts(data);
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const set = (k, v) => setData((d) => ({ ...d, cmAccounts: { ...(d.cmAccounts || {}), [k]: v } }));
  const create = (k) => setData((d) => createCmAccount(d, k));
  return (
    <div className="form-card imp-settings">
      <div className="sub-block-title">Default accounts — credit memos</div>
      <p className="rc-note">Accounts the Credit Memos register posts to.</p>
      <div className="form-grid">
        {CM_ACCOUNT_DEFS.map(([k, label, , def]) => (
          <LabeledField key={k} label={label}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <Field type="combo" options={acctOptions} value={(data.cmAccounts || {})[k] || acc[k]} onChange={(v) => set(k, v)} />
              {def && !acc[k] && <button className="io-btn accent" onClick={() => create(k)}>Create</button>}
            </div>
          </LabeledField>
        ))}
      </div>
    </div>
  );
}

/* ============================== GENERAL LEDGER ============================== */

function GeneralLedgerPage({ data, postings, coaMap }) {
  const [year, setYear] = useState(2026);
  const accountsWithActivity = useMemo(() => {
    const start = new Date(year, 0, 1), end = monthEnd(year, 11);
    const codes = new Set();
    postings.forEach((p) => { if (inRange(p.date, start, end)) codes.add(p.code); });
    return data.coa.filter((a) => codes.has(a.code));
  }, [postings, year, data.coa]);

  const rows = accountsWithActivity.map((acct) => {
    const monthsNet = MONTHS.map((_, idx) => {
      const start = new Date(year, idx, 1), end = monthEnd(year, idx);
      let debit = 0, credit = 0;
      postings.forEach((p) => { if (p.code === acct.code && inRange(p.date, start, end)) { debit += p.debit; credit += p.credit; } });
      return round2(debit - credit);
    });
    const yearTotal = round2(monthsNet.reduce((a, b) => a + b, 0));
    return { acct, monthsNet, yearTotal };
  });

  return (
    <div>
      <SectionHeader icon={ClipboardList} title="Monthly Ledger" subtitle="Monthly net movement per account, rolled up automatically from all journals."
        right={<select className="year-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>{getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}</select>} />
      {rows.length === 0 ? <div className="empty-panel">No posted activity for {year} yet.</div> : (
      <div className="ledger-wrap">
        <div className="table-scroll">
          <table className="ledger-table report-table ml-compact">
            <thead><tr><th style={{minWidth:190, position:"sticky", left:0}}>Account</th>
              {MONTHS.map((m) => <th key={m} className="num-head" style={{minWidth:76}}>{m.slice(0,3)}</th>)}
              <th className="num-head" style={{minWidth:100}}>Year Total</th></tr></thead>
            <tbody>
              {rows.map(({ acct, monthsNet, yearTotal }) => (
                <tr key={acct.code}>
                  <td style={{position:"sticky", left:0, background:"var(--paper)"}}>{acct.code} · {acct.name}</td>
                  {monthsNet.map((v, i) => <td key={i} className="num">{v === 0 ? "—" : fmtParen(v)}</td>)}
                  <td className="num" style={{ fontWeight: 600 }}>{fmtParen(yearTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
}

/* ============================== TRANSACTION DETAILS ============================== */

function ReclassModal({ data, count, currentCode, onCancel, onApply }) {
  const acctOptions = data.coa.filter((a) => a.code !== currentCode).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const [newCode, setNewCode] = useState("");
  const [error, setError] = useState("");
  return (
    <EntryModalShell title={`Reclass — ${count} transaction${count === 1 ? "" : "s"}`} submitLabel="Apply reclass" onCancel={onCancel}
      onSubmit={() => { if (!newCode) { setError("Choose the account to reclass to."); return; } onApply(newCode); }}>
      {error && <div className="qf-error">{error}</div>}
      <LabeledField label="Reclass to Account" wide>
        <Field type="combo" options={acctOptions} value={newCode} onChange={setNewCode} />
      </LabeledField>
      <div className="qf-hint">This moves the {count} selected transaction{count === 1 ? "" : "s"} from their current account to the one you pick — the rest of each transaction (amounts, dates, VAT) stays the same.</div>
    </EntryModalShell>
  );
}

// "Jan 1 - Mar 31 2026" for a period filter (All dates → "All dates").
const SHORT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function periodRangeLabel(filter) {
  if (!filter || filter.mode === "All") return "All dates";
  const y = filter.year;
  const span = (m0, m1) => `${SHORT_MONTHS[m0]} 1 - ${SHORT_MONTHS[m1]} ${monthEnd(y, m1).getDate()} ${y}`;
  if (filter.mode === "Year") return span(0, 11);
  if (filter.mode === "Quarter") { const ms = QUARTERS[filter.quarterIdx].months; return span(ms[0], ms[ms.length - 1]); }
  if (filter.mode === "Month") return span(filter.monthIdx, filter.monthIdx);
  return "";
}
function currentUserLabel() {
  try { return (auth && auth.currentUser && (auth.currentUser.email || auth.currentUser.displayName)) || "Haki user"; } catch { return "Haki user"; }
}
function companyHeaderLines(company) {
  const c = company || {};
  return [c.registeredName || c.name || "Company", `TIN: ${c.tin || "—"}`, [c.addr1 || c.address, c.addr2].filter(Boolean).join(", ") || "—"];
}

// Same columns, order, rows and total as the on-screen Transaction Details table (all rows — it isn't paginated).
const TD_EXPORT_COLUMNS = [
  { header: "Date", type: "date" }, { header: "Source", type: "text" }, { header: "Reference", type: "text" },
  { header: "Supplier / Customer", type: "text" }, { header: "Description", type: "text" },
  { header: "Debit", type: "num" }, { header: "Credit", type: "num" }, { header: "Status", type: "text" },
];
function tdExportRows(rows) {
  return rows.map((r) => [r.date, r.source, r.ref || "—", r.party || "—", r.desc || "—", r.debit || null, r.credit || null, r.reclassable ? "Reclassable" : "System"]);
}
function tdExportMeta(data, coaMap, coaCode, filter) {
  const acct = coaMap[coaCode];
  const acctText = acct ? `${acct.code} ${acct.name}` : coaCode;
  const period = periodRangeLabel(filter);
  const generated = `Generated ${new Date().toLocaleString("en-US")} by ${currentUserLabel()}`;
  return {
    headerLines: [...companyHeaderLines(data.company), "Transaction Details", `Period: ${period}  ·  Account: ${acctText}  ·  Source: All journals`],
    generated,
    base: safeFilename(`${data.company.registeredName || data.company.name || "Client"} - Transaction Details - ${acctText} - ${period}`),
  };
}

function TransactionDetailsPage({ data, setData, postings, coaMap }) {
  const [coaCode, setCoaCode] = useState("");
  const [filter, setFilter] = usePeriodFilter();
  const sel = useRowSelection();
  const [reclassOpen, setReclassOpen] = useState(false);

  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));

  const rows = useMemo(() => {
    if (!coaCode) return [];
    return postings
      .filter((p) => p.code === coaCode && matchesPeriod(p.date, filter))
      .sort((a, b) => (parseAppDate(a.date) || 0) - (parseAppDate(b.date) || 0));
  }, [postings, coaCode, filter]);

  const totals = rows.reduce((a, r) => ({ debit: a.debit + r.debit, credit: a.credit + r.credit }), { debit: 0, credit: 0 });
  const netMovement = round2(totals.debit - totals.credit);
  const selectableIds = rows.filter((r) => r.reclassable).map((r) => r.id);

  const [busy, setBusy] = useState(null); // "xlsx" | "pdf" | null
  const [exportMsg, setExportMsg] = useState(null);
  const runExport = async (kind) => {
    setBusy(kind); setExportMsg(null);
    await nextFrame();
    try {
      const meta = tdExportMeta(data, coaMap, coaCode, filter);
      const body = tdExportRows(rows);
      if (kind === "xlsx") {
        const wb = await newWorkbook();
        addReportSheet(wb, "Transaction Details", {
          headerLines: [...meta.headerLines, meta.generated], columns: TD_EXPORT_COLUMNS,
          groups: [{ rows: body }], grandTotalLabel: "Total", labelCol: 4,
        });
        await downloadWorkbook(wb, meta.base + ".xlsx");
      } else {
        const jsPDFCtor = await withTimeout(loadJsPDF(), 10000);
        await nextFrame();
        const total = [null, null, null, null, "Total", round2(totals.debit), round2(totals.credit), null];
        renderTablePdf(jsPDFCtor, {
          headerLines: meta.headerLines, columns: TD_EXPORT_COLUMNS.map((c) => ({ ...c, width: c.type === "date" ? 20 : c.type === "num" ? 26 : undefined })),
          rows: body, totalRow: total, footerLeft: meta.generated, filename: meta.base + ".pdf",
        });
      }
    } catch (e) {
      console.error(e);
      setExportMsg(kind === "pdf" ? "Couldn't generate the PDF — it needs an internet connection the first time." : "Couldn't generate the Excel file.");
    }
    setBusy(null);
  };
  const exportDisabled = rows.length === 0 || !!busy;
  const exportTip = rows.length === 0 ? "No transactions for the selected filters" : undefined;

  const onReclassApply = (newCode) => {
    rows.forEach((r) => { if (sel.selected.has(r.id)) reclassPosting(setData, r, newCode); });
    setReclassOpen(false);
    sel.clear();
  };

  return (
    <div>
      <SectionHeader icon={Search} title="Transaction Details" subtitle="Drill into every posting for one account, filtered by period — reclass any that were miscoded." />

      <div className="td-controls">
        <div className="td-field">
          <label>Chart of Accounts</label>
          <Field type="combo" options={acctOptions} value={coaCode} onChange={(v) => { setCoaCode(v); sel.clear(); }} />
        </div>
        <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
        <div className="io-toolbar td-export">
          <span title={exportTip}><button className="io-btn" disabled={exportDisabled} onClick={() => runExport("xlsx")}>
            {busy === "xlsx" ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} Export to Excel</button></span>
          <span title={exportTip}><button className="io-btn" disabled={exportDisabled} onClick={() => runExport("pdf")}>
            {busy === "pdf" ? <Loader2 size={13} className="spin" /> : <FileDown size={13} />} Export to PDF</button></span>
        </div>
      </div>
      {exportMsg && <div className="import-msg error">{exportMsg}</div>}

      {!coaCode && <div className="empty-panel">Pick an account above to see every transaction posted to it.</div>}

      {coaCode && (
        <>
          <div className="kpi-row td-kpi-row">
            <div className="kpi-card"><div className="kpi-label">Total Debit</div><div className="kpi-value">{fmt(totals.debit)}</div></div>
            <div className="kpi-card"><div className="kpi-label">Total Credit</div><div className="kpi-value">{fmt(totals.credit)}</div></div>
            <div className="kpi-card"><div className="kpi-label">Net Movement</div><div className={"kpi-value" + (netMovement < 0 ? " neg" : "")}>{fmt(netMovement)}</div></div>
          </div>

          {sel.selected.size > 0 && (
            <SelectionBar count={sel.selected.size} onClear={sel.clear}>
              <button className="io-btn accent" onClick={() => setReclassOpen(true)}>Reclass (Quick Fix)</button>
            </SelectionBar>
          )}

          <div className="ledger-wrap">
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead>
                  <tr>
                    <th style={{width:32}}><SelectAllCheckbox ids={selectableIds} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
                    <th style={{minWidth:110}}>Date</th><th style={{minWidth:150}}>Source</th><th style={{minWidth:120}}>Reference</th>
                    <th style={{minWidth:170}}>Supplier / Customer</th><th style={{minWidth:200}}>Description</th>
                    <th style={{minWidth:110}} className="num-head">Debit</th><th style={{minWidth:110}} className="num-head">Credit</th>
                    <th style={{minWidth:90}}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && <tr><td colSpan={9} className="empty-row">No transactions posted to this account for the selected period.</td></tr>}
                  {rows.map((r) => (
                    <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                      <td className="text-center">
                        {r.reclassable ? <RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /> : <span title="Generated automatically — not directly reclassable" className="td-locked">🔒</span>}
                      </td>
                      <td>{r.date}</td>
                      <td>{r.source}</td>
                      <td>{r.ref || "—"}</td>
                      <td>{r.party || "—"}</td>
                      <td>{r.desc || "—"}</td>
                      <td className="num">{r.debit ? fmt(r.debit) : "—"}</td>
                      <td className="num">{r.credit ? fmt(r.credit) : "—"}</td>
                      <td>{r.reclassable ? <span className="td-tag reclass">Reclassable</span> : <span className="td-tag system">System</span>}</td>
                    </tr>
                  ))}
                </tbody>
                {rows.length > 0 && (
                  <tfoot><tr>
                    <td colSpan={6} className="totals-label">Total</td>
                    <td className="num">{fmt(totals.debit)}</td><td className="num">{fmt(totals.credit)}</td><td></td>
                  </tr></tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      )}

      {reclassOpen && (
        <ReclassModal data={data} count={sel.selected.size} currentCode={coaCode} onCancel={() => setReclassOpen(false)} onApply={onReclassApply} />
      )}
    </div>
  );
}

/* ============================== TRIAL BALANCE ============================== */

function TrialBalancePage({ data, postings, coaMap }) {
  const [year, setYear] = useState(2026);
  const [month, setMonth] = useState(11);
  const end = monthEnd(year, month);
  const [, forceRefresh] = useState(0);

  const rows = useMemo(() => {
    const sums = {};
    postings.forEach((p) => {
      if (!upTo(p.date, end)) return;
      if (!sums[p.code]) sums[p.code] = { debit: 0, credit: 0 };
      sums[p.code].debit += p.debit; sums[p.code].credit += p.credit;
    });
    return data.coa.map((acct) => {
      const s = sums[acct.code] || { debit: 0, credit: 0 };
      const net = round2(s.debit - s.credit);
      return { acct, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    }).filter((r) => r.debit !== 0 || r.credit !== 0);
  }, [postings, end, data.coa]);

  const totals = rows.reduce((a, r) => ({ debit: a.debit + r.debit, credit: a.credit + r.credit }), { debit: 0, credit: 0 });
  const diff = round2(totals.debit - totals.credit);

  return (
    <div className="pnl-shell">
      <div className="pnl-toolbar">
        <div className="pnl-toolbar-top">
          <h1>Trial Balance</h1>
          <div className="pnl-badge">Every account, Debit vs. Credit <ChevronDown size={13} /></div>
        </div>
        <div className="pnl-daterange-label">As of: <strong>{MONTHS[month]} {year}</strong></div>
        <div className="pnl-controls-row">
          <div className="pnl-date-input">{formatDMY(end)}</div>
          <select className="pnl-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className="pnl-select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <div className="pnl-toolbar-actions">
            <button className="pnl-icon-btn" title="Download"><FileDown size={15} /></button>
            <button className="pnl-refresh-btn" onClick={() => forceRefresh((n) => n + 1)}><RefreshCw size={13} /> Refresh</button>
          </div>
        </div>
      </div>

      <div className="pnl-card">
        <div className="pnl-card-head">
          <div className="pnl-card-title">Trial Balance</div>
          <div className="pnl-company">{data.company.name || "Your Company Name Inc."}</div>
          <div className="pnl-currency">PHP (Philippine Peso)</div>
          <div className="pnl-period">As of {formatDMY(end)}.</div>
        </div>

        {rows.length === 0 ? (
          <div className="pnl-table"><div className="dim" style={{ padding: "14px 4px" }}>No posted activity as of {MONTHS[month]} {year} yet.</div></div>
        ) : (
          <table className="pnl-table">
            <tbody>
              <tr className="pnl-section"><td>Account</td><td className="num">Debit</td><td className="num">Credit</td></tr>
              {rows.map((r) => (
                <tr className="pnl-line" key={r.acct.code}>
                  <td>{r.acct.code} · {r.acct.name}</td>
                  <td className="num">{r.debit ? fmtPlain(r.debit) : "—"}</td>
                  <td className="num">{r.credit ? fmtPlain(r.credit) : "—"}</td>
                </tr>
              ))}
              <tr className="pnl-grand pnl-final">
                <td>Total</td><td className="num">{fmtPlain(totals.debit)}</td><td className="num">{fmtPlain(totals.credit)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      <div className={"check-strip" + (Math.abs(diff) < 0.01 ? " ok" : " bad")}>
        {Math.abs(diff) < 0.01 ? "✓ Trial balance is in balance." : `⚠ Out of balance by ${fmt(diff)} — check General Journal entries.`}
      </div>
    </div>
  );
}

/* ============================== INCOME STATEMENT ============================== */

function computeIncomeStatement(postings, coa, start, end, begInv, endInv) {
  const sumCode = (code) => { let d = 0, c = 0; postings.forEach((p) => { if (p.code === code && inRange(p.date, start, end)) { d += p.debit; c += p.credit; } }); return { d, c }; };
  const sales = sumCode("4000").c - sumCode("4000").d;
  const salesDiscount = sumCode("4001").d - sumCode("4001").c;
  // Sales returns and allowances (credit memos post here): every Revenue account named like it.
  const salesReturns = coa.filter((a) => a.type === "Revenue" && a.code !== "4001" && /sales returns?|allowances?/i.test(a.name || ""))
    .reduce((s, a) => { const x = sumCode(a.code); return s + x.d - x.c; }, 0);
  const netSales = round2(sales - salesDiscount - salesReturns);
  const purchases = sumCode("5001").d - sumCode("5001").c;
  const handling = sumCode("5002").d - sumCode("5002").c;
  const purchReturns = sumCode("5003").c - sumCode("5003").d;
  const cogs = round2(begInv + purchases + handling - purchReturns - endInv);
  const costOfServicesAccounts = coa.filter((a) => a.type === "Cost of Sales" && a.category === "Cost of services");
  const costOfServices = costOfServicesAccounts.map((a) => {
    const s = sumCode(a.code);
    return { name: a.name, amount: round2(s.d - s.c) };
  }).filter((e) => e.amount !== 0);
  const totalCostOfServices = round2(costOfServices.reduce((a, e) => a + e.amount, 0));
  const grossProfit = round2(netSales - cogs - totalCostOfServices);
  const otherIncome = sumCode("4002").c - sumCode("4002").d;
  const expenseAccounts = coa.filter((a) => a.type === "Expense");
  const expenses = expenseAccounts.map((a) => {
    const s = sumCode(a.code);
    return { name: a.name, amount: round2(s.d - s.c) };
  }).filter((e) => e.amount !== 0);
  const totalExpenses = round2(expenses.reduce((a, e) => a + e.amount, 0));
  const netIncome = round2(grossProfit + otherIncome - totalExpenses);
  return { sales: round2(sales), salesDiscount: round2(salesDiscount), salesReturns: round2(salesReturns), netSales, begInv, purchases: round2(purchases), handling: round2(handling), purchReturns: round2(purchReturns), endInv, cogs, costOfServices, totalCostOfServices, grossProfit, otherIncome: round2(otherIncome), expenses, totalExpenses, netIncome };
}

function IncomeStatementPage({ data, setData, postings, coaMap }) {
  const [year, setYear] = useState(2026);
  const [periodType, setPeriodType] = useState("Full Year");
  const [monthIdx, setMonthIdx] = useState(0);
  const [quarterIdx, setQuarterIdx] = useState(0);

  let start, end, label;
  if (periodType === "Month") { start = new Date(year, monthIdx, 1); end = monthEnd(year, monthIdx); label = `${MONTHS[monthIdx]} ${year}`; }
  else if (periodType === "Quarter") { const q = QUARTERS[quarterIdx]; start = new Date(year, q.months[0], 1); end = monthEnd(year, q.months[2]); label = `${q.label} ${year}`; }
  else { start = new Date(year, 0, 1); end = monthEnd(year, 11); label = `Calendar Year ${year}`; }

  // Beginning Inventory is anchored to the YEAR (the Jan 1 balance) regardless of which period
  // you're viewing — stored under month 0 so Month/Quarter/Full-Year views all agree on it.
  const yearBeginRecord = data.inventoryLog.find((x) => x.year === year && x.month === 0) || { beginning: 0 };
  const inv = data.inventoryLog.find((x) => x.year === year && x.month === (periodType === "Month" ? monthIdx : 11)) || { beginning: 0, ending: 0 };
  const setBeginning = (v) => {
    setData((d) => {
      const existing = d.inventoryLog.find((x) => x.year === year && x.month === 0);
      if (existing) return { ...d, inventoryLog: d.inventoryLog.map((x) => x === existing ? { ...x, beginning: num(v) } : x) };
      return { ...d, inventoryLog: [...d.inventoryLog, { id: uid(), year, month: 0, beginning: num(v), ending: 0 }] };
    });
  };
  const setEnding = (v) => {
    const m = periodType === "Month" ? monthIdx : 11;
    setData((d) => {
      const existing = d.inventoryLog.find((x) => x.year === year && x.month === m);
      if (existing) return { ...d, inventoryLog: d.inventoryLog.map((x) => x === existing ? { ...x, ending: num(v) } : x) };
      return { ...d, inventoryLog: [...d.inventoryLog, { id: uid(), year, month: m, beginning: 0, ending: num(v) }] };
    });
  };

  const stmt = useMemo(() => computeIncomeStatement(postings, data.coa, start, end, num(yearBeginRecord.beginning), num(inv.ending)), [postings, data.coa, start, end, yearBeginRecord, inv]);
  const operatingProfit = round2(stmt.grossProfit - stmt.totalExpenses);
  const [, forceRefresh] = useState(0);

  return (
    <div className="pnl-shell">
      <div className="pnl-toolbar">
        <div className="pnl-toolbar-top">
          <h1>Profit &amp; Loss Statement</h1>
          <div className="pnl-badge">Standard Profit &amp; Loss <ChevronDown size={13} /></div>
        </div>
        <div className="pnl-daterange-label">Date Range: <strong>{label}</strong></div>
        <div className="pnl-controls-row">
          <div className="pnl-date-input">{formatDMY(start)}</div>
          <div className="pnl-date-input">{formatDMY(end)}</div>
          <select className="pnl-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className="pnl-select" value={periodType} onChange={(e) => setPeriodType(e.target.value)}>
            <option>Full Year</option><option>Quarter</option><option>Month</option>
          </select>
          {periodType === "Quarter" && <select className="pnl-select" value={quarterIdx} onChange={(e) => setQuarterIdx(Number(e.target.value))}>{QUARTERS.map((q, i) => <option key={q.label} value={i}>{q.label}</option>)}</select>}
          {periodType === "Month" && <select className="pnl-select" value={monthIdx} onChange={(e) => setMonthIdx(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>}
          <div className="pnl-toolbar-actions">
            <button className="pnl-icon-btn" title="Chart view"><BarChart3 size={15} /></button>
            <button className="pnl-icon-btn" title="Download"><FileDown size={15} /></button>
            <button className="pnl-refresh-btn" onClick={() => forceRefresh((n) => n + 1)}><RefreshCw size={13} /> Refresh</button>
          </div>
        </div>
      </div>

      <div className="pnl-card">
        <div className="pnl-card-head">
          <div className="pnl-card-title">Profit &amp; Loss</div>
          <div className="pnl-company">{data.company.name || "Your Company Name Inc."}</div>
          <div className="pnl-currency">PHP (Philippine Peso)</div>
          <div className="pnl-period">For the period {formatDMY(start)} to {formatDMY(end)}.</div>
        </div>

        <table className="pnl-table">
          <tbody>
            <tr className="pnl-section"><td colSpan={2}>Revenue</td></tr>
            <tr className="pnl-line"><td>Sales</td><td className="num">{fmtPlain(stmt.sales)}</td></tr>
            <tr className="pnl-line"><td>Sales Discount</td><td className="num">({fmtPlain(stmt.salesDiscount)})</td></tr>
            <tr className="pnl-line"><td>Sales Returns and Allowances</td><td className="num">({fmtPlain(stmt.salesReturns)})</td></tr>
            <tr className="pnl-total"><td>Net Sales</td><td className="num">{fmtPlain(stmt.netSales)}</td></tr>

            <tr className="pnl-section"><td colSpan={2}>Cost of Goods Sold</td></tr>
            <tr className="pnl-line">
              <td>Beginning Inventory</td>
              <td className="num pnl-input-cell"><Field type="number" align="right" value={yearBeginRecord.beginning} onChange={setBeginning} /></td>
            </tr>
            <tr className="pnl-line"><td>Purchases</td><td className="num">{fmtPlain(stmt.purchases)}</td></tr>
            <tr className="pnl-line"><td>Purchase Returns &amp; Allowances</td><td className="num">({fmtPlain(stmt.purchReturns)})</td></tr>
            <tr className="pnl-line"><td>Handling Cost</td><td className="num">{fmtPlain(stmt.handling)}</td></tr>
            <tr className="pnl-line">
              <td>Ending Inventory</td>
              <td className="num pnl-input-cell">(<Field type="number" align="right" value={inv.ending} onChange={setEnding} />)</td>
            </tr>
            <tr className="pnl-total"><td>Total Cost of Goods Sold</td><td className="num">{fmtPlain(stmt.cogs)}</td></tr>

            <tr className="pnl-section"><td colSpan={2}>Cost of Services</td></tr>
            {stmt.costOfServices.length === 0 && <tr className="pnl-line"><td className="dim">No cost of services posted this period</td><td className="num">—</td></tr>}
            {stmt.costOfServices.map((e) => <tr className="pnl-line" key={e.name}><td>{e.name}</td><td className="num">{fmtPlain(e.amount)}</td></tr>)}
            <tr className="pnl-total"><td>Total Cost of Services</td><td className="num">{fmtPlain(stmt.totalCostOfServices)}</td></tr>

            <tr className="pnl-grand"><td>Gross Profit</td><td className="num">{fmtPlain(stmt.grossProfit)}</td></tr>

            <tr className="pnl-section"><td colSpan={2}>Operating Expense</td></tr>
            {stmt.expenses.length === 0 && <tr className="pnl-line"><td className="dim">No expenses posted this period</td><td className="num">—</td></tr>}
            {stmt.expenses.map((e) => <tr className="pnl-line" key={e.name}><td>{e.name}</td><td className="num">{fmtPlain(e.amount)}</td></tr>)}
            <tr className="pnl-total"><td>Total Operating Expense</td><td className="num">{fmtPlain(stmt.totalExpenses)}</td></tr>
            <tr className="pnl-grand"><td>Operating Profit</td><td className="num">{fmtPlain(operatingProfit)}</td></tr>

            {stmt.otherIncome !== 0 && <tr className="pnl-line"><td>Other Income</td><td className="num">{fmtPlain(stmt.otherIncome)}</td></tr>}
            <tr className="pnl-grand pnl-final"><td>Net Profit</td><td className="num">{fmtPlain(stmt.netIncome)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================== BALANCE SHEET ============================== */

function BalanceSheetPage({ data, postings, coaMap }) {
  const [year, setYear] = useState(2026);
  const [month, setMonth] = useState(11);
  const end = monthEnd(year, month);
  const start0 = new Date(2020, 0, 1);
  const [, forceRefresh] = useState(0);

  const result = useMemo(() => {
    const sums = {};
    postings.forEach((p) => { if (!upTo(p.date, end)) return; if (!sums[p.code]) sums[p.code] = { d: 0, c: 0 }; sums[p.code].d += p.debit; sums[p.code].c += p.credit; });

    const assets = data.coa.filter((a) => a.type === "Asset").map((a) => { const s = sums[a.code] || { d: 0, c: 0 }; return { name: a.name, amount: round2(s.d - s.c) }; }).filter((r) => r.amount !== 0);
    const liabilities = data.coa.filter((a) => a.type === "Liability").map((a) => { const s = sums[a.code] || { d: 0, c: 0 }; return { name: a.name, amount: round2(s.c - s.d) }; }).filter((r) => r.amount !== 0);

    const capitalStock = (() => { const s = sums["3000"] || { d: 0, c: 0 }; return round2(s.c - s.d); })();
    const drawing = (() => { const s = sums["3002"] || { d: 0, c: 0 }; return round2(s.d - s.c); })();
    const reDirectPost = (() => { const s = sums["3001"] || { d: 0, c: 0 }; return round2(s.c - s.d); })();

    let netIncome = 0;
    // Dynamically pulls every Revenue/Cost of Sales/Expense account from the COA — not a hardcoded
    // list — so any custom account (like a Cost of Services line) is never silently excluded from
    // Net Income, which would otherwise overstate Retained Earnings and throw the sheet out of balance.
    const incomeStatementCodes = data.coa.filter((a) => ["Revenue", "Cost of Sales", "Expense"].includes(a.type)).map((a) => a.code);
    incomeStatementCodes.forEach((code) => {
      const s = sums[code] || { d: 0, c: 0 };
      const acct = coaMap[code];
      if (!acct) return;
      if (acct.type === "Revenue") netIncome += (s.c - s.d) * (code === "4001" ? -1 : 1);
      else netIncome -= (s.d - s.c);
    });
    netIncome = round2(netIncome);

    const totalAssets = round2(assets.reduce((a, r) => a + r.amount, 0));
    const totalLiabilities = round2(liabilities.reduce((a, r) => a + r.amount, 0));
    const totalEquity = round2(capitalStock + reDirectPost + netIncome - drawing);
    const check = round2(totalAssets - totalLiabilities - totalEquity);

    return { assets, liabilities, capitalStock, drawing, retainedEarnings: round2(reDirectPost + netIncome), totalAssets, totalLiabilities, totalEquity, check };
  }, [postings, end, data.coa, coaMap]);

  return (
    <div className="pnl-shell">
      <div className="pnl-toolbar">
        <div className="pnl-toolbar-top">
          <h1>Balance Sheet</h1>
          <div className="pnl-badge">Assets, Liabilities &amp; Equity <ChevronDown size={13} /></div>
        </div>
        <div className="pnl-daterange-label">As of: <strong>{MONTHS[month]} {year}</strong></div>
        <div className="pnl-controls-row">
          <div className="pnl-date-input">{formatDMY(end)}</div>
          <select className="pnl-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className="pnl-select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <div className="pnl-toolbar-actions">
            <button className="pnl-icon-btn" title="Download"><FileDown size={15} /></button>
            <button className="pnl-refresh-btn" onClick={() => forceRefresh((n) => n + 1)}><RefreshCw size={13} /> Refresh</button>
          </div>
        </div>
      </div>

      <div className="pnl-bs-grid">
        <div className="pnl-card">
          <div className="pnl-card-head">
            <div className="pnl-card-title">Assets</div>
            <div className="pnl-company">{data.company.name || "Your Company Name Inc."}</div>
            <div className="pnl-currency">PHP (Philippine Peso)</div>
            <div className="pnl-period">As of {formatDMY(end)}.</div>
          </div>
          <table className="pnl-table">
            <tbody>
              {result.assets.length === 0 && <tr className="pnl-line"><td className="dim">No asset balances yet</td><td className="num">—</td></tr>}
              {result.assets.map((a) => <tr className="pnl-line" key={a.name}><td>{a.name}</td><td className="num">{fmtPlain(a.amount)}</td></tr>)}
              <tr className="pnl-grand pnl-final"><td>Total Assets</td><td className="num">{fmtPlain(result.totalAssets)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="pnl-card">
          <div className="pnl-card-head">
            <div className="pnl-card-title">Liabilities &amp; Equity</div>
            <div className="pnl-company">{data.company.name || "Your Company Name Inc."}</div>
            <div className="pnl-currency">PHP (Philippine Peso)</div>
            <div className="pnl-period">As of {formatDMY(end)}.</div>
          </div>
          <table className="pnl-table">
            <tbody>
              <tr className="pnl-section"><td colSpan={2}>Liabilities</td></tr>
              {result.liabilities.length === 0 && <tr className="pnl-line"><td className="dim">No liability balances yet</td><td className="num">—</td></tr>}
              {result.liabilities.map((a) => <tr className="pnl-line" key={a.name}><td>{a.name}</td><td className="num">{fmtPlain(a.amount)}</td></tr>)}
              <tr className="pnl-total"><td>Total Liabilities</td><td className="num">{fmtPlain(result.totalLiabilities)}</td></tr>
              <tr className="pnl-section"><td colSpan={2}>Equity</td></tr>
              <tr className="pnl-line"><td>Capital Stock</td><td className="num">{fmtPlain(result.capitalStock)}</td></tr>
              <tr className="pnl-line"><td>Retained Earnings (net income to date)</td><td className="num">{fmtPlain(result.retainedEarnings)}</td></tr>
              <tr className="pnl-line"><td>Owner's Drawing</td><td className="num">({fmtPlain(result.drawing)})</td></tr>
              <tr className="pnl-total"><td>Total Equity</td><td className="num">{fmtPlain(result.totalEquity)}</td></tr>
              <tr className="pnl-grand pnl-final"><td>Total Liabilities &amp; Equity</td><td className="num">{fmtPlain(round2(result.totalLiabilities + result.totalEquity))}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className={"check-strip" + (Math.abs(result.check) < 0.01 ? " ok" : " bad")}>
        {Math.abs(result.check) < 0.01 ? "✓ Balance sheet balances." : `⚠ Out of balance by ${fmt(result.check)} — check journal entries.`}
      </div>
    </div>
  );
}

/* ============================== AP / AR AGING ============================== */

// A payment row (Cash Disbursement / Cash Receipt) links to the invoice it settles via
// appliedToPurchaseId / appliedToSalesId. An invoice's outstanding balance is its recorded total
// minus every payment applied to it — partial/installment payments need no special handling since
// multiple payment rows can point at the same invoice.
// Payments that settle invoices: for AR, Cash Receipts plus posted credit memos applied to open AR.
function agingPayments(cfg, data, exceptCmId) {
  const base = data[cfg.paymentsKey] || [];
  if (cfg !== AGING_SIDES.AR) return base;
  const cms = (data.creditMemos || []).filter((cm) => cm.id !== exceptCmId && cm.settlement === "Apply to open AR" && cm.origInvoiceId && cmPostedJv(data, cm))
    .map((cm) => ({ appliedToSalesId: cm.origInvoiceId, amount: computeCreditMemo(cm, data).total }));
  return [...base, ...cms];
}
function paymentsAppliedTo(invoiceId, payments, refField) {
  if (!invoiceId) return 0;
  return (payments || []).reduce((s, p) => s + (p[refField] === invoiceId ? num(p.amount) : 0), 0);
}
function getOutstandingBalance(invoiceRow, payments, refField) {
  return round2(num(invoiceRow.total) - paymentsAppliedTo(invoiceRow.id, payments, refField));
}
function agingBucket(ageDays) {
  return ageDays <= 30 ? "Current" : ageDays <= 60 ? "31–60" : ageDays <= 90 ? "61–90" : "91+";
}
const AGING_BUCKETS = ["Current", "31–60", "61–90", "91+"];

const AGING_SIDES = {
  AP: {
    title: "AP Aging", noun: "payables", partyLabel: "Supplier",
    invoicesKey: "purchases", paymentsKey: "disbursements", refField: "appliedToPurchaseId",
    partyField: "supplier", invNoField: "invNo",
  },
  AR: {
    title: "AR Aging", noun: "receivables", partyLabel: "Customer",
    invoicesKey: "sales", paymentsKey: "receipts", refField: "appliedToSalesId",
    partyField: "customer", invNoField: "siNo",
  },
};

// Options for a payment row's "Applied to Invoice" combo: that party's credit-terms invoices that
// still have an outstanding balance, plus (for inline editing) whatever invoice the row already
// references even if it's since been fully paid.
function openInvoiceOptions(cfg, data, partyName, keepId) {
  const party = (partyName || "").trim().toLowerCase();
  const opts = (data[cfg.invoicesKey] || [])
    .filter((inv) => inv.terms === "Credit" && (inv[cfg.partyField] || "").trim().toLowerCase() === party && party !== "")
    .map((inv) => ({ inv, outstanding: getOutstandingBalance(inv, agingPayments(cfg, data), cfg.refField) }))
    .filter((x) => x.outstanding > 0.01 || x.inv.id === keepId)
    .map(({ inv, outstanding }) => ({
      value: inv.id,
      label: `${inv[cfg.invNoField] || "—"} — ${inv.date} — ${fmtPlain(num(inv.total))} total, ${fmtPlain(outstanding)} outstanding`,
    }));
  return [{ value: "", label: "— not settling an invoice —" }, ...opts];
}

// Open invoices for aging: credit-terms only (a cash invoice is settled at point of sale, not a
// payable/receivable), dated on/before the as-of date, with a positive outstanding balance.
function buildAgingRows(cfg, data, asOfDate) {
  const payments = agingPayments(cfg, data);
  // Credits for future invoices are unapplied credits: a negative line per customer.
  const unapplied = cfg !== AGING_SIDES.AR ? [] : (data.creditMemos || []).filter((cm) => cm.settlement === "Credit for future invoices" && cmPostedJv(data, cm) && (parseAppDate(cm.date) || 0) <= asOfDate)
    .map((cm) => { const t = computeCreditMemo(cm, data).total; return { id: "cm:" + cm.id, party: (cm.customer || "—").trim() || "—", invNo: `Unapplied credits — ${cm.cmNo}`, date: cm.date, total: -t, paid: 0, outstanding: -t, ageDays: 0, bucket: "Current" }; });
  return [...unapplied, ...(data[cfg.invoicesKey] || [])
    .map((inv) => {
      if (inv.terms !== "Credit") return null;
      const d = parseAppDate(inv.date);
      if (!d || d > asOfDate) return null;
      const total = round2(num(inv.total));
      const paid = round2(paymentsAppliedTo(inv.id, payments, cfg.refField));
      const outstanding = round2(total - paid);
      if (outstanding <= 0.01) return null;
      const ageDays = Math.max(0, Math.floor((asOfDate - d) / 86400000));
      return {
        id: inv.id, party: (inv[cfg.partyField] || "—").trim() || "—", invNo: inv[cfg.invNoField] || "—",
        date: inv.date, total, paid, outstanding, ageDays, bucket: agingBucket(ageDays),
      };
    })
    .filter(Boolean)];
}

function AgingReportPage({ data, side }) {
  const cfg = AGING_SIDES[side];
  const [asOf, setAsOf] = useState(todayMDY());
  const asOfDate = useMemo(() => parseAppDate(asOf) || new Date(), [asOf]);
  const rows = useMemo(() => buildAgingRows(cfg, data, asOfDate), [cfg, data, asOfDate]);

  const groups = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => { if (!m.has(r.party)) m.set(r.party, []); m.get(r.party).push(r); });
    return [...m.entries()]
      .map(([party, rs]) => ({
        party,
        rows: rs.slice().sort((a, b) => b.ageDays - a.ageDays),
        subtotal: rs.reduce((a, r) => ({ total: a.total + r.total, paid: a.paid + r.paid, outstanding: a.outstanding + r.outstanding }), { total: 0, paid: 0, outstanding: 0 }),
      }))
      .sort((a, b) => a.party.localeCompare(b.party, undefined, { sensitivity: "base" }));
  }, [rows]);

  const grand = rows.reduce((a, r) => ({ total: a.total + r.total, paid: a.paid + r.paid, outstanding: a.outstanding + r.outstanding }), { total: 0, paid: 0, outstanding: 0 });
  const bucketTotals = AGING_BUCKETS.map((b) => ({ b, amount: round2(rows.filter((r) => r.bucket === b).reduce((s, r) => s + r.outstanding, 0)) }));

  return (
    <div className="pnl-shell">
      <div className="pnl-toolbar">
        <div className="pnl-toolbar-top">
          <h1>{cfg.title}</h1>
          <div className="pnl-badge">By {cfg.partyLabel.toLowerCase()}, aged from invoice date</div>
        </div>
        <div className="pnl-controls-row">
          <span className="pnl-daterange-label">As of:</span>
          <div style={{ width: 150 }}><Field type="date" value={asOf} onChange={setAsOf} /></div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "0 0 14px" }}>
        {[...bucketTotals, { b: "Total Outstanding", amount: round2(grand.outstanding), total: true }].map(({ b, amount, total }) => (
          <div key={b} style={{ flex: "1 1 130px", border: "1px solid var(--border, #e2e8f0)", borderRadius: 8, padding: "8px 12px", background: total ? "var(--accent-soft)" : "var(--bg-surface)" }}>
            <div style={{ fontSize: 12, opacity: 0.7 }}>{b}</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{fmtPlain(amount)}</div>
          </div>
        ))}
      </div>

      <div className="pnl-card">
        <div className="pnl-card-head">
          <div className="pnl-card-title">{cfg.title}</div>
          <div className="pnl-company">{data.company.name || "Your Company Name Inc."}</div>
          <div className="pnl-currency">PHP (Philippine Peso)</div>
          <div className="pnl-period">As of {formatDMY(asOfDate)}.</div>
        </div>
        {groups.length === 0 ? (
          <div className="pnl-table"><div className="dim" style={{ padding: "14px 4px" }}>No outstanding {cfg.noun} as of {formatDMY(asOfDate)}.</div></div>
        ) : (
          <table className="pnl-table">
            <tbody>
              <tr className="pnl-section">
                <td>{cfg.partyLabel} / Invoice No.</td><td className="num">Date</td><td className="num">Total</td>
                <td className="num">Amount Paid</td><td className="num">Outstanding</td><td className="num">Age</td><td>Bucket</td>
              </tr>
              {groups.map((g) => (
                <React.Fragment key={g.party}>
                  <tr className="pnl-line"><td colSpan={7}><strong>{g.party}</strong></td></tr>
                  {g.rows.map((r) => (
                    <tr className="pnl-line" key={r.id}>
                      <td style={{ paddingLeft: 20 }}>{r.invNo}</td>
                      <td className="num">{r.date}</td>
                      <td className="num">{fmtPlain(r.total)}</td>
                      <td className="num">{r.paid ? fmtPlain(r.paid) : "—"}</td>
                      <td className="num">{fmtPlain(r.outstanding)}</td>
                      <td className="num">{r.ageDays}d</td>
                      <td>{r.bucket}</td>
                    </tr>
                  ))}
                  <tr className="pnl-total">
                    <td>Subtotal — {g.party}</td><td></td>
                    <td className="num">{fmtPlain(g.subtotal.total)}</td>
                    <td className="num">{fmtPlain(g.subtotal.paid)}</td>
                    <td className="num">{fmtPlain(g.subtotal.outstanding)}</td>
                    <td colSpan={2}></td>
                  </tr>
                </React.Fragment>
              ))}
              <tr className="pnl-grand pnl-final">
                <td>Grand Total</td><td></td>
                <td className="num">{fmtPlain(grand.total)}</td>
                <td className="num">{fmtPlain(grand.paid)}</td>
                <td className="num">{fmtPlain(grand.outstanding)}</td>
                <td colSpan={2}></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ============================== TAX COMPLIANCE — SLSPI / QAP / SAWT DAT GENERATION ============================== */
// Ported from a standalone RELIEF/Alphalist DAT-file generator whose record layouts were confirmed
// against real, validated BIR reference files. Kept as close to that source logic as possible for
// correctness — this is a compliance artifact, not a place to improvise formatting.

function reliefClean(s) {
  return String(s ?? "")
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9.\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
function reliefPadTin(t) { return t ? String(t).padStart(9, "0") : ""; }
function reliefFormatTIN(tin) {
  const t = String(tin ?? "").replace(/\D/g, "").padStart(9, "0");
  return `${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6, 9)}`;
}
function reliefLastDayOfMonth(year, month) { return new Date(year, month, 0).getDate(); }
function reliefPadBranch(b) { return String(b || "0000").replace(/\D/g, "").padStart(4, "0"); }
function reliefEntityParts(d) {
  if (d.isIndividual) return ["", d.indivSurname, d.indivFirstName, d.indivMiddleName];
  return [d.companyName, "", "", ""];
}
function reliefToMMDDYYYY(v) {
  if (v instanceof Date && !isNaN(v)) return `${pad2(v.getMonth() + 1)}/${pad2(v.getDate())}/${v.getFullYear()}`;
  if (typeof v === "number") {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return `${pad2(d.getUTCMonth() + 1)}/${pad2(d.getUTCDate())}/${d.getUTCFullYear()}`;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const t = v.trim();
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${pad2(m[1])}/${pad2(m[2])}/${m[3]}`;
    const parsed = new Date(t);
    if (!isNaN(parsed)) return `${pad2(parsed.getMonth() + 1)}/${pad2(parsed.getDate())}/${parsed.getFullYear()}`;
    return t;
  }
  return "";
}
function reliefCellToMonthYear(v) {
  if (v instanceof Date && !isNaN(v)) return { month: v.getMonth() + 1, year: v.getFullYear(), relative: false };
  if (typeof v === "number") {
    if (v >= 1 && v <= 3 && Number.isInteger(v)) return { month: v, year: null, relative: true };
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    if (!isNaN(d)) return { month: d.getUTCMonth() + 1, year: d.getUTCFullYear(), relative: false };
  }
  if (typeof v === "string" && v.trim() !== "") {
    const t = v.trim();
    if (/^[123]$/.test(t)) return { month: parseInt(t, 10), year: null, relative: true };
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return { month: parseInt(m[1], 10), year: parseInt(m[3], 10), relative: false };
    const parsed = new Date(t);
    if (!isNaN(parsed)) return { month: parsed.getMonth() + 1, year: parsed.getFullYear(), relative: false };
  }
  return null;
}

const SLSPI_CONFIG = {
  SLP: {
    marker: "P", title: "Summary List of Purchases",
    expectedHeaders: ["TIN","SUPPLIERS NAME","SURNAME","FIRST NAME","MIDDLE NAME","ADDRESS 1","ADDRESS 2","VAT EXEMPT","ZERO RATED","SERVICES","CAPITAL GOODS","OTHER THAN CAPITAL GOODS","INPUT VAT"],
    note: "Amounts kept at full floating-point precision (no rounding), matching a validated SLP DAT file. Always run the file through the BIR Validation Module before emailing esubmission@bir.gov.ph.",
  },
  SLS: {
    marker: "S", title: "Summary List of Sales",
    expectedHeaders: ["TIN","CUSTOMERS NAME","SURNAME","FIRST NAME","MIDDLE NAME","ADDRESS 1","ADDRESS 2","EXEMPT SALES","ZERO RATED SALES","TAXABLE SALES","OUTPUT VAT"],
    note: "Detail amounts fixed to 2 decimals; header totals truncated to whole numbers, matching a validated SLS DAT file. Always run the file through the BIR Validation Module before emailing esubmission@bir.gov.ph.",
  },
  SLI: {
    marker: "I", title: "Summary List of Importation",
    expectedHeaders: ["IMPORT ENTRY NO","ASSESSMENT DATE","SUPPLIERS NAME","IMPORTATION DATE","COUNTRY ORIGIN","TOTAL LANDED COST","OTHER CHARGES","EXEMPT","TAXABLE","VAT","OR NUMBER","VAT PAYMENT DATE"],
    note: "Text fields quoted; detail amounts unrounded; header totals forced to 2 decimals, matching a validated Importation DAT file. Always run the file through the BIR Validation Module before emailing esubmission@bir.gov.ph.",
  },
};

// A VAT-registered business's collected amounts are presumed VAT-inclusive, so the withholding
// base is the amount net of VAT (÷1.12). A Non-VAT business has no VAT baked in, so the full
// amount is the base. Used for both Cash Receipts' CWT and SAWT's tax base.
function cwtTaxBase(data, amount) {
  const isVat = (data.company.vatStatus || "VAT Registered") !== "Non-VAT";
  return isVat ? round2(num(amount) / 1.12) : round2(num(amount));
}

// BIR DAT files and the QAP/SAWT reports carry the withholding rate as a percentage (1.00, 2.00,
// 5.00), while the app stores it as a fraction (0.01, 0.02, 0.05). Convert once, where rows are built.
const ratePct = (rate) => round2(num(rate) * 100);

function buildFilingDetails(data, period) {
  const c = data.company;
  const isIndividual = c.taxpayerType === "Individual";
  const displayName = isIndividual
    ? [c.surname, [c.firstName, c.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", ")
    : (c.name || c.registeredName || "");
  return {
    // The BIR DAT formats carry the TIN as its 9-digit core; the branch code is a separate field.
    // A TIN saved with its branch suffix (e.g. 009-116-134-000) must not leak the extra digits into
    // the header or the file name, or the validation module rejects the file.
    companyTin: (c.tin || "").replace(/\D/g, "").slice(0, 9),
    rdoCode: c.rdo || "",
    branchCode: c.branchCode || "0000",
    taxpayerType: c.taxpayerType, isIndividual,
    companyName: c.name || c.registeredName || "",
    indivSurname: c.surname || "", indivFirstName: c.firstName || "", indivMiddleName: c.middleName || "",
    displayName,
    tradeName: c.tradeName || displayName,
    addr1: c.addr1 || c.address || "",
    addr2: c.addr2 || "",
    zipCode: c.zipCode || "",
    preparedBy: c.preparedBy || "",
    // Payor's Authorized Representative for the 2307 signature block.
    authorizedSignatory: c.authorizedSignatory || "",
    signatoryPosition: c.signatoryPosition || "",
    signatoryTin: c.signatoryTin ? reliefFormatTIN(c.signatoryTin) : "",
    signatureImage: c.signatureImage || "",
    month: period.month, year: period.year, quarter: period.quarter,
    sawtFormType: period.sawtFormType,
  };
}

function downloadDatFile(record) {
  const lines = [record.hRow.join(","), ...record.dRows.map((r) => r.join(",")), ...(record.cRow ? [record.cRow.join(",")] : [])];
  const blob = new Blob([lines.join("\r\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = record.filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function downloadQapZip(groups, d) {
  const JSZipCtor = await withTimeout(loadJSZip(), 8000);
  const zip = new JSZipCtor();
  groups.forEach((g) => {
    const lines = [g.hRow.join(","), ...g.dRows.map((r) => r.join(",")), g.cRow.join(",")];
    zip.file(g.filename, lines.join("\r\n"));
  });
  const blob = await withTimeout(zip.generateAsync({ type: "blob" }), 8000);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${d.companyTin}_QAP_Q${d.quarter}_${d.year}_DAT_files.zip`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildSlspiRecord(subMode, d, sourceRows) {
  const day = reliefLastDayOfMonth(d.year, d.month);
  const returnPeriod = `${pad2(d.month)}/${pad2(day)}/${d.year}`;
  const marker = SLSPI_CONFIG[subMode].marker;

  if (subMode === "SLP") {
    const numf = (n) => String(n);
    const totals = { vatExempt: 0, zeroRated: 0, services: 0, capitalGoods: 0, otherCapitalGoods: 0, inputVat: 0 };
    sourceRows.forEach((r) => {
      totals.vatExempt += r.vatExempt; totals.zeroRated += r.zeroRated; totals.services += r.services;
      totals.capitalGoods += r.capitalGoods; totals.otherCapitalGoods += r.otherCapitalGoods; totals.inputVat += r.inputVat;
    });
    const hRow = ["H", marker, d.companyTin, ...reliefEntityParts(d).map(reliefClean), reliefClean(d.tradeName), reliefClean(d.addr1), reliefClean(d.addr2),
      numf(totals.vatExempt), numf(totals.zeroRated), numf(totals.services), numf(totals.capitalGoods),
      numf(totals.otherCapitalGoods), numf(totals.inputVat), numf(totals.inputVat), "0", d.rdoCode, returnPeriod, "12", ""];
    const dRows = sourceRows.map((r) => ["D", marker, r.tin, reliefClean(r.partyName), reliefClean(r.surname), reliefClean(r.firstName), reliefClean(r.middleName),
      reliefClean(r.address1), reliefClean(r.address2), numf(r.vatExempt), numf(r.zeroRated), numf(r.services), numf(r.capitalGoods),
      numf(r.otherCapitalGoods), numf(r.inputVat), d.companyTin, returnPeriod, "", "", "", "", ""]);
    return { hRow, dRows, cRow: null, totals, totalLabel: "Total Input VAT", totalVal: totals.inputVat, returnPeriod, filename: `${d.companyTin}${marker}${pad2(d.month)}${d.year}.dat` };
  }
  if (subMode === "SLS") {
    const fmt2 = (n) => Number(n).toFixed(2);
    const truncInt = (n) => String(Math.trunc(n));
    const totals = { exemptSales: 0, zeroRatedSales: 0, taxableSales: 0, outputVat: 0 };
    sourceRows.forEach((r) => {
      totals.exemptSales += r.exemptSales; totals.zeroRatedSales += r.zeroRatedSales;
      totals.taxableSales += r.taxableSales; totals.outputVat += r.outputVat;
    });
    const hRow = ["H", marker, d.companyTin, ...reliefEntityParts(d).map(reliefClean), reliefClean(d.tradeName), reliefClean(d.addr1), reliefClean(d.addr2),
      truncInt(totals.exemptSales), truncInt(totals.zeroRatedSales), truncInt(totals.taxableSales), truncInt(totals.outputVat), d.rdoCode, returnPeriod, "12"];
    const dRows = sourceRows.map((r) => ["D", marker, reliefPadTin(r.tin), reliefClean(r.partyName), reliefClean(r.surname), reliefClean(r.firstName), reliefClean(r.middleName),
      reliefClean(r.address1), reliefClean(r.address2), fmt2(r.exemptSales), fmt2(r.zeroRatedSales), fmt2(r.taxableSales), fmt2(r.outputVat), d.companyTin, returnPeriod, "", ""]);
    return { hRow, dRows, cRow: null, totals, totalLabel: "Total Output VAT", totalVal: totals.outputVat, returnPeriod, filename: `${d.companyTin}${marker}${pad2(d.month)}${d.year}.dat` };
  }
  const q = (s) => `"${reliefClean(s).replace(/"/g, "")}"`;
  const numf = (n) => String(n);
  const fmt2 = (n) => Number(n).toFixed(2);
  const totals = { totalLandedCost: 0, otherCharges: 0, exempt: 0, taxable: 0, vat: 0 };
  sourceRows.forEach((r) => {
    totals.totalLandedCost += r.totalLandedCost; totals.otherCharges += r.otherCharges;
    totals.exempt += r.exempt; totals.taxable += r.taxable; totals.vat += r.vat;
  });
  const hRow = ["H", marker, q(d.companyTin), ...reliefEntityParts(d).map(q), q(d.tradeName), q(d.addr1), q(d.addr2),
    fmt2(totals.totalLandedCost), fmt2(totals.otherCharges), fmt2(totals.exempt), fmt2(totals.taxable), fmt2(totals.vat), d.rdoCode, returnPeriod, "12"];
  const dRows = sourceRows.map((r) => ["D", marker, q(r.importEntryNo), r.assessmentDate, q(r.suppliersName), r.importationDate,
    q(r.countryOrigin), numf(r.totalLandedCost), numf(r.otherCharges), numf(r.exempt), numf(r.taxable), numf(r.vat), q(r.orNumber), r.vatPaymentDate, d.companyTin, returnPeriod]);
  return { hRow, dRows, cRow: null, totals, totalLabel: "Total VAT", totalVal: totals.vat, returnPeriod, filename: `${d.companyTin}${marker}${pad2(d.month)}${d.year}.dat` };
}

function reliefResolveRowMonthYear(r, d) {
  const quarterStartMonth = (d.quarter - 1) * 3 + 1;
  if (!r.monthInfo) return { month: ((quarterStartMonth + 2 - 1) % 12) + 1, year: d.year };
  if (r.monthInfo.relative) {
    const calMonth = quarterStartMonth + (r.monthInfo.month - 1);
    const calYear = calMonth > 12 ? d.year + 1 : d.year;
    return { month: ((calMonth - 1) % 12) + 1, year: calYear };
  }
  return { month: r.monthInfo.month, year: r.monthInfo.year };
}

function buildQapGroups(d, sourceRows) {
  const qOpt = (s) => (s ? `"${reliefClean(s).replace(/"/g, "")}"` : "");
  const fmt2 = (n) => Number(n).toFixed(2);
  const byKey = new Map();
  sourceRows.forEach((r) => {
    const { month, year } = reliefResolveRowMonthYear(r, d);
    const key = `${year}-${pad2(month)}`;
    if (!byKey.has(key)) byKey.set(key, { month, year, rows: [] });
    byKey.get(key).rows.push(r);
  });
  const sortedKeys = [...byKey.keys()].sort();
  return sortedKeys.map((key) => {
    const { month, year, rows: rowsForMonth } = byKey.get(key);
    const monthReturnPeriod = `${pad2(month)}/${year}`;
    const hRow = ["HQAP", "H1601EQ", d.companyTin, reliefPadBranch(d.branchCode), qOpt(d.displayName), monthReturnPeriod, d.rdoCode];
    const dRows = rowsForMonth.map((r, i) => ["D1", "1601EQ", String(i + 1), reliefPadTin(r.tin), reliefPadBranch(r.branchCode),
      qOpt(r.partyName), qOpt(r.surname), qOpt(r.firstName), qOpt(r.middleName), monthReturnPeriod, r.atc, fmt2(r.rate), fmt2(r.taxBase), fmt2(r.ewt)]);
    const totals = { taxBase: 0, ewt: 0 };
    rowsForMonth.forEach((r) => { totals.taxBase += r.taxBase; totals.ewt += r.ewt; });
    const cRow = ["C1", "1601EQ", d.companyTin, reliefPadBranch(d.branchCode), monthReturnPeriod, fmt2(totals.taxBase), fmt2(totals.ewt)];
    return { calMonth: month, calYear: year, returnPeriod: monthReturnPeriod, hRow, dRows, cRow, totals, filename: `${d.companyTin}${reliefPadBranch(d.branchCode)}${pad2(month)}${year}1601EQ.dat` };
  });
}

function buildSawtRecord(d, sourceRows) {
  const round2str = (n) => String(round2(n));
  const fmt2 = (n) => Number(n).toFixed(2);
  const sawtPeriod = `${pad2(d.month)}/${d.year}`;
  const ft = d.sawtFormType || (d.isIndividual ? "1701Q" : "1702Q");
  const isLegacyNonIndividual = ft === "1702Q";

  let hNameParts, dNameFn, amtFn, hTrailing, cTrailing;
  if (isLegacyNonIndividual) {
    hNameParts = reliefEntityParts(d).map(reliefClean);
    dNameFn = reliefClean; amtFn = round2str;
    hTrailing = ["", "", "", "", ""]; cTrailing = ["", "", "", "", "", "", "", ""];
  } else {
    const alwaysQuote = (s) => `"${reliefClean(s)}"`;
    const qOpt = (s) => (s ? `"${reliefClean(s).replace(/"/g, "")}"` : "");
    hNameParts = reliefEntityParts(d).map(alwaysQuote);
    dNameFn = qOpt; amtFn = fmt2;
    hTrailing = []; cTrailing = [];
  }

  const padBranch = reliefPadBranch(d.branchCode);
  const hRow = ["HSAWT", `H${ft}`, d.companyTin, padBranch, ...hNameParts, sawtPeriod, d.rdoCode, ...hTrailing];
  const dRows = sourceRows.map((r, i) => ["DSAWT", `D${ft}`, String(i + 1), reliefPadTin(r.tin), reliefPadBranch(r.branchCode),
    dNameFn(r.partyName), dNameFn(r.surname), dNameFn(r.firstName), dNameFn(r.middleName), sawtPeriod, "", r.atc, amtFn(r.rate), amtFn(r.taxBase), amtFn(r.cwt)]);
  const totals = { taxBase: 0, cwt: 0 };
  sourceRows.forEach((r) => { totals.taxBase += r.taxBase; totals.cwt += r.cwt; });
  const cRow = ["CSAWT", `C${ft}`, d.companyTin, padBranch, sawtPeriod, amtFn(totals.taxBase), amtFn(totals.cwt), ...cTrailing];
  return { hRow, dRows, cRow, totals, returnPeriod: sawtPeriod, filename: `${d.companyTin}${padBranch}${pad2(d.month)}${d.year}${ft}.dat` };
}

/* ============================== SLSPI / QAP / SAWT — HUMAN-READABLE EXCEL & PDF REPORTS ============================== */
// These are the reconciliation-style reports (not the .dat submission files) — for internal review
// and paper trail, matching the reference tool's report layouts as closely as possible.

function reliefFormatLongDate(d) {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function qapSlotIndex(r, d) {
  const { month, year } = reliefResolveRowMonthYear(r, d);
  const quarterStartMonth = (d.quarter - 1) * 3 + 1;
  for (let s = 0; s < 3; s++) {
    const cm = quarterStartMonth + s;
    const cy = cm > 12 ? d.year + 1 : d.year;
    const nm = ((cm - 1) % 12) + 1;
    if (nm === month && cy === year) return s;
  }
  return 2;
}

function useReportExport(pdfFn, excelFn) {
  const [status, setStatus] = useState(null);
  const exportPDF = async () => {
    setStatus({ type: "pending", text: "Generating PDF report…" });
    try { await pdfFn(); setStatus({ type: "success", text: "PDF report downloaded." }); }
    catch (e) { setStatus({ type: "error", text: "Couldn't generate the PDF report — this needs an internet connection the first time. Please check your connection and try again." }); }
    setTimeout(() => setStatus(null), 5000);
  };
  const exportExcel = async () => {
    try { await excelFn(); setStatus({ type: "success", text: "Excel report downloaded." }); }
    catch (e) { setStatus({ type: "error", text: "Couldn't generate the Excel report." }); }
    setTimeout(() => setStatus(null), 4000);
  };
  return { status, exportPDF, exportExcel };
}

function downloadSlspiExcelReport(subMode, data, sourceRows, month, year) {
  const d = buildFilingDetails(data, { month, year, quarter: null, sawtFormType: null });
  const reportDate = new Date(year, month, 0);
  const partyName = (r) => r.partyName || [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  let aoa, colCount, moneyCols;
  if (subMode === "SLP") {
    const rows = sourceRows.map((r) => {
      const taxable = r.services + r.capitalGoods + r.otherCapitalGoods;
      const gross = r.vatExempt + r.zeroRated + taxable;
      const grossTaxable = taxable + r.inputVat;
      return [reportDate, r.tin ? reliefFormatTIN(r.tin) : "", r.partyName || "", [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "),
        [r.address1, r.address2].filter(Boolean).join(" "), gross, r.vatExempt, r.zeroRated, taxable, r.services, r.capitalGoods, r.otherCapitalGoods, r.inputVat, grossTaxable];
    });
    const totalCols = [5,6,7,8,9,10,11,12,13];
    const totalsRow = new Array(14).fill(""); totalsRow[0] = "Grand Total :";
    totalCols.forEach((c) => { totalsRow[c] = rows.reduce((s, r) => s + (typeof r[c] === "number" ? r[c] : 0), 0); });
    aoa = [
      ["PURCHASE TRANSACTION"], ["RECONCILIATION OF LISTING FOR ENFORCEMENT"], [],
      [`TIN : ${reliefFormatTIN(d.companyTin)}`], [`OWNER'S NAME: ${d.displayName}`],
      [`OWNER'S TRADE NAME : ${d.tradeName}`], [`OWNER'S ADDRESS: ${[d.addr1, d.addr2].filter(Boolean).join(" ")}`], [],
      ["TAXABLE","TAXPAYER","REGISTERED NAME","NAME OF SUPPLIER","SUPPLIER'S ADDRESS","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF"],
      ["MONTH","IDENTIFICATION","","(Last Name, First Name, Middle Name)","","GROSS PURCHASE","EXEMPT PURCHASE","ZERO-RATED PURCHASE","TAXABLE PURCHASE","PURCHASE OF SERVICES","PURCHASE OF CAPITAL GOODS","PURCHASE OF GOODS OTHER THAN CAPITAL GOODS","INPUT TAX","GROSS TAXABLE PURCHASE"],
      ["","NUMBER","","","","","","","","","","","",""],
      ["(1)","(2)","(3)","(4)","(5)","(6)","(7)","(8)","(9)","(10)","(11)","(12)","(13)","(14)"],
      ...rows, totalsRow, ["END OF REPORT"],
    ];
    colCount = 14; moneyCols = [5,6,7,8,9,10,11,12,13];
  } else if (subMode === "SLS") {
    const rows = sourceRows.map((r) => {
      const gross = r.exemptSales + r.zeroRatedSales + r.taxableSales;
      const grossTaxable = r.taxableSales + r.outputVat;
      return [reportDate, r.tin ? reliefFormatTIN(r.tin) : "", r.partyName || "", [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "),
        [r.address1, r.address2].filter(Boolean).join(" "), gross, r.exemptSales, r.zeroRatedSales, r.taxableSales, r.outputVat, grossTaxable];
    });
    const totalCols = [5,6,7,8,9,10];
    const totalsRow = new Array(11).fill(""); totalsRow[0] = "Grand Total :";
    totalCols.forEach((c) => { totalsRow[c] = rows.reduce((s, r) => s + (typeof r[c] === "number" ? r[c] : 0), 0); });
    aoa = [
      ["SALES TRANSACTION"], ["RECONCILIATION OF LISTING FOR ENFORCEMENT"], [],
      [`TIN : ${reliefFormatTIN(d.companyTin)}`], [`OWNER'S NAME: ${d.displayName}`],
      [`OWNER'S TRADE NAME : ${d.tradeName}`], [`OWNER'S ADDRESS: ${[d.addr1, d.addr2].filter(Boolean).join(" ")}`], [],
      ["TAXABLE","TAXPAYER","REGISTERED NAME","NAME OF CUSTOMER","CUSTOMER'S ADDRESS","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF"],
      ["MONTH","IDENTIFICATION","","(Last Name, First Name, Middle Name)","","GROSS SALES","EXEMPT SALES","ZERO-RATED SALES","TAXABLE SALES","OUTPUT TAX","GROSS TAXABLE SALES"],
      ["","NUMBER","","","","","","","","",""],
      ["(1)","(2)","(3)","(4)","(5)","(6)","(7)","(8)","(9)","(10)","(11)"],
      ...rows, totalsRow, ["END OF REPORT"],
    ];
    colCount = 11; moneyCols = [5,6,7,8,9,10];
  } else {
    const rows = sourceRows.map((r) => {
      const gross = r.totalLandedCost + r.otherCharges;
      const grossTaxable = r.taxable + r.vat;
      return [reportDate, r.importEntryNo, r.suppliersName, r.countryOrigin, r.assessmentDate, gross, r.exempt, r.taxable, r.vat, grossTaxable, r.orNumber];
    });
    const totalCols = [5,6,7,8,9];
    const totalsRow = new Array(11).fill(""); totalsRow[0] = "Grand Total :";
    totalCols.forEach((c) => { totalsRow[c] = rows.reduce((s, r) => s + (typeof r[c] === "number" ? r[c] : 0), 0); });
    aoa = [
      ["IMPORTATION TRANSACTION"], ["RECONCILIATION OF LISTING FOR ENFORCEMENT"], [],
      [`TIN : ${reliefFormatTIN(d.companyTin)}`], [`OWNER'S NAME: ${d.displayName}`],
      [`OWNER'S TRADE NAME : ${d.tradeName}`], [`OWNER'S ADDRESS: ${[d.addr1, d.addr2].filter(Boolean).join(" ")}`], [],
      ["TAXABLE","IMPORT ENTRY","SUPPLIER","COUNTRY OF","ASSESSMENT","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","AMOUNT OF","OR"],
      ["MONTH","NUMBER","NAME","ORIGIN","DATE","TOTAL LANDED COST","EXEMPT","TAXABLE","VAT","GROSS TAXABLE","NUMBER"],
      ["","","","","","","","","","",""],
      ["(1)","(2)","(3)","(4)","(5)","(6)","(7)","(8)","(9)","(10)","(11)"],
      ...rows, totalsRow, ["END OF REPORT"],
    ];
    colCount = 11; moneyCols = [5,6,7,8,9];
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = new Array(colCount).fill(0).map((_, i) => i === 1 ? { wch: 14 } : (i === 2 || i === 3) ? { wch: 26 } : i === 4 ? { wch: 24 } : { wch: 13 });
  const dataStartRow = 12;
  const dataRowCount = aoa.length - dataStartRow - 2;
  for (let i = 0; i < dataRowCount + 1; i++) {
    const rowIdx = dataStartRow + i;
    moneyCols.forEach((c) => {
      const ref = XLSX.utils.encode_cell({ r: rowIdx, c });
      if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00";
    });
    const monthRef = XLSX.utils.encode_cell({ r: rowIdx, c: 0 });
    if (ws[monthRef] && ws[monthRef].v instanceof Date) ws[monthRef].z = "mm/dd/yyyy";
  }

  const wb = XLSX.utils.book_new();
  const sheetName = `${d.companyTin}${SLSPI_CONFIG[subMode].marker}${pad2(month)}${year}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, `${d.companyTin}_${subMode}_Report_${pad2(month)}${year}.xlsx`);
}

async function downloadSlspiPdfReport(subMode, data, sourceRows, month, year) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const d = buildFilingDetails(data, { month, year, quarter: null, sawtFormType: null });

  let rows, totals, head, colStyles;
  if (subMode === "SLP") {
    rows = sourceRows.map((r) => {
      const taxableNet = r.services + r.capitalGoods + r.otherCapitalGoods;
      const totalPurchase = r.vatExempt + r.zeroRated + taxableNet;
      const grossTaxable = taxableNet + r.inputVat;
      const name = r.partyName || [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      return { tin: r.tin ? reliefFormatTIN(r.tin) : "", nameAddr: `${name}\n${[r.address1, r.address2].filter(Boolean).join(" ")}`,
        col1: totalPurchase, col2: r.zeroRated, col3: r.vatExempt, col4: grossTaxable,
        stack: `${fmtPlain(r.services)}\n${fmtPlain(r.otherCapitalGoods)}\n${fmtPlain(r.capitalGoods)}`, col5: taxableNet, col6: r.inputVat };
    });
    totals = rows.reduce((a, r) => { a.col1+=r.col1; a.col2+=r.col2; a.col3+=r.col3; a.col4+=r.col4; a.col5+=r.col5; a.col6+=r.col6; return a; }, { col1:0,col2:0,col3:0,col4:0,col5:0,col6:0 });
    head = [["T.I.N.", "Registered Name", "Total Purchase", "Zero Rated", "Exempt", "Gross Taxable", "Services /Other\nThan Goods /\nCapital Goods", "Taxable Net", "Input Tax"]];
    colStyles = { 0:{cellWidth:65}, 1:{cellWidth:150}, 2:{cellWidth:70,halign:"right"}, 3:{cellWidth:60,halign:"right"}, 4:{cellWidth:60,halign:"right"}, 5:{cellWidth:70,halign:"right"}, 6:{cellWidth:90,halign:"right"}, 7:{cellWidth:70,halign:"right"}, 8:{cellWidth:70,halign:"right"} };
  } else if (subMode === "SLS") {
    rows = sourceRows.map((r) => {
      const totalSales = r.exemptSales + r.zeroRatedSales + r.taxableSales;
      const grossTaxable = r.taxableSales + r.outputVat;
      const name = r.partyName || [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      return { tin: r.tin ? reliefFormatTIN(r.tin) : "", nameAddr: `${name}\n${[r.address1, r.address2].filter(Boolean).join(" ")}`,
        col1: totalSales, col2: r.zeroRatedSales, col3: r.exemptSales, col4: grossTaxable, col5: r.taxableSales, col6: r.outputVat };
    });
    totals = rows.reduce((a, r) => { a.col1+=r.col1; a.col2+=r.col2; a.col3+=r.col3; a.col4+=r.col4; a.col5+=r.col5; a.col6+=r.col6; return a; }, { col1:0,col2:0,col3:0,col4:0,col5:0,col6:0 });
    head = [["T.I.N.", "Registered Name", "Total Sales", "Zero Rated", "Exempt", "Gross Taxable", "Taxable Net", "Output Tax"]];
    colStyles = { 0:{cellWidth:70}, 1:{cellWidth:170}, 2:{cellWidth:80,halign:"right"}, 3:{cellWidth:70,halign:"right"}, 4:{cellWidth:70,halign:"right"}, 5:{cellWidth:85,halign:"right"}, 6:{cellWidth:80,halign:"right"}, 7:{cellWidth:80,halign:"right"} };
  } else {
    rows = sourceRows.map((r) => ({ tin: r.importEntryNo, nameAddr: `${r.suppliersName} - ${r.countryOrigin}`,
      col1: r.totalLandedCost + r.otherCharges, col2: r.totalLandedCost, col3: r.otherCharges, col4: r.exempt, col5: r.taxable, col6: r.vat }));
    totals = rows.reduce((a, r) => { a.col1+=r.col1; a.col2+=r.col2; a.col3+=r.col3; a.col4+=r.col4; a.col5+=r.col5; a.col6+=r.col6; return a; }, { col1:0,col2:0,col3:0,col4:0,col5:0,col6:0 });
    head = [["Entry No.", "Name of Seller /\nCountry of Origin", "Total Landed Cost", "Dutiable Value", "All Charges Before\nRelease from\nCustom's Custody", "Exempt", "Taxable Goods", "VAT Paid"]];
    colStyles = { 0:{cellWidth:60}, 1:{cellWidth:170}, 2:{cellWidth:85,halign:"right"}, 3:{cellWidth:80,halign:"right"}, 4:{cellWidth:100,halign:"right"}, 5:{cellWidth:60,halign:"right"}, 6:{cellWidth:75,halign:"right"}, 7:{cellWidth:75,halign:"right"} };
  }

  const doc = new jsPDFCtor({ orientation: "landscape", unit: "pt", format: "a4" });
  const left = 30; let y = 32;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
  doc.text("Bureau of Internal Revenue", left, y); y += 12;
  doc.text("Reconciliation of Listings for Enforcement System", left, y); y += 12;
  doc.text(subMode === "SLP" ? "Summary List of Purchases" : subMode === "SLS" ? "Summary List of Sales" : "Summary List of Importation", left, y); y += 12;
  doc.text(`Report Date : ${reliefFormatLongDate(new Date())}`, left, y); y += 16;

  const boxTop = y;
  doc.setFont("helvetica", "bold");
  doc.text("T.I.N. of Owner :", left, y);
  doc.setFont("helvetica", "bolditalic");
  doc.text(reliefFormatTIN(d.companyTin), left + 95, y);
  y += 14;
  doc.setFont("helvetica", "normal");
  doc.text("Registered Name :", left, y);
  doc.text(d.displayName, left + 95, y);
  doc.text("Owners Address:", left + 430, y);
  doc.text(d.addr1, left + 520, y);
  y += 12;
  doc.text("Trade Name :", left, y);
  doc.text(d.tradeName, left + 95, y);
  doc.text(d.addr2, left + 520, y);
  y += 14;
  doc.line(left, y - 4, 812, y - 4);
  doc.text("Taxable Month", left, y + 8);
  doc.setFont("helvetica", "italic");
  doc.text(`${MONTHS[month - 1]}, ${year}`, left + 95, y + 8);
  y += 20;
  doc.line(left, y, 812, y);
  doc.line(left, boxTop - 14, left, y);
  doc.line(812, boxTop - 14, 812, y);
  doc.line(left, boxTop - 14, 812, boxTop - 14);

  const body = rows.map((r) => subMode === "SLP"
    ? [r.tin, r.nameAddr, fmtPlain(r.col1), fmtPlain(r.col2), fmtPlain(r.col3), fmtPlain(r.col4), r.stack, fmtPlain(r.col5), fmtPlain(r.col6)]
    : [r.tin, r.nameAddr, fmtPlain(r.col1), fmtPlain(r.col2), fmtPlain(r.col3), fmtPlain(r.col4), fmtPlain(r.col5), fmtPlain(r.col6)]);

  const totalsLine = (label) => {
    const base = [{ content: label, colSpan: 2, styles: { halign: "right", fontStyle: "bold" } }, fmtPlain(totals.col1), fmtPlain(totals.col2), fmtPlain(totals.col3), fmtPlain(totals.col4)];
    return subMode === "SLP" ? [...base, "", fmtPlain(totals.col5), fmtPlain(totals.col6)] : [...base, fmtPlain(totals.col5), fmtPlain(totals.col6)];
  };
  body.push(totalsLine(subMode === "SLI" ? "Total for the Taxable Month" : "Taxable Month Totals"));
  body.push(totalsLine("Report Totals"));
  if (subMode !== "SLI") body.push(totalsLine("Page 1   PageTotals"));

  doc.autoTable({
    head, body, startY: y + 6, margin: { left, right: 30 },
    styles: { font: "helvetica", fontSize: 8, cellPadding: 3, valign: "top", lineColor: [0,0,0], lineWidth: 0.3 },
    headStyles: { fillColor: false, textColor: [0,0,0], fontStyle: "bold", halign: "center", lineWidth: 0.5 },
    columnStyles: colStyles,
    didParseCell: (hookData) => {
      if (hookData.section === "body" && hookData.row.index >= rows.length) {
        hookData.cell.styles.fontStyle = "bold";
        hookData.cell.styles.lineWidth = { top: 0.7, bottom: 0.7, left: 0.3, right: 0.3 };
      }
    },
  });
  doc.save(`${d.companyTin}_${subMode}_Report_${pad2(month)}${year}.pdf`);
}

function downloadQapExcelReport(data, allRows, quarter, year) {
  const d = buildFilingDetails(data, { month: null, year, quarter, sawtFormType: null });
  const quarterEndMonth = quarter * 3;
  const groups = []; const groupIndex = {};
  allRows.forEach((r) => {
    const key = `${r.tin}|${r.branchCode}|${r.atc}`;
    if (!(key in groupIndex)) {
      groupIndex[key] = groups.length;
      groups.push({ tin: r.tin, branchCode: r.branchCode, partyName: r.partyName, surname: r.surname, firstName: r.firstName, middleName: r.middleName, atc: r.atc, rate: r.rate, m: [0,0,0], ewtM: [0,0,0] });
    }
    const g = groups[groupIndex[key]];
    const slot = qapSlotIndex(r, d);
    g.m[slot] += r.taxBase; g.ewtM[slot] += r.ewt;
    if (!g.rate) g.rate = r.rate;
  });

  const rows = groups.map((g, i) => {
    const totalIncome = g.m[0] + g.m[1] + g.m[2];
    const totalTax = g.ewtM[0] + g.ewtM[1] + g.ewtM[2];
    return [i + 1, `${reliefFormatTIN(g.tin)}-${reliefPadBranch(g.branchCode)}`, g.partyName || "", [g.surname, [g.firstName, g.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "), g.atc, "",
      g.m[0], g.m[0] ? g.rate : "", g.ewtM[0], g.m[1], g.m[1] ? g.rate : "", g.ewtM[1], g.m[2], g.m[2] ? g.rate : "", g.ewtM[2], totalIncome, totalTax];
  });
  const totalCols = [6,8,9,11,12,14,15,16];
  const totalsRow = new Array(17).fill(""); totalsRow[0] = "Grand Total :";
  totalCols.forEach((c) => { totalsRow[c] = rows.reduce((s, r) => s + (typeof r[c] === "number" ? r[c] : 0), 0); });

  const aoa = [
    ["Attachment to BIR Form 1601-EQ"],
    ["QUARTERLY ALPHABETICAL LIST OF PAYEES SUBJECTED TO EXPANDED WITHHOLDING TAX & PAYEES WHOSE INCOME PAYMENTS ARE EXEMPT"],
    [`FOR THE QUARTER ENDING ${MONTHS[quarterEndMonth - 1].toUpperCase()}, ${year}`], [],
    [`TIN : ${d.companyTin}-${reliefPadBranch(d.branchCode)}`], [`WITHHOLDING AGENT'S NAME: ${d.displayName}`], [],
    ["","","","","","","1ST MONTH OF THE QUARTER","","","2ND MONTH OF THE QUARTER","","","3RD MONTH OF THE QUARTER","","","TOTAL FOR THE QUARTER",""],
    ["SEQ","TAXPAYER","CORPORATION","INDIVIDUAL","ATC CODE","NATURE OF PAYMENT","AMOUNT OF","TAX RATE","AMOUNT OF","AMOUNT OF","TAX RATE","AMOUNT OF","AMOUNT OF","TAX RATE","AMOUNT OF","TOTAL","TOTAL"],
    ["NO","IDENTIFICATION","(Registered Name)","(Last Name, First Name, Middle Name)","","","INCOME PAYMENT","","TAX WITHHELD","INCOME PAYMENT","","TAX WITHHELD","INCOME PAYMENT","","TAX WITHHELD","INCOME PAYMENT","TAX WITHHELD"],
    ["(1)","(2)","(3)","(4)","(5)","","(6)","(7)","(8)","(9)","(10)","(11)","(12)","(13)","(14)","(15)","(16)"],
    ...rows, totalsRow, ["END OF REPORT"],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{wch:6},{wch:18},{wch:26},{wch:30},{wch:8},{wch:20},{wch:13},{wch:9},{wch:13},{wch:13},{wch:9},{wch:13},{wch:13},{wch:9},{wch:13},{wch:14},{wch:13}];
  const dataStartRow = 11;
  for (let i = 0; i < rows.length + 1; i++) {
    const rowIdx = dataStartRow + i;
    [6,8,9,11,12,14,15,16].forEach((c) => {
      const ref = XLSX.utils.encode_cell({ r: rowIdx, c });
      if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00";
    });
  }

  const wb = XLSX.utils.book_new();
  const sheetName = `${d.companyTin}QAP${pad2(quarterEndMonth)}${year}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, `${d.companyTin}_QAP_Report_Q${quarter}${year}.xlsx`);
}

// Shared A-list page for the QAP (1601-EQ Schedule 1) and SAWT PDF reports. Landscape so the wide
// name columns and the amount / rate / tax columns never collide; long names wrap inside their column
// instead of running into the next one, and the column headings repeat on every page.
function renderAlphalistSchedulePdf(doc, { titleLines, agentLabel, agentName, tinText, rows }) {
  const W = 842, H = 595, left = 40, right = 802;
  const colX = { seq: left, tin: 72, corp: 168, ind: 420, atc: 580, amt: 678, rate: 730, ewt: right };
  const corpW = 240, indW = 150;
  let page = 1, y = 0, pageTotal = 0, grandTotal = 0;

  const drawHeader = () => {
    y = 40;
    doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text(titleLines[0], W / 2, y, { align: "center" });
    doc.text(`PAGE   ${page}`, right, y, { align: "right" }); y += 14;
    doc.text(titleLines[1], W / 2, y, { align: "center" }); y += 14;
    doc.setFont("helvetica", "normal");
    doc.text(titleLines[2], W / 2, y, { align: "center" }); y += 26;

    doc.setFontSize(9);
    doc.text(agentLabel, left, y);
    const nameX = left + doc.getTextWidth(agentLabel) + 10;
    doc.setFont("helvetica", "bold");
    doc.text(agentName, nameX, y);
    doc.line(nameX - 2, y + 3, 610, y + 3);
    doc.setFont("helvetica", "normal");
    doc.text("TIN:", 630, y);
    doc.setFont("helvetica", "bold");
    doc.text(tinText, 654, y);
    doc.line(652, y + 3, right, y + 3);
    y += 26;

    doc.setFontSize(8);
    [["SEQ.", "TAXPAYER", "CORPORATION", "INDIVIDUAL", "ATC", "AMOUNT OF", "TAX", "AMOUNT OF TAX"],
     ["NO.", "IDENTIFICATION", "(Registered Name)", "(LastName, FirstName  MiddleName)", "", "INCOME", "RATE", "WITHHELD"],
     ["", "NUMBER (TIN)", "", "", "", "PAYMENT", "", ""]].forEach((line, li) => {
      doc.setFont("helvetica", "bold");
      doc.text(line[0], colX.seq, y + li * 10); doc.text(line[1], colX.tin, y + li * 10);
      doc.text(line[2], colX.corp, y + li * 10); doc.text(line[3], colX.ind, y + li * 10);
      doc.text(line[4], colX.atc, y + li * 10);
      doc.text(line[5], colX.amt, y + li * 10, { align: "right" });
      doc.text(line[6], colX.rate, y + li * 10, { align: "right" });
      doc.text(line[7], colX.ewt, y + li * 10, { align: "right" });
    });
    y += 36;
    doc.setFont("helvetica", "normal");
    [["(1)", colX.seq], ["(2)", colX.tin], ["(3)", colX.corp], ["(4)", colX.ind], ["(5)", colX.atc]].forEach(([t, x]) => doc.text(t, x, y));
    [["(6)", colX.amt], ["(7)", colX.rate], ["(8)", colX.ewt]].forEach(([t, x]) => doc.text(t, x, y, { align: "right" }));
    y += 4;
    doc.setLineWidth(0.4);
    [[colX.seq, colX.seq + 22], [colX.tin, colX.tin + 80], [colX.corp, colX.corp + 130], [colX.ind, colX.ind + 130], [colX.atc, colX.atc + 28],
     [colX.amt - 54, colX.amt], [colX.rate - 28, colX.rate], [colX.ewt - 54, colX.ewt]].forEach(([a, b]) => doc.line(a, y, b, y));
    y += 14;
  };

  const pageTotalLine = () => {
    doc.setFont("helvetica", "normal");
    doc.text("---------------", colX.ewt, y, { align: "right" }); y += 12;
    doc.setFont("helvetica", "bold");
    doc.text("PAGE TOTAL", left, y);
    doc.text(fmtPlain(pageTotal), colX.ewt, y, { align: "right" });
  };

  drawHeader();
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
  rows.forEach((r) => {
    const corpLines = r.corp ? doc.splitTextToSize(r.corp, corpW) : [];
    const indLines = r.ind ? doc.splitTextToSize(r.ind, indW) : [];
    const n = Math.max(1, corpLines.length, indLines.length);
    const rowH = n * 10 + 8;
    if (y + rowH > H - 60) {
      pageTotalLine();
      doc.addPage(); page += 1; pageTotal = 0;
      drawHeader();
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    }
    doc.text(String(r.seq), colX.seq, y);
    doc.text(r.tin, colX.tin, y);
    if (corpLines.length) doc.text(corpLines, colX.corp, y);
    if (indLines.length) doc.text(indLines, colX.ind, y);
    doc.text(r.atc || "", colX.atc, y);
    doc.text(fmtPlain(r.base), colX.amt, y, { align: "right" });
    doc.text(Number(r.rate).toFixed(2), colX.rate, y, { align: "right" });
    doc.text(fmtPlain(r.tax), colX.ewt, y, { align: "right" });
    pageTotal += r.tax; grandTotal += r.tax;
    y += rowH;
  });
  y += 6;
  pageTotalLine();
  if (page > 1) {
    y += 16;
    doc.text("GRAND TOTAL", left, y);
    doc.text(fmtPlain(grandTotal), colX.ewt, y, { align: "right" });
  }
}

async function downloadQapPdfReport(data, allRows, quarter, year) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const d = buildFilingDetails(data, { month: null, year, quarter, sawtFormType: null });
  const quarterEndMonth = quarter * 3;
  const branch3 = reliefPadBranch(d.branchCode).slice(-3);
  const byMonth = { 1: [], 2: [], 3: [] };
  allRows.forEach((r) => { byMonth[qapSlotIndex(r, d) + 1].push(r); });

  const doc = new jsPDFCtor({ orientation: "landscape", unit: "pt", format: "a4" });
  const pdfRows = [];
  [1, 2, 3].forEach((m) => {
    byMonth[m].forEach((r, i) => pdfRows.push({
      seq: i + 1, tin: `${reliefFormatTIN(r.tin)}-${reliefPadBranch(r.branchCode)}`, corp: r.partyName || "",
      ind: [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      atc: r.atc, base: r.taxBase, rate: r.rate, tax: r.ewt,
    }));
  });
  renderAlphalistSchedulePdf(doc, {
    titleLines: ["BIR FORM 1601EQ - SCHEDULE 1", "ALPHABETICAL LIST OF PAYEES FROM WHOM TAXES WERE WITHHELD",
      `FOR THE QUARTER ENDING ${MONTHS[quarterEndMonth - 1].toUpperCase()},   ${year}`],
    agentLabel: "WITHHOLDING AGENT'S NAME :", agentName: d.displayName, tinText: `${reliefFormatTIN(d.companyTin)}-${branch3}`, rows: pdfRows,
  });
  doc.save(`${d.companyTin}_QAP_Report_Q${quarter}${year}.pdf`);
}

function downloadSawtExcelReport(data, sourceRows, month, year, formType) {
  const d = buildFilingDetails(data, { month, year, quarter: null, sawtFormType: formType });
  const branch4 = reliefPadBranch(d.branchCode);
  const rows = sourceRows.map((r, i) => [i + 1, `${reliefFormatTIN(r.tin)}-${reliefPadBranch(r.branchCode || branch4)}`,
    r.partyName || "", [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "), r.atc, "", r.taxBase, r.rate, r.cwt]);
  const totalsRow = new Array(9).fill(""); totalsRow[0] = "Grand Total :";
  totalsRow[6] = rows.reduce((s, r) => s + r[6], 0);
  totalsRow[8] = rows.reduce((s, r) => s + r[8], 0);

  const aoa = [
    [`BIR FORM ${formType}`], ["SUMMARY ALPHALIST OF WITHHOLDING TAXES (SAWT)"],
    [`FOR THE MONTH OF ${MONTHS[month - 1].toUpperCase()}, ${year}`], [],
    [`TIN : ${d.companyTin}-${branch4}`], [`PAYEE'S NAME: ${d.displayName}`], [],
    ["SEQ","TAXPAYER","CORPORATION","INDIVIDUAL","ATC CODE","NATURE OF PAYMENT","AMOUNT OF","TAX RATE","AMOUNT OF"],
    ["NO","IDENTIFICATION","(Registered Name)","(Last Name, First Name, Middle Name)","","","INCOME PAYMENT","","TAX WITHHELD"],
    ["","NUMBER","","","","","","",""],
    ["(1)","(2)","(3)","(4)","(5)","","(6)","(7)","(8)"],
    ...rows, totalsRow, ["END OF REPORT"],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{wch:6},{wch:18},{wch:28},{wch:28},{wch:9},{wch:20},{wch:14},{wch:9},{wch:14}];
  const dataStartRow = 11;
  for (let i = 0; i < rows.length + 1; i++) {
    const rowIdx = dataStartRow + i;
    [6,7,8].forEach((c) => {
      const ref = XLSX.utils.encode_cell({ r: rowIdx, c });
      if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00";
    });
  }

  const wb = XLSX.utils.book_new();
  const sheetName = `${d.companyTin}SAWT${pad2(month)}${year}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, `${d.companyTin}_SAWT_Report_${pad2(month)}${year}.xlsx`);
}

async function downloadSawtPdfReport(data, sourceRows, month, year, formType) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const d = buildFilingDetails(data, { month, year, quarter: null, sawtFormType: formType });
  const branch3 = reliefPadBranch(d.branchCode).slice(-3);

  const doc = new jsPDFCtor({ orientation: "landscape", unit: "pt", format: "a4" });
  const pdfRows = sourceRows.map((r, i) => ({
    seq: i + 1, tin: `${reliefFormatTIN(r.tin)}-${reliefPadBranch(r.branchCode)}`, corp: r.partyName || "",
    ind: [r.surname, [r.firstName, r.middleName].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    atc: r.atc, base: r.taxBase, rate: r.rate, tax: r.cwt,
  }));
  renderAlphalistSchedulePdf(doc, {
    titleLines: [`BIR FORM ${formType}`, "SUMMARY ALPHALIST OF WITHHOLDING TAXES (SAWT)", `FOR THE MONTH OF ${MONTHS[month - 1].toUpperCase()},   ${year}`],
    agentLabel: "PAYEE'S NAME", agentName: d.displayName, tinText: `${reliefFormatTIN(d.companyTin)}-${branch3}`, rows: pdfRows,
  });
  doc.save(`${d.companyTin}_SAWT_Report_${pad2(month)}${year}.pdf`);
}

function ReliefCompanyWarning({ filingDetails, needAddr }) {
  const missing = !filingDetails.companyTin || !filingDetails.rdoCode || (needAddr && !filingDetails.addr1);
  if (!missing) return null;
  return (
    <div className="callout">
      <Info size={16} />
      <div>
        <div className="callout-title">Company details incomplete</div>
        <div className="callout-body">Fill in TIN, RDO Code{needAddr ? ", and Address Line 1" : ""} on the Company Details page before generating a .dat file.</div>
      </div>
    </div>
  );
}

/* ============================== IMPORTATION LEDGER ============================== */

// ---------- Importation Ledger: posting to the books (CDJ when BOC is paid directly, PJ through a broker) ----------
// The ledger row keeps the import details; the linked CDJ / PJ entry carries the posting. The link is
// two-way: importationId on the journal rows, journalType + journalEntryId on the ledger row.

const IMP_PAY_DIRECT = "BOC paid directly";
const IMP_PAY_BROKER = "Paid through broker";
const IMP_VAT_CREDITABLE = "VAT-registered – VAT creditable";
const IMP_VAT_NOT_CREDITABLE = "VAT not creditable";
const IMP_VT_IMPORT = "Importation";
const IMP_VT_NO_VAT = "Importation – No VAT";

// Cash / bank accounts a BOC payment can come from: COA assets named like cash or bank.
function cashBankOptions(data) {
  return (data.coa || []).filter((a) => a.type === "Asset" && /cash|bank|petty/i.test(a.name || ""))
    .map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
}
function findGitAccount(data) {
  const a = (data.coa || []).find((x) => /goods\s+in\s+transit/i.test(x.name || ""));
  return a ? a.code : "";
}
function importationSettings(data) {
  const s = data.importSettings || {};
  const inv = (data.coa || []).find((a) => /^inventor/i.test(a.name || ""));
  return {
    gitAccount: s.gitAccount || findGitAccount(data) || (inv ? inv.code : "1300"),
    inventoryAccount: s.inventoryAccount || (inv ? inv.code : "1300"),
    inputVatAccount: s.inputVatAccount || "1400",
    payFromCode: s.payFromCode || "1010",
  };
}
const bankNameForCode = (code) => (code === "1000" ? "Cash on Hand" : "Cash in Bank");

function importationParticulars(r) {
  return ["Importation", r.importEntryNo, r.supplier, r.desc].filter(Boolean).join(" – ");
}

// Builds the linked CDJ or PJ rows for an Importation Ledger row. prevRows (same entry, same type)
// keep their ids, Check/Ref No. and memo, which stay editable in the journal.
function buildImportationJournalRows(data, row, entryId, prevRows) {
  const r = computeImportationRow(row);
  const cfg = importationSettings(data);
  const creditable = r.vatStatus !== IMP_VAT_NOT_CREDITABLE;
  const debitAcct = r.debitAccount || cfg.gitAccount;
  const costAmt = round2(r.bocCharges + (creditable ? 0 : r.vatPaid));
  const parts = [{ coaCode: debitAcct, amount: costAmt, vatType: IMP_VT_NO_VAT, desc: importationParticulars(r) }];
  if (creditable && r.vatPaid) parts.push({ coaCode: cfg.inputVatAccount, amount: r.vatPaid, vatType: IMP_VT_IMPORT, desc: `Input VAT on importation – ${r.importEntryNo || ""}`.trim() });
  const n = parts.length;
  const prev = prevRows || [];
  const link = { importationId: r.id, importEntryNo: r.importEntryNo || "", entryId };
  if (r.paymentMethod === IMP_PAY_BROKER) {
    const broker = (data.suppliers || []).find((s) => s.name === r.broker) || {};
    const ref = r.brokerSoaNo || r.orNo || "";
    return { journalType: "purchases", rows: parts.map((p, i) => computePurchaseRow({
      ...(prev[i] || {}), id: (prev[i] && prev[i].id) || uid(), ...link,
      date: r.date, invNo: prev[i] ? prev[i].invNo : lineRef(ref, i, n), supplier: r.broker || "", tin: broker.tin || "", address: broker.address || "",
      itemCode: "", desc: prev[i] && prev[i].desc ? prev[i].desc : p.desc, vatType: p.vatType, atc: "", atcRate: 0,
      vatable: 0, nonvat: p.amount, terms: "Credit", coaCode: p.coaCode, bankAccount: "Cash on Hand",
    })) };
  }
  const payFrom = r.payFromCode || cfg.payFromCode;
  const ref = r.checkNo || r.orNo || "";
  return { journalType: "disbursements", rows: parts.map((p, i) => computeDisbRow({
    ...(prev[i] || {}), id: (prev[i] && prev[i].id) || uid(), ...link,
    date: r.date, tin: "", vendor: "Bureau of Customs", cvNo: prev[i] ? prev[i].cvNo : lineRef(ref, i, n),
    desc: prev[i] && prev[i].desc ? prev[i].desc : p.desc, atc: "", atcRate: 0, amount: p.amount,
    bankAccount: bankNameForCode(payFrom), payFromCode: payFrom, coaCode: p.coaCode, vatType: p.vatType, bocOrNo: r.orNo || "",
  })) };
}

// Saves an Importation Ledger row and creates / updates / re-types its linked journal entry.
// Everything goes into the journals' own arrays, the same rows the journal forms save.
function applyImportation(d, rowIn) {
  let row = computeImportationRow(rowIn);
  const next = { ...d };
  const want = row.paymentMethod === IMP_PAY_BROKER ? "purchases" : "disbursements";
  const oldType = row.journalType, oldEntry = row.journalEntryId;
  if (oldType === "generaljournal" && oldEntry) {
    // Linked to an existing General Journal entry during the backfill — that entry stays as entered.
    next.importation = upsertById(next.importation || [], row);
    return next;
  }
  let prevRows = [];
  if (oldEntry && oldType) {
    const cur = next[oldType] || [];
    if (oldType === want) prevRows = cur.filter((x) => x.entryId === oldEntry);
    else next[oldType] = cur.filter((x) => x.entryId !== oldEntry);
  }
  const entryId = prevRows.length ? oldEntry : uid();
  const built = buildImportationJournalRows(next, row, entryId, prevRows);
  const list = next[want] || [];
  next[want] = prevRows.length ? replaceEntryRows(list, prevRows.map((x) => x.id), built.rows) : [...list, ...built.rows];
  const first = built.rows[0];
  row = { ...row, journalType: want, journalEntryId: entryId, journalRef: stripLineRefSuffix(want === "purchases" ? first.invNo : first.cvNo) };
  next.importation = upsertById(next.importation || [], row);
  return next;
}
function upsertById(list, row) {
  return list.some((x) => x.id === row.id) ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row];
}
function deleteImportation(d, id) {
  const r = (d.importation || []).find((x) => x.id === id);
  const next = { ...d, importation: (d.importation || []).filter((x) => x.id !== id) };
  if (r && r.journalType && r.journalEntryId) {
    if (r.journalType === "generaljournal") next.generalJournal = (next.generalJournal || []).filter((x) => x.id !== r.journalEntryId);
    else next[r.journalType] = (next[r.journalType] || []).filter((x) => x.entryId !== r.journalEntryId);
  }
  return next;
}
function linkedEntryOf(data, r) {
  if (!r.journalType || !r.journalEntryId) return null;
  if (r.journalType === "generaljournal") {
    const jv = (data.generalJournal || []).find((x) => x.id === r.journalEntryId);
    return jv ? { label: "GJ", ref: jv.jvNo, rows: [jv] } : null;
  }
  const rows = (data[r.journalType] || []).filter((x) => x.entryId === r.journalEntryId);
  if (!rows.length) return null;
  return { label: r.journalType === "purchases" ? "PJ" : "CDJ", ref: stripLineRefSuffix(r.journalType === "purchases" ? rows[0].invNo : rows[0].cvNo) || "(no ref)", rows };
}

const blankImportation = (data) => {
  const cfg = importationSettings(data);
  return {
    date: todayMDY(), importEntryNo: "", refNo: "", supplier: "", countryOrigin: "", desc: "", orNo: "",
    paymentMethod: IMP_PAY_DIRECT, payFromCode: cfg.payFromCode, checkNo: "", broker: "", brokerSoaNo: "",
    vatStatus: isVatCompany(data) ? IMP_VAT_CREDITABLE : IMP_VAT_NOT_CREDITABLE, debitAccount: cfg.gitAccount,
    currency: "USD", invoiceValueFc: 0, fxRate: 0, dutiableValue: 0, dutiableTouched: false,
    customsDuty: 0, exciseTax: 0, otherCharges: 0, vatRate: 0.12, vatOverride: "", assessmentDate: "", vatModel: 2,
  };
};

function ImportationEntryModal({ data, initial, onCancel, onSubmit }) {
  const editing = !!(initial && initial.id);
  const [v, setV] = useState(() => ({ ...blankImportation(data), ...(initial || {}) }));
  const set = (k, val) => setV((p) => {
    const n = { ...p, [k]: val };
    if ((k === "invoiceValueFc" || k === "fxRate") && !p.dutiableTouched) n.dutiableValue = round2(num(n.invoiceValueFc) * num(n.fxRate));
    if (k === "dutiableValue") n.dutiableTouched = true;
    return n;
  });
  const c = computeImportationRow(v);
  const dupe = (data.importation || []).find((x) => x.id !== v.id && x.importEntryNo && String(x.importEntryNo).trim().toLowerCase() === String(v.importEntryNo || "").trim().toLowerCase());
  const errors = [];
  if (!String(v.importEntryNo || "").trim()) errors.push("Import Entry No. is required.");
  else if (dupe) errors.push(`Import Entry No. ${v.importEntryNo} is already used.`);
  if (!parseAppDate(v.date)) errors.push("BOC payment date is required.");
  if (v.paymentMethod === IMP_PAY_BROKER && !v.broker) errors.push("Pick the broker.");
  const vatGap = round2(c.vatPaid - c.vatComputed);
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const suppOptions = data.suppliers.map((s) => s.name).filter(Boolean);
  const methodChanged = editing && initial.journalEntryId && initial.paymentMethod !== v.paymentMethod;
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const submit = () => {
    if (errors.length) return;
    if (methodChanged && !confirmSwitch) { setConfirmSwitch(true); return; }
    onSubmit(computeImportationRow({ ...v, id: v.id || uid(), importEntryNo: String(v.importEntryNo).trim() }));
  };
  const linked = editing ? linkedEntryOf(data, initial) : null;
  return (
    <EntryModalShell title={editing ? `Edit importation ${initial.importEntryNo || ""}` : "Add Importation"} lockDates={[v.date, initial && initial.date]}
      submitLabel={editing ? "Save changes" : "Add importation"} onCancel={onCancel} onSubmit={submit}>
      <LabeledField label="Import Entry No. (IEIRD / SAD) *"><Field value={v.importEntryNo} onChange={(x) => set("importEntryNo", x)} placeholder="IE-2026-000123" /></LabeledField>
      <LabeledField label="BOC payment date (VAT period) *"><Field type="date" value={v.date} onChange={(x) => set("date", x)} /></LabeledField>
      <LabeledField label="Foreign supplier"><Field type="combo" options={suppOptions} freeText value={v.supplier} onChange={(x) => set("supplier", x)} /></LabeledField>
      <LabeledField label="Country of origin"><Field value={v.countryOrigin} onChange={(x) => set("countryOrigin", x)} /></LabeledField>
      <LabeledField label="Description of goods" wide><Field value={v.desc} onChange={(x) => set("desc", x)} /></LabeledField>
      <LabeledField label="BOC OR / eSOA No."><Field value={v.orNo} onChange={(x) => set("orNo", x)} /></LabeledField>
      <LabeledField label="Reference No. (BL/AWB)"><Field value={v.refNo} onChange={(x) => set("refNo", x)} /></LabeledField>

      <LabeledField label="Payment method"><Field type="select" options={[IMP_PAY_DIRECT, IMP_PAY_BROKER]} value={v.paymentMethod} onChange={(x) => set("paymentMethod", x || IMP_PAY_DIRECT)} /></LabeledField>
      {v.paymentMethod === IMP_PAY_BROKER ? (
        <>
          <LabeledField label="Broker (Suppliers Master)"><Field type="combo" options={suppOptions} value={v.broker} onChange={(x) => set("broker", x)} /></LabeledField>
          <LabeledField label="Broker billing / SOA No."><Field value={v.brokerSoaNo} onChange={(x) => set("brokerSoaNo", x)} /></LabeledField>
        </>
      ) : (
        <>
          <LabeledField label="Pay from account"><Field type="combo" options={cashBankOptions(data)} value={v.payFromCode} onChange={(x) => set("payFromCode", x)} /></LabeledField>
          <LabeledField label="Check / Ref No."><Field value={v.checkNo} onChange={(x) => set("checkNo", x)} /></LabeledField>
        </>
      )}
      <LabeledField label="Importer VAT status"><Field type="select" options={[IMP_VAT_CREDITABLE, IMP_VAT_NOT_CREDITABLE]} value={v.vatStatus} onChange={(x) => set("vatStatus", x || IMP_VAT_CREDITABLE)} /></LabeledField>
      <LabeledField label="Debit account for costs"><Field type="combo" options={acctOptions} value={v.debitAccount} onChange={(x) => set("debitAccount", x)} /></LabeledField>

      <LabeledField label="Invoice value (foreign currency)"><Field type="number" align="right" value={v.invoiceValueFc} onChange={(x) => set("invoiceValueFc", x)} /></LabeledField>
      <LabeledField label="Currency / BOC FX rate">
        <div style={{ display: "flex", gap: 6 }}><Field value={v.currency} onChange={(x) => set("currency", x)} /><Field type="number" align="right" value={v.fxRate} onChange={(x) => set("fxRate", x)} /></div>
      </LabeledField>
      <LabeledField label="Dutiable value (PHP)"><Field type="number" align="right" value={v.dutiableValue} onChange={(x) => set("dutiableValue", x)} /></LabeledField>
      <LabeledField label="Customs duty"><Field type="number" align="right" value={v.customsDuty} onChange={(x) => set("customsDuty", x)} /></LabeledField>
      <LabeledField label="Excise tax"><Field type="number" align="right" value={v.exciseTax} onChange={(x) => set("exciseTax", x)} /></LabeledField>
      <LabeledField label="Other BOC charges (IPF, CDS, …)"><Field type="number" align="right" value={v.otherCharges} onChange={(x) => set("otherCharges", x)} /></LabeledField>
      <LabeledField label={`VAT on importation (computed ${fmtPlain(c.vatComputed)})`}>
        <Field type="number" align="right" value={v.vatOverride === "" || v.vatOverride == null ? c.vatComputed : v.vatOverride} onChange={(x) => set("vatOverride", x)} />
      </LabeledField>
      <LabeledField label="Assessment date"><Field type="date" value={v.assessmentDate} onChange={(x) => set("assessmentDate", x)} /></LabeledField>
      {Math.abs(vatGap) > 1 && <div className="qf-hint imp-warn">VAT differs from 12% of landed cost by {fmtParen(vatGap)}. Keep it only if it matches the IEIRD.</div>}
      <ComputedPreview items={[["Landed cost", fmt(c.landedCost)], ["VAT on importation", fmt(c.vatPaid)], ["Total paid to BOC", fmt(c.totalPaidBoc)],
        ["Posts to", v.paymentMethod === IMP_PAY_BROKER ? "Purchase Journal (AP – broker)" : "Cash Disbursements"]]} />
      {linked && <div className="qf-hint">Linked entry: {linked.label} {linked.ref}. Saving updates it.</div>}
      {methodChanged && confirmSwitch && <div className="qf-error">Switching the payment method deletes the linked {initial.journalType === "purchases" ? "PJ" : "CDJ"} entry {linked ? linked.ref : ""} and creates a new {v.paymentMethod === IMP_PAY_BROKER ? "PJ" : "CDJ"} entry. Click Save changes again to confirm.</div>}
      {errors.length > 0 && <div className="qf-error">{errors.join(" ")}</div>}
    </EntryModalShell>
  );
}

// Other Goods in Transit postings tagged with the same Import Entry No. (supplier invoice, freight, broker fees).
function relatedGitPostings(data, r) {
  const cfg = importationSettings(data);
  const git = r.debitAccount || cfg.gitAccount;
  const key = String(r.importEntryNo || "").trim().toLowerCase();
  if (!key) return [];
  const out = [];
  (data.purchases || []).forEach((p) => {
    if (p.importationId || String(p.importEntryNo || "").trim().toLowerCase() !== key || p.coaCode !== git) return;
    out.push({ source: "PJ", ref: p.invNo, party: p.supplier, amount: round2(num(p.vatable) + num(p.nonvat)) });
  });
  (data.disbursements || []).forEach((p) => {
    if (p.importationId || String(p.importEntryNo || "").trim().toLowerCase() !== key || p.coaCode !== git) return;
    out.push({ source: "CDJ", ref: p.cvNo, party: p.vendor, amount: num(p.amount) });
  });
  return out;
}

function ImportationBackfillModal({ data, onCancel, onConfirm }) {
  const cfg = importationSettings(data);
  const unlinked = (data.importation || []).filter((r) => !linkedEntryOf(data, r));
  const suppOptions = data.suppliers.map((s) => s.name).filter(Boolean);
  // Possible existing entries: same month, debit to 1400 within ₱1.00, or the Import Entry No. in the particulars/reference.
  const dupes = useMemo(() => {
    const m = {};
    unlinked.forEach((r) => {
      const d = parseAppDate(r.date); if (!d) return;
      const sameMonth = (x) => { const y = parseAppDate(x); return y && y.getFullYear() === d.getFullYear() && y.getMonth() === d.getMonth(); };
      const vat = num(computeImportationRow(r).vatPaid);
      const no = String(r.importEntryNo || "").trim().toLowerCase();
      const hit = (text) => no && String(text || "").toLowerCase().includes(no);
      let found = null;
      (data.generalJournal || []).forEach((jv) => {
        if (found || jv.importationId || !sameMonth(jv.date)) return;
        const d1400 = (jv.lines || []).filter((l) => l.account === "1400").reduce((a, l) => a + num(l.debit), 0);
        if ((d1400 && Math.abs(d1400 - vat) <= 1) || hit(jv.particulars) || hit(jv.jvNo)) found = { type: "generaljournal", id: jv.id, label: `GJ ${jv.jvNo}` };
      });
      [["disbursements", "CDJ", "cvNo"], ["purchases", "PJ", "invNo"]].forEach(([k, lab, refKey]) => {
        (data[k] || []).forEach((x) => {
          if (found || x.importationId || !sameMonth(x.date)) return;
          const v1400 = x.coaCode === "1400" ? num(k === "disbursements" ? x.amount : num(x.vatable) + num(x.nonvat)) : num(x.inputVat);
          if ((v1400 && Math.abs(v1400 - vat) <= 1) || hit(x.desc) || hit(x[refKey])) found = { type: k, id: x.id, entryId: x.entryId, label: `${lab} ${stripLineRefSuffix(x[refKey])}` };
        });
      });
      if (found) m[r.id] = found;
    });
    return m;
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rows, setRows] = useState(() => unlinked.map((r) => ({
    id: r.id, checked: !dupes[r.id], linkInstead: false,
    paymentMethod: r.paymentMethod || IMP_PAY_DIRECT, payFromCode: r.payFromCode || cfg.payFromCode, broker: r.broker || "",
  })));
  const upd = (id, patch) => setRows((rs) => rs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const bulk = (patch) => setRows((rs) => rs.map((x) => (x.checked ? { ...x, ...patch } : x)));
  const byId = Object.fromEntries(unlinked.map((r) => [r.id, r]));
  const picked = rows.filter((x) => x.checked);
  const invalid = picked.some((x) => !x.linkInstead && x.paymentMethod === IMP_PAY_BROKER && !x.broker);
  const overlay = useOverlayClose(onCancel);
  return (
    <div className="modal-overlay" {...overlay}>
      <div className="modal-box import-preview-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Post existing importations</h2><button className="modal-close" onClick={onCancel}><X size={16} /></button></div>
        <div className="import-preview-body">
          <p className="import-preview-note">Each ticked row gets a linked Cash Disbursements entry (BOC paid directly) or Purchase Journal entry (through a broker). Rows that may already be in the books are unticked — tick “Link to this entry instead” to use the existing entry.</p>
          <div className="io-toolbar" style={{ marginBottom: 10 }}>
            <span className="imp-bulk-label">Set for ticked rows:</span>
            <select className="io-select" defaultValue="" onChange={(e) => { if (e.target.value) bulk({ paymentMethod: e.target.value }); e.target.value = ""; }}>
              <option value="">Payment method…</option><option>{IMP_PAY_DIRECT}</option><option>{IMP_PAY_BROKER}</option>
            </select>
            <select className="io-select" defaultValue="" onChange={(e) => { if (e.target.value) bulk({ payFromCode: e.target.value }); e.target.value = ""; }}>
              <option value="">Pay from…</option>{cashBankOptions(data).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="import-preview-scroll">
            <table className="ledger-table">
              <thead><tr><th></th><th>Payment date</th><th>Entry No.</th><th className="num-head">VAT</th><th>Payment method</th><th>Pay from / Broker</th><th>Possible existing entry</th></tr></thead>
              <tbody>
                {rows.map((x) => {
                  const r = byId[x.id]; const dup = dupes[x.id];
                  return (
                    <tr key={x.id} className={dup ? "imp-dup" : ""}>
                      <td><input type="checkbox" className="row-check" checked={x.checked} onChange={(e) => upd(x.id, { checked: e.target.checked })} /></td>
                      <td>{r.date}</td><td>{r.importEntryNo || "—"}</td><td className="num">{fmtPlain(computeImportationRow(r).vatPaid)}</td>
                      <td><select className="io-select" value={x.paymentMethod} disabled={x.linkInstead} onChange={(e) => upd(x.id, { paymentMethod: e.target.value })}><option>{IMP_PAY_DIRECT}</option><option>{IMP_PAY_BROKER}</option></select></td>
                      <td>{x.paymentMethod === IMP_PAY_BROKER
                        ? <select className="io-select" value={x.broker} disabled={x.linkInstead} onChange={(e) => upd(x.id, { broker: e.target.value })}><option value="">Broker…</option>{suppOptions.map((s) => <option key={s}>{s}</option>)}</select>
                        : <select className="io-select" value={x.payFromCode} disabled={x.linkInstead} onChange={(e) => upd(x.id, { payFromCode: e.target.value })}>{cashBankOptions(data).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</td>
                      <td>{dup ? <span className="imp-dup-cell">Possible existing entry: {dup.label}
                        <label><input type="checkbox" checked={x.linkInstead} onChange={(e) => upd(x.id, { linkInstead: e.target.checked, checked: e.target.checked || x.checked })} /> Link to this entry instead</label></span> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {invalid && <div className="qf-error" style={{ marginTop: 10 }}>Pick a broker for every ticked row paid through a broker.</div>}
        </div>
        <div className="modal-foot">
          <button className="btn-outline" onClick={onCancel}>Cancel</button>
          <button className="primary-btn" disabled={!picked.length || invalid} onClick={() => onConfirm(picked.map((x) => ({ ...x, dup: dupes[x.id] })))}>Post {picked.length} importation{picked.length === 1 ? "" : "s"}</button>
        </div>
      </div>
    </div>
  );
}

function ImportationLedgerPage({ data, setData, onNavigate }) {
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const lock = React.useContext(LockPeriodContext);
  const [modal, setModal] = useState(null); // null | { row?: existing }
  const [confirm, setConfirm] = useState(null);
  const [receive, setReceive] = useState(null); // { row, initial }
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [msg, setMsg] = useState(null);
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const flash = (text, type = "success") => { setMsg({ type, text }); setTimeout(() => setMsg(null), 7000); };
  const importHook = useJournalImport("importation", data, ({ newRows }) => setData((d) => newRows.reduce((acc, r) => applyImportation(acc, r), d)));
  const rowsAll = (data.importation || []).map((r) => computeImportationRow(r));
  const filteredRows = useMemo(() => rowsAll.filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["importEntryNo", "refNo", "supplier", "countryOrigin", "desc", "orNo", "broker"], search)), [data.importation, filter, search]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = filteredRows.reduce((a, r) => ({ dutiableValue: a.dutiableValue + num(r.dutiableValue), bocCharges: a.bocCharges + num(r.bocCharges), landedCost: a.landedCost + num(r.landedCost), vatPaid: a.vatPaid + num(r.vatPaid), totalPaidBoc: a.totalPaidBoc + num(r.totalPaidBoc) }), { dutiableValue: 0, bocCharges: 0, landedCost: 0, vatPaid: 0, totalPaidBoc: 0 });
  const unlinkedCount = rowsAll.filter((r) => !linkedEntryOf(data, r)).length;
  const exportHook = useJournalExport("importation", data, filteredRows, coaByCode);
  const emptyMsg = rowsAll.length === 0 ? "No importations logged yet — add your first row above." : "No importations match this filter.";

  const askDelete = (ids) => {
    const linked = ids.map((id) => rowsAll.find((r) => r.id === id)).map((r) => r && linkedEntryOf(data, r)).filter(Boolean);
    setConfirm({
      title: ids.length === 1 ? "Delete importation" : `Delete ${ids.length} importations`, danger: true, confirmLabel: "Delete",
      message: linked.length
        ? `This will also delete the linked ${linked.map((l) => `${l.label} entry ${l.ref}`).join(", ")}. This cannot be undone.`
        : "Delete the selected importation? This cannot be undone.",
      onConfirm: () => { setData((d) => ids.reduce((acc, id) => deleteImportation(acc, id), d)); sel.clear(); setConfirm(null); },
    });
  };
  const openReceive = (r) => {
    const cfg = importationSettings(data);
    const own = round2(r.bocCharges + (r.vatStatus === IMP_VAT_NOT_CREDITABLE ? r.vatPaid : 0));
    const related = relatedGitPostings(data, r);
    setReceive({
      row: r, related,
      initial: { date: todayMDY(), particulars: `Receipt of imported goods – ${r.importEntryNo}`,
        lines: [{ account: cfg.inventoryAccount, debit: own, credit: 0 }, { account: r.debitAccount || cfg.gitAccount, debit: 0, credit: own }] },
    });
  };
  const runBackfill = (picks) => {
    const created = { disbursements: 0, purchases: 0 };
    let vatUp = 0, linked = 0;
    picks.forEach((p) => {
      const r = rowsAll.find((x) => x.id === p.id);
      if (!r) return;
      if (p.linkInstead && p.dup) { linked++; return; }
      created[p.paymentMethod === IMP_PAY_BROKER ? "purchases" : "disbursements"]++;
      if (r.vatStatus !== IMP_VAT_NOT_CREDITABLE) vatUp += num(r.vatPaid);
    });
    setData((d) => {
      let acc = d;
      picks.forEach((p) => {
        const r = (acc.importation || []).find((x) => x.id === p.id);
        if (!r) return;
        if (p.linkInstead && p.dup) {
          // Convert the existing entry into the linked entry.
          if (p.dup.type === "generaljournal") {
            acc = { ...acc, generalJournal: acc.generalJournal.map((jv) => (jv.id === p.dup.id ? { ...jv, importationId: r.id, importEntryNo: r.importEntryNo } : jv)) };
            acc = { ...acc, importation: acc.importation.map((x) => (x.id === r.id ? { ...x, journalType: "generaljournal", journalEntryId: p.dup.id } : x)) };
          } else {
            const entryId = p.dup.entryId || uid();
            acc = { ...acc, [p.dup.type]: acc[p.dup.type].map((x) => ((p.dup.entryId ? x.entryId === p.dup.entryId : x.id === p.dup.id) ? { ...x, entryId, importationId: r.id, importEntryNo: r.importEntryNo } : x)) };
            acc = { ...acc, importation: acc.importation.map((x) => (x.id === r.id ? { ...x, journalType: p.dup.type, journalEntryId: entryId, paymentMethod: p.dup.type === "purchases" ? IMP_PAY_BROKER : IMP_PAY_DIRECT } : x)) };
          }
          return;
        }
        const row = { ...r, paymentMethod: p.paymentMethod, payFromCode: p.payFromCode, broker: p.broker, journalType: "", journalEntryId: "" };
        acc = applyImportation(acc, row);
      });
      return acc;
    });
    setBackfillOpen(false);
    setTimeout(() => flash(`Created ${created.disbursements} CDJ and ${created.purchases} PJ entr${created.disbursements + created.purchases === 1 ? "y" : "ies"}${linked ? `, linked ${linked} existing` : ""}. Input VAT in GL increased by ${fmtPlain(round2(vatUp))}.`), 0);
  };

  return (
    <div>
      <SectionHeader icon={ArrowDownToLine} title="Importation Ledger"
        subtitle="Every import entry posts to the books through a linked Cash Disbursements entry (BOC paid directly) or Purchase Journal entry (through a broker). Feeds the Input VAT schedule and the SLI."
        right={<div className="header-actions"><ImportExportBar journalKey="importation" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      {msg && <div className={"import-msg" + (msg.type === "error" ? " error" : "")}>{msg.text}</div>}
      {unlinkedCount > 0 && (
        <div className="callout imp-callout">
          <Info size={18} />
          <div><div className="callout-title">{unlinkedCount} importation{unlinkedCount === 1 ? " isn't" : "s aren't"} in the books yet</div>
            <div className="callout-body">Their VAT feeds the Input VAT schedule but nothing posts to 1400, so the VAT Schedule doesn't tie to the GL.</div></div>
          <button className="primary-btn" onClick={() => setBackfillOpen(true)}>Post existing importations</button>
        </div>
      )}
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <button className="io-btn danger" onClick={() => askDelete([...sel.selected])}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search entry no., supplier, broker, description…" />
          </div>
          <AddRowBtn onClick={() => setModal({})}>Add importation</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}><SelectAllCheckbox ids={filteredRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
                <th style={{ minWidth: 92 }}>Payment date</th><th style={{ minWidth: 110 }}>Entry No.</th><th style={{ minWidth: 150 }}>Supplier</th>
                <th style={{ minWidth: 140 }}>Description</th><th style={{ minWidth: 100 }} className="num-head">Dutiable Value</th>
                <th style={{ minWidth: 100 }} className="num-head">Duties &amp; Charges</th><th style={{ minWidth: 100 }} className="num-head">Landed Cost</th>
                <th style={{ minWidth: 92 }} className="num-head">VAT</th><th style={{ minWidth: 100 }} className="num-head">Paid to BOC</th>
                <th style={{ minWidth: 130 }}>Payment</th><th style={{ minWidth: 110 }}>Linked entry</th><th style={{ minWidth: 120 }}>Goods</th><th style={{ width: 60 }}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={14} className="empty-row">{emptyMsg}</td></tr>}
              {filteredRows.map((r) => {
                const le = linkedEntryOf(data, r);
                const recvJv = r.receivedJvId && (data.generalJournal || []).find((jv) => jv.id === r.receivedJvId);
                const locked = isDateLocked(r.date, lock);
                return (
                  <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                    <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                    <td><ReadCell>{r.date}</ReadCell></td>
                    <td><ReadCell>{r.importEntryNo || "—"}</ReadCell></td>
                    <td><div className="vt-desc" title={r.supplier}>{r.supplier || "—"}</div></td>
                    <td><div className="vt-desc" title={r.desc}>{r.desc || "—"}</div></td>
                    <td className="num">{fmtPlain(r.dutiableValue)}</td>
                    <td className="num">{fmtPlain(r.bocCharges)}</td>
                    <td className="num">{fmtPlain(r.landedCost)}</td>
                    <td className="num" title={r.vatStatus === IMP_VAT_NOT_CREDITABLE ? "VAT not creditable — added to cost" : undefined}>{fmtPlain(r.vatPaid)}{r.vatStatus === IMP_VAT_NOT_CREDITABLE ? "*" : ""}</td>
                    <td className="num">{fmtPlain(r.totalPaidBoc)}</td>
                    <td><span className="vt-sub">{r.paymentMethod === IMP_PAY_BROKER ? `Broker: ${r.broker || "—"}` : `Direct · ${(coaByCode[r.payFromCode] || {}).name || r.payFromCode || ""}`}</span></td>
                    <td>{le ? <span className="td-tag reclass">{le.label} {le.ref}</span> : <span className="td-tag imp-unposted">Not posted</span>}</td>
                    <td>{recvJv
                      ? <span className="td-tag imp-received" title={`Received — ${recvJv.jvNo}`}>Received · {recvJv.jvNo}</span>
                      : <button className="io-btn vt-act" onClick={() => openReceive(r)}>Receive goods</button>}</td>
                    <td className="text-center"><span className="row-actions">
                      <EditBtn disabled={locked} title={locked ? "In a locked period" : undefined} onClick={() => setModal({ row: r })} />
                      <DelBtn onClick={() => askDelete([r.id])} /></span></td>
                  </tr>
                );
              })}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={5} className="totals-label">Totals</td>
                <td className="num">{fmtPlain(totals.dutiableValue)}</td><td className="num">{fmtPlain(totals.bocCharges)}</td>
                <td className="num">{fmtPlain(totals.landedCost)}</td><td className="num">{fmtPlain(totals.vatPaid)}</td>
                <td className="num">{fmtPlain(totals.totalPaidBoc)}</td><td colSpan={4}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>
      {modal && (
        <ImportationEntryModal data={data} initial={modal.row} onCancel={() => setModal(null)}
          onSubmit={(row) => { setData((d) => applyImportation(d, row)); setModal(null); }} />
      )}
      {receive && (
        <>
          <JournalVoucherModal data={data} initial={receive.initial} title={`Receive goods — ${receive.row.importEntryNo}`} submitLabel="Post"
            onCancel={() => setReceive(null)}
            onSubmit={(jv) => {
              setData((d) => ({ ...d, generalJournal: [...d.generalJournal, { ...jv, importationId: receive.row.id, receiptOfGoods: true }],
                importation: d.importation.map((x) => (x.id === receive.row.id ? { ...x, receivedJvId: jv.id } : x)) }));
              setReceive(null);
            }} />
          {receive.related.length > 0 && (
            <div className="imp-related" role="note">
              <strong>Other Goods in Transit postings for {receive.row.importEntryNo}:</strong>
              {receive.related.map((x, i) => <div key={i}>{x.source} {x.ref} · {x.party} · {fmtPlain(x.amount)}</div>)}
              <div>Add them to the amount to receive the full landed cost.</div>
            </div>
          )}
        </>
      )}
      {backfillOpen && <ImportationBackfillModal data={data} onCancel={() => setBackfillOpen(false)} onConfirm={runBackfill} />}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger={confirm.danger} onCancel={() => setConfirm(null)} onConfirm={confirm.onConfirm} />}
    </div>
  );
}

// Company Details → Importation: default accounts for the linked entries.
function ImportationSettingsCard({ data, setData }) {
  const cfg = importationSettings(data);
  const s = data.importSettings || {};
  const acctOptions = data.coa.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const set = (k, v) => setData((d) => ({ ...d, importSettings: { ...(d.importSettings || {}), [k]: v } }));
  const hasGit = !!findGitAccount(data);
  const createGit = () => setData((d) => {
    const inv = (d.coa || []).find((a) => /^inventor/i.test(a.name || ""));
    const base = inv ? Number(inv.code) || 1300 : 1300;
    let code = base + 10;
    const used = new Set((d.coa || []).map((a) => String(a.code)));
    while (used.has(String(code))) code++;
    const acct = { ...(inv || {}), id: uid(), code: String(code), name: "Goods in Transit", type: "Asset", category: (inv && inv.category) || "Current asset", accountType: (inv && inv.accountType) || "Current asset" };
    const coa = [...d.coa, acct].sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
    return { ...d, coa, importSettings: { ...(d.importSettings || {}), gitAccount: String(code) } };
  });
  return (
    <div className="form-card imp-settings">
      <div className="sub-block-title">Importation</div>
      <p className="rc-note">Default accounts for the entries the Importation Ledger creates.</p>
      <div className="form-grid">
        <LabeledField label="Goods in Transit account"><Field type="combo" options={acctOptions} value={s.gitAccount || cfg.gitAccount} onChange={(v) => set("gitAccount", v)} /></LabeledField>
        <LabeledField label="Inventory account (Receive goods)"><Field type="combo" options={acctOptions} value={s.inventoryAccount || cfg.inventoryAccount} onChange={(v) => set("inventoryAccount", v)} /></LabeledField>
        <LabeledField label="Input VAT account"><Field type="combo" options={acctOptions} value={s.inputVatAccount || cfg.inputVatAccount} onChange={(v) => set("inputVatAccount", v)} /></LabeledField>
        <LabeledField label="Default pay-from account"><Field type="combo" options={cashBankOptions(data)} value={s.payFromCode || cfg.payFromCode} onChange={(v) => set("payFromCode", v)} /></LabeledField>
      </div>
      {!hasGit && (
        <div className="qf-hint" style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}>
          There's no Goods in Transit account in the Chart of Accounts.
          <button className="io-btn accent" onClick={createGit}>Create Goods in Transit account</button>
        </div>
      )}
    </div>
  );
}

/* ============================== 2307 LOG ============================== */
// A manually-maintained log of BIR Form 2307 certificates. Customer identity fields snapshot from
// Customers Master at the moment a TIN is entered/changed (same pattern as Purchase Journal's
// supplier auto-fill) — not a live lookup — so the log stays self-contained for Excel export/import
// and doesn't silently change if Customers Master is edited later.

function Form2307EntryModal({ data, onCancel, onSubmit }) {
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const [v, setV] = useState({ date: todayMDY(), tin: "", customerName: "", surname: "", firstName: "", middleName: "", custType: "", atc: "", atcRate: 0, incomePayment: 0 });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const onTin = (tin) => {
    const cust = data.customers.find((c) => normalizeTin(c.tin) && normalizeTin(c.tin) === normalizeTin(tin));
    setV((p) => ({
      ...p, tin,
      customerName: cust ? (cust.registeredName || cust.name || "") : "",
      surname: cust ? (cust.surname || "") : "",
      firstName: cust ? (cust.firstName || "") : "",
      middleName: cust ? (cust.middleName || "") : "",
      custType: cust ? (cust.type || "") : "",
    }));
  };
  const onAtc = (code) => {
    const atc = data.atc.find((a) => a.code === code);
    setV((p) => ({ ...p, atc: code, atcRate: atc ? num(atc.rate) : 0 }));
  };
  const computed = compute2307Row(v);
  const custFound = !!data.customers.find((c) => normalizeTin(c.tin) && normalizeTin(c.tin) === normalizeTin(v.tin));
  return (
    <EntryModalShell title="Add CWT Entry" submitLabel="Add entry" onCancel={onCancel}
      onSubmit={() => onSubmit(compute2307Row({ id: uid(), ...v }))}>
      <LabeledField label="Month"><Field type="date" value={v.date} onChange={(x) => set("date", x)} /></LabeledField>
      <LabeledField label="TIN"><Field value={v.tin} onChange={onTin} placeholder="000-000-000-000" /></LabeledField>
      <LabeledField label="Customer's Name" wide><ReadCell>{v.tin ? (custFound ? (v.customerName || "—") : "No matching customer in Customers Master") : "Enter a TIN above"}</ReadCell></LabeledField>
      <LabeledField label="Surname"><ReadCell>{v.surname || "—"}</ReadCell></LabeledField>
      <LabeledField label="First Name"><ReadCell>{v.firstName || "—"}</ReadCell></LabeledField>
      <LabeledField label="Middle Name"><ReadCell>{v.middleName || "—"}</ReadCell></LabeledField>
      <LabeledField label="ATC"><Field type="combo" options={atcOptions} value={v.atc} onChange={onAtc} /></LabeledField>
      <LabeledField label="Rate"><ReadCell align="center">{v.atc ? `${round2(v.atcRate * 100)}%` : "—"}</ReadCell></LabeledField>
      <LabeledField label="Income Payment"><Field type="number" align="right" value={v.incomePayment} onChange={(x) => set("incomePayment", x)} /></LabeledField>
      <ComputedPreview items={[["CWT", fmt(computed.cwt)]]} />
      <div className="qf-hint">Customer's Name, Surname, First Name and Middle Name auto-fill from Customers Master the moment a matching TIN is entered — add the customer there first if they're not found.</div>
    </EntryModalShell>
  );
}

function Form2307Page({ data, setData }) {
  const atcOptions = data.atc.map((a) => ({ value: a.code, label: `${a.code} — ${a.desc} (${round2(num(a.rate) * 100)}%)` }));
  const importHook = useJournalImport("form2307", data, ({ newRows }) => setData((d) => ({ ...d, form2307: [...(d.form2307 || []), ...newRows] })));
  const [modalOpen, setModalOpen] = useState(false);
  const [filter, setFilter] = usePeriodFilter();
  const [search, setSearch] = useState("");
  const sel = useRowSelection();

  const update = (id, patch) => setData((d) => ({ ...d, form2307: d.form2307.map((r) => r.id === id ? compute2307Row({ ...r, ...patch }) : r) }));
  const onTin = (id, tin) => {
    const cust = data.customers.find((c) => normalizeTin(c.tin) && normalizeTin(c.tin) === normalizeTin(tin));
    update(id, {
      tin,
      customerName: cust ? (cust.registeredName || cust.name || "") : "",
      surname: cust ? (cust.surname || "") : "",
      firstName: cust ? (cust.firstName || "") : "",
      middleName: cust ? (cust.middleName || "") : "",
      custType: cust ? (cust.type || "") : "",
    });
  };
  const [refreshStatus, setRefreshStatus] = useState(null);
  const onRefreshFromCustomers = () => {
    let matched = 0, unmatched = 0;
    setData((d) => ({
      ...d,
      form2307: (d.form2307 || []).map((r) => {
        const cust = data.customers.find((c) => normalizeTin(c.tin) && normalizeTin(c.tin) === normalizeTin(r.tin));
        if (cust) matched++; else if (r.tin) unmatched++;
        return cust ? compute2307Row({
          ...r,
          customerName: cust.registeredName || cust.name || "",
          surname: cust.surname || "",
          firstName: cust.firstName || "",
          middleName: cust.middleName || "",
          custType: cust.type || "",
        }) : r;
      }),
    }));
    setRefreshStatus({ type: "success", text: `Re-matched ${matched} entr${matched === 1 ? "y" : "ies"} against Customers Master.${unmatched ? ` ${unmatched} still have no matching TIN.` : ""}` });
    setTimeout(() => setRefreshStatus(null), 6000);
  };
  const onAtc = (id, code) => {
    const atc = data.atc.find((a) => a.code === code);
    update(id, { atc: code, atcRate: atc ? num(atc.rate) : 0 });
  };
  const onAdd = () => setModalOpen(true);
  const onDelete = (id) => setData((d) => ({ ...d, form2307: d.form2307.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, form2307: d.form2307.filter((r) => !sel.selected.has(r.id)) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };

  const filteredRows = useMemo(() => (data.form2307 || []).filter((r) => matchesPeriod(r.date, filter) && matchesSearch(r, ["tin","customerName","surname","firstName","middleName","atc"], search)), [data.form2307, filter, search]);
  const totals = filteredRows.reduce((a, r) => ({ incomePayment: a.incomePayment + num(r.incomePayment), cwt: a.cwt + num(r.cwt) }), { incomePayment: 0, cwt: 0 });
  const emptyMsg = (data.form2307 || []).length === 0 ? "No entries logged yet — add your first row above." : "No entries match this filter.";
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const exportHook = useJournalExport("form2307", data, filteredRows, coaByCode);

  return (
    <div>
      <SectionHeader icon={FileText} title="Creditable Withholding Taxes" subtitle="BIR Form 2307 log — Customer's Name and individual name parts auto-fill from Customers Master by TIN; Rate auto-fills from the selected ATC."
        right={<div className="header-actions">
          <button className="io-btn" onClick={onRefreshFromCustomers} title="Re-match every row's TIN against the current Customers Master — useful if a customer's name was added or fixed after these rows were entered">
            <RefreshCw size={13} /> Refresh from Customers Master
          </button>
          <ImportExportBar journalKey="form2307" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} />
        </div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <ExportStatus status={refreshStatus} />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <PeriodFilterBar filter={filter} setFilter={setFilter} years={getAvailableYears(data)} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search TIN, customer, ATC…" />
          </div>
          <AddRowBtn onClick={onAdd}>Add CWT entry</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{width:32}}><SelectAllCheckbox ids={filteredRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{minWidth:110}}>Month</th><th style={{minWidth:130}}>TIN</th><th style={{minWidth:190}}>Customer's Name</th>
              <th style={{minWidth:140}}>Surname</th><th style={{minWidth:130}}>First Name</th><th style={{minWidth:130}}>Middle Name</th>
              <th style={{minWidth:180}}>ATC</th><th style={{minWidth:80}} className="num-head">Rate</th>
              <th style={{minWidth:130}} className="num-head">Income Payment</th><th style={{minWidth:110}} className="num-head">CWT</th>
              <th style={{width:36}}></th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={12} className="empty-row">{emptyMsg}</td></tr>}
              {filteredRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><Field type="date" value={r.date} onChange={(v) => update(r.id, { date: v })} /></td>
                  <td><Field value={r.tin} onChange={(v) => onTin(r.id, v)} placeholder="000-000-000-000" /></td>
                  <td><ReadCell>{r.tin ? (r.custType ? (r.customerName || "—") : <span style={{ color: "var(--red)" }}>No match in Customers Master</span>) : "—"}</ReadCell></td>
                  <td><ReadCell>{r.surname || "—"}</ReadCell></td>
                  <td><ReadCell>{r.firstName || "—"}</ReadCell></td>
                  <td><ReadCell>{r.middleName || "—"}</ReadCell></td>
                  <td><Field type="combo" options={atcOptions} value={r.atc} onChange={(v) => onAtc(r.id, v)} /></td>
                  <td><ReadCell align="center">{r.atc ? `${round2(num(r.atcRate) * 100)}%` : "—"}</ReadCell></td>
                  <td><Field type="number" align="right" value={r.incomePayment} onChange={(v) => update(r.id, { incomePayment: v })} /></td>
                  <td><ReadCell align="right">{fmt(r.cwt)}</ReadCell></td>
                  <td className="text-center"><DelBtn onClick={() => onDelete(r.id)} /></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={9} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.incomePayment)}</td><td className="num">{fmt(totals.cwt)}</td><td></td>
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>
      {modalOpen && (
        <Form2307EntryModal data={data} onCancel={() => setModalOpen(false)}
          onSubmit={(row) => { setData((d) => ({ ...d, form2307: [...(d.form2307 || []), row] })); setModalOpen(false); }} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected entr${sel.selected.size === 1 ? "y" : "ies"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
    </div>
  );
}

/* ============================== ALPHALIST OF EMPLOYEES ============================== */
// BIR Form 1604-C's two schedules — Schedule 1 (regular employees) and Schedule 2 (statutory
// minimum wage earners) — plus BIR Form 2316 certificates. Field names below carry the official
// line-number references in comments so the mapping stays traceable back to the actual form.
// Unlike SLSPI/QAP/SAWT — ported from a tool whose record layouts were confirmed against real,
// validated BIR files — this DAT layout follows the general published Alphalist structure and a
// real sample workbook, but hasn't been independently confirmed the same way. Always run it
// through the BIR Alphalist Data Entry & Validation Module before actual submission.

const EMP_STATUS_OPTIONS = [
  { value: "R", label: "R — Regular" },
  { value: "CP", label: "CP — Casual/Probationary" },
  { value: "C", label: "C — Casual" },
  { value: "P", label: "P — Probationary" },
  { value: "S", label: "S — Seasonal" },
];
const SEP_REASON_OPTIONS = [
  { value: "NA", label: "NA — Not applicable" },
  { value: "T", label: "T — Terminated" },
  { value: "R", label: "R — Resigned" },
  { value: "D", label: "D — Died" },
  { value: "RT", label: "RT — Retired" },
];

function buildAlphalistDatRecord(filingDetails, rows, year, scheduleNo) {
  const d = filingDetails;
  const companyTin = reliefPadTin(d.companyTin);
  const branch = reliefPadBranch(d.branchCode);
  const q = (s) => `"${String(s ?? "").replace(/"/g, "'")}"`;
  const amt = (n) => round2(num(n)).toFixed(2);
  const scheduleLabel = scheduleNo === 2 ? "ALPHALIST OF MINIMUM WAGE EARNERS" : "ALPHALIST OF EMPLOYEES";

  const hRow = [q("H"), q(companyTin), q(branch), q(d.displayName), q(d.addr1), q(String(year)), q(scheduleLabel)];
  const dRows = rows.map((r, i) => {
    const base = [
      q("D"), q(String(i + 1)), q(reliefPadTin(normalizeTin(r.tin))),
      q(r.lastName || ""), q(r.firstName || ""), q(r.middleName || ""),
      q(r.nationality || ""), q(r.empStatus || ""), q(toMDY(r.empFrom) || ""), q(toMDY(r.empTo) || ""), q(r.sepReason || "NA"),
    ];
    const totals = [amt(r.pGross), amt(r.pTotalNonTax), amt(r.pTotalTax), amt(r.prevGross), amt(r.prevTotalNonTax), amt(r.prevTotalTax),
      amt(r.totalTaxableComp), amt(r.taxDue), amt(r.taxWithheldPrev), amt(r.taxWithheldPresent), amt(r.taxCredit5pct),
      amt(r.amtWithheldDec), amt(r.amtRefunded), q(r.substitutedFiling || "")];
    if (scheduleNo === 2) {
      return [...base, amt(r.smwPerDay), amt(r.smwPerMonth), amt(r.smwPerYear), amt(r.factorDaysPerYear),
        amt(r.mweBasicPay), amt(r.mweHolidayPay), amt(r.mweOvertimePay), amt(r.mweNightDiff), amt(r.mweHazardPay), ...totals];
    }
    return [...base, ...totals];
  });
  const totals = rows.reduce((a, r) => ({
    gross: a.gross + num(r.pGross), nonTax: a.nonTax + num(r.pTotalNonTax), tax: a.tax + num(r.pTotalTax),
    taxableComp: a.taxableComp + num(r.totalTaxableComp), due: a.due + num(r.taxDue),
    wh: a.wh + num(r.taxWithheldPrev) + num(r.taxWithheldPresent),
  }), { gross: 0, nonTax: 0, tax: 0, taxableComp: 0, due: 0, wh: 0 });
  const cRow = [q("C"), q(String(rows.length)), amt(totals.gross), amt(totals.nonTax), amt(totals.tax), amt(totals.taxableComp), amt(totals.due), amt(totals.wh)];

  return { hRow, dRows, cRow, totals, filename: `${companyTin}${branch}ALPHALIST_SCHED${scheduleNo}_${year}.dat` };
}

async function downloadAlphalistDat(record) {
  const lines = [record.hRow.join(","), ...record.dRows.map((r) => r.join(",")), record.cRow.join(",")];
  const blob = new Blob([lines.join("\r\n")], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = record.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function build2316Pdf(jsPDFCtor, data, filingDetails, employee, year) {
  const doc = new jsPDFCtor({ orientation: "portrait", unit: "pt", format: "a4" });
  const left = 40; const right = 555; let y = 36;
  const fullName = [employee.lastName, employee.firstName, employee.middleName].filter(Boolean).join(", ");
  const mwe = employee.isMWE === "Y";

  doc.setFont("helvetica", "bold"); doc.setFontSize(11);
  doc.text("BIR FORM 2316", 297, y, { align: "center" }); y += 13;
  doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
  doc.text("Certificate of Compensation Payment/Tax Withheld For Compensation Payment With or Without Tax Withheld", 297, y, { align: "center", maxWidth: 480 }); y += 20;
  doc.setFont("helvetica", "bold"); doc.text(`For the Year ${year}`, 297, y, { align: "center" }); y += 18;

  doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Part I — Employee Information", left, y); y += 13;
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
  doc.text(`TIN: ${reliefFormatTIN(normalizeTin(employee.tin))}`, left, y);
  doc.text(`Statutory Minimum Wage Earner: ${mwe ? "Yes" : "No"}`, 320, y); y += 12;
  doc.text(`Name: ${fullName}`, left, y); y += 12;
  doc.text(`Registered Address: ${employee.address || ""}${employee.zipCode ? "  " + employee.zipCode : ""}`, left, y); y += 12;
  if (employee.nationality) { doc.text(`Nationality: ${employee.nationality}`, left, y); y += 12; }
  doc.text(`Employment Status: ${employee.empStatus || ""}   Period: ${employee.empFrom || ""} to ${employee.empTo || ""}`, left, y); y += 16;

  doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Part II — Employer Information", left, y); y += 13;
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
  doc.text(`TIN: ${reliefFormatTIN(filingDetails.companyTin)}`, left, y);
  doc.text(`RDO Code: ${filingDetails.rdoCode}`, 320, y); y += 12;
  doc.text(`Employer's Name: ${filingDetails.displayName}`, left, y); y += 12;
  doc.text(`Registered Address: ${filingDetails.addr1}`, left, y); y += 16;

  const nonTaxBody = mwe
    ? [["Basic/SMW Pay", fmtPlain(employee.mweBasicPay)], ["Holiday Pay", fmtPlain(employee.mweHolidayPay)],
       ["Overtime Pay", fmtPlain(employee.mweOvertimePay)], ["Night Shift Differential", fmtPlain(employee.mweNightDiff)],
       ["Hazard Pay", fmtPlain(employee.mweHazardPay)], ["13th Month Pay & Other Benefits", fmtPlain(employee.p13thMonthNonTax)],
       ["De Minimis Benefits", fmtPlain(employee.pDeMinimis)], ["SSS/GSIS/PHIC/HDMF & Union Dues", fmtPlain(employee.pContributions)],
       ["Salaries (₱250K & below) & Other Forms", fmtPlain(employee.pSalariesNonTax)]]
    : [["13th Month Pay & Other Benefits", fmtPlain(employee.p13thMonthNonTax)], ["De Minimis Benefits", fmtPlain(employee.pDeMinimis)],
       ["SSS/GSIS/PHIC/HDMF & Union Dues", fmtPlain(employee.pContributions)], ["Salaries (₱250K & below) & Other Forms", fmtPlain(employee.pSalariesNonTax)]];

  doc.autoTable({
    startY: y, margin: { left, right: 595 - right },
    head: [["Present Employer — Non-Taxable/Exempt Compensation", "Amount"]],
    body: [...nonTaxBody, [{ content: "Total Non-Taxable", styles: { fontStyle: "bold" } }, { content: fmtPlain(employee.pTotalNonTax), styles: { fontStyle: "bold" } }]],
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [230, 236, 245], textColor: [20, 30, 50], fontStyle: "bold", fontSize: 8 },
    columnStyles: { 0: { cellWidth: 350 }, 1: { cellWidth: 128, halign: "right" } },
  });
  y = doc.lastAutoTable.finalY + 10;

  doc.autoTable({
    startY: y, margin: { left, right: 595 - right },
    head: [["Present Employer — Taxable Compensation", "Amount"]],
    body: [
      ["Basic Salary (net of contributions)", fmtPlain(employee.pBasicSalary)],
      ["13th Month Pay & Other Benefits (excess)", fmtPlain(employee.p13thMonthExcess)],
      ["Salaries & Other Forms of Compensation", fmtPlain(employee.pSalariesTax)],
      [{ content: "Total Taxable", styles: { fontStyle: "bold" } }, { content: fmtPlain(employee.pTotalTax), styles: { fontStyle: "bold" } }],
      [{ content: "Gross Compensation Income (Present Employer)", styles: { fontStyle: "bold" } }, { content: fmtPlain(employee.pGross), styles: { fontStyle: "bold" } }],
    ],
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [230, 236, 245], textColor: [20, 30, 50], fontStyle: "bold", fontSize: 8 },
    columnStyles: { 0: { cellWidth: 350 }, 1: { cellWidth: 128, halign: "right" } },
  });
  y = doc.lastAutoTable.finalY + 10;

  if (y > 620) { doc.addPage(); y = 40; }
  doc.autoTable({
    startY: y, margin: { left, right: 595 - right },
    head: [["Part III — Tax Summary (Present + Previous Employer)", "Amount"]],
    body: [
      ["Total Taxable Compensation Income", fmtPlain(employee.totalTaxableComp)],
      ["Tax Due", fmtPlain(employee.taxDue)],
      ["Tax Withheld — Previous Employer", fmtPlain(employee.taxWithheldPrev)],
      ["Tax Withheld — Present Employer", fmtPlain(employee.taxWithheldPresent)],
      ["5% Tax Credit (PERA Act of 2008)", fmtPlain(employee.taxCredit5pct)],
      [{ content: "Amount Withheld & Paid For in December / Last Salary", styles: { fontStyle: "bold" } }, { content: fmtPlain(employee.amtWithheldDec), styles: { fontStyle: "bold" } }],
      ["Amount Refunded to Employee (if over-withheld)", fmtPlain(employee.amtRefunded)],
      ["Substituted Filing", employee.substitutedFiling === "Y" ? "Yes" : (employee.substitutedFiling === "N" ? "No" : "")],
    ],
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [230, 236, 245], textColor: [20, 30, 50], fontStyle: "bold", fontSize: 8 },
    columnStyles: { 0: { cellWidth: 350 }, 1: { cellWidth: 128, halign: "right" } },
  });
  y = doc.lastAutoTable.finalY + 34;

  if (y > 700) { doc.addPage(); y = 40; }
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
  doc.text("This certifies that the above-named employee received the compensation stated, and that the tax indicated has been withheld and remitted to the Bureau of Internal Revenue, in accordance with the Tax Code, as amended.", left, y, { maxWidth: right - left });
  y += 46;
  doc.line(left, y, left + 220, y);
  doc.text("Employer's Representative / Date", left, y + 11);
  return doc;
}

async function downloadOne2316(data, filingDetails, employee, year) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const doc = await build2316Pdf(jsPDFCtor, data, filingDetails, employee, year);
  const name = [employee.lastName, employee.firstName].filter(Boolean).join("_").replace(/\s+/g, "");
  doc.save(`2316_${name || normalizeTin(employee.tin)}_${year}.pdf`);
}

async function downloadAll2316Zip(data, filingDetails, rows, year) {
  const [jsPDFCtor, JSZipCtor] = await Promise.all([withTimeout(loadJsPDF(), 8000), withTimeout(loadJSZip(), 8000)]);
  const zip = new JSZipCtor();
  for (const employee of rows) {
    const doc = await build2316Pdf(jsPDFCtor, data, filingDetails, employee, year);
    const name = [employee.lastName, employee.firstName].filter(Boolean).join("_").replace(/\s+/g, "") || normalizeTin(employee.tin);
    zip.file(`2316_${name}_${year}.pdf`, doc.output("blob"));
  }
  const blob = await withTimeout(zip.generateAsync({ type: "blob" }), 8000);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `2316_Certificates_${year}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ============================== BIR FORM 2307 GENERATION ============================== */
// Certificate-drawing logic adapted from the verified 2307-generation.jsx reference. The layout
// math and jsPDF calls are kept verbatim (verified against real BIR Form 2307 samples); only the
// data plumbing is wired to this app's real Purchase Journal / Cash Disbursements rows, ATC
// Reference, Suppliers Master and buildFilingDetails().

const BIR_SEAL_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAHoAAABsCAMAAAHlD2bGAAAWfmNhQlgAABZ+anVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNjMnBhAAAAFlhqdW1iAAAAR2p1bWRjMm1hABEAEIAAAKoAOJtxA3VybjpjMnBhOjZjMjYwY2E2LTE3ZjktNDQzMS1hMzExLTdjNGY1NTdiNGM2YwAAAAOTanVtYgAAAClqdW1kYzJhcwARABCAAACqADibcQNjMnBhLmFzc2VydGlvbnMAAAAAuGp1bWIAAABEanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5pbmdyZWRpZW50LnYzAAAAABhjMnNok2NcCf3gmrKkje+a8N23egAAAGxjYm9yo2lkYzpmb3JtYXRpaW1hZ2UvcG5namluc3RhbmNlSUR4LHhtcDppaWQ6OWZhZjYwZDAtN2VkNy00NGVlLTljMTctMjg3Mzk4M2QxZTAzbHJlbGF0aW9uc2hpcGhwYXJlbnRPZgAAAeJqdW1iAAAAQWp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuYWN0aW9ucy52MgAAAAAYYzJzaO+yYOxOOZjhcSs+dFXwho4AAAGZY2JvcqJnYWN0aW9uc4KiZmFjdGlvbmtjMnBhLm9wZW5lZGpwYXJhbWV0ZXJzoWtpbmdyZWRpZW50c4GiY3VybHgtc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5pbmdyZWRpZW50LnYzZGhhc2hYIOKHDecwq45K+C1Au2pt5CKG0rvoURiWrdncp9BvwKW7pGZhY3Rpb254HWNvbS5hbnRocm9waWMuY2xhdWRlLnByb3ZpZGVkanBhcmFtZXRlcnOheB9jb20uYW50aHJvcGljLm9yaWdpbi1jb25maWRlbmNlZ3Vua25vd25rZGVzY3JpcHRpb254ZkNsYXVkZSBwcm92aWRlZCB0aGlzIGZpbGUgYXQgdGhlIHJlcXVlc3Qgb2YgYSB1c2VyIGFuZCBtYXkgaGF2ZSBjcmVhdGVkIG9yIG1vZGlmaWVkIHRoZSBmaWxlIGNvbnRlbnRzLm1zb2Z0d2FyZUFnZW50oWRuYW1lZkNsYXVkZXJhbGxBY3Rpb25zSW5jbHVkZWT1AAAAyGp1bWIAAABAanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5oYXNoLmRhdGEAAAAAGGMyc2gnkQspUl3SGqPx41NhHFN5AAAAgGNib3KlY2FsZ2ZzaGEyNTZjcGFkTQAAAAAAAAAAAAAAAABkaGFzaFgg4HAOMMylyn3L3J3P9tNQxo9DV/+iFjLea/CH6FDNHdxkbmFtZW5qdW1iZiBtYW5pZmVzdGpleGNsdXNpb25zgaJlc3RhcnQYIWZsZW5ndGgZFooAAAI+anVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAg9jYm9ypWNhbGdmc2hhMjU2aXNpZ25hdHVyZXhNc2VsZiNqdW1iZj0vYzJwYS91cm46YzJwYTo2YzI2MGNhNi0xN2Y5LTQ0MzEtYTMxMS03YzRmNTU3YjRjNmMvYzJwYS5zaWduYXR1cmVqaW5zdGFuY2VJRHgseG1wOmlpZDpkMTk0N2Q1YS01MTNkLTQ3ZGYtYTM2ZC0zZjAzZTNlOWI4ODdyY3JlYXRlZF9hc3NlcnRpb25zg6JjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFgg4ocN5zCrjkr4LUC7am3kIobSu+hRGJat2dyn0G/ApbuiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIMUnKqreyfZgnA7yR6tBxFi3H9W42qqduxxAxtGAy0DKomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIJiratROHbjCNcZ4wmjOIMesnGAml6GKRa8SvxkZXW29dGNsYWltX2dlbmVyYXRvcl9pbmZvo2RuYW1lb0FudGhyb3BpYyBGaWxlc2d2ZXJzaW9uZTEuMC4wa3NwZWNWZXJzaW9uZTIuNC4wAAAQOGp1bWIAAAAoanVtZGMyY3MAEQAQgAAAqgA4m3EDYzJwYS5zaWduYXR1cmUAAAAQCGNib3LShFkCEqIBJhghWQIKMIICBjCCAY2gAwIBAgIUQOWgCu7COdC+uIP6BkIFPWdVEwAwCgYIKoZIzj0EAwMwSTEXMBUGA1UEChMOQW50aHJvcGljLCBQQkMxLjAsBgNVBAMTJUFudGhyb3BpYyBDb250ZW50IENyZWRlbnRpYWxzIFJvb3QgQ0EwHhcNMjYwODA3MTg0MzU2WhcNMjgwODA2MTk0MzU2WjBEMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEpMCcGA1UEAxMgQW50aHJvcGljIENsYXVkZSBDb250ZW50IFNpZ25pbmcwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASYegpry1AYBRTVNL1CpTlbROnY3dey+UrsF9C3phYrATN3ZHf93Mo8RQN0KOUuOn19P4oWNFWe5n2/She9N7eTo1gwVjAOBgNVHQ8BAf8EBAMCB4AwFQYDVR0lBA4wDAYKKwYBBAGD6F4CATAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFM5R4gSBTmRbI/jjxM+aPpzB11zCMAoGCCqGSM49BAMDA2cAMGQCMDFzHRSeAXrSy1WOzkbhPZ6Km2wGTmZ/2gK18k8BQGXyqz88Rdrz6CTX9flAnYNVxgIwcF9c3fVhqmJKpi+UhasNUMko69cyX6STPfta3Q8EjyzDjzoyrol46FP6VFHhvUcJoWNwYWRZDZ4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2WEB21xAK0IFkaJiTVQevCn0jTgIrjuVLb6UYc+a5bfJDoBeF7Ww07Z6gnLPYb6tzfqPSGGzM05e3STROhDABGWAGY/GOlwAAAAFzUkdCAK7OHOkAAAAEZ0FNQQAAsY8L/GEFAAACr1BMVEX////7+/vZ2dmysrJdXV08PDwwMDAzMzMxMTE1NTV0dHS/v7/t7e35+fmnp6c2NjYqKiomJiYkJCQlJSUnJycoKChLS0vo6Oj6+vqjo6MvLy8jIyMiIiIrKyuSkpL39/dpaWn8/Pzu7u4hISE5OTnm5uY4ODhKSko3NzcpKSna2trW1tYsLCzU1NT9/f3GxsZ8fHzc3NxAQEAtLS1ubm7r6+vY2NilpaWioqLV1dU7Oztqamrv7+/BwcFaWlpXV1f4+Pjx8fFxcXE9PT1ERERZWVmbm5s/Pz9BQUFTU1NkZGTd3d3n5+dcXFxQUFC4uLi5ublNTU2urq7+/v6IiIjw8PCwsLAuLi7j4+PJycljY2NgYGAgICC+vr56enpbW1v19fW3t7dra2ucnJxhYWE+Pj7R0dFFRUVtbW2ZmZlsbGw6Ojp7e3vs7Ozk5OROTk5+fn6pqanMzMxzc3Py8vLCwsJVVVWdnZ2rq6uOjo6vr6+Wlpbh4eFYWFj29vaDg4OHh4eFhYVwcHC0tLRWVlYyMjLFxcW7u7uYmJh1dXV4eHjAwMDS0tJRUVFiYmKQkJB9fX3Ozs5SUlKTk5NeXl6CgoKLi4vLy8uamprHx8eJiYnDw8PX19fT09Pz8/OEhIRCQkKtra1HR0eUlJTPz8+zs7O2trZmZmb09PQfHx92dnafn580NDSAgIBISEhvb29MTEx/f39ycnLf39/ExMRnZ2doaGh3d3dDQ0Oenp7l5eW8vLx5eXlfX1/p6emmpqZGRkZPT08dHR2srKzNzc2oqKiVlZWGhoZlZWWBgYGXl5dJSUnq6upUVFSkpKS1tbWKiore3t6goKDb29uPj4+MjIzi4uIeHh66urrg4ODIyMi9vb3KysqRkZHQ0NCNjY2hoaGqqqocHByxsbEAAAD7FYZkAAAA5XRSTlP///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////8A/6eJEAAAAAlwSFlzAAAh1QAAIdUBBJy0nQAADc5JREFUWEftmcuVIyuzhZnhBCNsYcYUJ3LKABfSFEzAHtKS++0gUyVVlVSqPo+1/rvO7i4pk1cEQTyRexfBuXE+CiG4GnuidSG4npxL3R1ng4u95ND5Xq/BlZDDEVKLa1JoIZQjjJ2H1cCiR1CzvQohHSmE5Nr17tzkPelhgcHR3b0D+u9f/wDd+fMJaK3usv9Yk22z0fO9BA8TIYy53qP3g32kurYZXYzHUcK+w6WQ2EA4Nvi+Fkydln5bviSkwo6vhlC6qw4xnO/gbvRfgdg+Hz+Dc3CDTh0gzJ2tF4x5mjdOfXe5fpZ345R8LN75HflsdN+0QgjZRdq2cLCI5u5BtC7osaXgD5iQRsxexOrqBJCurAhX/Ui+SGOMpRv0mvpwO1tA4XwrNy1cCOjTOIJvCDo1aM+72SCFCI3e8iwpowuMPHsuQNX43Gqu96Qf4F8I+J+GtOw5betCiN9gmZ/++qPSGQLajm3UiUhxB5/7ZQsocPUOnWbAY79MKHSfOBgGycQeuqVSHlGn0JvneFzMZ4/BM6GFhlB1YD209mClMebUQkmBo5k+ixPNWJAtNg9PSUqFvmG184O6senZOTiOY8Jpyx/Mh1D5qAeLY7czhonC5rvuVCIKsksp1TCOwdatT+DJ4+eWNlc0UqM+ugGcImqZ2uES3u2hV4OxkoDVqLuxqftu2WbnKEOJiCbhN0yyFzJjc9hM9GOwDxeQ/gcCqs45l7zvbAhHer82ON/zcrKfe9UPtWLOERZX2yMiBorkH87yAZLLg3n+jyK34MefbUQiOHG2vIvlfYZ3nLqdOxbk+3NhX7ijVZuFLjvdQ8r30fU9sFIGpI2w5NrAJECaveFkNVG9D/7+ARpsDy2H0XHQ3sV6hDgwXubTgbJsNuIbMHdnmwk/gLW3aX4ZHcdlECTowbaeM28d3e+NwJXEd1OoR3Jt+oJTQBZyYN9D7biI5InXbgwscmg0zKLePMCOBoUzD3iADwOP3OX8WIKwsnyN4EYaE48WkCdgVZtxBw1CuJPMgsyGhMg8CY6K/+3IIe+Kh+sMcU825wasj0wtu+w2Egu92HSlHCwww+5JSDK+tI2dg/t8bpoAqjlECJY2Ssxjz6nibnGrsEaIxXkyhO9HWJYT6DlwEErUGoR1ZCUPJE9bJQT36LaL0CNWzlXjmDjvpWfbljZto8yZSiswDp7ke9EMIuekGC/H3zviiPLAteNI0yZ/aAf7HUJBTVzevNwXomlJ+Yrii84DeVi4ezZb7hSQPiQFHmKSpAU4MEKcjQnEwidgIGLZq/PdDwvmtms2slXbs5ps5LdYvd2UKcwhkxzKuZRJB7PQF5OBBqALZg36kF4VeWkTxeu5FyI5oL6JW/rCYH52S48wWgvfWdXPUNhMdsj/4X8Ce/LUDH+GpSgYyfn+G8hNWlizfOaXIBW8VHtlz7+ARQ0ViZR8smsKp7Sc2g8wXiUqMj5lm1jIBuvi5UceKFA1SKkjZViR+2V2VvJigelp+BVsBN+nnPZtDDsxqjAkr87P5eIdjD35dVshwojChhiPu6ha91OcvRsFMXnPyKMTcmo/iD7LVb2cfjtaxVH59LrLExIXcYzW9WJ2DX75kXpwQFZ/yx1Sg5BMnLOezx6QjrAaE/p97h4+dtKIvpG8OTbwvKZXfUtvzr5lYgktKnl984W1DoUDZW3PPOSKMdtM4/CjK5SwWYrigziqHUNdQdHGfoWKpd0T+4hno3Xocf4scgzSJrnXkTj9J7MhAPbqlXlMahyyM5ItZrWUoqpuiNfyqfo+QU7jPTUNEoPBWaS0R7T40woVjyJpY11VRV+hs/B5j5SS5ThcpES5UHs3RoYJhgabcI+zjVyDVFrCyRRwlkGg3DCyBMefIvupVDcwgVIyF11DIalE2sTDytnkJ8gDKgNE3JKzR8Am5lPREwQ82fDK8zSdv7pvpL+RBevA7r/MpqVQqpGipuI3NsnfgYnpHkTpD3mm35CbG99lXNAeMixS46SzdaYtyhUP5UKz5p3Sndm6gPuWNl/SCVUIR2xlVke6uDWYDV7ZlLQpopBfZ0NW+iTdQDk36FNDK1Ur3k2qdZQEqc/QMLqvs9W0sQCyN9uceJQ1iA0ze5sIkoSOYWzJZjxgtW0mpYCmG+zFFUlQD5bLLJf7CdW8Pyky5uw7xQwym1sp0lW3z546CZgG6h7hK5bhK8nT1eH0suSyEi2PnfjeFtFv+BasWWbSOGZ4PXSO7PQIuW+69Fiu7UnuNc1Zx8r0c9/KOLXlHglEfbN5T0irgwkMwxObkuIUZZnMH7qOwWnp3vcc/AVomh0nrNtc5dc7Smte2TZN42f7uoEZgkej7QqVfDPL0vaG4awQpu08wdkVAyfVpHY+ZR/2rZVylmDmKp/Ajla8UcUkfCNVDC2EQrZyiyVPk3t1nkv7is7nWnqkkC6dmlodH/3fwaxSg3huvsrifJ2oDT7VwxB4lS6bZulh3Rjkuku1CYbbtoL7lwr0AVaH2fob3kCbZxnzwep4wfaJcxQVrS4YdXOFEKSzr7m+A4UMoqXotBdH3fpOwnQHI5ao4ezhbHwfJsATZ9NvcPmX33J9QebhX5/Rf/gP/+ELzHFewFn+W7h3GDJe/r2okf4+WFV7ggBPtXDitxcxvwSB9P4qPM+PglJd/e+WfFyOXEmE+dRdWWqyBEIxwisv1S+SfOma8sRfPoJ1I2m4raXfW5Az7lklFZUDbRQCcGDRiuzuwl+4llLEX2Bd0oazuVwPHxiUGxbu7O0WeX4I8U+hBNrAZvRjUj+uo6yDoqPMNkrddDeepkk7KvkjI9SQ29b/5Pivycqp0laRnk53IvhCbebbmLqodbkkRvqdFFbyJSNmQlGFfM7/KqKfcM604wP2oyKlFGfeek8+TanUhqmlGMmF8kzQXz89ik1h3bf8et/rLmcd3UKgSkgpNd8oCs50Ka0LzhzqbC0VNMwr+10VB7CU7uL+XRjHKMmZR6t48h3KaQRES0mm1q1fF7z6zZLU13dqrSvtrcw1C1mvb0PyxmqgTi6bPUV+KsM7KiEoZ/lSGRel5fLncnIbuZxMH/3mqDE/u1/nWH4pcWasBzJiCLNoonJrbvTRdEsjQXQVgn3ZD4l730xU1DsoofJnmnEGv3bw8gcIdhQX/dZyb6r+YUfFyak+26o6Tq9Dj8pzODIv32EPyWWj/attr5I2Yhm19T01/hWdAfvo83SsUm9apkpbvocfKH3k9BF7sl9/dehRW7BS9S3gFsZSJJeTr90L64JwbkhcP3bxzzazPBerd8r51GIr2u0u+vRSRvDJgI848wqiYXcFPjWUbJZEid6S7THmPKbu1Qzr4mWhjt6GfjnkH5St7VxQW7l7ew7zJcsnwC9uRCW7FIfPY1KLui0lu/BRw6LNW2y6tNoZbD+f0Yj/sVAKUX38rOlrQ1IeeayRCJmoWLIbtINFw+HlOUV7UT43Tq01K9I/JnLXMSS4xjQx+ls8WRSewfwP0ybrJ9dzgG9cJHqzi4ZdBhlNo3h+qIGHHCPi2ihxa+S8MqU+3hw3ZEIAr/2aLXazRJ+TazpatMw497rcETHRtp3b13okcrEzHaxZXIF9c4utnqRfbtt0SfqtC5zhQoV0g5PZpm6ZDu/2jDWvbYrBJUpeUlYlz/6kJroemVc0EU69fHXaZ9TAQKC94aPMplKkyNa9p/YzWsn71vFd+4Y+6LonDRc33DebaxtimdqlOyak87FnXSpq1de7XvrNkYIYHRrb2Ks09uzBaRWci+TdZq55l3+Rr5x2NYm8kANZBCMRme06WywTfrgdsDFBPpK6nlilXQ9n16T0+tIywYlkIN2SX/28O5KrU7ve5N0ilnY4uTRaDnEugf2gZUCDFJtsaW9uUn/yz0gCPeNl04FrF9XuogvJAamSSBfZyI6l8XIddVsSu/H6Ahp3Prqwe1f3MvbK8abeIwcntX1QGLNIxJpzrqRNMZe593KMy1AkuctJ/QC2dM0q3e+tFbKT5rHQ0zcIIl6JmFc0OdhWgT3GkbEQ5z5+fVBu8TZWjieULaEu0mQ+ZLPDrCDziAX4vSolszM5UsXziUHcLvnEjfJ5T/ou0k2ktY1tYx/QH6woB2KE1qmHeQniOPBkgzRZvz41zPKcL5U/n94DvoVPr/pVtr3rFxJCiN07Q/k4EpIxF7Le7R9qB2Hv0T1UBK4tVDJAX+8DpYxotfHuI0lRP4MX/zzuBeEn0oOVQK5PoOytUwR5caXhRvlX8ra1PmZgU8GyFMkVbZWQh7jT/nmOCD9DZMjZ2aXyDZrzS9J2kB8lEwKk1AAzm8zlajhtmiClFvLVMTrpKh7QZhjM7O6WeQ826cyq5CEingJv3dM2CYlGXz7UFk8E9jL0Y0skd77BNJBB5+vbiJoEtIKCl2K+lyH5Pe3w4slJyjb3iOPOkwPGk+nXRktS1gIn1utvcNE+p8qX8kU4wtSh7MmTOjmieZS0U3OROMtb7kb8RvgPKAMoLGBi+lWKpjP6qBwoFeSqStMUWlQXoSrCdiRWiPwZbsSvrWOp84vC7miEXJi8tUid0gLvJ+Df4HJWiHj5t+WmOoePq8m7IiO2x1+238M/xr+Ze7+GznZB5LPEq/143rI5XLIvYfkV39A+e/97IQ9FkVEeg6/uFAT7teQfxHIT3+DNkPyXcDrsB9hB/xtYP+5fwMbP9n8Ndd//6dP9fwfn/g9aAEyD+ciRGQAAAABJRU5ErkJggg==";
const BIR_BARCODE_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAPAAAAA2CAIAAAB2hoNsAAAWfmNhQlgAABZ+anVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNjMnBhAAAAFlhqdW1iAAAAR2p1bWRjMm1hABEAEIAAAKoAOJtxA3VybjpjMnBhOjkzNjA0MTFhLTA0MjMtNGQ3Ni1iOGNiLTUyYjJhNTIzYzQyYwAAAAOTanVtYgAAAClqdW1kYzJhcwARABCAAACqADibcQNjMnBhLmFzc2VydGlvbnMAAAAAuGp1bWIAAABEanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5pbmdyZWRpZW50LnYzAAAAABhjMnNoSSwi4korTdeBZKvPZXuFzgAAAGxjYm9yo2lkYzpmb3JtYXRpaW1hZ2UvcG5namluc3RhbmNlSUR4LHhtcDppaWQ6ZTA5MTE0NzUtZTQwOC00MGQwLWIxYzEtODJjNWUwNWNjZDI3bHJlbGF0aW9uc2hpcGhwYXJlbnRPZgAAAeJqdW1iAAAAQWp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuYWN0aW9ucy52MgAAAAAYYzJzaOin5qV+tBKU9u3ceCof/48AAAGZY2JvcqJnYWN0aW9uc4KiZmFjdGlvbmtjMnBhLm9wZW5lZGpwYXJhbWV0ZXJzoWtpbmdyZWRpZW50c4GiY3VybHgtc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5pbmdyZWRpZW50LnYzZGhhc2hYIBsXv9bqPVeTxi0rMoi/GWp6HocrJqj8AXG92jtMd5S9pGZhY3Rpb254HWNvbS5hbnRocm9waWMuY2xhdWRlLnByb3ZpZGVkanBhcmFtZXRlcnOheB9jb20uYW50aHJvcGljLm9yaWdpbi1jb25maWRlbmNlZ3Vua25vd25rZGVzY3JpcHRpb254ZkNsYXVkZSBwcm92aWRlZCB0aGlzIGZpbGUgYXQgdGhlIHJlcXVlc3Qgb2YgYSB1c2VyIGFuZCBtYXkgaGF2ZSBjcmVhdGVkIG9yIG1vZGlmaWVkIHRoZSBmaWxlIGNvbnRlbnRzLm1zb2Z0d2FyZUFnZW50oWRuYW1lZkNsYXVkZXJhbGxBY3Rpb25zSW5jbHVkZWT1AAAAyGp1bWIAAABAanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5oYXNoLmRhdGEAAAAAGGMyc2hrzFSrQ3X/lSsaRTb9lFBLAAAAgGNib3KlY2FsZ2ZzaGEyNTZjcGFkTQAAAAAAAAAAAAAAAABkaGFzaFggDySalt9DYCpok6YHclj+8015CTD/cCSU5Q9wZbMr4pNkbmFtZW5qdW1iZiBtYW5pZmVzdGpleGNsdXNpb25zgaJlc3RhcnQYIWZsZW5ndGgZFooAAAI+anVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAg9jYm9ypWNhbGdmc2hhMjU2aXNpZ25hdHVyZXhNc2VsZiNqdW1iZj0vYzJwYS91cm46YzJwYTo5MzYwNDExYS0wNDIzLTRkNzYtYjhjYi01MmIyYTUyM2M0MmMvYzJwYS5zaWduYXR1cmVqaW5zdGFuY2VJRHgseG1wOmlpZDo4YWUzNzkzNi04YzU4LTRkODYtODVmNy00ZWZhNTVjYjEyNDJyY3JlYXRlZF9hc3NlcnRpb25zg6JjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFggGxe/1uo9V5PGLSsyiL8ZanoehysmqPwBcb3aO0x3lL2iY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIG7IAVipamG5O8bO/SJ+4J5rObFd9GQjI7najzlSVE8BomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYILerdPRK4rO22wMXZFfigfwPfXridSkTHXTGWO9TUB1wdGNsYWltX2dlbmVyYXRvcl9pbmZvo2RuYW1lb0FudGhyb3BpYyBGaWxlc2d2ZXJzaW9uZTEuMC4wa3NwZWNWZXJzaW9uZTIuNC4wAAAQOGp1bWIAAAAoanVtZGMyY3MAEQAQgAAAqgA4m3EDYzJwYS5zaWduYXR1cmUAAAAQCGNib3LShFkCEqIBJhghWQIKMIICBjCCAY2gAwIBAgIUQOWgCu7COdC+uIP6BkIFPWdVEwAwCgYIKoZIzj0EAwMwSTEXMBUGA1UEChMOQW50aHJvcGljLCBQQkMxLjAsBgNVBAMTJUFudGhyb3BpYyBDb250ZW50IENyZWRlbnRpYWxzIFJvb3QgQ0EwHhcNMjYwODA3MTg0MzU2WhcNMjgwODA2MTk0MzU2WjBEMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEpMCcGA1UEAxMgQW50aHJvcGljIENsYXVkZSBDb250ZW50IFNpZ25pbmcwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASYegpry1AYBRTVNL1CpTlbROnY3dey+UrsF9C3phYrATN3ZHf93Mo8RQN0KOUuOn19P4oWNFWe5n2/She9N7eTo1gwVjAOBgNVHQ8BAf8EBAMCB4AwFQYDVR0lBA4wDAYKKwYBBAGD6F4CATAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFM5R4gSBTmRbI/jjxM+aPpzB11zCMAoGCCqGSM49BAMDA2cAMGQCMDFzHRSeAXrSy1WOzkbhPZ6Km2wGTmZ/2gK18k8BQGXyqz88Rdrz6CTX9flAnYNVxgIwcF9c3fVhqmJKpi+UhasNUMko69cyX6STPfta3Q8EjyzDjzoyrol46FP6VFHhvUcJoWNwYWRZDZ4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2WECCGEDNCCDT4qqYWt3637HoFYrvmlG0zgKj+hBhlWjITe65An20EeApczhiWmKCZ7jzYb6BLcOEy3+qUj/J0AY5+JIChQAAAAFzUkdCAK7OHOkAAAAEZ0FNQQAAsY8L/GEFAAAACXBIWXMAAA7DAAAOwwHHb6hkAAACDUlEQVR4Xu3YwaojQQxD0WT+/58zMwgagbBxeG8l7lmETrXLroXoRb1fX/p8Pv9+3+//G/dnp/V06Zayv3j93nmSHdLeZzqDy73Trnx2ucvtb8Vr0n6Sy17ZK11OcdNJRCt/9AfoQKBRhUCjCoFGFQKNKgQaVQg0qhBoVLneeD/yWnu/7hatp3sHubxNXp+z3L4u0xTnfaZn5/1lmjJVXtanlZ3qfW8+O+8vlymS/d10BtEKX2hUIdCoQqBRhUCjCoFGFQKNKgQaVQg0qlxvvB95rb1fd8u9Xispe6bsLLk3397nTp1zer6d7FPkJ51zl/j69Jymid/Wp336fkKt8IVGFQKNKgQaVQg0qhBoVCHQqEKgUYVAo8r1xvuR19r7dbfs9ck7XGpkmi7eZ9orOX1a8V2yd5ap5jIlaya5102dp7nut86Q8gwuz5Yn4QuNKgQaVQg0qhBoVCHQqEKgUYVAowqBRpXrjfcjr7X3627Ruky7XHZwlyniNdPEqc90htw71Xul88rpJNO63Ceq5if1U4342+wv2WGS012eKk/CFxpVCDSqEGhUIdCoQqBRhUCjCoFGFQKNKtcb70dea+/X3aL1ydQn5VufldMvfbx+4pX7rpw47fLK7HafKNnNV9Jek3O/7aYV2fe6nOvyPDmFLzSqEGhUIdCoQqBRhUCjCoFGFQKNKgQaRV6vvyaB+HZYZ+5KAAAAAElFTkSuQmCC";

const fmtCert = (n) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const QUARTER_2307_BOUNDS = {
  1: { fromMonth: "01", fromDay: "01", toMonth: "03", toDay: "31" },
  2: { fromMonth: "04", fromDay: "01", toMonth: "06", toDay: "30" },
  3: { fromMonth: "07", fromDay: "01", toMonth: "09", toDay: "30" },
  4: { fromMonth: "10", fromDay: "01", toMonth: "12", toDay: "31" },
};

// Flattens a Purchase Journal or Cash Disbursements row into the common shape the 2307 grouping
// needs. Income payment = the EWT tax base: (VATable + Non-VAT) for purchases, the full amount
// for disbursements — matching how computePurchaseRow / computeDisbRow derive `ewt`.
function normalize2307Row(row, journalKey) {
  const isPurch = journalKey === "purchases";
  return {
    name: (isPurch ? row.supplier : row.vendor) || "",
    tin: row.tin || "",
    address: row.address || "",
    date: row.date,
    atc: row.atc || "",
    atcRate: num(row.atcRate),
    ewt: num(row.ewt),
    incomePayment: isPurch ? num(row.vatable) + num(row.nonvat) : num(row.amount),
  };
}

// Groups the selected journal rows into one certificate payload per supplier: filter to rows
// with an ATC and EWT > 0, require a single quarter, group by supplier (normalized TIN + name),
// sub-group by ATC, bucket amounts into month-of-quarter columns, sum EWT. Returns
// { groups, quarterInfo } or { error }.
function build2307SupplierGroups(selectedRows, journalKey, data) {
  const norm = selectedRows.map((r) => normalize2307Row(r, journalKey));
  const qualifying = norm.filter((r) => r.atc && r.ewt > 0);
  if (qualifying.length === 0) {
    return { error: "None of the selected rows have both an ATC and withholding tax (EWT > 0) — nothing to certify." };
  }

  const quarters = new Set();
  for (const r of qualifying) {
    const d = parseAppDate(r.date);
    if (!d) return { error: "One or more selected rows has an unrecognized date — fix it before generating." };
    quarters.add(`${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`);
  }
  if (quarters.size > 1) {
    return { error: `The selected rows span ${quarters.size} quarters (${[...quarters].sort().join(", ")}). Narrow the selection to a single quarter and try again.` };
  }

  const qKey = [...quarters][0];
  const year = Number(qKey.slice(0, 4));
  const quarter = Number(qKey.slice(-1));
  const qStartMonth = (quarter - 1) * 3; // 0-indexed first month of the quarter

  const atcByCode = Object.fromEntries((data.atc || []).map((a) => [a.code, a]));
  const suppliers = data.suppliers || [];

  const bySupplier = new Map();
  for (const r of qualifying) {
    const key = `${normalizeTin(r.tin)}|${r.name.trim().toLowerCase()}`;
    if (!bySupplier.has(key)) bySupplier.set(key, []);
    bySupplier.get(key).push(r);
  }

  const groups = [];
  for (const rows of bySupplier.values()) {
    const first = rows[0];
    const firstTin = normalizeTin(first.tin);
    const sup =
      (firstTin && suppliers.find((s) => normalizeTin(s.tin) === firstTin)) ||
      suppliers.find((s) => (s.name || "").trim().toLowerCase() === first.name.trim().toLowerCase());
    const payeeName = sup
      ? (sup.type === "Individual"
          ? [sup.surname, sup.firstName, sup.middleName].filter(Boolean).join(", ")
          : (sup.registeredName || sup.name || first.name))
      : first.name;

    const byAtc = new Map();
    for (const r of rows) {
      if (!byAtc.has(r.atc)) byAtc.set(r.atc, []);
      byAtc.get(r.atc).push(r);
    }
    const ewtLines = [];
    for (const [atc, arows] of byAtc) {
      const months = [0, 0, 0];
      let taxWithheld = 0;
      for (const r of arows) {
        const d = parseAppDate(r.date);
        const idx = d.getMonth() - qStartMonth;
        if (idx >= 0 && idx <= 2) months[idx] += r.incomePayment;
        taxWithheld += r.ewt;
      }
      ewtLines.push({
        natureLabel: (atcByCode[atc] && atcByCode[atc].desc) || atc,
        atc,
        m1: round2(months[0]), m2: round2(months[1]), m3: round2(months[2]),
        taxWithheld: round2(taxWithheld),
      });
    }
    ewtLines.sort((a, b) => a.atc.localeCompare(b.atc));

    groups.push({
      payeeName: (payeeName || "").trim() || "(unnamed supplier)",
      payeeTin: firstTin,
      payeeAddress: (sup && sup.address) || first.address || "",
      payeeZip: (sup && sup.zipCode) || "",
      payeePosition: null, // Haki doesn't collect an individual payee signatory's name/position
      ewtLines,
    });
  }
  groups.sort((a, b) => a.payeeName.localeCompare(b.payeeName));

  const b = QUARTER_2307_BOUNDS[quarter];
  const quarterInfo = {
    fromMonth: b.fromMonth, fromDay: b.fromDay, fromYear: String(year),
    toMonth: b.toMonth, toDay: b.toDay, toYear: String(year),
    quarter, year,
  };
  return { groups, quarterInfo };
}

async function build2307Pdf(jsPDFCtor, filingDetails, supplierGroup, quarterInfo) {
  const doc = new jsPDFCtor({ orientation: "portrait", unit: "pt", format: "a4" });
  const left = 34, right = 561;
  let y = 30;
  // One consistent gray value used for every shaded section in the form (Part I/II headers,
  // both Part III table headers, CONFORME, and both signature blocks) — a prior draft had three
  // different values (235, 224, and white/255) scattered across these, which is what "equal
  // shading across the whole form" is fixing.
  const GRAY = [222, 222, 222];

  // ---- Header / masthead ----
  // Matches the real BIR Form 2307 top band: one full-width bordered rectangle split into
  // three columns \u2014 [ For BIR Use Only / BCS Item  over  BIR Form No. 2307 January 2018 (ENCS) ]
  // | [ seal + Republic of the Philippines \u2026 over the title ] | [ barcode over "2307 01/18ENCS" ].
  doc.setDrawColor(0); doc.setLineWidth(0.75);
  const headTop = y;
  const headH = 72;
  const fbRowH = 26;                     // height of the "For BIR Use Only" sub-cell
  const colForm = left + 132;            // left column / centre column divider
  const colBarcode = right - 106;        // centre column / barcode column divider

  // Outer rectangle, column dividers (full height), and the horizontal split in the left column.
  doc.rect(left, headTop, right - left, headH);
  doc.line(colForm, headTop, colForm, headTop + headH);
  doc.line(colBarcode, headTop, colBarcode, headTop + headH);
  doc.line(left, headTop + fbRowH, colForm, headTop + fbRowH);

  // Left column, top sub-cell.
  doc.setFontSize(6.5); doc.setFont("helvetica", "normal");
  doc.text("For BIR", left + 5, headTop + 10);
  doc.text("Use Only", left + 5, headTop + 20);
  doc.text("BCS/", left + 62, headTop + 10);
  doc.text("Item:", left + 62, headTop + 20);

  // Left column, bottom sub-cell.
  const formY = headTop + fbRowH;
  doc.setFontSize(6.5); doc.setFont("helvetica", "normal");
  doc.text("BIR Form No.", left + 5, formY + 11);
  doc.setFontSize(16); doc.setFont("helvetica", "bold");
  doc.text("2307", left + 6, formY + 32);
  doc.setFontSize(6.5); doc.setFont("helvetica", "normal");
  doc.text("January 2018 (ENCS)", left + 5, formY + 43);

  // Centre column: seal + Republic of the Philippines block (upper), form title (lower).
  const titleCx = (colForm + colBarcode) / 2;
  doc.addImage(`data:image/png;base64,${BIR_SEAL_BASE64}`, "PNG", titleCx - 94, headTop + 4, 30, 28);
  doc.setFontSize(8); doc.setFont("helvetica", "bold");
  doc.text("Republic of the Philippines", titleCx + 10, headTop + 13, { align: "center" });
  doc.text("Department of Finance", titleCx + 10, headTop + 22, { align: "center" });
  doc.text("Bureau of Internal Revenue", titleCx + 10, headTop + 31, { align: "center" });
  doc.setFontSize(14); doc.setFont("helvetica", "bold");
  doc.text("Certificate of Creditable", titleCx, headTop + 51, { align: "center" });
  doc.text("Tax Withheld At Source", titleCx, headTop + 66, { align: "center" });

  // Barcode column.
  doc.addImage(`data:image/png;base64,${BIR_BARCODE_BASE64}`, "PNG", colBarcode + 4, headTop + 8, right - colBarcode - 8, 20);
  doc.setFontSize(6.5); doc.setFont("helvetica", "normal");
  doc.text("2307 01/18ENCS", right - 4, headTop + headH - 6, { align: "right" });

  y = headTop + headH;
  doc.setFontSize(7.5); doc.setFont("helvetica", "normal");
  doc.text("Fill in all applicable spaces. Mark all appropriate boxes with an \u201cX\u201d.", left, y + 9);
  y += 12;

  // ---- Field 1: Period ----
  doc.rect(left, y, right - left, 16);
  doc.setFontSize(7.5); doc.setFont("helvetica", "normal");
  doc.text("1  For the Period", left + 3, y + 10);
  doc.text("From", left + 90, y + 10);
  const periodBoxes = (x0, vals) => {
    let x = x0;
    [vals.m, vals.d, vals.yr].forEach((v, i) => {
      const w = i === 2 ? 30 : 18;
      doc.rect(x, y + 2, w, 12);
      doc.text(v, x + w / 2, y + 11, { align: "center" });
      x += w + 2;
    });
  };
  periodBoxes(left + 115, { m: quarterInfo.fromMonth, d: quarterInfo.fromDay, yr: quarterInfo.fromYear });
  doc.text("(MM/DD/YYYY)", left + 200, y + 10);
  doc.text("To", left + 260, y + 10);
  periodBoxes(left + 278, { m: quarterInfo.toMonth, d: quarterInfo.toDay, yr: quarterInfo.toYear });
  doc.text("(MM/DD/YYYY)", left + 363, y + 10);
  y += 16;

  const sectionBar = (label) => {
    doc.setFillColor(...GRAY);
    doc.rect(left, y, right - left, 12, "F");
    doc.rect(left, y, right - left, 12);
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
    doc.text(label, 297.5, y + 9, { align: "center" });
    y += 12;
  };
  const tinRow = (num, label, tin) => {
    doc.rect(left, y, right - left, 16);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    doc.text(`${num}  ${label}`, left + 3, y + 10);
    let x = left + 200;
    [tin.slice(0, 3), tin.slice(3, 6), tin.slice(6, 9), "0000"].forEach((seg) => {
      doc.rect(x, y + 2, 40, 12);
      doc.text(seg, x + 20, y + 11, { align: "center" });
      x += 42;
    });
    y += 16;
  };

  // ---- Part I - Payee Information ----
  sectionBar("Part I - Payee   Information");
  tinRow(2, "Taxpayer Identification Number (TIN)", supplierGroup.payeeTin.padEnd(9, "0"));

  doc.rect(left, y, right - left, 20);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("3  Payee's Name (Last Name, First Name, Middle Name for Individual OR Registered Name for Non-Individual)", left + 3, y + 8);
  doc.setFont("helvetica", "bold"); doc.setFontSize(8);
  doc.text(supplierGroup.payeeName, left + 3, y + 17);
  y += 20;

  doc.rect(left, y, right - left, 16);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("4  Registered Address", left + 3, y + 6);
  doc.text("4A  Zip Code", right - 85, y + 6);
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
  doc.text(supplierGroup.payeeAddress || "", left + 3, y + 14);
  doc.rect(right - 30, y + 2, 26, 11);
  if (supplierGroup.payeeZip) doc.text(supplierGroup.payeeZip, right - 17, y + 11, { align: "center" });
  y += 16;

  doc.rect(left, y, right - left, 12);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("5  Foreign Address, if", left + 3, y + 9);
  y += 12;

  // ---- Part II - Payor Information ----
  sectionBar("Part II - Payor   Information");
  tinRow(6, "Taxpayer Identification Number (TIN)", filingDetails.companyTin.padEnd(9, "0"));

  doc.rect(left, y, right - left, 20);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("7  Payor's Name (Last Name, First Name, Middle Name for Individual OR Registered Name for Non-Individual)", left + 3, y + 8);
  doc.setFont("helvetica", "bold"); doc.setFontSize(8);
  doc.text(filingDetails.displayName, left + 3, y + 17);
  y += 20;

  doc.rect(left, y, right - left, 16);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("8  Registered Address", left + 3, y + 6);
  doc.text("8A  Zip Code", right - 85, y + 6);
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
  doc.text(filingDetails.addr1 || "", left + 3, y + 14, { maxWidth: right - left - 90 });
  doc.rect(right - 30, y + 2, 26, 11);
  if (filingDetails.zipCode) doc.text(filingDetails.zipCode, right - 17, y + 11, { align: "center" });
  y += 16;

  // ---- Part III ----
  sectionBar("Part III - Details of Monthly Income Payments and Tax Withheld for the Quarter");

  const computedEwt = supplierGroup.ewtLines.map((r) => {
    const total = Math.round((r.m1 + r.m2 + r.m3) * 100) / 100;
    // Tax Withheld For the Quarter = the actual EWT already recorded on the journal rows for
    // this ATC (summed upstream), not a re-derivation of total * rate.
    return { ...r, total, taxWithheld: Math.round((r.taxWithheld || 0) * 100) / 100 };
  });
  const ewtTotal = computedEwt.reduce((s, r) => s + r.total, 0);
  const ewtTaxTotal = computedEwt.reduce((s, r) => s + r.taxWithheld, 0);
  const blankRowCount = Math.max(0, 8 - computedEwt.length); // pad to ~8 rows total, matching the verified template capacity

  doc.autoTable({
    startY: y,
    margin: { left, right: 595.28 - right },
    head: [
      [{ content: "Income Payments Subject to Expanded\nWithholding Tax", rowSpan: 2 }, { content: "ATC", rowSpan: 2 },
       { content: "AMOUNT OF INCOME PAYMENTS", colSpan: 4 }, { content: "Tax Withheld For the Quarter", rowSpan: 2 }],
      ["1st Month of\nthe Quarter", "2nd Month of\nthe Quarter", "3rd Month of\nthe Quarter", "Total"],
    ],
    body: [
      ...computedEwt.map((r) => [r.natureLabel, r.atc, fmtCert(r.m1), fmtCert(r.m2), fmtCert(r.m3), fmtCert(r.total), fmtCert(r.taxWithheld)]),
      ...Array(blankRowCount).fill(["", "", "", "", "", "", ""]),
      [{ content: "Total", styles: { fontStyle: "bold" } }, "", "", "", "", { content: fmtCert(ewtTotal), styles: { fontStyle: "bold" } }, { content: fmtCert(ewtTaxTotal), styles: { fontStyle: "bold" } }],
    ],
    styles: { font: "helvetica", fontSize: 6.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.5, valign: "middle" },
    headStyles: { fillColor: GRAY, textColor: [0, 0, 0], fontStyle: "bold", halign: "center", fontSize: 6 },
    columnStyles: { 0: { cellWidth: 180 }, 1: { cellWidth: 50, halign: "center" }, 2: { cellWidth: 55, halign: "right" }, 3: { cellWidth: 55, halign: "right" }, 4: { cellWidth: 55, halign: "right" }, 5: { cellWidth: 55, halign: "right" }, 6: { cellWidth: 77, halign: "right" } },
  });
  y = doc.lastAutoTable.finalY;

  // ---- Table 2: Money Payments Subject to Withholding of Business Tax (re-added per request —
  // always empty for now, since no current ATC/data distinguishes this category from standard EWT) ----
  doc.autoTable({
    startY: y,
    margin: { left, right: 595.28 - right },
    body: [
      [{ content: "Money Payments Subject to Withholding\nof Business Tax (Government & Private)", styles: { fontStyle: "bold" } }, "", "", "", "", "", ""],
      ...Array(6).fill(["", "", "", "", "", "", ""]),
      [{ content: "Total", styles: { fontStyle: "bold" } }, "", "", "", "", { content: "-", styles: { fontStyle: "bold" } }, { content: "-", styles: { fontStyle: "bold" } }],
    ],
    styles: { font: "helvetica", fontSize: 6.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.5, valign: "middle" },
    columnStyles: { 0: { cellWidth: 180 }, 1: { cellWidth: 50, halign: "center" }, 2: { cellWidth: 55, halign: "right" }, 3: { cellWidth: 55, halign: "right" }, 4: { cellWidth: 55, halign: "right" }, 5: { cellWidth: 55, halign: "right" }, 6: { cellWidth: 77, halign: "right" } },
  });
  y = doc.lastAutoTable.finalY + 8;

  // ---- Declaration + signatures ----
  // Bordered box, matching the real reference: a full-width rectangle with the declaration text
  // inside, rather than free-floating text.
  const declBoxTop = y;
  doc.setFont("helvetica", "normal"); doc.setFontSize(6.5);
  const declaration = "We declare, under the penalties of perjury, that this certificate has been made in good faith, verified by me, and to the best of my knowledge and belief, is true and correct, pursuant to the provisions of the National Internal Revenue Code, as amended, and the regulations issued under authority thereof. Further, we give our consent to the processing of our information as contemplated under the *Data Privacy Act of 2012 (R.A No. 10173) for legitimate and lawful purposes.";
  doc.text(declaration, left + 4, y + 10, { maxWidth: right - left - 8 });
  y += 26;
  doc.rect(left, declBoxTop, right - left, y - declBoxTop);

  // Signature block: ONE shaded, bordered box containing the signature (or blank space), the
  // typed Name(Position/TIN) line, and the two static instructional lines together — matching
  // the real reference's merged gray box, rather than free-floating text with underlines.
  // Below that, a separate bordered row with vertical dividers for Tax Agent Accreditation /
  // Date of Issuance / Date of Expiry — three real columns, not just label text with lines.
  // nameLines: array of 1-2 strings to print above the two static instructional lines.
  const signatureBlock = (nameLines, roleLine, signatureImageDataUrl) => {
    const boxTop = y;
    const sigAreaHeight = signatureImageDataUrl ? 30 : 16;
    const nameLinesCount = nameLines.filter(Boolean).length;
    const nameAreaHeight = nameLinesCount * 10;
    const boxHeight = sigAreaHeight + nameAreaHeight + 2 + 8 + 6;

    // Draw the shaded box first, then a white inset box specifically around the printed-name
    // area (where a physical signature would go) — matching the real reference, which uses white
    // there to visually set the signature line apart from the informational gray around it. Text
    // is drawn once, last, on top of both shapes in the correct order.
    doc.setFillColor(...GRAY);
    doc.rect(left, boxTop, right - left, boxHeight, "FD");

    const whiteBoxTop = boxTop + sigAreaHeight - 8;
    const whiteBoxHeight = nameAreaHeight + 6;
    doc.setFillColor(255, 255, 255);
    doc.rect(297.5 - 110, whiteBoxTop, 220, whiteBoxHeight, "FD");

    let ty = boxTop + sigAreaHeight;
    if (signatureImageDataUrl) {
      try { doc.addImage(signatureImageDataUrl, "PNG", 297.5 - 60, boxTop + 2, 120, 26); } catch (e) { /* text below still prints */ }
    }
    doc.setFont("helvetica", "bold"); doc.setFontSize(8);
    nameLines.filter(Boolean).forEach((line) => { doc.text(line, 297.5, ty, { align: "center" }); ty += 10; });
    ty += 2;
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.5);
    doc.text(roleLine, 297.5, ty, { align: "center" }); ty += 8;
    doc.text("(Indicate Title/Designation and TIN)", 297.5, ty, { align: "center" }); // always static
    y = boxTop + boxHeight;

    // Tax Agent Accreditation row — bordered, three columns with vertical dividers.
    const taHeight = 22;
    const col1W = (right - left) * 0.46, col2W = (right - left) * 0.27;
    doc.rect(left, y, right - left, taHeight);
    doc.line(left + col1W, y, left + col1W, y + taHeight);
    doc.line(left + col1W + col2W, y, left + col1W + col2W, y + taHeight);
    doc.setFontSize(6.5); doc.setFont("helvetica", "normal");
    doc.text("Tax Agent Accreditation No./Attorney's Roll No. (if applicable)", left + col1W / 2, y + 9, { align: "center", maxWidth: col1W - 6 });
    doc.text("Date of Issuance", left + col1W + col2W / 2, y + 9, { align: "center" });
    doc.text("Date of Expiry", left + col1W + col2W + col2W / 2, y + 9, { align: "center" });
    y += taHeight;
  };

  // Payor: one combined line "NAME (POSITION/TIN)" when signatory data is on file — matches the
  // real reference exactly (e.g. "MARIA LINLEY S. SANTOS (PRESIDENT/450-103-423)"). Position and
  // TIN share one parenthetical, separated by a slash — not separate elements as an earlier draft
  // had it. Falls back to just the name if position/TIN haven't been entered yet.
  const payorName = filingDetails.authorizedSignatory || filingDetails.preparedBy;
  const payorLine = payorName && filingDetails.signatoryPosition && filingDetails.signatoryTin
    ? `${payorName} (${filingDetails.signatoryPosition}/${filingDetails.signatoryTin})`
    : payorName;
  signatureBlock([payorLine], "Signature over Printed Name of Payor/Payor's  Authorized Representative/Tax Agent", filingDetails.signatureImage);

  doc.setFillColor(...GRAY);
  doc.rect(left, y, right - left, 12, "F");
  doc.rect(left, y, right - left, 12);
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
  doc.text("CONFORME:", 297.5, y + 9, { align: "center" });
  y += 12;

  // Payee: name on its own line, then "POSITION/TIN" on a second line below it when available —
  // same parenthetical-free, slash-separated convention as the payor's line, just on its own row
  // since the payee's name already sits on the line above. Haki doesn't currently collect an
  // individual payee signatory's name/position (only the supplier entity's own name/TIN), so this
  // second line only appears if that data is ever supplied — otherwise just the name prints.
  // Always text, never an uploaded image, since Haki only stores this business's own signature.
  const formatTinDashed = (t) => {
    const digits = String(t ?? "").replace(/\D/g, "");
    return digits.length >= 9 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}` : digits;
  };
  const payeePositionTinLine = supplierGroup.payeePosition && supplierGroup.payeeTin
    ? `${supplierGroup.payeePosition} / ${formatTinDashed(supplierGroup.payeeTin)}`
    : null;
  signatureBlock([supplierGroup.payeeName, payeePositionTinLine], "Signature over Printed Name of Payee/Payee's Authorized Representative/Tax Agent", null);

  doc.setFontSize(6);
  doc.text("*NOTE: The BIR Data Privacy is in the BIR website (www.bir.gov.ph)", left, y + 8);

  return doc;
}

// Single supplier — download the PDF directly (mirrors downloadOne2316).
async function downloadOne2307(filingDetails, supplierGroup, quarterInfo) {
  const jsPDFCtor = await withTimeout(loadJsPDF(), 8000);
  const doc = await build2307Pdf(jsPDFCtor, filingDetails, supplierGroup, quarterInfo);
  const name = supplierGroup.payeeName.replace(/[^a-zA-Z0-9]+/g, "_");
  doc.save(`2307_${name}_${quarterInfo.year}Q${quarterInfo.quarter}.pdf`);
}

// Multiple suppliers — one PDF each, zipped (mirrors downloadAll2316Zip).
async function downloadAll2307Zip(filingDetails, supplierGroups, quarterInfo) {
  const [jsPDFCtor, JSZipCtor] = await Promise.all([withTimeout(loadJsPDF(), 8000), withTimeout(loadJSZip(), 8000)]);
  const zip = new JSZipCtor();
  for (const group of supplierGroups) {
    const doc = await build2307Pdf(jsPDFCtor, filingDetails, group, quarterInfo);
    const name = group.payeeName.replace(/[^a-zA-Z0-9]+/g, "_");
    zip.file(`2307_${name}_${quarterInfo.year}Q${quarterInfo.quarter}.pdf`, doc.output("blob"));
  }
  const blob = await withTimeout(zip.generateAsync({ type: "blob" }), 8000);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `2307_Certificates_${quarterInfo.year}Q${quarterInfo.quarter}.zip`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Shared hook for the "Generate 2307" button on the Purchase Journal and Cash Disbursements pages.
function useGenerate2307(data, journalKey) {
  const [status, setStatus] = useState(null);
  const filingDetails = useMemo(
    () => buildFilingDetails(data, { month: null, year: null, quarter: null, sawtFormType: null }),
    [data]
  );
  const generate = async (selectedRows) => {
    const { groups, quarterInfo, error } = build2307SupplierGroups(selectedRows, journalKey, data);
    if (error) {
      setStatus({ type: "error", text: error });
      setTimeout(() => setStatus(null), 7000);
      return;
    }
    setStatus({ type: "pending", text: `Generating ${groups.length} certificate${groups.length === 1 ? "" : "s"}…` });
    try {
      if (groups.length === 1) {
        await downloadOne2307(filingDetails, groups[0], quarterInfo);
        setStatus({ type: "success", text: "2307 certificate downloaded." });
      } else {
        await downloadAll2307Zip(filingDetails, groups, quarterInfo);
        setStatus({ type: "success", text: `Downloaded ${groups.length} certificates (Q${quarterInfo.quarter} ${quarterInfo.year}) in a ZIP.` });
      }
    } catch (e) {
      setStatus({ type: "error", text: "Couldn't generate the certificate(s) — check your connection and try again." });
    }
    setTimeout(() => setStatus(null), 6000);
  };
  return { status, generate };
}

function EmployeeEntryModal({ data, initial, onCancel, onSubmit }) {
  const [v, setV] = useState(initial || {
    year: new Date().getFullYear(), tin: "", lastName: "", firstName: "", middleName: "", nationality: "", address: "", zipCode: "",
    isMWE: "N", empStatus: "R", empFrom: "", empTo: "", sepReason: "NA",
    p13thMonthNonTax: 0, pDeMinimis: 0, pContributions: 0, pSalariesNonTax: 0,
    pBasicSalary: 0, p13thMonthExcess: 0, pSalariesTax: 0,
    smwPerDay: 0, smwPerMonth: 0, smwPerYear: 0, factorDaysPerYear: 261,
    mweBasicPay: 0, mweHolidayPay: 0, mweOvertimePay: 0, mweNightDiff: 0, mweHazardPay: 0,
    prevEmpStatus: "", prevFrom: "", prevTo: "", prevSepReason: "NA",
    prev13thMonthNonTax: 0, prevDeMinimis: 0, prevContributions: 0, prevSalariesNonTax: 0,
    prevBasicSalary: 0, prev13thMonthExcess: 0, prevSalariesTax: 0,
    taxDue: 0, taxWithheldPrev: 0, taxWithheldPresent: 0, taxCredit5pct: 0, substitutedFiling: "Y",
  });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const computed = computeEmployeeRow(v);
  const isEdit = !!initial;
  const records = data.employeeRecords || [];
  const recOptions = records.map((e) => ({ value: e.id, label: `${employeeDisplayName(e)}${e.tin ? " · " + e.tin : ""}${e.empNo ? " · #" + e.empNo : ""}` }));
  const linked = v.employeeId ? records.find((e) => e.id === v.employeeId) : null;
  const pickRecord = (id) => {
    const rec = records.find((e) => e.id === id);
    if (!rec) { set("employeeId", ""); return; }
    setV((p) => alphalistFieldsFromRecord(rec, p));
  };
  return (
    <EntryModalShell title={isEdit ? "Edit Employee" : "Add Employee"} submitLabel={isEdit ? "Save changes" : "Add employee"} onCancel={onCancel}
      onSubmit={() => onSubmit(computeEmployeeRow({ id: v.id || uid(), ...v }))}>
      <div className="sub-block-title" style={{ marginTop: 0 }}>Employees Record</div>
      <LabeledField label="Pick from Employees Record" wide>
        <Field type="combo" options={recOptions} value={v.employeeId || ""} onChange={pickRecord} placeholder={records.length ? "Search name, TIN or employee no." : "No Employees Record entries yet (Setup → Employees Record)"} />
      </LabeledField>
      {linked && <p className="section-head-note" style={{ margin: "0 0 8px" }}>Linked to {employeeDisplayName(linked)}. Name, TIN, address, MWE flag, employment dates, substituted filing and previous employer are read live from the record; edit them there.</p>}
      <div className="sub-block-title">Identity</div>
      <LabeledField label="Year"><Field type="select" options={getAvailableYears(data)} value={v.year} onChange={(x) => set("year", Number(x))} /></LabeledField>
      <LabeledField label="TIN"><Field value={v.tin} onChange={(x) => set("tin", x)} placeholder="000-000-000-000" /></LabeledField>
      <LabeledField label="Last Name"><Field value={v.lastName} onChange={(x) => set("lastName", x)} /></LabeledField>
      <LabeledField label="First Name"><Field value={v.firstName} onChange={(x) => set("firstName", x)} /></LabeledField>
      <LabeledField label="Middle Name"><Field value={v.middleName} onChange={(x) => set("middleName", x)} /></LabeledField>
      <LabeledField label="Nationality (foreigners only)"><Field value={v.nationality} onChange={(x) => set("nationality", x)} /></LabeledField>
      <LabeledField label="Registered Address" wide><Field value={v.address} onChange={(x) => set("address", x)} /></LabeledField>
      <LabeledField label="ZIP Code"><Field value={v.zipCode} onChange={(x) => set("zipCode", x)} /></LabeledField>
      <LabeledField label="Statutory Minimum Wage Earner"><Field type="select" options={[{ value: "N", label: "No — Schedule 1" }, { value: "Y", label: "Yes — Schedule 2" }]} value={v.isMWE} onChange={(x) => set("isMWE", x)} /></LabeledField>

      <div className="sub-block-title">Present Employment</div>
      <LabeledField label="Employment Status"><Field type="select" options={EMP_STATUS_OPTIONS} value={v.empStatus} onChange={(x) => set("empStatus", x)} /></LabeledField>
      <LabeledField label="Period From"><Field type="date" value={v.empFrom} onChange={(x) => set("empFrom", x)} /></LabeledField>
      <LabeledField label="Period To"><Field type="date" value={v.empTo} onChange={(x) => set("empTo", x)} /></LabeledField>
      <LabeledField label="Reason of Separation"><Field type="select" options={SEP_REASON_OPTIONS} value={v.sepReason} onChange={(x) => set("sepReason", x)} /></LabeledField>

      {v.isMWE === "Y" && (<>
        <div className="sub-block-title">Statutory Minimum Wage Detail (Schedule 2)</div>
        <LabeledField label="Basic SMW Per Day"><Field type="number" align="right" value={v.smwPerDay} onChange={(x) => set("smwPerDay", x)} /></LabeledField>
        <LabeledField label="Basic SMW Per Month"><Field type="number" align="right" value={v.smwPerMonth} onChange={(x) => set("smwPerMonth", x)} /></LabeledField>
        <LabeledField label="Basic SMW Per Year"><Field type="number" align="right" value={v.smwPerYear} onChange={(x) => set("smwPerYear", x)} /></LabeledField>
        <LabeledField label="Factor Used (No. of Days/Year)"><Field type="number" align="right" value={v.factorDaysPerYear} onChange={(x) => set("factorDaysPerYear", x)} /></LabeledField>
        <LabeledField label="Basic/SMW Pay (Non-Taxable)"><Field type="number" align="right" value={v.mweBasicPay} onChange={(x) => set("mweBasicPay", x)} /></LabeledField>
        <LabeledField label="Holiday Pay"><Field type="number" align="right" value={v.mweHolidayPay} onChange={(x) => set("mweHolidayPay", x)} /></LabeledField>
        <LabeledField label="Overtime Pay"><Field type="number" align="right" value={v.mweOvertimePay} onChange={(x) => set("mweOvertimePay", x)} /></LabeledField>
        <LabeledField label="Night Shift Differential"><Field type="number" align="right" value={v.mweNightDiff} onChange={(x) => set("mweNightDiff", x)} /></LabeledField>
        <LabeledField label="Hazard Pay"><Field type="number" align="right" value={v.mweHazardPay} onChange={(x) => set("mweHazardPay", x)} /></LabeledField>
      </>)}

      <div className="sub-block-title">Present Employer — Non-Taxable/Exempt Compensation</div>
      <LabeledField label="13th Month Pay & Other Benefits"><Field type="number" align="right" value={v.p13thMonthNonTax} onChange={(x) => set("p13thMonthNonTax", x)} /></LabeledField>
      <LabeledField label="De Minimis Benefits"><Field type="number" align="right" value={v.pDeMinimis} onChange={(x) => set("pDeMinimis", x)} /></LabeledField>
      <LabeledField label="SSS/GSIS/PHIC/HDMF & Union Dues"><Field type="number" align="right" value={v.pContributions} onChange={(x) => set("pContributions", x)} /></LabeledField>
      <LabeledField label="Salaries (₱250K & below) & Other Forms"><Field type="number" align="right" value={v.pSalariesNonTax} onChange={(x) => set("pSalariesNonTax", x)} /></LabeledField>

      <div className="sub-block-title">Present Employer — Taxable Compensation</div>
      <LabeledField label="Basic Salary (net of contributions)"><Field type="number" align="right" value={v.pBasicSalary} onChange={(x) => set("pBasicSalary", x)} /></LabeledField>
      <LabeledField label="13th Month Pay & Other Benefits (excess)"><Field type="number" align="right" value={v.p13thMonthExcess} onChange={(x) => set("p13thMonthExcess", x)} /></LabeledField>
      <LabeledField label="Salaries & Other Forms of Compensation"><Field type="number" align="right" value={v.pSalariesTax} onChange={(x) => set("pSalariesTax", x)} /></LabeledField>
      <ComputedPreview items={[["Total Non-Taxable", fmt(computed.pTotalNonTax)], ["Total Taxable", fmt(computed.pTotalTax)], ["Gross Compensation", fmt(computed.pGross)]]} />

      <div className="sub-block-title">Previous Employer (if applicable)</div>
      <LabeledField label="Employment Status"><Field type="select" options={EMP_STATUS_OPTIONS} value={v.prevEmpStatus} onChange={(x) => set("prevEmpStatus", x)} /></LabeledField>
      <LabeledField label="Period From"><Field type="date" value={v.prevFrom} onChange={(x) => set("prevFrom", x)} /></LabeledField>
      <LabeledField label="Period To"><Field type="date" value={v.prevTo} onChange={(x) => set("prevTo", x)} /></LabeledField>
      <LabeledField label="Reason of Separation"><Field type="select" options={SEP_REASON_OPTIONS} value={v.prevSepReason} onChange={(x) => set("prevSepReason", x)} /></LabeledField>
      <LabeledField label="Non-Taxable Compensation (Previous)"><Field type="number" align="right" value={v.prev13thMonthNonTax} onChange={(x) => set("prev13thMonthNonTax", x)} placeholder="13th month & other benefits" /></LabeledField>
      <LabeledField label="De Minimis (Previous)"><Field type="number" align="right" value={v.prevDeMinimis} onChange={(x) => set("prevDeMinimis", x)} /></LabeledField>
      <LabeledField label="Contributions & Union Dues (Previous)"><Field type="number" align="right" value={v.prevContributions} onChange={(x) => set("prevContributions", x)} /></LabeledField>
      <LabeledField label="Salaries Non-Taxable (Previous)"><Field type="number" align="right" value={v.prevSalariesNonTax} onChange={(x) => set("prevSalariesNonTax", x)} /></LabeledField>
      <LabeledField label="Basic Salary Taxable (Previous)"><Field type="number" align="right" value={v.prevBasicSalary} onChange={(x) => set("prevBasicSalary", x)} /></LabeledField>
      <LabeledField label="13th Month Excess (Previous)"><Field type="number" align="right" value={v.prev13thMonthExcess} onChange={(x) => set("prev13thMonthExcess", x)} /></LabeledField>
      <LabeledField label="Salaries Taxable (Previous)"><Field type="number" align="right" value={v.prevSalariesTax} onChange={(x) => set("prevSalariesTax", x)} /></LabeledField>
      <ComputedPreview items={[["Total Taxable (Previous)", fmt(computed.prevTotalTax)], ["Gross (Previous)", fmt(computed.prevGross)]]} />

      <div className="sub-block-title">Tax Summary</div>
      <LabeledField label="Tax Due (Jan–Dec)"><Field type="number" align="right" value={v.taxDue} onChange={(x) => set("taxDue", x)} /></LabeledField>
      <LabeledField label="Tax Withheld — Previous Employer"><Field type="number" align="right" value={v.taxWithheldPrev} onChange={(x) => set("taxWithheldPrev", x)} /></LabeledField>
      <LabeledField label="Tax Withheld — Present Employer"><Field type="number" align="right" value={v.taxWithheldPresent} onChange={(x) => set("taxWithheldPresent", x)} /></LabeledField>
      <LabeledField label="5% Tax Credit (PERA Act of 2008)"><Field type="number" align="right" value={v.taxCredit5pct} onChange={(x) => set("taxCredit5pct", x)} /></LabeledField>
      <LabeledField label="Substituted Filing"><Field type="select" options={[{ value: "Y", label: "Yes" }, { value: "N", label: "No" }]} value={v.substitutedFiling} onChange={(x) => set("substitutedFiling", x)} /></LabeledField>
      <ComputedPreview items={[["Total Taxable Compensation", fmt(computed.totalTaxableComp)], ["Withheld/Paid in December", fmt(computed.amtWithheldDec)], ["Refunded to Employee", fmt(computed.amtRefunded)]]} />
    </EntryModalShell>
  );
}

function AlphalistEmployeesPage({ data, setData }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const importHook = useJournalImport("employees", data, ({ newRows }) => setData((d) => ({ ...d, employees: [...(d.employees || []), ...newRows] })));
  const [modalState, setModalState] = useState(null); // null | { mode: "add" } | { mode: "edit", row }
  const [search, setSearch] = useState("");
  const sel = useRowSelection();
  const [genStatus, setGenStatus] = useState(null);

  const update = (id, patch) => setData((d) => ({ ...d, employees: d.employees.map((r) => r.id === id ? computeEmployeeRow({ ...r, ...patch }) : r) }));
  const onDelete = (id) => setData((d) => ({ ...d, employees: d.employees.filter((r) => r.id !== id) }));
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const onDeleteSelected = () => setConfirmDeleteOpen(true);
  const confirmDeleteSelected = () => {
    setData((d) => ({ ...d, employees: d.employees.filter((r) => !sel.selected.has(r.id)) }));
    sel.clear();
    setConfirmDeleteOpen(false);
  };

  const recById = useMemo(() => new Map((data.employeeRecords || []).map((e) => [e.id, e])), [data.employeeRecords]);
  // Rows linked to an Employees Record entry read their identity fields live from it.
  const allRows = useMemo(() => (data.employees || []).map((r) => {
    const rec = r.employeeId ? recById.get(r.employeeId) : null;
    return computeEmployeeRow(rec ? alphalistFieldsFromRecord(rec, r) : r);
  }), [data.employees, recById]);
  const filteredRows = useMemo(() => allRows.filter((r) => Number(r.year) === year && matchesSearch(r, ["tin","lastName","firstName","middleName"], search)), [allRows, year, search]);
  const sched1Rows = useMemo(() => filteredRows.filter((r) => r.isMWE !== "Y"), [filteredRows]);
  const sched2Rows = useMemo(() => filteredRows.filter((r) => r.isMWE === "Y"), [filteredRows]);
  const totals = filteredRows.reduce((a, r) => ({ gross: a.gross + num(r.pGross), nonTax: a.nonTax + num(r.pTotalNonTax), taxable: a.taxable + num(r.totalTaxableComp), due: a.due + num(r.taxDue), wh: a.wh + num(r.taxWithheldPrev) + num(r.taxWithheldPresent) }), { gross: 0, nonTax: 0, taxable: 0, due: 0, wh: 0 });
  const emptyMsg = (data.employees || []).length === 0 ? "No employees logged yet — add your first one above." : `No employees on file for ${year}.`;
  const filingDetails = useMemo(() => buildFilingDetails(data, { month: null, year, quarter: null, sawtFormType: null }), [data, year]);
  const exportHook = useJournalExport("employees", data, filteredRows, {});

  const onDownloadDat = (scheduleNo) => {
    const rows = scheduleNo === 2 ? sched2Rows : sched1Rows;
    if (rows.length === 0) return;
    downloadAlphalistDat(buildAlphalistDatRecord(filingDetails, rows, year, scheduleNo));
  };
  const onSchedulePdf = async (scheduleNo) => {
    setGenStatus({ type: "pending", text: "Generating PDF…" });
    try { await downloadEmployeeAlphalistPdf(data, scheduleNo === 2 ? sched2Rows : sched1Rows, year, scheduleNo); setGenStatus({ type: "success", text: "PDF downloaded (A4 landscape)." }); }
    catch (e) { setGenStatus({ type: "error", text: "Couldn't generate the PDF — check your connection and try again." }); }
    setTimeout(() => setGenStatus(null), 5000);
  };
  const onDownloadAll2316 = async () => {
    setGenStatus({ type: "pending", text: "Generating certificates…" });
    try { await downloadAll2316Zip(data, filingDetails, filteredRows, year); setGenStatus({ type: "success", text: `Downloaded ${filteredRows.length} certificate(s) in a ZIP.` }); }
    catch (e) { setGenStatus({ type: "error", text: "Couldn't generate the certificates — check your connection and try again." }); }
    setTimeout(() => setGenStatus(null), 5000);
  };
  const onDownloadOne2316 = async (employee) => {
    setGenStatus({ type: "pending", text: "Generating certificate…" });
    try { await downloadOne2316(data, filingDetails, employee, year); setGenStatus({ type: "success", text: "Certificate downloaded." }); }
    catch (e) { setGenStatus({ type: "error", text: "Couldn't generate the certificate — check your connection and try again." }); }
    setTimeout(() => setGenStatus(null), 4000);
  };

  return (
    <div>
      <SectionHeader icon={FileText} title="Alphalist of Employees" subtitle="BIR Form 2316 certificates and BIR Form 1604-C's two schedules — Schedule 1 (regular employees) and Schedule 2 (minimum wage earners)."
        right={<div className="header-actions"><ImportExportBar journalKey="employees" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />
      <ReliefCompanyWarning filingDetails={filingDetails} needAddr />
      {sel.selected.size > 0 && (
        <SelectionBar count={sel.selected.size} onClear={sel.clear}>
          <button className="io-btn danger" onClick={onDeleteSelected}><Trash2 size={13} /> Delete selected</button>
        </SelectionBar>
      )}
      <div className="ledger-wrap">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <select className="io-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {getAvailableYears(data).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <SearchBar value={search} onChange={setSearch} placeholder="Search TIN, last name, first name…" />
          </div>
          <AddRowBtn onClick={() => setModalState({ mode: "add" })}>Add employee</AddRowBtn>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{width:32}}><SelectAllCheckbox ids={filteredRows.map((r) => r.id)} selected={sel.selected} toggleAll={sel.toggleAll} /></th>
              <th style={{minWidth:130}}>TIN</th><th style={{minWidth:140}}>Last Name</th><th style={{minWidth:120}}>First Name</th><th style={{minWidth:120}}>Middle Name</th>
              <th style={{minWidth:70}}>MWE</th><th style={{minWidth:80}}>Status</th>
              <th style={{minWidth:120}} className="num-head">Gross (Present)</th><th style={{minWidth:120}} className="num-head">Non-Taxable</th>
              <th style={{minWidth:130}} className="num-head">Total Taxable Comp.</th><th style={{minWidth:100}} className="num-head">Tax Due</th>
              <th style={{minWidth:110}} className="num-head">Tax Withheld</th>
              <th style={{minWidth:130}}></th><th style={{width:36}}></th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={14} className="empty-row">{emptyMsg}</td></tr>}
              {filteredRows.map((r) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? "row-selected" : ""}>
                  <td className="text-center"><RowCheckbox id={r.id} selected={sel.selected} toggle={sel.toggle} /></td>
                  <td><ReadCell>{reliefFormatTIN(normalizeTin(r.tin))}</ReadCell></td>
                  <td><ReadCell>{r.lastName}</ReadCell></td>
                  <td><ReadCell>{r.firstName}</ReadCell></td>
                  <td><ReadCell>{r.middleName}</ReadCell></td>
                  <td><ReadCell align="center">{r.isMWE === "Y" ? "Yes" : "No"}</ReadCell></td>
                  <td><ReadCell align="center">{r.empStatus}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.pGross)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.pTotalNonTax)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.totalTaxableComp)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.taxDue)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(round2(num(r.taxWithheldPrev) + num(r.taxWithheldPresent)))}</ReadCell></td>
                  <td className="text-center">
                    <button className="io-btn" style={{ padding: "4px 8px", marginRight: 4 }} onClick={() => setModalState({ mode: "edit", row: r })}>Edit</button>
                    <button className="io-btn" style={{ padding: "4px 8px" }} onClick={() => onDownloadOne2316(r)} title="Download this employee's 2316"><FileDown size={12} /></button>
                  </td>
                  <td className="text-center"><DelBtn onClick={() => onDelete(r.id)} /></td>
                </tr>
              ))}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot><tr>
                <td colSpan={7} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.gross)}</td><td className="num">{fmt(totals.nonTax)}</td>
                <td className="num">{fmt(totals.taxable)}</td><td className="num">{fmt(totals.due)}</td><td className="num">{fmt(totals.wh)}</td><td colSpan={2}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>
      {filteredRows.length > 0 && (
        <>
          <ExportStatus status={genStatus} />
          <div className="ledger-wrap"><div className="table-toolbar">
            <div className="header-actions">
              <button className="io-btn" onClick={() => onDownloadDat(1)} disabled={sched1Rows.length === 0}><FileDown size={13} /> Schedule 1 .dat ({sched1Rows.length} regular)</button>
              <button className="io-btn" onClick={() => onDownloadDat(2)} disabled={sched2Rows.length === 0}><FileDown size={13} /> Schedule 2 .dat ({sched2Rows.length} MWE)</button>
              <button className="io-btn" onClick={() => onSchedulePdf(1)} disabled={sched1Rows.length === 0}><FileDown size={13} /> Schedule 1 PDF (A4 landscape)</button>
              <button className="io-btn" onClick={() => onSchedulePdf(2)} disabled={sched2Rows.length === 0}><FileDown size={13} /> Schedule 2 PDF (A4 landscape)</button>
              <button className="io-btn" onClick={onDownloadAll2316}><FileDown size={13} /> Download all 2316 certificates (.zip)</button>
            </div>
          </div></div>
        </>
      )}
      {modalState && (
        <EmployeeEntryModal data={data} initial={modalState.mode === "edit" ? modalState.row : null}
          onCancel={() => setModalState(null)}
          onSubmit={(row) => {
            setData((d) => ({
              ...d,
              employees: modalState.mode === "edit"
                ? d.employees.map((x) => x.id === row.id ? row : x)
                : [...(d.employees || []), row],
            }));
            setModalState(null);
          }} />
      )}
      {confirmDeleteOpen && (
        <ConfirmModal title="Delete selected" danger confirmLabel="Delete"
          message={`Delete ${sel.selected.size} selected employee record${sel.selected.size === 1 ? "" : "s"}? This cannot be undone.`}
          onCancel={() => setConfirmDeleteOpen(false)} onConfirm={confirmDeleteSelected} />
      )}
      <div className="rc-warn">Schedule 1 covers regular employees; Schedule 2 covers statutory minimum wage earners — each employee's ".dat" file is generated separately based on the Statutory Minimum Wage Earner flag. This layout follows the BIR's general published Alphalist structure and a real sample workbook, but hasn't been independently confirmed the same way SLSPI/QAP/SAWT were. Always run it through the BIR Alphalist Data Entry & Validation Module before actual submission.</div>
    </div>
  );
}

/* ============================== FIXED ASSET LEDGER ============================== */

function FixedAssetEntryModal({ data, setData, initial, onCancel, onSubmit }) {
  const assetAcctOptions = data.coa.filter((a) => a.type === "Asset").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const expAcctOptions = data.coa.filter((a) => a.type === "Expense").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const categoryOptions = assetCategoryOptions(data);
  const [v, setV] = useState({
    name: "", code: "", category: "", acquisitionDate: todayMDY(), depreciationStartDate: todayMDY(),
    cost: 0, salvageValue: 0, usefulLifeYears: 5, openingAccumulatedDep: 0,
    assetAccount: "", accumDepAccount: "", depExpenseAccount: "6020",
    status: "Active", postedPeriods: [],
    ...(initial || {}),
  });
  // Depreciation Starting Date defaults to Acquisition Date and follows it, until edited directly.
  const [depStartTouched, setDepStartTouched] = useState(!!(initial && initial.depreciationStartDate));
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const onAcqDate = (x) => setV((p) => ({ ...p, acquisitionDate: x, ...(depStartTouched ? {} : { depreciationStartDate: x }) }));
  const addCategory = (name) => {
    const n = String(name || "").trim();
    if (!n) return;
    setData && setData((d) => {
      const known = new Set([...ASSET_CATEGORIES, ...((d.assetCategories) || [])].map((c) => String(c).toLowerCase()));
      return known.has(n.toLowerCase()) ? d : { ...d, assetCategories: [...((d.assetCategories) || []), n] };
    });
    set("category", n);
  };
  const computed = computeAssetRow(v);
  return (
    <EntryModalShell title={initial && initial.sourceTransactionId ? "Admit Asset from Transaction" : "Add Fixed Asset"} submitLabel={initial && initial.sourceTransactionId ? "Save asset" : "Add asset"} onCancel={onCancel}
      onSubmit={() => onSubmit(computeAssetRow({ id: uid(), ...v }))}>
      <LabeledField label="Asset Name" wide><Field value={v.name} onChange={(x) => set("name", x)} placeholder="Delivery Van - Toyota Hiace" /></LabeledField>
      <LabeledField label="Asset Code"><Field value={v.code} onChange={(x) => set("code", x)} placeholder="FA-001" /></LabeledField>
      <LabeledField label="Category"><Field type="combo" options={categoryOptions} value={v.category} onChange={(x) => set("category", x)} onAddNew={addCategory} addNewLabel="category" /></LabeledField>
      <LabeledField label="Acquisition Date"><Field type="date" value={v.acquisitionDate} onChange={onAcqDate} /></LabeledField>
      <LabeledField label="Depreciation Starting Date"><Field type="date" value={v.depreciationStartDate} onChange={(x) => { setDepStartTouched(true); set("depreciationStartDate", x); }} /></LabeledField>
      <LabeledField label="Cost"><Field type="number" align="right" value={v.cost} onChange={(x) => set("cost", x)} /></LabeledField>
      <LabeledField label="Salvage Value"><Field type="number" align="right" value={v.salvageValue} onChange={(x) => set("salvageValue", x)} /></LabeledField>
      <LabeledField label="Useful Life (Years)"><Field type="number" align="right" value={v.usefulLifeYears} onChange={(x) => set("usefulLifeYears", x)} /></LabeledField>
      <LabeledField label="Opening Accum. Depreciation"><Field type="number" align="right" value={v.openingAccumulatedDep} onChange={(x) => set("openingAccumulatedDep", x)} /></LabeledField>
      <LabeledField label="Asset Account"><Field type="combo" options={assetAcctOptions} value={v.assetAccount} onChange={(x) => set("assetAccount", x)} /></LabeledField>
      <LabeledField label="Accumulated Depreciation Account"><Field type="combo" options={assetAcctOptions} value={v.accumDepAccount} onChange={(x) => set("accumDepAccount", x)} /></LabeledField>
      <LabeledField label="Depreciation Expense Account"><Field type="combo" options={expAcctOptions} value={v.depExpenseAccount} onChange={(x) => set("depExpenseAccount", x)} /></LabeledField>
      <LabeledField label="Status"><Field type="select" options={ASSET_STATUSES} value={v.status} onChange={(x) => set("status", x)} /></LabeledField>
      <ComputedPreview items={[["Monthly Depreciation", fmt(computed.monthlyDep)], ["Opening Accum. Dep.", fmt(v.openingAccumulatedDep)], ["Book Value (at start)", fmt(computed.bookValue)]]} />
    </EntryModalShell>
  );
}

// A Fixed-Assets purchase can be posted through Purchase Journal, Cash Disbursements or a General
// Journal entry without also being tracked here — this scans those journals for debits to a
// Fixed-Assets-type COA account that no ledger asset references and that haven't been dismissed.
function findUnreconciledFixedAssetTransactions(data) {
  const fixedAssetCodes = new Set(
    (data.coa || []).filter((a) => a.accountType === "Fixed Assets" && !/contra/i.test(a.notes || "")).map((a) => a.code)
  );
  if (fixedAssetCodes.size === 0) return [];
  const trackedTxnIds = new Set((data.fixedAssets || []).filter((a) => a.sourceTransactionId).map((a) => a.sourceTransactionId));
  const ignoredIds = new Set(data.ignoredAssetCandidates || []);
  const out = [];
  const consider = (sourceJournal, sourceTransactionId, date, amount, description, party) => {
    if (!sourceTransactionId || trackedTxnIds.has(sourceTransactionId) || ignoredIds.has(sourceTransactionId)) return;
    out.push({ sourceJournal, sourceTransactionId, date: date || "", amount: round2(amount), description: description || "", party: party || "" });
  };
  (data.purchases || []).forEach((r) => {
    if (fixedAssetCodes.has(r.coaCode)) consider("purchases", r.id, r.date, (num(r.vatable) + num(r.nonvat)) || num(r.total), r.desc, r.supplier);
  });
  (data.disbursements || []).forEach((r) => {
    if (fixedAssetCodes.has(r.coaCode)) consider("disbursements", r.id, r.date, num(r.amount), r.desc, r.vendor);
  });
  (data.generalJournal || []).forEach((jv) => {
    (jv.lines || []).forEach((line, i) => {
      if (fixedAssetCodes.has(line.account) && num(line.debit) > 0) consider("generaljournal", `${jv.id}-${i}`, jv.date, num(line.debit), jv.particulars, "");
    });
  });
  return out;
}
const SOURCE_JOURNAL_LABELS = { purchases: "Purchase Journal", disbursements: "Cash Disbursements", generaljournal: "General Journal" };

function FixedAssetLedgerPage({ data, setData }) {
  const coaByCode = useMemo(() => Object.fromEntries(data.coa.map((a) => [a.code, a])), [data.coa]);
  const assetAcctOptions = data.coa.filter((a) => a.type === "Asset").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const expAcctOptions = data.coa.filter((a) => a.type === "Expense").map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }));
  const categoryOptions = assetCategoryOptions(data);
  const [modalOpen, setModalOpen] = useState(false);
  const [admitCandidate, setAdmitCandidate] = useState(null); // reconciliation candidate being admitted
  const assets = useMemo(() => (data.fixedAssets || []).map(computeAssetRow), [data.fixedAssets]);

  const update = (id, patch) => setData((d) => ({ ...d, fixedAssets: d.fixedAssets.map((r) => r.id === id ? computeAssetRow({ ...r, ...patch }) : r) }));
  const onDelete = (id) => setData((d) => ({ ...d, fixedAssets: d.fixedAssets.filter((r) => r.id !== id) }));
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const importHook = useJournalImport("fixedassets", data, ({ newRows }) => setData((d) => ({ ...d, fixedAssets: [...(d.fixedAssets || []), ...newRows] })));
  const exportHook = useJournalExport("fixedassets", data, assets, coaByCode);

  const candidates = useMemo(() => findUnreconciledFixedAssetTransactions(data), [data]);
  const onIgnoreCandidate = (txnId) => setData((d) => ({ ...d, ignoredAssetCandidates: [...(d.ignoredAssetCandidates || []), txnId] }));

  const [postMonth, setPostMonth] = useState(new Date().getMonth() + 1);
  const [postYear, setPostYear] = useState(new Date().getFullYear());
  const periodKey = `${postYear}-${pad2(postMonth)}`;
  const periodLabel = `${MONTHS[postMonth - 1]} ${postYear}`;

  // Postable years come from each asset's own Depreciation Starting Date through the current year —
  // not a fixed global range, so an asset acquired years before adopting Haki isn't blocked.
  const postYearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    const yrs = new Set([cur - 1, cur, cur + 1]);
    assets.forEach((a) => {
      const d = parseAppDate(assetDepStartDate(a));
      if (d) for (let y = d.getFullYear(); y <= cur; y++) yrs.add(y);
      (a.postedPeriods || []).forEach((k) => { const y = parseInt(String(k).slice(0, 4), 10); if (!isNaN(y)) yrs.add(y); });
    });
    return [...yrs].sort((x, y) => x - y);
  }, [assets]);

  const dueThisPeriod = useMemo(() => {
    return assets.filter((a) => {
      if (a.status !== "Active") return false; // Fully Depreciated / Disposed are not postable
      if (a.fullyDepreciated) return false;
      if (a.monthlyDep <= 0) return false;
      const startDate = parseAppDate(assetDepStartDate(a));
      if (!startDate) return false;
      const startKey = `${startDate.getFullYear()}-${pad2(startDate.getMonth() + 1)}`;
      if (periodKey < startKey) return false; // can't depreciate before the depreciation start date
      if ((a.postedPeriods || []).includes(periodKey)) return false; // already posted this period
      return true;
    });
  }, [assets, periodKey]);
  const eligible = useMemo(() => dueThisPeriod.filter((a) => a.depExpenseAccount && a.accumDepAccount), [dueThisPeriod]);
  const missingAccounts = useMemo(() => dueThisPeriod.filter((a) => !a.depExpenseAccount || !a.accumDepAccount), [dueThisPeriod]);

  const [postStatus, setPostStatus] = useState(null);

  const onPost = () => {
    if (eligible.length === 0) return;
    const expByAccount = {}, accumByAccount = {};
    eligible.forEach((a) => {
      expByAccount[a.depExpenseAccount] = round2((expByAccount[a.depExpenseAccount] || 0) + a.monthlyDep);
      accumByAccount[a.accumDepAccount] = round2((accumByAccount[a.accumDepAccount] || 0) + a.monthlyDep);
    });
    const lines = [
      ...Object.entries(expByAccount).map(([account, debit]) => ({ id: uid(), account, debit, credit: 0 })),
      ...Object.entries(accumByAccount).map(([account, credit]) => ({ id: uid(), account, debit: 0, credit })),
    ];
    const monthEndDate = monthEnd(postYear, postMonth - 1);
    const jvDate = `${pad2(postMonth)}/${pad2(monthEndDate.getDate())}/${postYear}`;
    const jvNo = suggestNextJvNo(data.generalJournal, jvDate);
    const jv = { id: uid(), jvNo, date: jvDate, particulars: `Monthly depreciation — ${periodLabel}`, lines };
    setData((d) => ({
      ...d,
      generalJournal: [...d.generalJournal, jv],
      fixedAssets: d.fixedAssets.map((a) => eligible.some((e) => e.id === a.id) ? { ...a, postedPeriods: [...(a.postedPeriods || []), periodKey] } : a),
    }));
    setPostStatus({ type: "success", text: `Posted ${jvNo} — ${periodLabel} depreciation for ${eligible.length} asset${eligible.length === 1 ? "" : "s"}.` });
    setTimeout(() => setPostStatus(null), 5000);
  };

  const totals = assets.reduce((a, r) => ({
    cost: a.cost + num(r.cost), opening: a.opening + num(r.openingAccumulatedDep),
    monthly: a.monthly + num(r.monthlyDep), accumDep: a.accumDep + num(r.accumulatedDep), bookValue: a.bookValue + num(r.bookValue),
  }), { cost: 0, opening: 0, monthly: 0, accumDep: 0, bookValue: 0 });

  return (
    <div>
      <SectionHeader icon={Landmark} title="Fixed Asset Ledger" subtitle="Straight-line depreciation, computed automatically — post it to the General Journal whenever you're ready."
        right={<div className="header-actions"><ImportExportBar journalKey="fixedassets" data={data} importHook={importHook} /><ExportBar exportHook={exportHook} /><AddRowBtn onClick={() => setModalOpen(true)}>Add asset</AddRowBtn></div>} />
      <ImportStatus status={importHook.status} />
      <ExportStatus status={exportHook.status} />

      {candidates.length > 0 && (
        <div className="callout" style={{ display: "block" }}>
          <div className="callout-title" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Info size={16} /> {candidates.length} fixed-asset transaction{candidates.length === 1 ? "" : "s"} not yet in this ledger
          </div>
          <div className="callout-body" style={{ marginBottom: 10 }}>
            These postings hit a Fixed Assets account but aren't tracked as an asset here, so the Balance Sheet's Fixed Assets line and this ledger's total book value can drift apart. Admit each one as a tracked asset, or ignore it (e.g. a miscoded expense).
          </div>
          <table className="ledger-table report-table">
            <thead><tr><th>Source</th><th>Date</th><th>Description</th><th className="num-head">Amount</th><th style={{width:150}}></th></tr></thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.sourceTransactionId}>
                  <td>{SOURCE_JOURNAL_LABELS[c.sourceJournal] || c.sourceJournal}{c.party ? ` · ${c.party}` : ""}</td>
                  <td>{c.date}</td>
                  <td>{c.description || "—"}</td>
                  <td className="num">{fmt(c.amount)}</td>
                  <td className="text-center">
                    <button className="io-btn accent" onClick={() => setAdmitCandidate(c)}>Admit</button>
                    <button className="io-btn" onClick={() => onIgnoreCandidate(c.sourceTransactionId)}>Ignore</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="ledger-wrap">
        <div className="table-scroll">
          <table className="ledger-table">
            <thead><tr>
              <th style={{minWidth:190}}>Asset Name</th><th style={{minWidth:90}}>Code</th><th style={{minWidth:160}}>Category</th>
              <th style={{minWidth:120}}>Acquisition Date</th><th style={{minWidth:130}}>Dep. Starting Date</th><th style={{minWidth:110}} className="num-head">Cost</th>
              <th style={{minWidth:110}} className="num-head">Salvage Value</th><th style={{minWidth:90}} className="num-head">Life (Yrs)</th>
              <th style={{minWidth:130}} className="num-head">Opening Accum. Dep.</th>
              <th style={{minWidth:110}} className="num-head">Monthly Dep.</th><th style={{minWidth:120}} className="num-head">Accum. Dep.</th>
              <th style={{minWidth:110}} className="num-head">Book Value</th>
              <th style={{minWidth:170}}>Asset Account</th><th style={{minWidth:200}}>Accum. Dep. Account</th><th style={{minWidth:190}}>Dep. Expense Account</th>
              <th style={{minWidth:130}}>Status</th><th style={{width:36}}></th>
            </tr></thead>
            <tbody>
              {assets.length === 0 && <tr><td colSpan={17} className="empty-row">No fixed assets yet — add your first one above.</td></tr>}
              {assets.map((r) => (
                <tr key={r.id}>
                  <td><Field value={r.name} onChange={(v) => update(r.id, { name: v })} /></td>
                  <td><Field value={r.code} onChange={(v) => update(r.id, { code: v })} /></td>
                  <td><Field type="combo" options={categoryOptions} value={r.category} onChange={(v) => update(r.id, { category: v })}
                    onAddNew={(typed) => { const n = String(typed || "").trim(); if (!n) return; setData((d) => { const known = new Set([...ASSET_CATEGORIES, ...((d.assetCategories) || [])].map((c) => String(c).toLowerCase())); const withCat = known.has(n.toLowerCase()) ? d : { ...d, assetCategories: [...((d.assetCategories) || []), n] }; return { ...withCat, fixedAssets: withCat.fixedAssets.map((x) => x.id === r.id ? computeAssetRow({ ...x, category: n }) : x) }; }); }} addNewLabel="category" /></td>
                  <td><Field type="date" value={r.acquisitionDate} onChange={(v) => update(r.id, { acquisitionDate: v })} /></td>
                  <td><Field type="date" value={r.depreciationStartDate || ""} onChange={(v) => update(r.id, { depreciationStartDate: v })} /></td>
                  <td><Field type="number" align="right" value={r.cost} onChange={(v) => update(r.id, { cost: v })} /></td>
                  <td><Field type="number" align="right" value={r.salvageValue} onChange={(v) => update(r.id, { salvageValue: v })} /></td>
                  <td><Field type="number" align="right" value={r.usefulLifeYears} onChange={(v) => update(r.id, { usefulLifeYears: v })} /></td>
                  <td><Field type="number" align="right" value={r.openingAccumulatedDep || 0} onChange={(v) => update(r.id, { openingAccumulatedDep: v })} /></td>
                  <td><ReadCell align="right">{fmt(r.monthlyDep)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.accumulatedDep)}</ReadCell></td>
                  <td><ReadCell align="right">{fmt(r.bookValue)}</ReadCell></td>
                  <td><Field type="combo" options={assetAcctOptions} value={r.assetAccount} onChange={(v) => update(r.id, { assetAccount: v })} /></td>
                  <td><Field type="combo" options={assetAcctOptions} value={r.accumDepAccount} onChange={(v) => update(r.id, { accumDepAccount: v })} /></td>
                  <td><Field type="combo" options={expAcctOptions} value={r.depExpenseAccount} onChange={(v) => update(r.id, { depExpenseAccount: v })} /></td>
                  <td><Field type="select" options={ASSET_STATUSES} value={r.status} onChange={(v) => update(r.id, { status: v })} /></td>
                  <td className="text-center"><DelBtn onClick={() => setConfirmDeleteId(r.id)} /></td>
                </tr>
              ))}
            </tbody>
            {assets.length > 0 && (
              <tfoot><tr>
                <td colSpan={5} className="totals-label">Totals</td>
                <td className="num">{fmt(totals.cost)}</td><td colSpan={2}></td>
                <td className="num">{fmt(totals.opening)}</td><td className="num">{fmt(totals.monthly)}</td>
                <td className="num">{fmt(totals.accumDep)}</td><td className="num">{fmt(totals.bookValue)}</td>
                <td colSpan={5}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="sub-block-title" style={{ marginTop: 28 }}>Post Monthly Depreciation</div>
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Month"><Field type="select" options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} value={postMonth} onChange={(v) => setPostMonth(Number(v))} /></LabeledField>
          <LabeledField label="Year"><Field type="select" options={postYearOptions} value={postYear} onChange={(v) => setPostYear(Number(v))} /></LabeledField>
        </div>
      </div>
      {missingAccounts.length > 0 && (
        <div className="callout">
          <Info size={16} />
          <div>
            <div className="callout-title">{missingAccounts.length} asset{missingAccounts.length === 1 ? "" : "s"} skipped — missing account setup</div>
            <div className="callout-body">{missingAccounts.map((a) => a.name).join(", ")} {missingAccounts.length === 1 ? "is" : "are"} due for {periodLabel} depreciation but {missingAccounts.length === 1 ? "hasn't" : "haven't"} got both an Asset Account and Accumulated Depreciation Account set above. Fill those in to include {missingAccounts.length === 1 ? "it" : "them"} in this posting.</div>
          </div>
        </div>
      )}
      {eligible.length === 0 ? (
        <div className="empty-panel">No assets are due for depreciation in {periodLabel} — either already posted, not yet acquired, fully depreciated, disposed, or missing required accounts.</div>
      ) : (
        <>
          <div className="ledger-wrap">
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead><tr><th>Asset</th><th>Expense Account</th><th>Accum. Dep. Account</th><th className="num-head">Amount</th></tr></thead>
                <tbody>
                  {eligible.map((a) => (
                    <tr key={a.id}>
                      <td>{a.name}</td>
                      <td>{coaByCode[a.depExpenseAccount] ? `${a.depExpenseAccount} · ${coaByCode[a.depExpenseAccount].name}` : a.depExpenseAccount}</td>
                      <td>{coaByCode[a.accumDepAccount] ? `${a.accumDepAccount} · ${coaByCode[a.accumDepAccount].name}` : a.accumDepAccount}</td>
                      <td className="num">{fmt(a.monthlyDep)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={3} className="totals-label">Total to post — {periodLabel}</td>
                  <td className="num">{fmt(round2(eligible.reduce((s, a) => s + a.monthlyDep, 0)))}</td>
                </tr></tfoot>
              </table>
            </div>
          </div>
          <ExportStatus status={postStatus} />
          <div className="ledger-wrap"><div className="table-toolbar">
            <AddRowBtn onClick={onPost}>Post {periodLabel} depreciation to General Journal</AddRowBtn>
          </div></div>
        </>
      )}

      {modalOpen && (
        <FixedAssetEntryModal data={data} setData={setData} onCancel={() => setModalOpen(false)}
          onSubmit={(row) => { setData((d) => ({ ...d, fixedAssets: [...(d.fixedAssets || []), row] })); setModalOpen(false); }} />
      )}
      {admitCandidate && (
        <FixedAssetEntryModal data={data} setData={setData}
          initial={{
            name: admitCandidate.description,
            cost: admitCandidate.amount,
            acquisitionDate: toMDY(admitCandidate.date),
            depreciationStartDate: toMDY(admitCandidate.date),
            sourceJournal: admitCandidate.sourceJournal,
            sourceTransactionId: admitCandidate.sourceTransactionId,
          }}
          onCancel={() => setAdmitCandidate(null)}
          onSubmit={(row) => { setData((d) => ({ ...d, fixedAssets: [...(d.fixedAssets || []), row] })); setAdmitCandidate(null); }} />
      )}
      {confirmDeleteId && (
        <ConfirmModal title="Delete asset" danger confirmLabel="Delete"
          message="Delete this fixed asset? Its depreciation history and posted-period tracking will be lost. Any depreciation already posted to the General Journal stays there — you'd need to remove those entries separately if needed."
          onCancel={() => setConfirmDeleteId(null)} onConfirm={() => { onDelete(confirmDeleteId); setConfirmDeleteId(null); }} />
      )}
    </div>
  );
}

/* ============================== SLS / SLP / SLI — AUTO-SOURCED FROM HAKI'S OWN JOURNALS ============================== */
// Instead of asking for an Excel upload, SLS/SLP/SLI pull directly from the Sales Journal, Purchase
// Journal, and Importation Ledger, aggregate by payee for the period, and sort alphabetically.

function reliefPartySortKey(masterMatch, fallbackName) {
  if (masterMatch && masterMatch.type === "Individual") return masterMatch.surname || fallbackName || "";
  if (masterMatch) return masterMatch.name || masterMatch.registeredName || fallbackName || "";
  return fallbackName || "";
}

function buildSlsRowsFromSales(data, month, year) {
  const start = new Date(year, month - 1, 1), end = monthEnd(year, month - 1);
  const relevant = data.sales.filter((r) => inRange(r.date, start, end));
  const groups = new Map();
  relevant.forEach((r) => {
    const cust = data.customers.find((c) => (c.name || "").toLowerCase() === (r.customer || "").toLowerCase());
    const tin = ((cust && cust.tin) || r.tin || "").replace(/\D/g, "");
    const key = tin ? tin.replace(/\D/g, "") : `NOTIN:${(r.customer || "").toLowerCase()}`;
    if (!groups.has(key)) {
      const isIndiv = cust && cust.type === "Individual";
      groups.set(key, {
        tin, partyName: isIndiv ? "" : ((cust && (cust.name || cust.registeredName)) || r.customer || ""),
        surname: isIndiv ? cust.surname : "", firstName: isIndiv ? cust.firstName : "", middleName: isIndiv ? cust.middleName : "",
        address1: (cust && cust.address) || r.address || "", address2: "",
        exemptSales: 0, zeroRatedSales: 0, taxableSales: 0, outputVat: 0,
        sortKey: reliefPartySortKey(cust, r.customer),
      });
    }
    const g = groups.get(key);
    g.exemptSales += num(r.exempt); g.zeroRatedSales += num(r.zeroRated); g.taxableSales += num(r.vatable); g.outputVat += num(r.outputVat);
  });
  // Posted credit memos dated in the month net against the same customer (same TIN) — never another one.
  postedCreditMemoEntries(data).filter((jv) => inRange(jv.date, start, end)).forEach((jv) => {
    const cust = data.customers.find((c) => (c.name || "").toLowerCase() === (jv.customer || "").toLowerCase());
    const tin = ((cust && cust.tin) || jv.customerTin || "").replace(/\D/g, "");
    const key = tin || `NOTIN:${(jv.customer || "").toLowerCase()}`;
    if (!groups.has(key)) {
      const isIndiv = cust && cust.type === "Individual";
      groups.set(key, {
        tin, partyName: isIndiv ? "" : ((cust && (cust.name || cust.registeredName)) || jv.customer || ""),
        surname: isIndiv ? cust.surname : "", firstName: isIndiv ? cust.firstName : "", middleName: isIndiv ? cust.middleName : "",
        address1: (cust && cust.address) || "", address2: "",
        exemptSales: 0, zeroRatedSales: 0, taxableSales: 0, outputVat: 0, sortKey: reliefPartySortKey(cust, jv.customer),
      });
    }
    const g = groups.get(key);
    g.hasCreditMemo = true;
    jv.cmLines.forEach((l) => {
      if (l.vatClass === "Exempt") g.exemptSales -= num(l.net);
      else if (l.vatClass === "Zero-Rated") g.zeroRatedSales -= num(l.net);
      else g.taxableSales -= num(l.net);
      g.outputVat -= num(l.vat);
    });
  });
  const rows = Array.from(groups.values()).map((g) => ({ ...g, exemptSales: round2(g.exemptSales), zeroRatedSales: round2(g.zeroRatedSales), taxableSales: round2(g.taxableSales), outputVat: round2(g.outputVat) }));
  rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || ""));
  return rows;
}

// Which SLSPI bucket a Purchase Journal row falls in, from its VAT Type's SLSPI Field. Shared by
// the SLP and the VAT Schedule so the two reports can never classify a purchase differently.
// A row with no VAT Type selected yet counts as "Services" (the SLP's long-standing default); a VAT
// Type with a blank SLSPI Field (e.g. "0% Non-VAT purchases") returns "" and lands in no bucket.
function purchaseSlspiField(data, r) {
  const vt = (data.vatTypes || []).find((v) => v.vatType === r.vatType);
  return vt ? (vt.slspiField || "") : "Services";
}

function buildSlpRowsFromPurchases(data, month, year) {
  const start = new Date(year, month - 1, 1), end = monthEnd(year, month - 1);
  const relevant = data.purchases.filter((r) => inRange(r.date, start, end));
  const groups = new Map();
  relevant.forEach((r) => {
    if (/^Importation/.test(purchaseSlspiField(data, r))) return; // importations are reported in the SLI, not the SLP
    const supp = data.suppliers.find((s) => (s.name || "").toLowerCase() === (r.supplier || "").toLowerCase());
    const tin = ((supp && supp.tin) || r.tin || "").replace(/\D/g, "");
    const cleanTin = tin;
    if (!cleanTin) return; // suppliers with no TIN are excluded from SLP
    const key = cleanTin;
    if (!groups.has(key)) {
      const isIndiv = supp && supp.type === "Individual";
      groups.set(key, {
        tin, partyName: isIndiv ? "" : ((supp && (supp.name || supp.registeredName)) || r.supplier || ""),
        surname: isIndiv ? supp.surname : "", firstName: isIndiv ? supp.firstName : "", middleName: isIndiv ? supp.middleName : "",
        address1: (supp && supp.address) || r.address || "", address2: "",
        vatExempt: 0, zeroRated: 0, services: 0, capitalGoods: 0, otherCapitalGoods: 0, inputVat: 0,
        sortKey: reliefPartySortKey(supp, r.supplier),
      });
    }
    const g = groups.get(key);
    g.inputVat += num(r.inputVat);
    const amt = round2(num(r.vatable) + num(r.nonvat));
    const slspiField = purchaseSlspiField(data, r);
    if (slspiField === "Capital goods") g.capitalGoods += amt;
    else if (slspiField === "Other than capital goods") g.otherCapitalGoods += amt;
    else if (slspiField === "Exempt") g.vatExempt += amt;
    else if (slspiField === "Zero-Rated") g.zeroRated += amt;
    else if (slspiField === "Services") g.services += amt;
    // a blank SLSPI field (e.g. "0% Non-VAT purchases") is intentionally excluded from all 5 SLP buckets
  });
  const rows = Array.from(groups.values()).map((g) => ({ ...g, vatExempt: round2(g.vatExempt), zeroRated: round2(g.zeroRated), services: round2(g.services), capitalGoods: round2(g.capitalGoods), otherCapitalGoods: round2(g.otherCapitalGoods), inputVat: round2(g.inputVat) }));
  rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || ""));
  return rows;
}

function buildSliRowsFromImportation(data, month, year) {
  const start = new Date(year, month - 1, 1), end = monthEnd(year, month - 1);
  const rows = (data.importation || []).filter((r) => inRange(r.date, start, end) && r.vatStatus !== "VAT not creditable").map((r) => ({
    importEntryNo: r.importEntryNo || "", assessmentDate: r.assessmentDate || "", suppliersName: r.supplier || "",
    importationDate: r.date || "", countryOrigin: r.countryOrigin || "", totalLandedCost: num(r.landedCost), otherCharges: num(r.otherCharges),
    exempt: 0, taxable: num(r.dutiableValue), vat: num(r.vatPaid), orNumber: r.orNo || "", vatPaymentDate: r.vatPaymentDate || "",
  }));
  rows.sort((a, b) => (a.suppliersName || "").localeCompare(b.suppliersName || ""));
  return rows;
}

// The expanded-withholding source rows shared by QAP and the EWT Schedule, so the two always agree:
//   - Purchase Journal rows with an ATC: tax base = vatable + nonvat
//   - Cash Disbursements rows with an ATC AND EWT > 0 (a disbursement can carry an ATC with ₱0 EWT if
//     the rate or amount is blank, which shouldn't count): tax base = amount
// EWT is always the row's actual `ewt`, never re-derived from a rate.
function ewtSourceRows(data) {
  const out = [];
  (data.purchases || []).forEach((r) => {
    if (!r.atc) return;
    out.push({ date: r.date, atc: r.atc, taxBase: round2(num(r.vatable) + num(r.nonvat)), ewt: num(r.ewt), rate: num(r.atcRate), source: "purchases", party: r.supplier, row: r });
  });
  (data.disbursements || []).forEach((r) => {
    if (!r.atc || !(num(r.ewt) > 0)) return;
    out.push({ date: r.date, atc: r.atc, taxBase: round2(num(r.amount)), ewt: num(r.ewt), rate: num(r.atcRate), source: "disbursements", party: r.vendor, row: r });
  });
  return out;
}

// QAP rows for one source of ewtSourceRows — one row per transaction, carrying its own actual date
// so no "relative month" guessing is needed like the old upload path required.
function buildQapRowsFromEwtSource(data, quarter, year, source) {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const rows = [];
  ewtSourceRows(data).forEach((e) => {
    if (e.source !== source) return;
    const d = parseAppDate(e.date);
    if (!d) return;
    const m = d.getMonth() + 1, y = d.getFullYear();
    if (y !== year || m < startMonth || m > endMonth) return;
    const supp = data.suppliers.find((s) => (s.name || "").toLowerCase() === (e.party || "").toLowerCase());
    const isIndiv = supp && supp.type === "Individual";
    const tin = ((supp && supp.tin) || e.row.tin || "").replace(/\D/g, "");
    rows.push({
      tin, branchCode: "0000",
      partyName: isIndiv ? "" : ((supp && (supp.name || supp.registeredName)) || e.party || ""),
      surname: isIndiv ? supp.surname : "", firstName: isIndiv ? supp.firstName : "", middleName: isIndiv ? supp.middleName : "",
      atc: e.atc, rate: ratePct(e.rate), taxBase: e.taxBase, ewt: e.ewt,
      monthInfo: { month: m, year: y, relative: false },
      sortKey: reliefPartySortKey(supp, e.party),
    });
  });
  rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || "") || a.monthInfo.month - b.monthInfo.month);
  return rows;
}
const buildQapRowsFromPurchases = (data, quarter, year) => buildQapRowsFromEwtSource(data, quarter, year, "purchases");
const buildQapRowsFromDisbursements = (data, quarter, year) => buildQapRowsFromEwtSource(data, quarter, year, "disbursements");
// All QAP rows for a quarter (purchases + disbursements), the same rows the EWT Schedule totals.
const buildQapRows = (data, quarter, year) => [...buildQapRowsFromPurchases(data, quarter, year), ...buildQapRowsFromDisbursements(data, quarter, year)];

// Cash Receipts entries with an ATC and a resulting CWT feed QAP too — the party here is looked
// up in Customers Master (not Suppliers), since "Received From" ties to a customer/payor.
function buildQapRowsFromReceipts(data, quarter, year) {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const rows = [];
  data.receipts.forEach((r) => {
    if (!r.atc || !(num(r.cwt) > 0)) return;
    const d = parseAppDate(r.date);
    if (!d) return;
    const m = d.getMonth() + 1, y = d.getFullYear();
    if (y !== year || m < startMonth || m > endMonth) return;
    const cust = data.customers.find((c) => (c.name || "").toLowerCase() === (r.from || "").toLowerCase());
    const isIndiv = cust && cust.type === "Individual";
    const tin = ((cust && cust.tin) || r.tin || "").replace(/\D/g, "");
    rows.push({
      tin, branchCode: "0000",
      partyName: isIndiv ? "" : ((cust && (cust.name || cust.registeredName)) || r.from || ""),
      surname: isIndiv ? cust.surname : "", firstName: isIndiv ? cust.firstName : "", middleName: isIndiv ? cust.middleName : "",
      atc: r.atc, rate: ratePct(r.atcRate), taxBase: round2(num(r.amount)), ewt: num(r.cwt),
      monthInfo: { month: m, year: y, relative: false },
      sortKey: reliefPartySortKey(cust, r.from),
    });
  });
  rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || "") || a.monthInfo.month - b.monthInfo.month);
  return rows;
}

// SAWT lists taxes withheld FROM this business — exactly the CWT recorded against Cash Receipts
// entries. Same source data as buildQapRowsFromReceipts, but keeps the natural "cwt" field name
// since that's what buildSawtRecord / the SAWT reports expect, and is scoped by month, not quarter.
// SAWT now sources from the 2307 Log — each entry there already carries its own snapshot of the
// customer's name parts and type, so no fresh Customers Master lookup is needed here.
function buildSawtRowsFromForm2307(data, month, year) {
  const start = new Date(year, month - 1, 1), end = monthEnd(year, month - 1);
  const rows = [];
  (data.form2307 || []).forEach((r) => {
    if (!(num(r.cwt) > 0)) return;
    if (!inRange(r.date, start, end)) return;
    const tin = normalizeTin(r.tin);
    if (!tin) return; // only transactions with BOTH a CWT and a TIN belong in SAWT
    const isIndiv = r.custType === "Individual";
    rows.push({
      tin, branchCode: "0000",
      partyName: isIndiv ? "" : (r.customerName || ""),
      surname: isIndiv ? (r.surname || "") : "", firstName: isIndiv ? (r.firstName || "") : "", middleName: isIndiv ? (r.middleName || "") : "",
      atc: r.atc, rate: ratePct(r.atcRate), taxBase: round2(num(r.incomePayment)), cwt: num(r.cwt),
      sortKey: (r.customerName || r.surname || "").toLowerCase(),
    });
  });
  rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || ""));
  return rows;
}

function SLSPIPage({ data }) {
  const [subMode, setSubMode] = useState("SLP");
  const [month, setMonth] = useState(1);
  const [year, setYear] = useState(2026);
  const cfg = SLSPI_CONFIG[subMode];

  const sourceRows = useMemo(() => {
    if (subMode === "SLP") return buildSlpRowsFromPurchases(data, month, year);
    if (subMode === "SLS") return buildSlsRowsFromSales(data, month, year);
    return buildSliRowsFromImportation(data, month, year);
  }, [data, subMode, month, year]);

  const filingDetails = useMemo(() => buildFilingDetails(data, { month, year, quarter: null, sawtFormType: null }), [data, month, year]);
  const record = sourceRows.length ? buildSlspiRecord(subMode, filingDetails, sourceRows) : null;
  const reportExport = useReportExport(
    () => downloadSlspiPdfReport(subMode, data, sourceRows, month, year),
    () => downloadSlspiExcelReport(subMode, data, sourceRows, month, year)
  );

  const sourceLabel = subMode === "SLP" ? "Purchase Journal" : subMode === "SLS" ? "Sales Journal" : "Importation Ledger";
  const previewName = (r) => subMode === "SLI" ? r.suppliersName : (r.partyName || [r.surname, r.firstName, r.middleName].filter(Boolean).join(" "));
  const previewTin = (r) => subMode === "SLI" ? "" : (r.tin ? reliefFormatTIN(r.tin) : "— no TIN —");
  const previewAmt = (r) => subMode === "SLP" ? r.inputVat : subMode === "SLS" ? r.outputVat : r.vat;
  // SLS netting checks: month net negative but quarter positive → offset; quarter negative → warning.
  const slsQuarter = useMemo(() => {
    if (subMode !== "SLS") return null;
    const q0 = Math.floor((month - 1) / 3) * 3 + 1;
    const qTot = new Map();
    [q0, q0 + 1, q0 + 2].forEach((m) => buildSlsRowsFromSales(data, m, year).forEach((r) => {
      const k = r.tin || r.partyName; const t = qTot.get(k) || 0;
      qTot.set(k, round2(t + r.taxableSales + r.exemptSales + r.zeroRatedSales));
    }));
    const by = aggregateVatByYear(data).get(year);
    const vm = by ? by[month - 1] : null;
    const qv = by ? [q0, q0 + 1, q0 + 2].reduce((a, m) => ({ out: a.out + by[m - 1].outputVat, sales: a.sales + by[m - 1].vatable + by[m - 1].exempt + by[m - 1].zeroRated }), { out: 0, sales: 0 }) : { out: 0, sales: 0 };
    const qSls = [q0, q0 + 1, q0 + 2].reduce((a, m) => { buildSlsRowsFromSales(data, m, year).forEach((r) => { a.out += r.outputVat; a.sales += r.taxableSales + r.exemptSales + r.zeroRatedSales; }); return a; }, { out: 0, sales: 0 });
    const drafts = (data.creditMemos || []).filter((cm) => cmStatus(data, cm) === "Draft" && inRange(cm.date, new Date(year, q0 - 1, 1), monthEnd(year, q0 + 1)));
    return { qTot, q: Math.floor((month - 1) / 3) + 1, vatMonthOut: vm ? round2(vm.outputVat) : 0, vatQOut: round2(qv.out), slsQOut: round2(qSls.out), vatQSales: round2(qv.sales), slsQSales: round2(qSls.sales), drafts };
  }, [data, subMode, month, year]);
  const slsBadge = (r) => {
    if (!slsQuarter) return null;
    const net = round2(r.taxableSales + r.exemptSales + r.zeroRatedSales);
    const qn = slsQuarter.qTot.get(r.tin || r.partyName) || 0;
    if (qn < -0.005) return <span className="td-tag ewt-tag-warn" title={`Net negative — credit memo exceeds this customer's sales for Q${slsQuarter.q}. Validate the DAT in the BIR validation module before filing.`}>Quarter net negative</span>;
    if (net < -0.005) return <span className="td-tag reclass">Month net negative, offset in quarter</span>;
    return r.hasCreditMemo ? <span className="td-tag system">Net of credit memo</span> : null;
  };

  return (
    <div>
      <SectionHeader icon={FileText} title="SLSPI" subtitle="Summary List of Sales, Purchases & Importation — auto-sourced from your journals, generates the .dat file for BIR eSubmission." />
      <div className="rc-mode-picker">
        {["SLP","SLS","SLI"].map((m) => (
          <button key={m} className={"rc-mode-btn" + (subMode === m ? " active" : "")} onClick={() => setSubMode(m)}>
            <div className="rc-mode-title">{m}</div>
            <div className="rc-mode-sub">{SLSPI_CONFIG[m].title}</div>
          </button>
        ))}
      </div>
      <ReliefCompanyWarning filingDetails={filingDetails} needAddr />
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Return Month"><Field type="select" options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} value={month} onChange={(v) => setMonth(Number(v))} /></LabeledField>
          <LabeledField label="Return Year"><Field type="select" options={getAvailableYears(data)} value={year} onChange={(v) => setYear(Number(v))} /></LabeledField>
        </div>
      </div>

      {slsQuarter && slsQuarter.drafts.length > 0 && <div className="pc-hint"><Info size={13} /> {slsQuarter.drafts.length} draft credit memo{slsQuarter.drafts.length === 1 ? " is" : "s are"} dated in Q{slsQuarter.q} {year} and not in the SLS until posted.</div>}
      {slsQuarter && (() => {
        const ok = Math.abs(slsQuarter.slsQOut - slsQuarter.vatQOut) < 0.01 && Math.abs(slsQuarter.slsQSales - slsQuarter.vatQSales) < 0.01;
        return <div className={"vs-check " + (ok ? "ok" : "warn")} style={{ marginTop: 0, marginBottom: 14 }}>
          <div className="vs-check-head">{ok ? <Check size={14} /> : <Info size={14} />} SLS (net of credit memos) vs VAT Schedule — Q{slsQuarter.q} {year}</div>
          <div>Sales: SLS {fmtPlain(slsQuarter.slsQSales)} · VAT Schedule {fmtPlain(slsQuarter.vatQSales)} — Output VAT: SLS {fmtPlain(slsQuarter.slsQOut)} · VAT Schedule {fmtPlain(slsQuarter.vatQOut)}</div>
        </div>;
      })()}
      {sourceRows.length === 0 ? (
        <div className="empty-panel">No {sourceLabel.toLowerCase()} entries found for {MONTHS[month - 1]} {year}.</div>
      ) : (
        <>
          <div className="kpi-row">
            <div className="kpi-card"><div className="kpi-label">Payees (from {sourceLabel})</div><div className="kpi-value">{sourceRows.length}</div></div>
            <div className="kpi-card"><div className="kpi-label">Return Period</div><div className="kpi-value" style={{ fontSize: 16 }}>{record ? record.returnPeriod : "—"}</div></div>
            <div className="kpi-card"><div className="kpi-label">{record ? record.totalLabel : ""}</div><div className="kpi-value">{record ? fmt(record.totalVal) : "—"}</div></div>
          </div>
          <div className="ledger-wrap">
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead><tr><th>Payee (alphabetical)</th><th>TIN</th><th className="num-head">{subMode === "SLP" ? "Input VAT" : subMode === "SLS" ? "Output VAT" : "VAT"}</th></tr></thead>
                <tbody>
                  {sourceRows.map((r, i) => (
                    <tr key={i}><td>{previewName(r) || "—"} {subMode === "SLS" && slsBadge(r)}</td><td>{previewTin(r)}</td><td className="num">{fmt(previewAmt(r))}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={2} className="totals-label">Total — {sourceRows.length} payee{sourceRows.length === 1 ? "" : "s"}</td>
                  <td className="num">{fmt(round2(sourceRows.reduce((s, r) => s + num(previewAmt(r)), 0)))}</td>
                </tr></tfoot>
              </table>
            </div>
          </div>
          {record && (
            <div className="ledger-wrap"><div className="table-toolbar">
              <AddRowBtn onClick={() => downloadDatFile(record)}>Download .dat file</AddRowBtn>
              <div className="header-actions">
                <button className="io-btn" onClick={reportExport.exportExcel}><FileDown size={13} /> Excel Report</button>
                <button className="io-btn" onClick={reportExport.exportPDF}><FileDown size={13} /> PDF Report</button>
              </div>
            </div></div>
          )}
          <ExportStatus status={reportExport.status} />
        </>
      )}
      <div className="rc-warn">
        {subMode === "SLP" && "Rows are pulled from the Purchase Journal for the selected month, grouped and summed by supplier (matched against the Suppliers Master by TIN when possible). Suppliers with no TIN on file are excluded from SLP, per BIR requirements. "}
        {subMode === "SLS" && "Rows are pulled from the Sales Journal for the selected month, grouped and summed by customer (matched against the Customers Master by TIN when possible). Customers with no TIN are still included. "}
        {subMode === "SLI" && "Rows are pulled from the Importation Ledger for the selected month, one row per import entry (not aggregated, since each entry has its own Import Entry No. and OR No.). "}
        Listed alphabetically. {cfg.note}
      </div>
    </div>
  );
}

// Preview consolidation: one line per payee per ATC, with the tax base and tax withheld split into
// the three months of the quarter. (The .dat / PDF / Excel outputs are built separately.)
function consolidateQapPreview(rows, quarter) {
  const startIdx = QUARTERS[quarter - 1].months[0];
  const map = new Map();
  rows.forEach((r) => {
    const name = r.partyName || [r.surname, r.firstName, r.middleName].filter(Boolean).join(" ");
    const key = `${r.tin || "NOTIN:" + name.toLowerCase()}|${r.atc}`;
    if (!map.has(key)) map.set(key, { key, name, tin: r.tin, atc: r.atc, rate: r.rate, base: [0, 0, 0], ewt: [0, 0, 0], count: 0 });
    const g = map.get(key);
    const slot = Math.min(2, Math.max(0, (r.monthInfo.month - 1) - startIdx));
    g.base[slot] += r.taxBase; g.ewt[slot] += r.ewt; g.count += 1;
    if (!g.rate) g.rate = r.rate;
  });
  return [...map.values()].map((g) => ({ ...g, base: g.base.map(round2), ewt: g.ewt.map(round2),
    totalBase: round2(g.base[0] + g.base[1] + g.base[2]), totalEwt: round2(g.ewt[0] + g.ewt[1] + g.ewt[2]) }));
}

function QAPPage({ data, setData }) {
  const [quarter, setQuarter] = useState(1);
  const [year, setYear] = useState(2026);

  const allRows = useMemo(() => {
    // EWT withheld BY the company only. Cash Receipts CWT is tax withheld FROM the company (it belongs
    // in the SAWT), so it is not part of the QAP / 1601-EQ.
    const rows = buildQapRows(data, quarter, year);
    rows.sort((a, b) => (a.sortKey || "").localeCompare(b.sortKey || "") || a.monthInfo.month - b.monthInfo.month);
    return rows;
  }, [data, quarter, year]);
  const filingDetails = useMemo(() => buildFilingDetails(data, { month: null, year, quarter, sawtFormType: null }), [data, year, quarter]);
  const groups = allRows.length ? buildQapGroups(filingDetails, allRows) : [];
  const preview = useMemo(() => consolidateQapPreview(allRows, quarter), [allRows, quarter]);
  const qMonths = QUARTERS[quarter - 1].months.map((m) => MONTHS[m]);
  const sumCol = (fn) => round2(preview.reduce((t, g) => t + fn(g), 0));
  const [dlStatus, setDlStatus] = useState(null);

  const onDownload = async () => {
    setDlStatus({ type: "pending", text: "Building ZIP…" });
    try { await downloadQapZip(groups, filingDetails); if (setData) saveQapSnapshot(setData, data, quarter, year); setDlStatus({ type: "success", text: `Downloaded ${groups.length} file(s) in a ZIP. The EWT Schedule now reconciles against this QAP.` }); }
    catch (e) { setDlStatus({ type: "error", text: "Couldn't build the ZIP — check your connection and try again." }); }
    setTimeout(() => setDlStatus(null), 5000);
  };
  // Generating the QAP (DAT, Excel or PDF) stores a snapshot the EWT Schedule reconciles against.
  const reportExport = useReportExport(
    async () => { await downloadQapPdfReport(data, allRows, quarter, year); if (setData) saveQapSnapshot(setData, data, quarter, year); },
    async () => { await downloadQapExcelReport(data, allRows, quarter, year); if (setData) saveQapSnapshot(setData, data, quarter, year); }
  );
  const snap = (data.qapSnapshots || {})[`${year}-Q${quarter}`];

  return (
    <div>
      <SectionHeader icon={FileText} title="QAP" subtitle="Quarterly Alphalist of Payees (BIR Form 1601-EQ attachment) — auto-sourced from ATC-tagged Purchase Journal and Cash Disbursements entries. Cash Receipts CWT (tax withheld from the company) goes to the SAWT, not here." />
      <ReliefCompanyWarning filingDetails={filingDetails} needAddr={false} />
      <div className="pc-hint"><Info size={13} /> {snap ? `Last generated ${new Date(snap.generatedAt).toLocaleString("en-US")} by ${snap.by || "—"}. The EWT Schedule reconciles against that copy.` : "Not generated yet for this quarter. Downloading the DAT, Excel or PDF stores the copy the EWT Schedule reconciles against."}</div>
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="Quarter"><Field type="select" options={QUARTERS.map((q, i) => ({ value: i + 1, label: q.label }))} value={quarter} onChange={(v) => setQuarter(Number(v))} /></LabeledField>
          <LabeledField label="Year"><Field type="select" options={getAvailableYears(data)} value={year} onChange={(v) => setYear(Number(v))} /></LabeledField>
        </div>
      </div>
      {allRows.length === 0 ? (
        <div className="empty-panel">No ATC-tagged transactions found for {QUARTERS[quarter - 1].label}, {year}. Set an ATC code on the relevant rows in the Purchase Journal or Cash Disbursements (with a resulting EWT) to have them appear here.</div>
      ) : (
        <>
          <div className="ledger-wrap">
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead>
                  <tr>
                    <th rowSpan={2}>Payee (alphabetical)</th><th rowSpan={2}>TIN</th><th rowSpan={2}>ATC</th><th rowSpan={2} className="num-head">Rate</th>
                    {qMonths.map((m) => <th key={m} colSpan={2} className="num-head" style={{ textAlign: "center" }}>{m}</th>)}
                    <th colSpan={2} className="num-head" style={{ textAlign: "center" }}>Quarter Total</th>
                  </tr>
                  <tr>
                    {[...qMonths, "Total"].map((m) => <React.Fragment key={m}><th className="num-head">Tax Base</th><th className="num-head">EWT</th></React.Fragment>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((g) => (
                    <tr key={g.key}>
                      <td>{g.name || "—"}</td>
                      <td>{g.tin ? reliefFormatTIN(g.tin) : "— no TIN —"}</td>
                      <td>{g.atc}</td>
                      <td className="num">{fmtPlain(g.rate)}%</td>
                      {[0, 1, 2].map((i) => <React.Fragment key={i}><td className="num">{g.base[i] ? fmt(g.base[i]) : "—"}</td><td className="num">{g.ewt[i] ? fmt(g.ewt[i]) : "—"}</td></React.Fragment>)}
                      <td className="num" style={{ fontWeight: 600 }}>{fmt(g.totalBase)}</td>
                      <td className="num" style={{ fontWeight: 600 }}>{fmt(g.totalEwt)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={4} className="totals-label">Total — {preview.length} payee/ATC line{preview.length === 1 ? "" : "s"} ({allRows.length} transaction{allRows.length === 1 ? "" : "s"})</td>
                  {[0, 1, 2].map((i) => <React.Fragment key={i}><td className="num">{fmt(sumCol((g) => g.base[i]))}</td><td className="num">{fmt(sumCol((g) => g.ewt[i]))}</td></React.Fragment>)}
                  <td className="num">{fmt(sumCol((g) => g.totalBase))}</td>
                  <td className="num">{fmt(sumCol((g) => g.totalEwt))}</td>
                </tr></tfoot>
              </table>
            </div>
          </div>
          <div className="kpi-row">
            <div className="kpi-card"><div className="kpi-label">Files</div><div className="kpi-value">{groups.length}</div></div>
            <div className="kpi-card"><div className="kpi-label">Total Records</div><div className="kpi-value">{groups.reduce((s, g) => s + g.dRows.length, 0)}</div></div>
            <div className="kpi-card"><div className="kpi-label">Total EWT</div><div className="kpi-value">{fmt(groups.reduce((s, g) => s + g.totals.ewt, 0))}</div></div>
          </div>
          <ExportStatus status={dlStatus} />
          <div className="ledger-wrap"><div className="table-toolbar">
            <AddRowBtn onClick={onDownload}>Download {groups.length} .dat file{groups.length > 1 ? "s" : ""} (.zip)</AddRowBtn>
            <div className="header-actions">
              <button className="io-btn" onClick={reportExport.exportExcel}><FileDown size={13} /> Excel Report</button>
              <button className="io-btn" onClick={reportExport.exportPDF}><FileDown size={13} /> PDF Report</button>
            </div>
          </div></div>
          <ExportStatus status={reportExport.status} />
        </>
      )}
      <div className="rc-warn">Rows are pulled from the Purchase Journal and Cash Disbursements for the selected quarter — any transaction with an ATC code (and a resulting EWT greater than zero) feeds QAP automatically, grouped by the transaction's actual month within the quarter. Text fields are quoted only when non-blank; per-row branch codes default to 0000 unless set on the Supplier/Customer. Always run each file through the BIR Alphalist Validation Module before submitting.</div>
    </div>
  );
}

function SAWTPage({ data }) {
  const [month, setMonth] = useState(1);
  const [year, setYear] = useState(2026);
  const [formType, setFormType] = useState("1702Q");

  const sourceRows = useMemo(() => buildSawtRowsFromForm2307(data, month, year), [data, month, year]);
  const filingDetails = useMemo(() => buildFilingDetails(data, { month, year, quarter: null, sawtFormType: formType }), [data, month, year, formType]);
  const record = sourceRows.length ? buildSawtRecord(filingDetails, sourceRows) : null;
  const reportExport = useReportExport(
    () => downloadSawtPdfReport(data, sourceRows, month, year, formType),
    () => downloadSawtExcelReport(data, sourceRows, month, year, formType)
  );

  return (
    <div>
      <SectionHeader icon={FileText} title="SAWT" subtitle="Summary Alphalist of Withholding Tax — auto-sourced from Creditable Withholding Taxes entries with CWT withheld from you." />
      <ReliefCompanyWarning filingDetails={filingDetails} needAddr={false} />
      <div className="form-card">
        <div className="form-grid">
          <LabeledField label="SAWT Form Type"><Field type="select" options={[{ value: "1702Q", label: "1702Q — Non-Individual, Quarterly" }, { value: "1701", label: "1701 — Individual, Annual" }, { value: "1701Q", label: "1701Q — Individual, Quarterly" }]} value={formType} onChange={setFormType} /></LabeledField>
          <LabeledField label="Return Month"><Field type="select" options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} value={month} onChange={(v) => setMonth(Number(v))} /></LabeledField>
          <LabeledField label="Return Year"><Field type="select" options={getAvailableYears(data)} value={year} onChange={(v) => setYear(Number(v))} /></LabeledField>
        </div>
      </div>
      {sourceRows.length === 0 ? (
        <div className="empty-panel">No Creditable Withholding Taxes entries with both a CWT and a TIN found for {MONTHS[month - 1]}, {year}. Add an entry in the Creditable Withholding Taxes tab — it needs a TIN and a resulting CWT greater than zero to appear here.</div>
      ) : (
        <>
          <div className="ledger-wrap">
            <div className="table-scroll">
              <table className="ledger-table report-table">
                <thead><tr><th>Payor (alphabetical)</th><th>ATC</th><th className="num-head">Tax Base</th><th className="num-head">CWT</th></tr></thead>
                <tbody>
                  {sourceRows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.partyName || [r.surname, r.firstName, r.middleName].filter(Boolean).join(" ") || "—"}</td>
                      <td>{r.atc}</td>
                      <td className="num">{fmt(r.taxBase)}</td>
                      <td className="num">{fmt(r.cwt)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={2} className="totals-label">Total — {sourceRows.length} payee{sourceRows.length === 1 ? "" : "s"}</td>
                  <td className="num">{fmt(round2(sourceRows.reduce((s, r) => s + r.taxBase, 0)))}</td>
                  <td className="num">{fmt(round2(sourceRows.reduce((s, r) => s + r.cwt, 0)))}</td>
                </tr></tfoot>
              </table>
            </div>
          </div>
          <div className="kpi-row">
            <div className="kpi-card"><div className="kpi-label">Records</div><div className="kpi-value">{record.dRows.length}</div></div>
            <div className="kpi-card"><div className="kpi-label">Return Period</div><div className="kpi-value" style={{ fontSize: 16 }}>{record.returnPeriod}</div></div>
            <div className="kpi-card"><div className="kpi-label">Total CWT</div><div className="kpi-value">{fmt(record.totals.cwt)}</div></div>
          </div>
          <div className="ledger-wrap"><div className="table-toolbar">
            <AddRowBtn onClick={() => downloadDatFile(record)}>Download .dat file</AddRowBtn>
            <div className="header-actions">
              <button className="io-btn" onClick={reportExport.exportExcel}><FileDown size={13} /> Excel Report</button>
              <button className="io-btn" onClick={reportExport.exportPDF}><FileDown size={13} /> PDF Report</button>
            </div>
          </div></div>
          <ExportStatus status={reportExport.status} />
        </>
      )}
      <div className="rc-warn">Rows are pulled from Creditable Withholding Taxes for the selected month — an entry feeds SAWT only when it has both a CWT greater than zero and a TIN, sorted alphabetically. Tax base is the Income Payment amount as entered there, used as-is (no VAT adjustment). 1702Q (non-individual, quarterly) follows a confirmed pattern. 1701 (individual, annual) uses selective quoting. 1701Q (individual, quarterly) is inferred from 1701's pattern and not independently confirmed — always run it through the BIR Alphalist Validation Module before submitting.</div>
    </div>
  );
}

/* ============================== STYLES ============================== */

function Style() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');
      ${themeTokenCss()}
      body { background: var(--bg-app); color: var(--text-primary); }

      .ph-books {
        /* Legacy names, now aliases of the theme tokens (src/theme.js). */
        --paper: var(--bg-app);
        --paper-deep: var(--table-header-bg);
        --ink: var(--text-primary);
        --ink-soft: var(--text-secondary);
        --line: var(--border-strong);
        --line-soft: var(--border);
        --green: var(--accent);
        --green-deep: var(--text-heading);
        --gold: var(--accent);
        --red: var(--negative);
        --white: var(--bg-surface);
        font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif;
        color: var(--ink);
        background: var(--paper);
        display: flex;
        height: 100vh;
        height: 100dvh;
        width: 100%;
        overflow: hidden;
        position: relative;
      }
      html, body, #root { height: 100%; margin: 0; }
      .ph-books * { box-sizing: border-box; }
      .ph-books.boot { align-items: center; justify-content: center; min-height: 480px; }
      .boot-card { font-family: 'Fraunces', serif; font-size: 18px; color: var(--green-deep); }

      /* Sidebar */
      .sidebar {
        width: 208px; flex-shrink: 0; background: var(--sidebar-bg);
        color: var(--sidebar-text); display: flex; flex-direction: column; height: 100%; min-height: 0;
      }
      .brand { display: flex; align-items: center; gap: 10px; padding: 20px 18px 16px; border-bottom: 1px solid var(--sidebar-border); color: var(--sidebar-text-strong); }
      .brand-mark { width: 34px; height: 34px; border-radius: 8px; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; }
      .brand-mark svg { display: block; border-radius: 8px; }
      .brand-title { font-family: 'Fraunces', serif; font-weight: 600; font-size: 16px; letter-spacing: 0.2px; }
      .brand-sub { font-size: 11px; color: var(--sidebar-text); margin-top: 1px; }
      .nav-close { display: none; background: none; border: none; color: var(--sidebar-text-strong); margin-left: auto; cursor: pointer; }
      nav { flex: 1; overflow-y: auto; padding: 14px 10px; }
      .nav-group { margin-bottom: 16px; }
      .nav-group-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.09em; color: var(--sidebar-text); opacity: 0.7; padding: 4px 10px 6px; font-weight: 600; }
      .nav-item { width: 100%; display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 7px; background: none; border: none; border-left: 3px solid transparent; color: var(--sidebar-text); font-size: 13px; text-align: left; cursor: pointer; margin-bottom: 2px; transition: background 0.12s ease; }
      .nav-item:hover { background: var(--sidebar-hover-bg); }
      .nav-item.active { background: var(--sidebar-active-bg); border-left-color: var(--accent); color: var(--sidebar-text-strong); font-weight: 500; }
      .sidebar-foot { padding: 12px 16px 16px; border-top: 1px solid var(--sidebar-border); }
      .backup-row { display: flex; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
      .backup-msg { font-size: 11px; color: var(--sidebar-text); background: var(--sidebar-hover-bg); border-radius: 5px; padding: 6px 8px; margin-bottom: 8px; }
      .backup-msg.error { color: #FFC9C0; background: rgba(220,90,70,0.18); } /* sidebar is dark in both themes */
      .backup-row .ghost-btn { flex: 1; justify-content: center; }
      .save-indicator { font-size: 11px; color: var(--sidebar-text); margin-bottom: 8px; }
      .backup-hint { font-size: 10.5px; color: var(--sidebar-text); margin-bottom: 6px; line-height: 1.4; }
      .ghost-btn { display: inline-flex; align-items: center; gap: 6px; background: none; border: 1px solid rgba(255,255,255,0.25); color: var(--sidebar-text); font-size: 11.5px; padding: 6px 10px; border-radius: 6px; cursor: pointer; }
      .ghost-btn:hover { background: rgba(255,255,255,0.08); }
      .settings-tab { margin-bottom: 0; }

      /* Settings page */
      .settings-section { border: 1px solid var(--line); border-radius: 10px; background: var(--white); padding: 18px 20px; margin-bottom: 16px; max-width: 640px; }
      .settings-section-head h3 { font-family: 'Fraunces', serif; font-size: 15px; font-weight: 600; color: var(--green-deep); margin: 0 0 4px; }
      .settings-section-head p { font-size: 12.5px; color: var(--ink-soft); margin: 0 0 14px; line-height: 1.5; }
      .settings-actions { display: flex; flex-wrap: wrap; gap: 10px; }
      .settings-btn { display: inline-flex; align-items: center; gap: 7px; background: var(--white); border: 1px solid var(--line); color: var(--ink); font-size: 13px; font-weight: 500; padding: 9px 14px; border-radius: 7px; cursor: pointer; }
      .settings-btn:hover { background: var(--paper-deep); border-color: var(--green); }
      .settings-btn:disabled { opacity: .5; cursor: default; background: var(--white); border-color: var(--line); }
      .lock-status { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--ink); margin-bottom: 12px; }
      .lock-notice { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 0 20px 12px; padding: 9px 12px; border-radius: 7px; background: var(--danger-bg); border: 1px solid var(--danger-border); color: var(--danger-text); font-size: 12.5px; line-height: 1.45; }
      .lock-toast { position: fixed; right: 20px; bottom: 20px; z-index: 1000; max-width: 440px; display: flex; align-items: flex-start; gap: 9px; padding: 12px 14px; border-radius: 9px; background: var(--danger-bg); border: 1px solid var(--danger-border); color: var(--danger-text); font-size: 13px; line-height: 1.45; box-shadow: 0 6px 24px rgba(0,0,0,.12); }
      .lock-toast svg { flex-shrink: 0; margin-top: 2px; }
      @media (max-width: 600px) { .lock-toast { left: 16px; right: 16px; max-width: none; } }
      .settings-btn.danger { color: var(--red); border-color: var(--danger-border); }
      .settings-btn.danger:hover { background: var(--danger-bg); border-color: var(--red); }
      .content .backup-msg { margin-top: 12px; font-size: 12.5px; color: var(--green-deep); background: var(--paper-deep); border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; }
      .content .backup-msg.error { color: var(--danger-text); background: var(--danger-bg); border-color: var(--danger-border); }

      /* Client switcher (sidebar, above nav) */
      .client-switch-wrap { padding: 12px 14px; border-bottom: 1px solid var(--sidebar-border); display: flex; flex-direction: column; gap: 7px; }
      .client-switch-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.09em; color: var(--sidebar-text); font-weight: 600; }
      .client-switch-row { display: flex; gap: 6px; align-items: center; }
      .io-select { flex: 1; min-width: 0; background: rgba(255,255,255,0.10); color: #FFFFFF; border: 1px solid rgba(255,255,255,0.25); border-radius: 6px; padding: 7px 8px; font-size: 12.5px; font-family: inherit; cursor: pointer; }
      .io-select option { color: var(--text-primary); background: var(--bg-surface-raised); }
      .client-add-btn { flex-shrink: 0; width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.25); border-radius: 6px; color: var(--sidebar-text-strong); cursor: pointer; }
      .client-add-btn:hover { background: rgba(255,255,255,0.20); }
      .qf-hint { font-size: 11.5px; color: var(--ink-soft); line-height: 1.45; grid-column: 1 / -1; margin-top: 2px; }

      .scrim { display: none; }

      /* Main */
      .main { flex: 1; min-width: 0; height: 100%; display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; }
      .topbar { display: none; align-items: center; gap: 10px; padding: 12px 16px; background: var(--white); border-bottom: 1px solid var(--line-soft); position: sticky; top: 0; z-index: 5; }
      .nav-open { background: none; border: none; cursor: pointer; color: var(--green-deep); }
      .topbar-title { font-family: 'Fraunces', serif; font-weight: 600; font-size: 14px; }
      .topbar-tin { font-size: 11px; color: var(--ink-soft); margin-left: auto; font-family: 'IBM Plex Mono', monospace; }
      .content { padding: 20px 24px 20px; width: 100%; flex: 1 0 auto; }
      @media (max-width: 1279px) { .content { padding: 16px 16px 16px; } }
      /* Pages built around a journal/master table fill the window: the table body scrolls inside its card,
         header and totals rows stay pinned, so the page itself doesn't scroll. */
      .content:has(> div > .ledger-wrap) { height: 100%; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
      .content:has(> div > .ledger-wrap) > div { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
      .content:has(> div > .ledger-wrap) > div > * { flex-shrink: 0; }
      .content:has(> div > .ledger-wrap) > div > .ledger-wrap { flex: 1 1 auto; flex-shrink: 1; min-height: 260px; display: flex; flex-direction: column; margin-bottom: 0; }
      .ledger-wrap > .table-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; }
      .table-scroll tfoot td { position: sticky; bottom: 0; z-index: 2; }
      .ledger-table td input.ledger-field:not(.num) { text-overflow: ellipsis; }

      .section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
      .section-icon { width: 38px; height: 38px; border-radius: 9px; background: var(--paper-deep); border: 1px solid var(--line); color: var(--green); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .section-head h1 { font-family: 'Fraunces', serif; font-size: 22px; font-weight: 600; margin: 0 0 4px; color: var(--green-deep); }
      .section-head p { font-size: 13px; color: var(--ink-soft); margin: 0; max-width: 560px; line-height: 1.5; }

      .callout { display: flex; align-items: center; gap: 14px; background: var(--white); border: 1px solid var(--line); border-left: 3px solid var(--gold); border-radius: 8px; padding: 14px 16px; margin-bottom: 24px; }
      .callout svg { color: var(--gold); flex-shrink: 0; }
      .callout-title { font-weight: 600; font-size: 13.5px; }
      .callout-body { font-size: 12.5px; color: var(--ink-soft); margin-top: 2px; }
      .primary-btn { margin-left: auto; background: var(--accent); color: var(--accent-contrast); border: none; padding: 9px 16px; border-radius: 7px; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
      .primary-btn:hover { background: var(--accent-hover); }
      .primary-btn.danger { background: var(--negative); color: var(--accent-contrast); }
      .primary-btn.danger:hover { filter: brightness(0.9); }
      .primary-btn:disabled { background: var(--line); color: var(--ink-soft); cursor: default; }
      .primary-btn:disabled:hover { background: var(--line); }

      /* Company Details — explicit Save */
      .company-save-bar { display: flex; align-items: center; justify-content: flex-end; gap: 14px; margin-top: 22px; }
      .company-save-bar .primary-btn { margin-left: 0; }
      .save-confirm { display: inline-flex; align-items: center; gap: 5px; color: var(--green); font-size: 13px; font-weight: 600; }
      .save-pending-note { font-size: 12px; color: var(--ink-soft); }
      .signature-upload { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

      .confirm-box { max-width: 420px; }
      .confirm-body p { margin: 0; font-size: 13px; color: var(--ink); line-height: 1.55; }

      .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .io-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .io-btn { display: inline-flex; align-items: center; gap: 6px; background: var(--white); border: 1px solid var(--line); color: var(--green-deep); font-size: 12px; font-weight: 500; padding: 7px 12px; border-radius: 7px; cursor: pointer; white-space: nowrap; }
      .io-btn:hover { background: var(--paper-deep); border-color: var(--green); }
      .io-btn.danger { color: var(--red); }
      .io-btn.danger:hover { background: var(--danger-bg); border-color: var(--red); }
      .io-btn.accent { background: var(--accent); color: var(--accent-contrast); border-color: var(--accent); }
      .io-btn.accent:hover { background: var(--accent-hover); }
      .io-select { background: var(--white); border: 1px solid var(--line); color: var(--ink); font-size: 12px; padding: 7px 10px; border-radius: 7px; }
      .period-filter-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .row-check { width: 15px; height: 15px; accent-color: var(--green); cursor: pointer; }
      tr.row-selected, .jv-card.row-selected { background: var(--paper-deep); }
      .selection-bar { display: flex; align-items: center; gap: 12px; background: var(--paper-deep); border: 1px solid var(--line); border-left: 3px solid var(--green); border-radius: 8px; padding: 9px 14px; margin-bottom: 10px; font-size: 12.5px; color: var(--green-deep); font-weight: 500; flex-wrap: wrap; }
      .selection-actions { display: flex; gap: 8px; margin-left: 4px; flex-wrap: wrap; }
      .selection-bar > .io-btn { margin-left: auto; }
      .gj-filter-bar { justify-content: space-between; }
      .gj-select-all { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-soft); cursor: pointer; }
      .qf-row { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; }
      .qf-check { display: flex; align-items: center; gap: 7px; font-size: 12.5px; min-width: 170px; color: var(--ink); }
      .qf-check input { width: 15px; height: 15px; accent-color: var(--green); cursor: pointer; }
      .qf-row .ledger-field, .qf-row select { flex: 1; border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; }
      .qf-hint { grid-column: 1 / -1; font-size: 11.5px; color: var(--ink-soft); background: var(--paper-deep); border-radius: 6px; padding: 8px 10px; }
      .qf-error { grid-column: 1 / -1; font-size: 12px; color: var(--red); background: var(--danger-bg); border: 1px solid var(--danger-border); border-radius: 6px; padding: 8px 10px; }

      .td-controls { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; }
      .td-field { display: flex; flex-direction: column; gap: 5px; min-width: 260px; }
      .td-field label { font-size: 11.5px; color: var(--ink-soft); font-weight: 500; }
      .td-field .ledger-field { border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; }
      .td-kpi-row { margin-bottom: 16px; }
      .td-export { margin-left: auto; }
      .spin { animation: haki-spin 0.9s linear infinite; }
      @keyframes haki-spin { to { transform: rotate(360deg); } }
      .td-locked { opacity: 0.5; font-size: 12px; }
      .td-tag { font-size: 10.5px; padding: 3px 8px; border-radius: 20px; font-weight: 600; }
      .td-tag.reclass { background: var(--accent-soft); color: var(--green-deep); }
      .td-tag.system { background: var(--paper-deep); color: var(--ink-soft); }
      .vs-scroll { max-height: 72vh; overflow: auto; }
      .vs-table { font-size: 11.5px; }
      .vs-table th, .vs-table td { white-space: nowrap; }
      .vs-table thead { position: sticky; top: 0; z-index: 3; }
      .vs-table thead th { position: static; padding: 6px 8px; font-size: 10.5px; text-align: center; border: 1px solid var(--line); }
      .vs-table thead th.num-head { text-align: center; }
      .vs-table thead th.vs-wrap { white-space: normal; min-width: 96px; }
      .vs-table thead .vs-grp-sales { background: var(--grp-sales); }
      .vs-table thead .vs-grp-purch { background: var(--grp-purch); }
      .vs-table thead .vs-grp-cap { background: var(--grp-cap); }
      .vs-table tbody td { padding: 5px 8px; color: var(--ink); border-right: 1px solid var(--line-soft); }
      .vs-table tbody td.num { min-width: 104px; }
      .vs-table .vs-sticky { position: sticky; left: 0; z-index: 2; background: var(--white); font-weight: 500; min-width: 120px; border-right: 1px solid var(--line); }
      .vs-table thead th.vs-sticky { position: sticky; left: 0; z-index: 4; background: var(--paper-deep); }
      .vs-table tbody tr.vs-quarter td { background: var(--hl-quarter-bg); font-weight: 600; color: var(--hl-quarter-text); }
      .vs-table tbody tr.vs-total td { background: var(--hl-total-bg); font-weight: 700; color: var(--hl-total-text); border-top: 2px solid var(--hl-total-border); }
      .vs-table tbody tr.vs-opening td { background: var(--paper); color: var(--ink-soft); font-style: italic; }
      .vs-table td.vs-input { padding: 1px 3px; min-width: 112px; }
      .vs-table td.vs-input .ledger-field { border-color: var(--line); background: var(--white); font-style: normal; color: var(--ink); }
      .vs-input-note { font-size: 10px; text-align: right; color: var(--ink-soft); padding: 0 4px 2px; font-style: normal; }
      .vs-link { background: none; border: none; padding: 0; color: var(--green); font-size: 10px; cursor: pointer; text-decoration: underline; }
      .vs-check { margin-top: 14px; border-radius: 9px; padding: 12px 14px; font-size: 12.5px; border: 1px solid; }
      .vs-check.ok { background: var(--success-bg); border-color: var(--success-border); color: var(--success-text); }
      .vs-check.warn { background: var(--warning-bg); border-color: var(--warning-border); color: var(--warning-text); }
      .vs-check-head { display: flex; align-items: center; gap: 7px; font-weight: 600; margin-bottom: 8px; }
      .vs-check-grid { display: grid; grid-template-columns: minmax(220px, 1.6fr) repeat(3, minmax(110px, 1fr)); gap: 4px 14px; align-items: baseline; }
      .vs-check-grid .num { font-family: 'IBM Plex Mono', monospace; text-align: right; }
      .vs-check-col { font-size: 11px; font-weight: 600; text-align: right; opacity: 0.8; }
      .vs-check-causes { margin-top: 9px; font-size: 12px; line-height: 1.5; }
      .vt-head { justify-content: space-between; flex-wrap: wrap; gap: 10px; }
      .vt-title { display: inline-flex; align-items: center; gap: 7px; }
      .vt-period { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; font-size: 12px; color: var(--text-primary); }
      .vt-monthly { margin-top: 12px; }
      .vt-toggle { display: inline-flex; align-items: center; gap: 5px; background: none; border: none; padding: 2px 0; font: inherit; font-weight: 600; color: inherit; cursor: pointer; }
      .vt-rot { transform: rotate(-90deg); }
      .vt-mscroll { margin-top: 8px; background: var(--bg-surface); border: 1px solid var(--border); border-radius: 8px; max-height: none; }
      .vt-mtable td { padding: 6px 8px; color: var(--text-primary); }
      .vt-mtable tbody tr { cursor: pointer; }
      .vt-mtable tr.bad td { background: var(--warning-bg); }
      .vt-mtable tr.current td { box-shadow: inset 0 0 0 9999px var(--accent-soft); }
      .vt-mtable tr.vt-qrow td, .vt-mtable tr.vt-trow td { font-weight: 700; background: var(--table-total-bg); }
      .vt-mtable tr.vt-qrow.bad td { background: var(--warning-bg); }
      .vt-diff { color: var(--warning-text); font-weight: 600; display: inline-flex; align-items: center; gap: 3px; }
      .vt-zero { color: var(--text-muted); }
      .vt-view { padding: 4px 8px; font-size: 11px; }
      .vt-drill { margin-top: 14px; background: var(--bg-surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; color: var(--text-primary); scroll-margin-top: 12px; }
      .vt-drill-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
      .vt-drill-head h4 { margin: 0; font-size: 14px; color: var(--text-heading); }
      .vt-side { margin-top: 12px; }
      .vt-side-head { display: flex; justify-content: space-between; font-size: 13px; padding: 6px 0; border-bottom: 2px solid var(--border-strong); margin-bottom: 6px; }
      .vt-sub-title { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--text-secondary); margin: 10px 0 4px; }
      .vt-group { margin-bottom: 8px; scroll-margin-top: 12px; }
      .vt-lines td { padding: 5px 6px; vertical-align: top; color: var(--text-primary); }
      .vt-lines tr.vt-reason td { font-weight: 700; background: var(--table-header-bg); color: var(--text-heading); }
      .vt-lines tr.vt-subtotal td { font-weight: 700; background: var(--table-total-bg); border-top: 1px solid var(--border-strong); }
      .vt-desc { max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .vt-sub { font-size: 11px; color: var(--text-secondary); }
      .vt-actions { display: flex; flex-wrap: wrap; gap: 4px; }
      .vt-act { padding: 3px 7px; font-size: 11px; }
      .vt-act:disabled { opacity: .45; cursor: not-allowed; }
      .vt-unexplained { margin-top: 6px; font-weight: 700; color: var(--negative); }
      .vt-empty { font-size: 12.5px; color: var(--text-secondary); padding: 8px 0; }
      .vt-info { display: flex; align-items: center; gap: 6px; font-size: 12px; background: var(--accent-soft); border-radius: 6px; padding: 7px 10px; margin-bottom: 8px; }
      .imp-callout { border-left-color: var(--warning-border); }
      .imp-callout > svg { color: var(--warning-text); }
      .imp-unposted { background: var(--warning-bg); color: var(--warning-text); }
      .imp-received { background: var(--success-bg); color: var(--success-text); }
      .imp-badge { border: none; cursor: pointer; white-space: nowrap; font-family: inherit; }
      .imp-badge:hover { text-decoration: underline; }
      .imp-warn { background: var(--warning-bg) !important; color: var(--warning-text) !important; }
      .imp-dup td { background: var(--warning-bg); }
      .imp-dup-cell { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: var(--warning-text); }
      .imp-dup-cell label { display: inline-flex; gap: 5px; align-items: center; color: var(--text-primary); }
      .imp-bulk-label { font-size: 12px; color: var(--text-secondary); }
      .imp-settings { margin-top: 18px; }
      .imp-related { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 70; max-width: 560px; background: var(--bg-surface-raised); border: 1px solid var(--warning-border); border-radius: 8px; padding: 10px 14px; font-size: 12px; color: var(--text-primary); box-shadow: var(--shadow-pop); }
      .ewt-summary-wide { max-width: none; }
      .ewt-atc-table tbody tr { cursor: pointer; }
      .ewt-atc-table tr.current td { background: var(--accent-soft); }
      .ewt-grid { grid-template-columns: minmax(150px, 1.2fr) repeat(5, minmax(100px, 1fr)); }
      .ewt-snapinfo { display: inline-flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11.5px; font-weight: 500; }
      .ewt-remit { margin-top: 10px; font-size: 12px; }
      .ewt-tabs { display: flex; gap: 6px; margin-bottom: 10px; border-bottom: 1px solid var(--border); }
      .ewt-tab { background: none; border: none; border-bottom: 2px solid transparent; padding: 7px 10px; font: inherit; font-size: 12.5px; color: var(--text-secondary); cursor: pointer; }
      .ewt-tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
      .tax-acct-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 6px 14px; }
      .vs-table tbody tr.vs-cm td { color: var(--negative); font-style: italic; background: var(--bg-surface); }
      .vs-cm-link { font-size: 11px; color: var(--negative); text-align: left; }
      .cm-inv-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .cm-inv-row > select { flex: 0 0 auto; }
      .cm-inv-row > .combo-wrap { flex: 1; min-width: 220px; }
      .cm-ext { display: flex; gap: 6px; flex: 1; }
      .cm-goods { border-top: 1px solid var(--border); padding-top: 10px; }
      .vt-toast { position: fixed; right: 20px; bottom: 20px; z-index: 1000; max-width: 460px; display: flex; align-items: flex-start; gap: 9px; padding: 12px 14px; border-radius: 9px; background: var(--success-bg); border: 1px solid var(--success-border); color: var(--success-text); font-size: 13px; box-shadow: var(--shadow-pop); }
      @media (max-width: 640px) { .vs-check-grid { grid-template-columns: 1fr 1fr; } }
      .vs-table thead .ewt-grp-other { background: var(--grp-other); }
      .vs-table td.ewt-detail { min-width: 120px; }
      .ewt-notice { margin: 0 0 12px; }
      .ewt-notice-actions { display: flex; gap: 8px; margin-top: 9px; }
      .ewt-notice-table { margin-top: 10px; background: var(--white); border: 1px solid var(--line); }
      .ewt-notice-table td { padding: 5px 8px; color: var(--ink); }
      .ewt-summary { margin-top: 16px; background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; max-width: 860px; }
      .ewt-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
      .ewt-summary-head h3 { margin: 0; font-size: 14px; color: var(--green-deep); }
      .ewt-summary-head .td-tag { display: inline-flex; align-items: center; gap: 4px; }
      .ewt-tag-warn { background: var(--warning-bg); color: var(--warning-text); }
      .ewt-summary-table td { padding: 5px 8px; }
      .ewt-desc { color: var(--ink-soft); font-size: 11.5px; max-width: 380px; white-space: normal; }
      .pc-hint { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--ink-soft); background: var(--paper-deep); border: 1px solid var(--line); border-radius: 7px; padding: 8px 12px; margin-bottom: 12px; }
      .pc-actions { display: flex; align-items: center; gap: 6px; }
      .pc-actions .io-btn { padding: 5px 9px; }
      .pc-actions .io-btn:disabled { opacity: 0.45; cursor: not-allowed; pointer-events: none; }
      .pc-split { font-size: 12px; color: var(--ink-soft); font-weight: 500; }
      .pc-desc-cell { display: flex; align-items: center; gap: 6px; }
      .pc-desc-cell .td-tag { white-space: nowrap; }

      .combo-wrap { position: relative; width: 100%; }
      .combo-input { width: 100%; cursor: text; }
      .combo-menu { background: var(--bg-surface-raised); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow-pop); max-height: 240px; overflow-y: auto; z-index: 200; padding: 4px; }
      .combo-option { padding: 7px 10px; font-size: 12.5px; cursor: pointer; border-radius: 5px; color: var(--ink); }
      .combo-add-new { color: var(--green-deep); font-weight: 600; border-top: 1px solid var(--line-soft); margin-top: 2px; padding-top: 8px; }
      .combo-option:hover, .combo-option.active { background: var(--paper-deep); }
      .combo-option.selected { font-weight: 600; color: var(--green-deep); }
      .combo-empty { padding: 8px 10px; font-size: 12px; color: var(--ink-soft); }
      .import-msg { margin: -10px 0 18px; padding: 9px 14px; border-radius: 8px; background: var(--paper-deep); color: var(--green-deep); font-size: 12.5px; border: 1px solid var(--line); }
      .import-msg.error { background: var(--danger-bg); color: var(--danger-text); border-color: var(--danger-border); }
      .io-inline-err { font-size: 11.5px; color: var(--red); align-self: center; }

      /* Import review / preview modal */
      .import-preview-box { max-width: min(1120px, 95vw); }
      .import-preview-body { display: block; padding: 16px 22px 20px; }
      .import-preview-note { margin: 0 0 12px; font-size: 12px; color: var(--ink-soft); line-height: 1.5; }
      .import-preview-scroll { overflow: auto; max-height: 60vh; border: 1px solid var(--line); border-radius: 8px; }
      .import-preview-scroll .ledger-table { width: max-content; min-width: 100%; }
      .import-preview-scroll .ledger-table th { white-space: nowrap; }
      .import-preview-scroll .ledger-table td { padding: 6px 10px; white-space: nowrap; font-size: 12px; }
      .io-btn:disabled { opacity: 0.55; cursor: default; }

      .modal-overlay { position: fixed; inset: 0; background: var(--overlay); display: flex; align-items: center; justify-content: center; z-index: 60; padding: 20px; }
      .modal-box { color: var(--text-primary); background: var(--bg-surface-raised); border-radius: 12px; max-width: 620px; width: 100%; max-height: 86vh; overflow-y: auto; box-shadow: var(--shadow-pop); border: 1px solid var(--border); }
      .modal-head { display: flex; align-items: center; justify-content: space-between; padding: 18px 22px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--white); }
      .modal-head h2 { font-family: 'Fraunces', serif; font-size: 17px; font-weight: 600; color: var(--green-deep); margin: 0; }
      .modal-close { background: none; border: none; cursor: pointer; color: var(--ink-soft); padding: 4px; border-radius: 6px; }
      .modal-close:hover { background: var(--paper-deep); }
      .modal-body { padding: 20px 22px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px 18px; }
      .modal-foot { display: flex; justify-content: flex-end; gap: 10px; padding: 14px 22px; border-top: 1px solid var(--line); position: sticky; bottom: 0; background: var(--white); }
      .btn-outline { background: var(--white); border: 1px solid var(--line); color: var(--ink); padding: 9px 18px; border-radius: 7px; font-size: 13px; font-weight: 500; cursor: pointer; }
      .btn-outline:hover { background: var(--paper-deep); }
      .computed-preview { grid-column: 1 / -1; display: flex; gap: 22px; flex-wrap: wrap; background: var(--paper-deep); border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; }
      .computed-preview-item { font-size: 12.5px; }
      .computed-preview-item span { color: var(--ink-soft); margin-right: 6px; }
      .computed-preview-item strong { font-family: 'IBM Plex Mono', monospace; color: var(--green-deep); }
      .modal-lines { grid-column: 1 / -1; }
      .modal-lines .ledger-table { margin-bottom: 8px; }
      .ml-lines-label { font-size: 11.5px; font-weight: 600; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 8px; }
      .ml-line-card { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; background: var(--paper-deep); }
      .ml-line-head { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 600; color: var(--ink-soft); margin-bottom: 10px; }
      .ml-line-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 14px; }
      .ml-line-foot { margin-top: 10px; font-size: 11.5px; color: var(--ink-soft); font-family: 'IBM Plex Mono', monospace; }

      .kpi-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin-bottom: 22px; }
      .kpi-card { background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
      .kpi-label { font-size: 11.5px; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6px; }
      .kpi-value { font-family: 'IBM Plex Mono', monospace; font-size: 22px; font-weight: 500; color: var(--green-deep); }
      .kpi-value.neg { color: var(--red); }

      .chart-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
      .chart-card { background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
      .chart-card.wide { grid-column: 1 / -1; }
      @media (min-width: 1280px) { .chart-card.span2 { grid-column: span 2; } }
      .chart-title { font-size: 12.5px; font-weight: 600; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 10px; }
      .chart-empty { display: flex; align-items: center; justify-content: center; height: 220px; color: var(--ink-soft); font-size: 12.5px; }

      /* Forms */
      .form-card { background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 22px 24px; }
      .gl-info-card { margin-bottom: 18px; padding: 16px 20px; }
      .gl-info-card .form-grid { gap: 12px 20px; }
      .gl-group-header td { background: var(--paper-deep); font-weight: 700; font-family: 'Fraunces', serif; font-size: 13.5px; color: var(--green-deep); padding: 10px; border-top: 2px solid var(--line); border-bottom: 1px solid var(--line); }
      .gl-open-close td { font-weight: 600; background: var(--table-total-bg); border-bottom: 1px solid var(--line-soft); color: var(--ink); }
      .gl-open-close.closing td { border-bottom: 2px solid var(--line); }
      .ml-compact th, .ml-compact td { font-size: 11px; padding: 6px 8px; white-space: nowrap; }
      .ml-compact td.num, .ml-compact th.num-head { font-family: 'IBM Plex Mono', monospace; letter-spacing: -0.2px; }
      .ml-compact thead th { font-size: 10px; padding: 8px 8px; }
      .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 20px; }
      .form-field { display: flex; flex-direction: column; gap: 5px; }
      .form-field.wide { grid-column: 1 / -1; }
      .form-field label { font-size: 11.5px; color: var(--ink-soft); font-weight: 500; }
      .form-field .ledger-field { border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; }

      /* Tables */
      .sub-block-title { font-family: 'Fraunces', serif; font-weight: 600; font-size: 15px; color: var(--green-deep); margin-bottom: 10px; }
      .section-head-note { font-size: 12.5px; color: var(--ink-soft); margin: -18px 0 16px; max-width: 620px; line-height: 1.5; }
      .rc-mode-picker { display: flex; gap: 12px; margin-bottom: 18px; flex-wrap: wrap; }
      .rc-mode-btn { flex: 1; min-width: 180px; background: var(--white); border: 1.5px solid var(--line); border-radius: 10px; padding: 14px 16px; cursor: pointer; text-align: left; box-shadow: none; transition: border-color .15s ease, background .15s ease, transform .12s ease; }
      .rc-mode-btn:hover { border-color: var(--green); transform: translateY(-1px); }
      .rc-mode-btn.active { border-color: var(--green); background: var(--paper-deep); }
      .rc-mode-title { font-family: 'Fraunces', serif; font-size: 16px; font-weight: 600; color: var(--green-deep); margin-bottom: 2px; }
      .rc-mode-sub { font-size: 11.5px; color: var(--ink-soft); }
      .rc-upload-card { margin-top: 14px; padding: 4px 10px 12px; }
      .rc-note { font-size: 11.5px; color: var(--ink-soft); padding: 0 6px; margin: 6px 0 2px; line-height: 1.5; }
      .rc-warn { font-size: 12px; color: var(--ink-soft); background: var(--white); border: 1px solid var(--line); border-left: 3px solid var(--gold); border-radius: 8px; padding: 12px 14px; margin-top: 18px; line-height: 1.6; }
      .ledger-wrap { background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 4px; margin-bottom: 8px; }
      .pagination-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 8px 8px 6px; border-top: 1px solid var(--line-soft); margin-top: 2px; }
      .pagination-range { font-size: 12px; color: var(--ink-soft); }
      .pagination-nav { display: flex; align-items: center; gap: 10px; }
      .pagination-page { font-size: 12px; color: var(--green-deep); font-weight: 500; white-space: nowrap; }
      .gj-pagination-bar { border-top: none; padding-top: 12px; }
      .table-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 6px 6px 2px; flex-wrap: wrap; gap: 10px; }
      .table-toolbar .add-row-btn { margin: 0; }
      .toolbar-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; flex: 1; }
      .search-bar { display: flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 7px; padding: 6px 10px; background: var(--white); color: var(--ink-soft); min-width: 220px; }
      .search-bar input { border: none; outline: none; background: transparent; font-size: 12.5px; color: var(--ink); flex: 1; font-family: inherit; }
      .search-bar input::placeholder { color: var(--ink-soft); }
      .search-clear { background: none; border: none; cursor: pointer; color: var(--ink-soft); display: flex; padding: 2px; border-radius: 4px; }
      .search-clear:hover { background: var(--paper-deep); color: var(--ink); }
      .gj-search-bar-wrap { margin-bottom: 14px; max-width: 420px; }
      .gj-search-bar-wrap .search-bar { width: 100%; }
      .gj-search-results { background: var(--white); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-bottom: 12px; }
      .gj-search-row { display: grid; grid-template-columns: 110px 110px 1fr 130px; gap: 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--line-soft); cursor: pointer; font-size: 12.5px; }
      .gj-search-row:last-child { border-bottom: none; }
      .gj-search-row:hover { background: var(--paper-deep); }
      .gj-search-jvno { font-weight: 600; color: var(--green-deep); }
      .gj-search-date { color: var(--ink-soft); font-family: 'IBM Plex Mono', monospace; }
      .gj-search-particulars { color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .gj-search-amount { text-align: right; font-family: 'IBM Plex Mono', monospace; color: var(--green-deep); font-weight: 600; }
      .table-scroll { overflow-x: auto; border-radius: 7px; }
      table.ledger-table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
      .ledger-table thead th { background: var(--paper-deep); color: var(--green-deep); font-weight: 600; text-align: left; padding: 9px 8px; border-bottom: 2px solid var(--line); position: sticky; top: 0; z-index: 3; white-space: nowrap; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.02em; }
      .ledger-table thead th.num-head { text-align: right; }
      .ledger-table tbody td { border-bottom: 1px solid var(--line-soft); padding: 2px 3px; vertical-align: middle; }
      .ledger-table tbody tr:nth-child(even) { background: var(--table-row-alt); }
      .ledger-table tbody tr:hover { background: var(--table-row-hover); }
      .ledger-table tfoot td { padding: 9px 10px; border-top: 2px solid var(--line); font-weight: 600; background: var(--paper-deep); }
      .ledger-table td.num, .ledger-table th.num-head, td.num { font-family: 'IBM Plex Mono', monospace; text-align: right; }
      .totals-label { text-align: right; color: var(--ink-soft); }
      .empty-row, .empty-panel { text-align: center; color: var(--ink-soft); font-size: 12.5px; padding: 26px 10px; }
      .empty-panel { background: var(--white); border: 1px dashed var(--line); border-radius: 10px; }

      .ledger-field { width: 100%; min-width: 0; background: transparent; border: 1px solid transparent; border-radius: 5px; padding: 7px 6px; font-size: 12.5px; font-family: inherit; color: var(--ink); outline: none; }
      .ledger-field:hover { border-color: var(--line); }
      .ledger-field:focus { border-color: var(--green); background: var(--paper-deep); }
      .ledger-field.num { font-family: 'IBM Plex Mono', monospace; text-align: right; }
      .ledger-field.center { text-align: center; }
      .ledger-field:disabled { opacity: 0.45; }
      .ledger-read { padding: 7px 8px; font-family: 'IBM Plex Mono', monospace; color: var(--ink-soft); font-size: 12.5px; }
      .ledger-read.num { text-align: right; }
      .ledger-read.center { text-align: center; }

      .add-row-btn { display: inline-flex; align-items: center; gap: 6px; background: none; border: 1px dashed var(--line); color: var(--green); font-size: 12.5px; font-weight: 500; padding: 8px 14px; border-radius: 7px; cursor: pointer; margin: 6px 2px 2px; }
      .add-row-btn:hover { background: var(--paper-deep); border-color: var(--green); }
      .del-btn { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; border-radius: 5px; display: inline-flex; }
      .del-btn:hover { background: var(--danger-bg); color: var(--red); }
      .edit-btn { background: none; border: none; color: var(--ink-soft); cursor: pointer; padding: 4px; border-radius: 5px; display: inline-flex; }
      .edit-btn:hover:not(:disabled) { background: var(--paper-deep); color: var(--ink); }
      .edit-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .row-actions { display: inline-flex; gap: 2px; align-items: center; }

      .year-select, .period-picker select { border: 1px solid var(--line); background: var(--white); border-radius: 6px; padding: 7px 10px; font-size: 12.5px; color: var(--ink); font-family: inherit; }
      .period-picker { display: flex; gap: 8px; }

      /* JV cards */
      .jv-card { background: var(--white); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin-bottom: 16px; }
      .jv-head { display: grid; grid-template-columns: 20px 110px 130px 1fr auto auto; gap: 8px; align-items: center; margin-bottom: 8px; }
      .jv-status { font-size: 11px; padding: 4px 9px; border-radius: 20px; background: var(--danger-bg); color: var(--danger-text); font-weight: 600; white-space: nowrap; }
      .jv-status.ok { background: var(--accent-soft); color: var(--accent); }

      .check-strip { margin-top: 10px; padding: 10px 14px; border-radius: 8px; font-size: 12.5px; font-weight: 500; }
      .check-strip.ok { background: var(--accent-soft); color: var(--text-heading); }
      .check-strip.bad { background: var(--danger-bg); color: var(--danger-text); }

      .inv-log { display: flex; align-items: center; gap: 10px; background: var(--white); border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; font-size: 12.5px; flex-wrap: wrap; }
      .inv-log span { color: var(--ink-soft); }
      .inv-log .ledger-field { width: 120px; border: 1px solid var(--line); border-radius: 5px; }

      .stmt-table td { padding: 7px 10px; }
      .stmt-h td { font-weight: 700; color: var(--green-deep); padding-top: 14px; border-bottom: 1px solid var(--line); font-family: 'Fraunces', serif; font-size: 13.5px; }
      .stmt-sub td { font-weight: 600; border-top: 1px solid var(--line-soft); }
      .stmt-final td { font-weight: 700; font-size: 14px; border-top: 2px solid var(--green); color: var(--green-deep); padding-top: 10px; }
      .dim { color: var(--ink-soft); font-style: italic; }

      .bs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }

      /* Profit & Loss — dark report skin */
      .pnl-shell { max-width: 1280px; border: 1px solid var(--pnl-border);
        border-radius: 12px; overflow: hidden; font-family: 'IBM Plex Sans', sans-serif; box-shadow: var(--shadow-card); }
      .pnl-toolbar { background: var(--pnl-bg-1); color: var(--pnl-text); padding: 14px 18px 16px; }
      .pnl-toolbar-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
      .pnl-toolbar-top h1 { font-family: 'Fraunces', serif; font-size: 16px; font-weight: 600; margin: 0; color: var(--pnl-text-strong); }
      .pnl-badge { display: inline-flex; align-items: center; gap: 6px; background: var(--pnl-bg-3); border: 1px solid var(--pnl-border); color: var(--pnl-text); font-size: 11.5px; padding: 6px 10px; border-radius: 6px; }
      .pnl-daterange-label { font-size: 11.5px; color: var(--pnl-text-dim); margin-bottom: 10px; }
      .pnl-daterange-label strong { color: var(--pnl-link); font-weight: 500; }
      .pnl-controls-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .pnl-date-input { background: var(--pnl-bg-2); border: 1px solid var(--pnl-border); color: var(--pnl-text); font-size: 12px; padding: 7px 10px; border-radius: 6px; font-family: 'IBM Plex Mono', monospace; }
      .pnl-select { background: var(--pnl-bg-2); border: 1px solid var(--pnl-border); color: var(--pnl-text); font-size: 12px; padding: 7px 10px; border-radius: 6px; }
      .pnl-toolbar-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
      .pnl-icon-btn { background: var(--pnl-bg-2); border: 1px solid var(--pnl-border); color: var(--pnl-text-dim); width: 30px; height: 30px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .pnl-icon-btn:hover { color: var(--pnl-text); border-color: var(--pnl-link); }
      .pnl-refresh-btn { display: inline-flex; align-items: center; gap: 6px; background: var(--pnl-accent); border: none; color: #fff; font-size: 12.5px; font-weight: 500; padding: 8px 14px; border-radius: 6px; cursor: pointer; }
      .pnl-refresh-btn:hover { background: var(--pnl-accent-hover); }
      .pnl-card { background: var(--pnl-bg-2); padding: 18px 22px 10px; }
      .pnl-card-head { padding-bottom: 14px; margin-bottom: 6px; border-bottom: 1px solid var(--pnl-border); }
      .pnl-card-title { font-family: 'Fraunces', serif; font-size: 15px; font-weight: 600; color: var(--pnl-text-strong); }
      .pnl-company { font-size: 12.5px; color: var(--pnl-link); margin-top: 4px; }
      .pnl-currency { font-size: 11.5px; color: var(--pnl-text-dim); margin-top: 2px; }
      .pnl-period { font-size: 11.5px; color: var(--pnl-text-dim); margin-top: 2px; }
      table.pnl-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
      .pnl-table td { padding: 7px 4px; color: var(--pnl-text); border-bottom: 1px solid var(--pnl-row-line); }
      .pnl-table td.num { text-align: right; font-family: 'IBM Plex Mono', monospace; }
      .pnl-table tr.pnl-section td { background: var(--pnl-bg-3); font-weight: 600; color: var(--pnl-text-strong); padding: 8px 10px; border-radius: 4px; border-bottom: none; }
      .pnl-table tr.pnl-line td:first-child { color: var(--pnl-link); padding-left: 10px; }
      .pnl-table tr.pnl-total td { font-weight: 600; border-top: 1px solid var(--pnl-border); border-bottom: none; padding-top: 9px; padding-bottom: 9px; }
      .pnl-table tr.pnl-grand td { font-weight: 700; font-size: 13.5px; border-top: 2px solid var(--pnl-accent); border-bottom: none; padding-top: 10px; padding-bottom: 10px; color: var(--pnl-text-strong); }
      .pnl-table tr.pnl-final td { border-top: 2px solid var(--pnl-final); }
      .pnl-input-cell { display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
      .pnl-input-cell .ledger-field { width: 120px; background: var(--pnl-bg-3); border: 1px solid var(--pnl-border); border-radius: 5px; color: var(--pnl-text); font-family: 'IBM Plex Mono', monospace; }
      .pnl-input-cell .ledger-field:focus { background: var(--pnl-input-focus); }
      .pnl-table .dim { color: var(--pnl-text-dim); font-style: italic; }
      .pnl-bs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
      @media (max-width: 900px) { .pnl-bs-grid { grid-template-columns: 1fr; } }
      @media (max-width: 900px) {
        .pnl-toolbar-top { flex-wrap: wrap; gap: 8px; }
        .pnl-controls-row { flex-direction: column; align-items: stretch; }
        .pnl-toolbar-actions { margin-left: 0; justify-content: flex-end; }
        .pnl-card { padding: 16px 14px 10px; }
      }

      @media (max-width: 1023px) {
        .sidebar { position: fixed; left: -260px; top: 0; height: 100%; z-index: 30; transition: left 0.2s ease; width: 250px; box-shadow: 4px 0 24px rgba(0,0,0,0.2); }
        .sidebar.open { left: 0; }
        .nav-close { display: block; }
        .scrim { display: block; position: fixed; inset: 0; background: rgba(0,0,0,0.35); z-index: 25; }
        .topbar { display: flex; }
        .content { padding: 20px 14px 50px; }
        .form-grid { grid-template-columns: 1fr; }
        .modal-body { grid-template-columns: 1fr; }
        .kpi-row { grid-template-columns: 1fr; }
        .chart-grid { grid-template-columns: 1fr; }
        .bs-grid { grid-template-columns: 1fr; }
        .jv-head { grid-template-columns: 20px 1fr 1fr; grid-template-areas: "cb a b" "cb c c" "cb d e"; }
        .gj-search-row { grid-template-columns: 1fr 1fr; grid-template-rows: auto auto; }
        .gj-search-amount { text-align: left; }
      }

      /* ===== Theme look-and-feel (Light / Dark) — colors only, from the tokens in src/theme.js ===== */
      .ph-books { font-variant-numeric: tabular-nums; }
      .section-head h1 { font-size: 22px; font-weight: 600; color: var(--text-heading); }
      .section-icon { background: var(--accent-soft); border-color: var(--border); color: var(--accent); }
      .ledger-wrap, .form-card, .kpi-card, .chart-card, .settings-section, .jv-card, .td-controls, .callout, .ewt-summary,
      .inv-log, .empty-panel, .gj-search-results { border-radius: 8px; border-color: var(--border); background: var(--bg-surface); box-shadow: var(--shadow-card); }
      .empty-panel { border-style: dashed; box-shadow: none; }
      .io-btn, .settings-btn, .btn-outline { background: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary); border-radius: 6px; }
      .io-btn:hover, .settings-btn:hover, .btn-outline:hover { background: var(--table-row-hover); border-color: var(--accent); }
      .io-btn.danger, .settings-btn.danger { color: var(--negative); border-color: var(--negative); background: var(--bg-surface); }
      .primary-btn { border-radius: 6px; }
      .add-row-btn { color: var(--accent); border-color: var(--border-strong); }
      .ledger-field, .year-select, .period-picker select, .io-select, .search-bar { color: var(--text-primary); }
      .form-field .ledger-field, .td-field .ledger-field, .qf-row .ledger-field, .year-select, .period-picker select, .io-select, .search-bar,
      .inv-log .ledger-field, .vs-table td.vs-input .ledger-field { background: var(--bg-surface); border-color: var(--border-strong); }
      .ledger-field:focus, .year-select:focus, .period-picker select:focus, .io-select:focus { outline: none; border-color: var(--accent); box-shadow: var(--focus-ring); background: var(--bg-surface); }
      .search-bar:focus-within { border-color: var(--accent); box-shadow: var(--focus-ring); }
      .ledger-field::placeholder, .search-bar input::placeholder { color: var(--text-muted); }
      select.ledger-field option, .year-select option, .period-picker select option { background: var(--bg-surface-raised); color: var(--text-primary); }
      .ledger-table thead th { background: var(--table-header-bg); color: var(--text-secondary); font-size: 11.5px; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
      .ledger-table tbody td { border-bottom-color: var(--border); }
      .ledger-table tfoot td { background: var(--table-total-bg); border-top: 1px solid var(--border-strong); font-weight: 700; color: var(--text-primary); }
      tr.row-selected, .jv-card.row-selected, .ledger-table tbody tr.row-selected { background: var(--accent-soft); }
      .ledger-read { color: var(--text-secondary); }
      .td-tag.system { background: var(--table-header-bg); color: var(--text-secondary); }
      .vs-table .vs-sticky { background: var(--bg-surface); }
      .vs-table thead th.vs-sticky { background: var(--table-header-bg); }
      .vs-table thead th { color: var(--text-primary); }
      .modal-head, .modal-foot { background: var(--bg-surface-raised); border-color: var(--border); }
      .combo-option:hover, .combo-option.active { background: var(--table-row-hover); }
      .kpi-value { color: var(--text-heading); }
      .stmt-final td { border-top-color: var(--accent); }
      .pnl-toolbar { background: var(--pnl-bg-1); border-bottom: 1px solid var(--pnl-border); }
      .settings-section { max-width: 760px; }
      .theme-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 220px)); gap: 14px; }
      .theme-card { background: var(--bg-surface); border: 2px solid var(--border); border-radius: 10px; padding: 8px; cursor: pointer; text-align: left; font-family: inherit; color: var(--text-primary); }
      .theme-card:hover { border-color: var(--border-strong); }
      .theme-card.selected { border-color: var(--accent); box-shadow: var(--focus-ring); }
      .theme-card:focus-visible { outline: none; box-shadow: var(--focus-ring); }
      .theme-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 2px 2px; }
      .theme-card-label { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; }
      .theme-card.selected .theme-card-label { color: var(--accent); }
      .theme-chip { font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--success-bg); color: var(--success-text); border: 1px solid var(--success-border); }
      @media (max-width: 520px) { .theme-cards { grid-template-columns: 1fr 1fr; } }
    `}</style>
  );
}

/* ============================== SHARED WITH src/tax/* ============================== */
// The BIR return tabs live in src/tax/. They import these helpers so their figures come from the
// same aggregators as the schedules (no second set of loops over the journals).
export {
  fmt, fmtPlain, fmtParen, fmtAcct, num, round2, MONTHS, QUARTERS, getAvailableYears, pad2, uid, todayMDY, todayFileStamp,
  parseAppDate, toMDY, monthEnd, inRange, BANK_ACCOUNTS, NumberField, SectionHeader, ReadCell, ConfirmModal,
  AddRowBtn, DelBtn, SearchBar, matchesSearch, useRowSelection, SelectAllCheckbox, RowCheckbox, SelectionBar,
  usePagination, PageSizeSelect, PaginationBar, ImportExportBar, ImportStatus, useJournalImport, ExportBar, ExportStatus,
  useJournalExport, useReportExport, loadJsPDF, withTimeout, buildFilingDetails, reliefFormatTIN, reliefPadBranch,
  normalizeTin, renderAlphalistSchedulePdf, computeEwtSchedule, ewtSourceRows, buildQapRows, computeVatSchedule,
  aggregateVatByYear, purchaseSlspiField, computeIncomeStatement, computeEmployeeRow, EMP_STATUS_OPTIONS,
  SEP_REASON_OPTIONS, isVatCompany, ITR_LINES, ITR_NON_DEDUCTIBLE, atcKey, EWT_GROUPS, ComputedPreview, useOverlayClose,
  computeAssetRow,
};

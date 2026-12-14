import { getBranchDisplayName } from "@/lib/branch-display";

export type InvoiceBranchId = "br-east" | "br-north" | "br-essex";

export type InvoiceTemplateLayout =
  | "stratford-executive"
  | "woodford-editorial"
  | "aymont-modern";

export interface InvoiceBranchBrand {
  branchId: InvoiceBranchId;
  displayName: string;
  companyLegalName: string;
  tagline: string;
  officeAddressLine1: string;
  officeAddressLine2: string;
  phone: string;
  email: string;
  website: string;
  companyRegNo: string;
  /** Primary hex colour for UI badges & PDF headers */
  primaryHex: string;
  /** Accent hex colour for rules, highlights & badges */
  accentHex: string;
  /** Soft tint hex colour for callout panels */
  tintHex: string;
  /** RGB 0..1 tuples for PDF vector drawing */
  primaryRgb: [number, number, number];
  accentRgb: [number, number, number];
  tintRgb: [number, number, number];
  logoKind: "premier-monogram" | "aymont-peak";
  layout: InvoiceTemplateLayout;
  footerNote: string;
}

export interface InvoiceBankDetails {
  source: "saved" | "custom";
  savedAccountId?: string;
  label: string;
  accountName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  paymentNote?: string;
}

export interface SavedBankAccountOption {
  id: string;
  branchId: InvoiceBranchId;
  label: string;
  accountName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
}

export interface CreatedInvoiceRecord {
  id: string;
  reference: string;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  propertyId: string;
  propertyCode: string;
  propertyAddress: string;
  branchId: InvoiceBranchId;
  branchDisplayName: string;
  recipientName: string;
  recipientAddress: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  bankDetails: InvoiceBankDetails;
  createdAt: string; // ISO string
  persistenceMode: "api" | "session_preview";
  backendInvoiceNumber?: string;
}

export const INVOICE_BRANCH_BRANDS: Record<InvoiceBranchId, InvoiceBranchBrand> = {
  "br-east": {
    branchId: "br-east",
    displayName: "Premier Properties Stratford",
    companyLegalName: "Premier Properties (Stratford) Ltd",
    tagline: "Stratford & East London Lettings & Management",
    officeAddressLine1: "118 Cranbrook Road, Ilford",
    officeAddressLine2: "Essex, IG1 4LZ, United Kingdom",
    phone: "020 8554 1120",
    email: "stratford@premierproperties.co.uk",
    website: "www.premierproperties.co.uk",
    companyRegNo: "Company Reg. 09481204",
    primaryHex: "#102541",
    accentHex: "#B8955C",
    tintHex: "#FAF8F4",
    primaryRgb: [16 / 255, 37 / 255, 65 / 255],
    accentRgb: [184 / 255, 149 / 255, 92 / 255],
    tintRgb: [250 / 255, 248 / 255, 244 / 255],
    logoKind: "premier-monogram",
    layout: "stratford-executive",
    footerNote:
      "Premier Properties (Stratford) Ltd · Client Money Protection Scheme Member · Please quote invoice reference on all BACS transfers.",
  },
  "br-north": {
    branchId: "br-north",
    displayName: "Premier Properties Woodford",
    companyLegalName: "Premier Properties (Woodford) Ltd",
    tagline: "Woodford & North London Residential Portfolio",
    officeAddressLine1: "42 Upper Street, Islington",
    officeAddressLine2: "London, N1 0PN, United Kingdom",
    phone: "020 7359 4410",
    email: "woodford@premierproperties.co.uk",
    website: "www.premierproperties.co.uk",
    companyRegNo: "Company Reg. 10247819",
    primaryHex: "#1A3352",
    accentHex: "#9E7B42",
    tintHex: "#F6F7FA",
    primaryRgb: [26 / 255, 51 / 255, 82 / 255],
    accentRgb: [158 / 255, 123 / 255, 66 / 255],
    tintRgb: [246 / 255, 247 / 255, 250 / 255],
    logoKind: "premier-monogram",
    layout: "woodford-editorial",
    footerNote:
      "Premier Properties (Woodford) Ltd · Registered in England & Wales · Payment due by the due date shown above.",
  },
  "br-essex": {
    branchId: "br-essex",
    displayName: "Aymont Property",
    companyLegalName: "Aymont Property Management Ltd",
    tagline: "Independent Lettings & Asset Management",
    officeAddressLine1: "19 Station Parade, Barking",
    officeAddressLine2: "Essex, IG11 8TU, United Kingdom",
    phone: "020 8594 8830",
    email: "accounts@aymontproperty.co.uk",
    website: "www.aymontproperty.co.uk",
    companyRegNo: "Company Reg. 11893450",
    primaryHex: "#0F3D3E",
    accentHex: "#C6A15B",
    tintHex: "#F3F8F7",
    primaryRgb: [15 / 255, 61 / 255, 62 / 255],
    accentRgb: [198 / 255, 161 / 255, 91 / 255],
    tintRgb: [243 / 255, 248 / 255, 247 / 255],
    logoKind: "aymont-peak",
    layout: "aymont-modern",
    footerNote:
      "Aymont Property Management Ltd · Separate Client Account · Please include the invoice reference when remitting funds.",
  },
};

export const SAVED_INVOICE_BANK_ACCOUNTS: SavedBankAccountOption[] = [
  {
    id: "bank-stratford-client",
    branchId: "br-east",
    label: "Premier Properties Stratford — Client Account",
    accountName: "Premier Properties (Stratford) Ltd Client Account",
    bankName: "Barclays Bank UK PLC",
    sortCode: "20-84-17",
    accountNumber: "43829104",
  },
  {
    id: "bank-woodford-client",
    branchId: "br-north",
    label: "Premier Properties Woodford — Client Account",
    accountName: "Premier Properties (Woodford) Ltd Client Account",
    bankName: "NatWest Bank PLC",
    sortCode: "60-24-31",
    accountNumber: "71940258",
  },
  {
    id: "bank-aymont-client",
    branchId: "br-essex",
    label: "Aymont Property — Client Account",
    accountName: "Aymont Property Management Ltd Client Account",
    bankName: "HSBC UK Bank PLC",
    sortCode: "40-09-12",
    accountNumber: "52018473",
  },
];

export function resolveInvoiceBranchId(
  branchId?: string | null,
  branchName?: string | null
): InvoiceBranchId {
  const normalizedId = branchId?.trim().toLowerCase() ?? "";
  if (normalizedId === "br-east") return "br-east";
  if (normalizedId === "br-north") return "br-north";
  if (normalizedId === "br-essex") return "br-essex";

  const label = getBranchDisplayName(branchId, branchName).toLowerCase();
  if (label.includes("woodford") || label.includes("north")) return "br-north";
  if (label.includes("aymont") || label.includes("essex") || label.includes("barking")) {
    return "br-essex";
  }
  return "br-east";
}

export function getInvoiceBranchBrand(
  branchId?: string | null,
  branchName?: string | null
): InvoiceBranchBrand {
  return INVOICE_BRANCH_BRANDS[resolveInvoiceBranchId(branchId, branchName)];
}

export function formatInvoiceGbp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `£${safe.toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatInvoiceDateUk(isoDate: string): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const monthIdx = Number(m) - 1;
  if (monthIdx < 0 || monthIdx > 11) return isoDate;
  return `${d} ${months[monthIdx]} ${y}`;
}

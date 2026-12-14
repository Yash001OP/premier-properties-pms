export type LandlordEntityType = "Individual" | "Company";
export type LandlordRecordStatus = "Active" | "Archived";
export type LandlordBranch = "London" | "Essex" | "Kent";
export type LandlordVerificationDocSlot =
  | "Landlord ID"
  | "Proof of Ownership"
  | "PEP Search"
  | "Sanctions Search";

export const LANDLORD_VERIFICATION_SLOTS: readonly LandlordVerificationDocSlot[] = [
  "Landlord ID",
  "Proof of Ownership",
  "PEP Search",
  "Sanctions Search",
] as const;

export const PRIVATE_TENANCY_VERIFICATION_SLOTS: readonly LandlordVerificationDocSlot[] = [
  "PEP Search",
  "Sanctions Search",
] as const;

export type LandlordDocumentCategory =
  | "Landlord ID"
  | "Proof of Ownership"
  | "PEP Search"
  | "Sanctions Search"
  | "Agreement"
  | "Bank Details"
  | "ID & Supporting"
  | "Property Ownership"
  | "Tax & Compliance"
  | "Other";

export interface LandlordProfile {
  landlordType: LandlordEntityType;
  fullName: string;
  companyRegistrationNumber?: string;
  primaryContactName?: string;
  email: string;
  phone: string;
  address: {
    line1: string;
    line2?: string;
    townCity: string;
    postcode: string;
  };
}

export interface LandlordBankDetails {
  bankName: string;
  accountHolder: string;
  maskedAccountNumber: string;
  maskedSortCode: string;
  confidential: true;
}

/**
 * Separate property reference record linked to a landlord by propertyId,
 * keeping landlord records decoupled from full property entity records.
 */
export interface LinkedPropertyRef {
  propertyId: string;
  propertyAddress: string;
  propertyType: "Flat" | "House" | "HMO" | "Studio";
  branch: LandlordBranch;
  guaranteedRentStatus: "Active" | "Pending" | "Expired" | "None";
}

export interface GuaranteedRentAgreementSummary {
  contractStartDate: string;
  contractEndDate: string;
  payoutAmount: number;
  payoutFrequency: "Monthly" | "Quarterly";
  paidDuringVoidPeriods: "Yes" | "No";
}

export interface LandlordDocumentRecord {
  id: string;
  name: string;
  category: LandlordDocumentCategory;
  verificationSlot?: LandlordVerificationDocSlot;
  uploadedDate: string;
  uploadedBy: string;
  access: "Confidential" | "Internal" | "Shared";
  fileSize?: string;
  notes?: string;
  previewUrl?: string | null;
  linkedTenancyId?: string | null;
}

export interface LandlordRecord {
  id: string;
  landlordCode: string;
  branch: LandlordBranch;
  status: LandlordRecordStatus;
  profile: LandlordProfile;
  bankDetails: LandlordBankDetails;
  linkedProperties: LinkedPropertyRef[];
  guaranteedRentAgreement: GuaranteedRentAgreementSummary | null;
  documents: LandlordDocumentRecord[];
}

export const LANDLORD_BRANCHES: readonly LandlordBranch[] = [
  "London",
  "Essex",
  "Kent",
] as const;

export const LANDLORD_DOCUMENT_CATEGORIES: readonly LandlordDocumentCategory[] = [
  "Landlord ID",
  "Proof of Ownership",
  "PEP Search",
  "Sanctions Search",
  "Agreement",
  "Bank Details",
  "ID & Supporting",
  "Property Ownership",
  "Tax & Compliance",
  "Other",
] as const;

export function inferLandlordVerificationSlot(
  doc: Pick<LandlordDocumentRecord, "verificationSlot" | "category" | "name">
): LandlordVerificationDocSlot | null {
  if (doc.verificationSlot) return doc.verificationSlot;
  if (
    doc.category === "Landlord ID" ||
    doc.category === "Proof of Ownership" ||
    doc.category === "PEP Search" ||
    doc.category === "Sanctions Search"
  ) {
    return doc.category;
  }
  const n = doc.name.toLowerCase();
  if (n.includes("pep")) return "PEP Search";
  if (n.includes("sanction")) return "Sanctions Search";
  if (
    doc.category === "Property Ownership" ||
    n.includes("ownership") ||
    n.includes("title deed") ||
    n.includes("land registry")
  ) {
    return "Proof of Ownership";
  }
  if (
    doc.category === "ID & Supporting" ||
    n.includes("passport") ||
    n.includes("driving licence") ||
    n.includes("landlord id") ||
    n.includes("_id_")
  ) {
    return "Landlord ID";
  }
  return null;
}

export function findLandlordForProperty(
  landlords: LandlordRecord[],
  propertyId?: string,
  propertyName?: string
): LandlordRecord | undefined {
  if (propertyId) {
    const byId = landlords.find((l) =>
      l.linkedProperties.some((p) => p.propertyId === propertyId)
    );
    if (byId) return byId;
  }
  if (propertyName) {
    const normalized = propertyName.trim().toLowerCase();
    const byAddress = landlords.find((l) =>
      l.linkedProperties.some(
        (p) =>
          p.propertyAddress.toLowerCase().includes(normalized) ||
          normalized.includes(p.propertyAddress.toLowerCase())
      )
    );
    if (byAddress) return byAddress;
  }
  return undefined;
}

export function formatLandlordAddress(address: LandlordProfile["address"]): string {
  return [address.line1, address.line2, address.townCity, address.postcode]
    .filter((part) => Boolean(part && part.trim()))
    .join(", ");
}

export function maskAccountNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const last4 = digits.slice(-4).padStart(4, "0");
  return `**** ${last4}`;
}

export function maskSortCode(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 6) {
    return `--${digits.slice(-2)}`;
  }
  return "--**";
}

export function formatGbp(amount: number): string {
  return `£${amount.toLocaleString("en-GB")}`;
}

export function inferBranchFromAddress(townCity: string, postcode: string): LandlordBranch {
  const combined = `${townCity} ${postcode}`.toUpperCase();
  if (
    combined.includes("ESSEX") ||
    combined.includes("CHELMSFORD") ||
    combined.includes("ILFORD") ||
    combined.includes("ROMFORD") ||
    /\b(CM|IG|SS|CO)\d/.test(combined)
  ) {
    return "Essex";
  }
  if (
    combined.includes("KENT") ||
    combined.includes("MAIDSTONE") ||
    combined.includes("DARTFORD") ||
    combined.includes("CANTERBURY") ||
    /\b(ME|DA|CT|TN)\d/.test(combined)
  ) {
    return "Kent";
  }
  return "London";
}

function createLandlordSeed(seed: {
  id: string;
  code: string;
  type?: LandlordEntityType;
  fullName: string;
  companyReg?: string;
  primaryContact?: string;
  email: string;
  phone: string;
  line1: string;
  townCity: string;
  postcode: string;
  branch: LandlordBranch;
  status: LandlordRecordStatus;
  bankName: string;
  maskedAccount: string;
  maskedSort?: string;
  properties: LinkedPropertyRef[];
  agreement?: GuaranteedRentAgreementSummary | null;
}): LandlordRecord {
  return {
    id: seed.id,
    landlordCode: seed.code,
    branch: seed.branch,
    status: seed.status,
    profile: {
      landlordType: seed.type ?? "Individual",
      fullName: seed.fullName,
      companyRegistrationNumber: seed.companyReg,
      primaryContactName: seed.primaryContact,
      email: seed.email,
      phone: seed.phone,
      address: {
        line1: seed.line1,
        townCity: seed.townCity,
        postcode: seed.postcode,
      },
    },
    bankDetails: {
      bankName: seed.bankName,
      accountHolder: seed.fullName,
      maskedAccountNumber: seed.maskedAccount,
      maskedSortCode: seed.maskedSort ?? "--**",
      confidential: true,
    },
    linkedProperties: seed.properties,
    guaranteedRentAgreement:
      seed.agreement !== undefined
        ? seed.agreement
        : seed.properties.length > 0
          ? {
              contractStartDate: "01 Apr 2026",
              contractEndDate: "31 Mar 2027",
              payoutAmount: 1250,
              payoutFrequency: "Monthly",
              paidDuringVoidPeriods: "No",
            }
          : null,
    documents: [
      {
        id: `${seed.id}-doc-1`,
        name: "Guaranteed_Rent_Agreement.pdf",
        category: "Agreement",
        uploadedDate: "01 Apr 2026",
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "1.9 MB",
        notes: "Signed 12-month guaranteed rent management contract.",
      },
      {
        id: `${seed.id}-doc-2`,
        name: "Bank_Details.pdf",
        category: "Bank Details",
        uploadedDate: "01 Apr 2026",
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "410 KB",
        notes: "Verified UK business/personal payout bank mandate.",
      },
      {
        id: `${seed.id}-doc-3`,
        name: "Landlord_ID.pdf",
        category: "ID & Supporting",
        uploadedDate: "28 Mar 2026",
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "1.1 MB",
        notes: "Passport and proof of ownership KYC verification.",
      },
    ],
  };
}

export const INITIAL_LANDLORDS_DATA: LandlordRecord[] = [
  createLandlordSeed({
    id: "l-000124",
    code: "L-000124",
    fullName: "James Carter",
    email: "james.carter@email.com",
    phone: "07700 123456",
    line1: "18 Oak Street",
    townCity: "London",
    postcode: "E7 8JD",
    branch: "London",
    status: "Active",
    bankName: "Barclays",
    maskedAccount: "**** 4821",
    maskedSort: "--**",
    properties: [
      {
        propertyId: "prop-002",
        propertyAddress: "18 Oak Street",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-001",
        propertyAddress: "44 Clemence Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-005",
        propertyAddress: "12 High Street",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
    agreement: {
      contractStartDate: "01 Apr 2026",
      contractEndDate: "31 Mar 2027",
      payoutAmount: 1250,
      payoutFrequency: "Monthly",
      paidDuringVoidPeriods: "No",
    },
  }),
  createLandlordSeed({
    id: "l-000125",
    code: "L-000125",
    fullName: "Sarah Wilson",
    email: "sarah.wilson@email.com",
    phone: "07700 654321",
    line1: "78 Victoria Road",
    townCity: "Chelmsford",
    postcode: "CM1 1JR",
    branch: "Essex",
    status: "Active",
    bankName: "HSBC UK",
    maskedAccount: "**** 7190",
    maskedSort: "--42",
    properties: [
      {
        propertyId: "prop-003",
        propertyAddress: "78 Victoria Road",
        propertyType: "House",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-006",
        propertyAddress: "24 Station Approach",
        propertyType: "Flat",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
    agreement: {
      contractStartDate: "01 May 2026",
      contractEndDate: "30 Apr 2027",
      payoutAmount: 1480,
      payoutFrequency: "Monthly",
      paidDuringVoidPeriods: "Yes",
    },
  }),
  createLandlordSeed({
    id: "l-000126",
    code: "L-000126",
    fullName: "David Brown",
    email: "david.brown@email.com",
    phone: "07700 112233",
    line1: "12 Maple Avenue",
    townCity: "Maidstone",
    postcode: "ME14 2TR",
    branch: "Kent",
    status: "Active",
    bankName: "Lloyds Bank",
    maskedAccount: "**** 3094",
    maskedSort: "--18",
    properties: [
      {
        propertyId: "prop-004",
        propertyAddress: "12 Maple Avenue",
        propertyType: "HMO",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
    ],
    agreement: {
      contractStartDate: "15 Mar 2026",
      contractEndDate: "14 Mar 2027",
      payoutAmount: 1620,
      payoutFrequency: "Monthly",
      paidDuringVoidPeriods: "No",
    },
  }),
  createLandlordSeed({
    id: "l-000127",
    code: "L-000127",
    fullName: "Emma Taylor",
    email: "emma.taylor@email.com",
    phone: "07700 445566",
    line1: "41 Maple Close",
    townCity: "London",
    postcode: "E15 3KL",
    branch: "London",
    status: "Archived",
    bankName: "NatWest",
    maskedAccount: "**** 9912",
    maskedSort: "--77",
    properties: [],
    agreement: null,
  }),
  createLandlordSeed({
    id: "l-000128",
    code: "L-000128",
    type: "Company",
    fullName: "Oakbridge Residential Ltd",
    companyReg: "10849211",
    primaryContact: "Michael Grant",
    email: "accounts@oakbridgeresidential.co.uk",
    phone: "020 7946 0321",
    line1: "22 Bishopsgate",
    townCity: "London",
    postcode: "EC2N 4BQ",
    branch: "London",
    status: "Active",
    bankName: "Barclays Corporate",
    maskedAccount: "**** 6410",
    maskedSort: "--05",
    properties: [
      {
        propertyId: "prop-007",
        propertyAddress: "9 Riverside Terrace",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-008",
        propertyAddress: "55 Commercial Way",
        propertyType: "HMO",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
    agreement: {
      contractStartDate: "01 Jan 2026",
      contractEndDate: "31 Dec 2028",
      payoutAmount: 3200,
      payoutFrequency: "Monthly",
      paidDuringVoidPeriods: "Yes",
    },
  }),
  createLandlordSeed({
    id: "l-000129",
    code: "L-000129",
    fullName: "Priya Nair",
    email: "priya.nair@email.com",
    phone: "07700 293847",
    line1: "14 Ilford Lane",
    townCity: "Ilford",
    postcode: "IG1 2SN",
    branch: "Essex",
    status: "Active",
    bankName: "Santander UK",
    maskedAccount: "**** 2219",
    properties: [
      {
        propertyId: "prop-009",
        propertyAddress: "14 Ilford Lane",
        propertyType: "House",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000130",
    code: "L-000130",
    type: "Company",
    fullName: "Thames Valley Estates Ltd",
    companyReg: "09451120",
    primaryContact: "claire.hughes@tvestates.co.uk",
    email: "portfolio@tvestates.co.uk",
    phone: "01622 554120",
    line1: "4 King Street",
    townCity: "Maidstone",
    postcode: "ME14 1DE",
    branch: "Kent",
    status: "Active",
    bankName: "Metro Bank",
    maskedAccount: "**** 8834",
    properties: [
      {
        propertyId: "prop-010",
        propertyAddress: "30 Ashford Road",
        propertyType: "HMO",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-011",
        propertyAddress: "88 London Road",
        propertyType: "Flat",
        branch: "Kent",
        guaranteedRentStatus: "Pending",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000131",
    code: "L-000131",
    fullName: "Robert Patel",
    email: "robert.patel@email.com",
    phone: "07700 318294",
    line1: "62 Barking Road",
    townCity: "London",
    postcode: "E16 1EN",
    branch: "London",
    status: "Active",
    bankName: "HSBC UK",
    maskedAccount: "**** 5109",
    properties: [
      {
        propertyId: "prop-012",
        propertyAddress: "62 Barking Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000132",
    code: "L-000132",
    fullName: "Hannah Clarke",
    email: "hannah.clarke@email.com",
    phone: "07700 549012",
    line1: "19 High Road",
    townCity: "Romford",
    postcode: "RM6 6AS",
    branch: "Essex",
    status: "Active",
    bankName: "Barclays",
    maskedAccount: "**** 1765",
    properties: [
      {
        propertyId: "prop-003",
        propertyAddress: "19 High Road",
        propertyType: "Flat",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000133",
    code: "L-000133",
    fullName: "Daniel Evans",
    email: "daniel.evans@email.com",
    phone: "07700 662301",
    line1: "71 Canterbury Road",
    townCity: "Dartford",
    postcode: "DA1 3BG",
    branch: "Kent",
    status: "Active",
    bankName: "NatWest",
    maskedAccount: "**** 4432",
    properties: [
      {
        propertyId: "prop-004",
        propertyAddress: "71 Canterbury Road",
        propertyType: "House",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000134",
    code: "L-000134",
    type: "Company",
    fullName: "Eastgate Lettings Holdings",
    companyReg: "11904328",
    primaryContact: "Alistair Reed",
    email: "ops@eastgateholdings.co.uk",
    phone: "020 8555 2190",
    line1: "101 Stratford High Street",
    townCity: "London",
    postcode: "E15 2QQ",
    branch: "London",
    status: "Active",
    bankName: "Lloyds Bank",
    maskedAccount: "**** 7741",
    properties: [
      {
        propertyId: "prop-001",
        propertyAddress: "101 Stratford High Street",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
      {
        propertyId: "prop-002",
        propertyAddress: "35 Leytonstone Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000135",
    code: "L-000135",
    fullName: "Catherine Brooks",
    email: "catherine.brooks@email.com",
    phone: "07700 778123",
    line1: "8 Parkway",
    townCity: "Chelmsford",
    postcode: "CM2 0NF",
    branch: "Essex",
    status: "Archived",
    bankName: "Halifax",
    maskedAccount: "**** 0934",
    properties: [],
    agreement: null,
  }),
  createLandlordSeed({
    id: "l-000136",
    code: "L-000136",
    fullName: "Tariq Mahmood",
    email: "tariq.mahmood@email.com",
    phone: "07700 884512",
    line1: "29 Green Street",
    townCity: "London",
    postcode: "E7 8JF",
    branch: "London",
    status: "Active",
    bankName: "Barclays",
    maskedAccount: "**** 6182",
    properties: [
      {
        propertyId: "prop-005",
        propertyAddress: "29 Green Street",
        propertyType: "HMO",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000137",
    code: "L-000137",
    fullName: "Lucy Henderson",
    email: "lucy.henderson@email.com",
    phone: "07700 993412",
    line1: "47 High Street",
    townCity: "Canterbury",
    postcode: "CT1 2RY",
    branch: "Kent",
    status: "Active",
    bankName: "Santander UK",
    maskedAccount: "**** 3510",
    properties: [
      {
        propertyId: "prop-006",
        propertyAddress: "47 High Street",
        propertyType: "House",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000138",
    code: "L-000138",
    fullName: "Andrew Foster",
    email: "andrew.foster@email.com",
    phone: "07700 102938",
    line1: "52 Southend Road",
    townCity: "Essex",
    postcode: "SS1 2AA",
    branch: "Essex",
    status: "Archived",
    bankName: "HSBC UK",
    maskedAccount: "**** 8045",
    properties: [],
    agreement: null,
  }),
  createLandlordSeed({
    id: "l-000139",
    code: "L-000139",
    type: "Company",
    fullName: "Kensington Asset Partners",
    companyReg: "08734190",
    primaryContact: "Olivia Vance",
    email: "finance@kensingtonap.co.uk",
    phone: "020 7946 0882",
    line1: "15 Cromwell Road",
    townCity: "London",
    postcode: "SW7 2JB",
    branch: "London",
    status: "Active",
    bankName: "Barclays Corporate",
    maskedAccount: "**** 9201",
    properties: [
      {
        propertyId: "prop-007",
        propertyAddress: "15 Cromwell Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000140",
    code: "L-000140",
    fullName: "Grace Okafor",
    email: "grace.okafor@email.com",
    phone: "07700 229911",
    line1: "33 Romford Road",
    townCity: "London",
    postcode: "E15 4LY",
    branch: "London",
    status: "Active",
    bankName: "Monzo Business",
    maskedAccount: "**** 4490",
    properties: [
      {
        propertyId: "prop-008",
        propertyAddress: "33 Romford Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000141",
    code: "L-000141",
    fullName: "Peter Reynolds",
    email: "peter.reynolds@email.com",
    phone: "07700 338822",
    line1: "10 Tonbridge Road",
    townCity: "Maidstone",
    postcode: "ME16 8RL",
    branch: "Kent",
    status: "Active",
    bankName: "Lloyds Bank",
    maskedAccount: "**** 1187",
    properties: [
      {
        propertyId: "prop-009",
        propertyAddress: "10 Tonbridge Road",
        propertyType: "House",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000142",
    code: "L-000142",
    fullName: "Zainab Hussein",
    email: "zainab.hussein@email.com",
    phone: "07700 447733",
    line1: "66 Cranbrook Road",
    townCity: "Ilford",
    postcode: "IG1 4NH",
    branch: "Essex",
    status: "Active",
    bankName: "NatWest",
    maskedAccount: "**** 5623",
    properties: [
      {
        propertyId: "prop-010",
        propertyAddress: "66 Cranbrook Road",
        propertyType: "Flat",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000143",
    code: "L-000143",
    fullName: "Simon Turner",
    email: "simon.turner@email.com",
    phone: "07700 556644",
    line1: "21 Whitechapel Road",
    townCity: "London",
    postcode: "E1 1DU",
    branch: "London",
    status: "Archived",
    bankName: "Barclays",
    maskedAccount: "**** 3309",
    properties: [],
    agreement: null,
  }),
  createLandlordSeed({
    id: "l-000144",
    code: "L-000144",
    type: "Company",
    fullName: "Crownfield Properties LLP",
    companyReg: "OC418902",
    primaryContact: "Edward Shaw",
    email: "admin@crownfieldllp.co.uk",
    phone: "01245 204910",
    line1: "9 Duke Street",
    townCity: "Chelmsford",
    postcode: "CM1 1HL",
    branch: "Essex",
    status: "Active",
    bankName: "HSBC Commercial",
    maskedAccount: "**** 7812",
    properties: [
      {
        propertyId: "prop-011",
        propertyAddress: "9 Duke Street",
        propertyType: "Flat",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000145",
    code: "L-000145",
    fullName: "Megan Jenkins",
    email: "megan.jenkins@email.com",
    phone: "07700 665533",
    line1: "42 Gravesend Road",
    townCity: "Dartford",
    postcode: "DA2 6PN",
    branch: "Kent",
    status: "Active",
    bankName: "Santander UK",
    maskedAccount: "**** 2049",
    properties: [
      {
        propertyId: "prop-012",
        propertyAddress: "42 Gravesend Road",
        propertyType: "House",
        branch: "Kent",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000146",
    code: "L-000146",
    fullName: "Nicholas Ward",
    email: "nicholas.ward@email.com",
    phone: "07700 774422",
    line1: "83 Mile End Road",
    townCity: "London",
    postcode: "E1 4UJ",
    branch: "London",
    status: "Active",
    bankName: "Barclays",
    maskedAccount: "**** 6904",
    properties: [
      {
        propertyId: "prop-001",
        propertyAddress: "83 Mile End Road",
        propertyType: "Flat",
        branch: "London",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000147",
    code: "L-000147",
    fullName: "Claire Morris",
    email: "claire.morris@email.com",
    phone: "07700 883311",
    line1: "17 Brentwood Road",
    townCity: "Romford",
    postcode: "RM1 2EY",
    branch: "Essex",
    status: "Active",
    bankName: "Lloyds Bank",
    maskedAccount: "**** 5120",
    properties: [
      {
        propertyId: "prop-002",
        propertyAddress: "17 Brentwood Road",
        propertyType: "House",
        branch: "Essex",
        guaranteedRentStatus: "Active",
      },
    ],
  }),
  createLandlordSeed({
    id: "l-000148",
    code: "L-000148",
    fullName: "Richard Bell",
    email: "richard.bell@email.com",
    phone: "07700 992200",
    line1: "5 Rochester High Street",
    townCity: "Rochester",
    postcode: "ME1 1PY",
    branch: "Kent",
    status: "Archived",
    bankName: "NatWest",
    maskedAccount: "**** 8431",
    properties: [],
    agreement: null,
  }),
];

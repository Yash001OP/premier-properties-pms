export type TenantBookingType = "Private" | "Council";
export type TenantRecordStatus = "Active" | "Notice" | "Archived";
export type TenantRentFrequency = "Monthly" | "Weekly" | "Quarterly";
export type RightToRentStatus = "Verified" | "Pending" | "Expired" | "Not Required";
export type ESignatureStatus = "Signed" | "Sent / Pending" | "Not Sent";
export type TenantDocumentCategory =
  | "Tenancy Agreement"
  | "ID & Supporting"
  | "Tenancy"
  | "Right to Rent"
  | "Supporting"
  | "Other";

export interface TenantProfile {
  title: string;
  firstName: string;
  lastName: string;
  fullName: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  emergencyContact: {
    name: string;
    relationship: string;
    phone: string;
  };
}

export interface TenantPlacement {
  tenantType: TenantBookingType;
  propertyId: string;
  propertyName: string;
  postcode: string;
  unitName: string;
  branch: "London" | "Essex" | "Kent";
  moveInDate: string;
  leaseEndDate: string;
  monthlyRent: number;
  rentFrequency: TenantRentFrequency;
  depositAmount: number;
  depositSchemeRef: string;
  currentBalance: number;
  guarantor: "Yes" | "No";
  rightToRent: RightToRentStatus;
  leaseId: string;
  leaseRecordId?: string;
  agreementDocument: string;
  agreementDocumentUrl?: string | null;
  eSignatureStatus: ESignatureStatus;
  signedOn: string;
  councilAuthority?: string;
  councilCaseRef?: string;
  housingOfficerName?: string;
  housingOfficerPhone?: string;
  linkedLandlordId?: string;
  linkedLandlordName?: string;
  noticeDate?: string;
  moveOutDate?: string;
  noticeReason?: string;
}

export interface TenantDocumentRecord {
  id: string;
  name: string;
  category: TenantDocumentCategory;
  isTenancyAgreement?: boolean;
  uploadedDate: string;
  uploadedBy: string;
  access: "Confidential" | "Internal" | "Shared";
  fileSize?: string;
  previewUrl?: string | null;
}

export function findTenancyAgreementDocument(
  tenant: Pick<TenantRecord, "documents" | "placement">
): TenantDocumentRecord | undefined {
  const byFlag = tenant.documents.find(
    (d) => d.isTenancyAgreement || d.category === "Tenancy Agreement"
  );
  if (byFlag) return byFlag;
  if (tenant.placement.agreementDocument) {
    const byName = tenant.documents.find(
      (d) => d.name === tenant.placement.agreementDocument
    );
    if (byName) return byName;
  }
  return tenant.documents.find((d) => d.category === "Tenancy");
}

export interface TenancyHistoryRecord {
  id: string;
  period: string;
  propertyUnit: string;
  tenancyType: TenantBookingType;
  rentLabel: string;
  status: "Current" | "Ended";
  leaseId: string;
  depositSchemeRef: string;
  notes: string;
}

export interface RecordTimelineEvent {
  id: string;
  label: string;
  dateLabel: string;
  recorded: boolean;
}

export interface TenantRecord {
  id: string;
  tenantCode: string;
  status: TenantRecordStatus;
  profile: TenantProfile;
  placement: TenantPlacement;
  documents: TenantDocumentRecord[];
  tenancyHistory: TenancyHistoryRecord[];
  recordHistory: RecordTimelineEvent[];
}

export interface PropertyUnitOption {
  propertyId: string;
  propertyName: string;
  postcode: string;
  branch: "London" | "Essex" | "Kent";
  units: string[];
}

export const PROPERTY_UNIT_CATALOG: PropertyUnitOption[] = [
  {
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    postcode: "RM10 9YN",
    branch: "London",
    units: ["Unit 1", "Unit 2", "Unit 3"],
  },
  {
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    postcode: "IG1 4AB",
    branch: "Essex",
    units: ["Room 1", "Room 2", "Room 3", "Room 4"],
  },
  {
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    postcode: "ME14 2TR",
    branch: "Kent",
    units: ["Unit 1", "Unit 2", "Unit 4"],
  },
  {
    propertyId: "prop-004",
    propertyName: "41 Maple Close",
    postcode: "E15 3KL",
    branch: "London",
    units: ["Unit 1", "Unit 2", "Unit 3"],
  },
  {
    propertyId: "prop-005",
    propertyName: "12 High Street",
    postcode: "N1 3AB",
    branch: "London",
    units: ["Unit 1", "Unit 2", "Unit 3", "Unit 4"],
  },
  {
    propertyId: "prop-006",
    propertyName: "78 Victoria Road",
    postcode: "CM1 1JR",
    branch: "Essex",
    units: ["Flat A", "Flat B", "Flat C"],
  },
  {
    propertyId: "prop-007",
    propertyName: "9 Riverside Terrace",
    postcode: "DA1 2PQ",
    branch: "Kent",
    units: ["Unit 1", "Unit 2"],
  },
];

export const TENANT_BRANCHES = ["London", "Essex", "Kent"] as const;

export const TENANT_RELATIONSHIPS = [
  "Spouse",
  "Partner",
  "Parent",
  "Sibling",
  "Relative",
  "Friend",
  "Support Worker",
  "Other",
] as const;

export const COUNCIL_AUTHORITIES = [
  "London Borough of Barking & Dagenham",
  "London Borough of Newham",
  "London Borough of Hackney",
  "Essex County Council",
  "Kent County Council",
  "London Borough of Redbridge",
] as const;

export function formatUkDateLabel(isoOrLabel: string): string {
  if (!isoOrLabel) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrLabel)) {
    const [y, m, d] = isoOrLabel.split("-").map(Number);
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
    return `${String(d).padStart(2, "0")} ${months[(m - 1) % 12]} ${y}`;
  }
  return isoOrLabel;
}

export function formatGbpAmount(amount: number): string {
  return `£${amount.toLocaleString("en-GB")}`;
}

function buildTenantRecord(seed: {
  id: string;
  tenantCode: string;
  title?: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  emergencyName: string;
  emergencyRelation: string;
  emergencyPhone: string;
  tenantType: TenantBookingType;
  propertyId: string;
  propertyName: string;
  postcode: string;
  unitName: string;
  branch: "London" | "Essex" | "Kent";
  moveInDate: string;
  leaseEndDate: string;
  monthlyRent: number;
  depositAmount: number;
  depositSchemeRef: string;
  currentBalance: number;
  status: TenantRecordStatus;
  leaseId: string;
  eSignatureStatus?: ESignatureStatus;
  signedOn?: string;
  councilAuthority?: string;
  councilCaseRef?: string;
  housingOfficerName?: string;
  housingOfficerPhone?: string;
  previousPropertyUnit?: string;
  previousPeriod?: string;
  previousRent?: number;
  noticeDate?: string;
  moveOutDate?: string;
  noticeReason?: string;
}): TenantRecord {
  const fullName = `${seed.firstName} ${seed.lastName}`;
  const agreementDoc = `Tenancy_Agreement_${seed.tenantCode}.pdf`;
  const signedOn = seed.signedOn ?? seed.moveInDate;
  const eSig = seed.eSignatureStatus ?? "Signed";

  const tenancyHistory: TenancyHistoryRecord[] = [
    {
      id: `${seed.id}-hist-1`,
      period: `${seed.moveInDate} – ${seed.leaseEndDate}`,
      propertyUnit: `${seed.propertyName} / ${seed.unitName}`,
      tenancyType: seed.tenantType,
      rentLabel: `${formatGbpAmount(seed.monthlyRent)} / month`,
      status: seed.status === "Archived" ? "Ended" : "Current",
      leaseId: seed.leaseId,
      depositSchemeRef: seed.depositSchemeRef,
      notes:
        seed.tenantType === "Council"
          ? `Council placement administered via ${seed.councilAuthority ?? "Local Authority"}.`
          : "Standard Assured Shorthold Tenancy (AST) agreement.",
    },
  ];

  if (seed.previousPropertyUnit && seed.previousPeriod) {
    tenancyHistory.push({
      id: `${seed.id}-hist-2`,
      period: seed.previousPeriod,
      propertyUnit: seed.previousPropertyUnit,
      tenancyType: seed.tenantType,
      rentLabel: `${formatGbpAmount(seed.previousRent ?? seed.monthlyRent - 50)} / month`,
      status: "Ended",
      leaseId: `L-000${seed.tenantCode.slice(-3)}P`,
      depositSchemeRef: "DPS-098412",
      notes: "Previous tenancy completed with full deposit return and checkout inventory signed.",
    });
  }

  return {
    id: seed.id,
    tenantCode: seed.tenantCode,
    status: seed.status,
    profile: {
      title: seed.title ?? "Mr",
      firstName: seed.firstName,
      lastName: seed.lastName,
      fullName,
      dateOfBirth: seed.dateOfBirth,
      phone: seed.phone,
      email: seed.email,
      emergencyContact: {
        name: seed.emergencyName,
        relationship: seed.emergencyRelation,
        phone: seed.emergencyPhone,
      },
    },
    placement: {
      tenantType: seed.tenantType,
      propertyId: seed.propertyId,
      propertyName: seed.propertyName,
      postcode: seed.postcode,
      unitName: seed.unitName,
      branch: seed.branch,
      moveInDate: seed.moveInDate,
      leaseEndDate: seed.leaseEndDate,
      monthlyRent: seed.monthlyRent,
      rentFrequency: "Monthly",
      depositAmount: seed.depositAmount,
      depositSchemeRef: seed.depositSchemeRef,
      currentBalance: seed.currentBalance,
      guarantor: seed.tenantType === "Private" ? "Yes" : "No",
      rightToRent: "Verified",
      leaseId: seed.leaseId,
      agreementDocument: agreementDoc,
      eSignatureStatus: eSig,
      signedOn,
      councilAuthority: seed.councilAuthority,
      councilCaseRef: seed.councilCaseRef,
      housingOfficerName: seed.housingOfficerName,
      housingOfficerPhone: seed.housingOfficerPhone,
      noticeDate: seed.noticeDate,
      moveOutDate: seed.moveOutDate,
      noticeReason: seed.noticeReason,
    },
    documents: [
      {
        id: `${seed.id}-doc-1`,
        name: "Passport_Copy.pdf",
        category: "ID & Supporting",
        uploadedDate: seed.moveInDate,
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "1.2 MB",
      },
      {
        id: `${seed.id}-doc-2`,
        name: "Right_to_Rent_Check.pdf",
        category: "Right to Rent",
        uploadedDate: seed.moveInDate,
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "640 KB",
      },
      {
        id: `${seed.id}-doc-3`,
        name: agreementDoc,
        category: "Tenancy",
        uploadedDate: seed.moveInDate,
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "1.8 MB",
      },
      {
        id: `${seed.id}-doc-4`,
        name: "Guarantor_Document.pdf",
        category: "Supporting",
        uploadedDate: "28 Mar 2026",
        uploadedBy: "John Doe",
        access: "Confidential",
        fileSize: "920 KB",
      },
    ],
    tenancyHistory,
    recordHistory: [
      {
        id: `${seed.id}-ev-1`,
        label: "Tenant record created",
        dateLabel: "28 Mar 2026",
        recorded: true,
      },
      {
        id: `${seed.id}-ev-2`,
        label: "Tenancy agreement signed",
        dateLabel: signedOn,
        recorded: eSig === "Signed",
      },
      {
        id: `${seed.id}-ev-3`,
        label: "Rent details updated",
        dateLabel: seed.moveInDate,
        recorded: true,
      },
      {
        id: `${seed.id}-ev-4`,
        label: "Notice / Move-Out recorded",
        dateLabel: seed.noticeDate ? seed.noticeDate : "No record",
        recorded: Boolean(seed.noticeDate),
      },
    ],
  };
}

export const INITIAL_TENANTS_DATA: TenantRecord[] = [
  buildTenantRecord({
    id: "t-000123",
    tenantCode: "T-000123",
    title: "Mr",
    firstName: "John",
    lastName: "Smith",
    dateOfBirth: "15 Apr 1990",
    phone: "+44 7700 123456",
    email: "john.smith@email.com",
    emergencyName: "Emma Smith",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 654321",
    tenantType: "Private",
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    postcode: "RM10 9YN",
    unitName: "Unit 1",
    branch: "London",
    moveInDate: "01 Apr 2026",
    leaseEndDate: "31 Mar 2027",
    monthlyRent: 1150,
    depositAmount: 1150,
    depositSchemeRef: "DPS-123456",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000789",
    previousPropertyUnit: "18 Oak Street / Room 3",
    previousPeriod: "01 Apr 2025 – 31 Mar 2026",
    previousRent: 1100,
  }),
  buildTenantRecord({
    id: "t-000124",
    tenantCode: "T-000124",
    title: "Ms",
    firstName: "Emily",
    lastName: "Carter",
    dateOfBirth: "22 Aug 1988",
    phone: "+44 7700 223491",
    email: "emily.carter@email.com",
    emergencyName: "Hannah Carter",
    emergencyRelation: "Sibling",
    emergencyPhone: "+44 7700 918273",
    tenantType: "Council",
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    postcode: "IG1 4AB",
    unitName: "Room 3",
    branch: "Essex",
    moveInDate: "01 Jul 2026",
    leaseEndDate: "30 Jun 2027",
    monthlyRent: 1280,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-402",
    currentBalance: 250,
    status: "Active",
    leaseId: "L-000790",
    councilAuthority: "Essex County Council",
    councilCaseRef: "ECC-2026-4418",
    housingOfficerName: "Rachel Green",
    housingOfficerPhone: "+44 1245 430112",
    previousPropertyUnit: "78 Victoria Road / Flat B",
    previousPeriod: "01 Jul 2025 – 30 Jun 2026",
    previousRent: 1200,
  }),
  buildTenantRecord({
    id: "t-000125",
    tenantCode: "T-000125",
    title: "Mr",
    firstName: "David",
    lastName: "Brown",
    dateOfBirth: "09 Nov 1985",
    phone: "+44 7700 334512",
    email: "david.brown@email.com",
    emergencyName: "Claire Brown",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 334599",
    tenantType: "Private",
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    postcode: "ME14 2TR",
    unitName: "Unit 4",
    branch: "Kent",
    moveInDate: "15 May 2026",
    leaseEndDate: "14 May 2027",
    monthlyRent: 1200,
    depositAmount: 1380,
    depositSchemeRef: "TDS-882410",
    currentBalance: 120,
    status: "Active",
    leaseId: "L-000791",
  }),
  buildTenantRecord({
    id: "t-000126",
    tenantCode: "T-000126",
    title: "Mrs",
    firstName: "Amina",
    lastName: "Patel",
    dateOfBirth: "14 Feb 1992",
    phone: "+44 7700 445601",
    email: "amina.patel@email.com",
    emergencyName: "Rohan Patel",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 445699",
    tenantType: "Council",
    propertyId: "prop-004",
    propertyName: "41 Maple Close",
    postcode: "E15 3KL",
    unitName: "Unit 2",
    branch: "London",
    moveInDate: "01 Oct 2025",
    leaseEndDate: "30 Sep 2026",
    monthlyRent: 1350,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-519",
    currentBalance: 0,
    status: "Notice",
    leaseId: "L-000792",
    councilAuthority: "London Borough of Newham",
    councilCaseRef: "LBN-2025-9921",
    housingOfficerName: "Marcus Cole",
    housingOfficerPhone: "+44 20 8430 2000",
    noticeDate: "01 Aug 2026",
    moveOutDate: "30 Sep 2026",
    noticeReason: "Council permanent housing transfer",
  }),
  buildTenantRecord({
    id: "t-000127",
    tenantCode: "T-000127",
    title: "Mr",
    firstName: "Oliver",
    lastName: "Bennett",
    dateOfBirth: "04 Jun 1991",
    phone: "+44 7700 556710",
    email: "oliver.bennett@email.com",
    emergencyName: "Sarah Bennett",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 556788",
    tenantType: "Private",
    propertyId: "prop-005",
    propertyName: "12 High Street",
    postcode: "N1 3AB",
    unitName: "Unit 1",
    branch: "London",
    moveInDate: "01 May 2026",
    leaseEndDate: "30 Apr 2027",
    monthlyRent: 1450,
    depositAmount: 1670,
    depositSchemeRef: "DPS-441920",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000793",
  }),
  buildTenantRecord({
    id: "t-000128",
    tenantCode: "T-000128",
    title: "Ms",
    firstName: "Priya",
    lastName: "Sharma",
    dateOfBirth: "19 Dec 1993",
    phone: "+44 7700 667812",
    email: "priya.sharma@email.com",
    emergencyName: "Vikram Sharma",
    emergencyRelation: "Sibling",
    emergencyPhone: "+44 7700 667890",
    tenantType: "Council",
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    postcode: "RM10 9YN",
    unitName: "Unit 2",
    branch: "London",
    moveInDate: "15 Mar 2026",
    leaseEndDate: "14 Mar 2027",
    monthlyRent: 1220,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-604",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000794",
    councilAuthority: "London Borough of Barking & Dagenham",
    councilCaseRef: "LBBD-2026-1129",
    housingOfficerName: "Nadia Begum",
    housingOfficerPhone: "+44 20 8215 3000",
  }),
  buildTenantRecord({
    id: "t-000129",
    tenantCode: "T-000129",
    title: "Mr",
    firstName: "Liam",
    lastName: "O'Connor",
    dateOfBirth: "27 Jan 1987",
    phone: "+44 7700 778921",
    email: "liam.oconnor@email.com",
    emergencyName: "Aoife O'Connor",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 778944",
    tenantType: "Private",
    propertyId: "prop-006",
    propertyName: "78 Victoria Road",
    postcode: "CM1 1JR",
    unitName: "Flat A",
    branch: "Essex",
    moveInDate: "01 Feb 2026",
    leaseEndDate: "31 Jan 2027",
    monthlyRent: 1180,
    depositAmount: 1360,
    depositSchemeRef: "MYD-771203",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000795",
  }),
  buildTenantRecord({
    id: "t-000130",
    tenantCode: "T-000130",
    title: "Mrs",
    firstName: "Fatima",
    lastName: "Hassan",
    dateOfBirth: "11 Sep 1984",
    phone: "+44 7700 889012",
    email: "fatima.hassan@email.com",
    emergencyName: "Yusuf Hassan",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 889077",
    tenantType: "Council",
    propertyId: "prop-005",
    propertyName: "12 High Street",
    postcode: "N1 3AB",
    unitName: "Unit 2",
    branch: "London",
    moveInDate: "01 Jun 2026",
    leaseEndDate: "31 May 2027",
    monthlyRent: 1450,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-710",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000796",
    councilAuthority: "London Borough of Hackney",
    councilCaseRef: "LBH-2026-3087",
    housingOfficerName: "Daniel Brooks",
    housingOfficerPhone: "+44 20 8356 3000",
  }),
  buildTenantRecord({
    id: "t-000131",
    tenantCode: "T-000131",
    title: "Mr",
    firstName: "Daniel",
    lastName: "Hughes",
    dateOfBirth: "05 Mar 1994",
    phone: "+44 7700 901122",
    email: "daniel.hughes@email.com",
    emergencyName: "Gareth Hughes",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 901199",
    tenantType: "Private",
    propertyId: "prop-007",
    propertyName: "9 Riverside Terrace",
    postcode: "DA1 2PQ",
    unitName: "Unit 1",
    branch: "Kent",
    moveInDate: "01 Apr 2026",
    leaseEndDate: "31 Mar 2027",
    monthlyRent: 1090,
    depositAmount: 1250,
    depositSchemeRef: "DPS-552019",
    currentBalance: 340,
    status: "Active",
    leaseId: "L-000797",
  }),
  buildTenantRecord({
    id: "t-000132",
    tenantCode: "T-000132",
    title: "Ms",
    firstName: "Chloe",
    lastName: "Davies",
    dateOfBirth: "30 Jul 1995",
    phone: "+44 7700 912233",
    email: "chloe.davies@email.com",
    emergencyName: "Megan Davies",
    emergencyRelation: "Sibling",
    emergencyPhone: "+44 7700 912299",
    tenantType: "Private",
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    postcode: "IG1 4AB",
    unitName: "Room 1",
    branch: "Essex",
    moveInDate: "10 Jan 2026",
    leaseEndDate: "09 Jan 2027",
    monthlyRent: 980,
    depositAmount: 1130,
    depositSchemeRef: "TDS-662910",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000798",
  }),
  buildTenantRecord({
    id: "t-000133",
    tenantCode: "T-000133",
    title: "Mr",
    firstName: "Samuel",
    lastName: "Adeyemi",
    dateOfBirth: "18 Oct 1986",
    phone: "+44 7700 923344",
    email: "samuel.adeyemi@email.com",
    emergencyName: "Grace Adeyemi",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 923388",
    tenantType: "Council",
    propertyId: "prop-004",
    propertyName: "41 Maple Close",
    postcode: "E15 3KL",
    unitName: "Unit 1",
    branch: "London",
    moveInDate: "01 May 2026",
    leaseEndDate: "30 Apr 2027",
    monthlyRent: 1320,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-812",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000799",
    councilAuthority: "London Borough of Newham",
    councilCaseRef: "LBN-2026-5201",
    housingOfficerName: "Marcus Cole",
    housingOfficerPhone: "+44 20 8430 2000",
  }),
  buildTenantRecord({
    id: "t-000134",
    tenantCode: "T-000134",
    title: "Ms",
    firstName: "Sophie",
    lastName: "Walker",
    dateOfBirth: "02 May 1991",
    phone: "+44 7700 934455",
    email: "sophie.walker@email.com",
    emergencyName: "Mark Walker",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 934499",
    tenantType: "Private",
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    postcode: "ME14 2TR",
    unitName: "Unit 1",
    branch: "Kent",
    moveInDate: "01 Aug 2025",
    leaseEndDate: "31 Jul 2026",
    monthlyRent: 1125,
    depositAmount: 1295,
    depositSchemeRef: "DPS-778912",
    currentBalance: 0,
    status: "Notice",
    leaseId: "L-000800",
    noticeDate: "01 Jun 2026",
    moveOutDate: "31 Jul 2026",
    noticeReason: "Relocating for employment",
  }),
  buildTenantRecord({
    id: "t-000135",
    tenantCode: "T-000135",
    title: "Mr",
    firstName: "Mohammed",
    lastName: "Rahman",
    dateOfBirth: "12 Apr 1983",
    phone: "+44 7700 945566",
    email: "mohammed.rahman@email.com",
    emergencyName: "Aisha Rahman",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 945599",
    tenantType: "Council",
    propertyId: "prop-006",
    propertyName: "78 Victoria Road",
    postcode: "CM1 1JR",
    unitName: "Flat B",
    branch: "Essex",
    moveInDate: "15 Apr 2026",
    leaseEndDate: "14 Apr 2027",
    monthlyRent: 1240,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-845",
    currentBalance: 180,
    status: "Active",
    leaseId: "L-000801",
    councilAuthority: "London Borough of Redbridge",
    councilCaseRef: "LBR-2026-2214",
    housingOfficerName: "Helen Morris",
    housingOfficerPhone: "+44 20 8554 5000",
  }),
  buildTenantRecord({
    id: "t-000136",
    tenantCode: "T-000136",
    title: "Ms",
    firstName: "Hannah",
    lastName: "Taylor",
    dateOfBirth: "23 Nov 1992",
    phone: "+44 7700 956677",
    email: "hannah.taylor@email.com",
    emergencyName: "Peter Taylor",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 956688",
    tenantType: "Private",
    propertyId: "prop-005",
    propertyName: "12 High Street",
    postcode: "N1 3AB",
    unitName: "Unit 3",
    branch: "London",
    moveInDate: "01 Sep 2026",
    leaseEndDate: "31 Aug 2027",
    monthlyRent: 1390,
    depositAmount: 1600,
    depositSchemeRef: "TDS-902311",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000802",
    eSignatureStatus: "Sent / Pending",
  }),
  buildTenantRecord({
    id: "t-000137",
    tenantCode: "T-000137",
    title: "Mr",
    firstName: "Lucas",
    lastName: "Kowalski",
    dateOfBirth: "07 Feb 1989",
    phone: "+44 7700 967788",
    email: "lucas.kowalski@email.com",
    emergencyName: "Anna Kowalska",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 967799",
    tenantType: "Private",
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    postcode: "RM10 9YN",
    unitName: "Unit 3",
    branch: "London",
    moveInDate: "01 Jun 2026",
    leaseEndDate: "31 May 2027",
    monthlyRent: 1210,
    depositAmount: 1395,
    depositSchemeRef: "DPS-918442",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000803",
  }),
  buildTenantRecord({
    id: "t-000138",
    tenantCode: "T-000138",
    title: "Mrs",
    firstName: "Grace",
    lastName: "Mensah",
    dateOfBirth: "16 Jun 1987",
    phone: "+44 7700 978899",
    email: "grace.mensah@email.com",
    emergencyName: "Kwame Mensah",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 978811",
    tenantType: "Council",
    propertyId: "prop-007",
    propertyName: "9 Riverside Terrace",
    postcode: "DA1 2PQ",
    unitName: "Unit 2",
    branch: "Kent",
    moveInDate: "01 Mar 2026",
    leaseEndDate: "28 Feb 2027",
    monthlyRent: 1175,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-901",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000804",
    councilAuthority: "Kent County Council",
    councilCaseRef: "KCC-2026-7731",
    housingOfficerName: "Toby Jenkins",
    housingOfficerPhone: "+44 3000 414141",
  }),
  buildTenantRecord({
    id: "t-000139",
    tenantCode: "T-000139",
    title: "Mr",
    firstName: "Benjamin",
    lastName: "Clark",
    dateOfBirth: "29 Aug 1990",
    phone: "+44 7700 989900",
    email: "benjamin.clark@email.com",
    emergencyName: "Lucy Clark",
    emergencyRelation: "Partner",
    emergencyPhone: "+44 7700 989911",
    tenantType: "Private",
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    postcode: "IG1 4AB",
    unitName: "Room 2",
    branch: "Essex",
    moveInDate: "01 Apr 2026",
    leaseEndDate: "31 Mar 2027",
    monthlyRent: 1020,
    depositAmount: 1175,
    depositSchemeRef: "DPS-104211",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000805",
  }),
  buildTenantRecord({
    id: "t-000140",
    tenantCode: "T-000140",
    title: "Ms",
    firstName: "Zara",
    lastName: "Ahmed",
    dateOfBirth: "03 Dec 1993",
    phone: "+44 7700 801234",
    email: "zara.ahmed@email.com",
    emergencyName: "Imran Ahmed",
    emergencyRelation: "Sibling",
    emergencyPhone: "+44 7700 801299",
    tenantType: "Council",
    propertyId: "prop-004",
    propertyName: "41 Maple Close",
    postcode: "E15 3KL",
    unitName: "Unit 3",
    branch: "London",
    moveInDate: "15 Feb 2026",
    leaseEndDate: "14 Feb 2027",
    monthlyRent: 1295,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-944",
    currentBalance: 95,
    status: "Active",
    leaseId: "L-000806",
    councilAuthority: "London Borough of Barking & Dagenham",
    councilCaseRef: "LBBD-2026-4402",
    housingOfficerName: "Nadia Begum",
    housingOfficerPhone: "+44 20 8215 3000",
  }),
  buildTenantRecord({
    id: "t-000141",
    tenantCode: "T-000141",
    title: "Mr",
    firstName: "Ethan",
    lastName: "Wright",
    dateOfBirth: "21 Jan 1992",
    phone: "+44 7700 812345",
    email: "ethan.wright@email.com",
    emergencyName: "Helen Wright",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 812399",
    tenantType: "Private",
    propertyId: "prop-006",
    propertyName: "78 Victoria Road",
    postcode: "CM1 1JR",
    unitName: "Flat C",
    branch: "Essex",
    moveInDate: "01 May 2026",
    leaseEndDate: "30 Apr 2027",
    monthlyRent: 1140,
    depositAmount: 1315,
    depositSchemeRef: "MYD-301988",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000807",
  }),
  buildTenantRecord({
    id: "t-000142",
    tenantCode: "T-000142",
    title: "Ms",
    firstName: "Amelia",
    lastName: "Wilson",
    dateOfBirth: "14 May 1994",
    phone: "+44 7700 823456",
    email: "amelia.wilson@email.com",
    emergencyName: "James Wilson",
    emergencyRelation: "Sibling",
    emergencyPhone: "+44 7700 823499",
    tenantType: "Private",
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    postcode: "ME14 2TR",
    unitName: "Unit 2",
    branch: "Kent",
    moveInDate: "01 Jul 2026",
    leaseEndDate: "30 Jun 2027",
    monthlyRent: 1190,
    depositAmount: 1370,
    depositSchemeRef: "TDS-418900",
    currentBalance: 0,
    status: "Active",
    leaseId: "L-000808",
  }),
  // Past / Archived Tenants (5 records so Past / Archived tab & 25 total are richly populated)
  buildTenantRecord({
    id: "t-000118",
    tenantCode: "T-000118",
    title: "Mr",
    firstName: "George",
    lastName: "Evans",
    dateOfBirth: "10 Mar 1982",
    phone: "+44 7700 712300",
    email: "george.evans@email.com",
    emergencyName: "Fiona Evans",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 712355",
    tenantType: "Private",
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    postcode: "RM10 9YN",
    unitName: "Unit 1",
    branch: "London",
    moveInDate: "01 Apr 2025",
    leaseEndDate: "31 Mar 2026",
    monthlyRent: 1100,
    depositAmount: 1100,
    depositSchemeRef: "DPS-091201",
    currentBalance: 0,
    status: "Archived",
    leaseId: "L-000741",
    noticeDate: "01 Feb 2026",
    moveOutDate: "31 Mar 2026",
    noticeReason: "End of fixed term — moved to own property",
  }),
  buildTenantRecord({
    id: "t-000119",
    tenantCode: "T-000119",
    title: "Ms",
    firstName: "Nadia",
    lastName: "Kerr",
    dateOfBirth: "08 Sep 1989",
    phone: "+44 7700 723400",
    email: "nadia.kerr@email.com",
    emergencyName: "Paul Kerr",
    emergencyRelation: "Parent",
    emergencyPhone: "+44 7700 723488",
    tenantType: "Council",
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    postcode: "IG1 4AB",
    unitName: "Room 4",
    branch: "Essex",
    moveInDate: "01 Jan 2025",
    leaseEndDate: "31 Dec 2025",
    monthlyRent: 1050,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-210",
    currentBalance: 0,
    status: "Archived",
    leaseId: "L-000742",
    councilAuthority: "Essex County Council",
    councilCaseRef: "ECC-2025-1182",
    housingOfficerName: "Rachel Green",
    housingOfficerPhone: "+44 1245 430112",
    noticeDate: "01 Nov 2025",
    moveOutDate: "31 Dec 2025",
    noticeReason: "Council placement completed",
  }),
  buildTenantRecord({
    id: "t-000120",
    tenantCode: "T-000120",
    title: "Mr",
    firstName: "Thomas",
    lastName: "Morgan",
    dateOfBirth: "19 Jul 1986",
    phone: "+44 7700 734500",
    email: "thomas.morgan@email.com",
    emergencyName: "Rachel Morgan",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 734599",
    tenantType: "Private",
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    postcode: "ME14 2TR",
    unitName: "Unit 4",
    branch: "Kent",
    moveInDate: "15 May 2025",
    leaseEndDate: "14 May 2026",
    monthlyRent: 1150,
    depositAmount: 1325,
    depositSchemeRef: "TDS-509231",
    currentBalance: 0,
    status: "Archived",
    leaseId: "L-000743",
    noticeDate: "14 Mar 2026",
    moveOutDate: "14 May 2026",
    noticeReason: "Relocated overseas",
  }),
  buildTenantRecord({
    id: "t-000121",
    tenantCode: "T-000121",
    title: "Mrs",
    firstName: "Rebecca",
    lastName: "Hall",
    dateOfBirth: "25 Nov 1990",
    phone: "+44 7700 745600",
    email: "rebecca.hall@email.com",
    emergencyName: "Steven Hall",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 745677",
    tenantType: "Private",
    propertyId: "prop-005",
    propertyName: "12 High Street",
    postcode: "N1 3AB",
    unitName: "Unit 4",
    branch: "London",
    moveInDate: "01 Feb 2025",
    leaseEndDate: "31 Jan 2026",
    monthlyRent: 1400,
    depositAmount: 1615,
    depositSchemeRef: "DPS-602114",
    currentBalance: 0,
    status: "Archived",
    leaseId: "L-000744",
    noticeDate: "01 Dec 2025",
    moveOutDate: "31 Jan 2026",
    noticeReason: "Tenancy ended on schedule",
  }),
  buildTenantRecord({
    id: "t-000122",
    tenantCode: "T-000122",
    title: "Mr",
    firstName: "Hassan",
    lastName: "Ali",
    dateOfBirth: "04 Apr 1988",
    phone: "+44 7700 756700",
    email: "hassan.ali@email.com",
    emergencyName: "Mariam Ali",
    emergencyRelation: "Spouse",
    emergencyPhone: "+44 7700 756788",
    tenantType: "Council",
    propertyId: "prop-004",
    propertyName: "41 Maple Close",
    postcode: "E15 3KL",
    unitName: "Unit 2",
    branch: "London",
    moveInDate: "01 Sep 2024",
    leaseEndDate: "31 Aug 2025",
    monthlyRent: 1290,
    depositAmount: 0,
    depositSchemeRef: "COUNCIL-GTE-332",
    currentBalance: 0,
    status: "Archived",
    leaseId: "L-000745",
    councilAuthority: "London Borough of Newham",
    councilCaseRef: "LBN-2024-7710",
    housingOfficerName: "Marcus Cole",
    housingOfficerPhone: "+44 20 8430 2000",
    noticeDate: "01 Jul 2025",
    moveOutDate: "31 Aug 2025",
    noticeReason: "Council transfer completed",
  }),
];

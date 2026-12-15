export type ComplianceRecordType = "Compliance" | "Contract";
export type ComplianceExpiryStatus =
  | "Valid"
  | "Upcoming"
  | "Expiring Soon"
  | "Expired / Overdue";
export type ComplianceBranch = "London" | "Essex" | "Kent";

export type ReminderOffsetDays = 90 | 60 | 30 | 14 | 7 | 0;

export interface CertificateDocumentVersion {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: string;
  certificateType: string;
  issueDate: string;
  expiryDate: string;
  uploadedDate: string;
  uploadedBy: string;
  isCurrent: boolean;
}

export interface RenewalHistoryEntry {
  id: string;
  issueDate: string;
  expiryDate: string;
  previousDocument: CertificateDocumentVersion;
  updatedBy: string;
  renewalDate: string;
}

export interface ReminderRule {
  id: string;
  offsetDays: ReminderOffsetDays;
  label: string;
  enabled: boolean;
  recipients: string[];
  sent: boolean;
  sentAt?: string;
}

export interface ReminderLogEntry {
  id: string;
  offsetLabel: string;
  recipients: string[];
  sentAt: string;
  sentBy: string;
  channel: "Email" | "System Notification";
  status: "Sent" | "Delivered";
}

export interface ComplianceAuditEntry {
  id: string;
  action: string;
  detail: string;
  actor: string;
  timestamp: string;
}

export interface ComplianceRecord {
  id: string;
  recordCode: string;
  recordType: ComplianceRecordType;
  certificateType: string;
  propertyId: string;
  propertyName: string;
  branchId?: string;
  branch: ComplianceBranch;
  unitName: string;
  relatedParty: string;
  relatedPartyRole: "Landlord" | "Tenant" | "Council" | "Contractor";
  issueDate: string;
  expiryDate: string;
  currentDocument: CertificateDocumentVersion;
  documents: CertificateDocumentVersion[];
  renewalHistory: RenewalHistoryEntry[];
  reminders: ReminderRule[];
  reminderHistory: ReminderLogEntry[];
  auditTrail: ComplianceAuditEntry[];
}

export interface CompliancePropertyOption {
  propertyId: string;
  propertyName: string;
  branch: ComplianceBranch;
  defaultLandlord: string;
  units: string[];
}

export const COMPLIANCE_BRANCHES: readonly ComplianceBranch[] = [
  "London",
  "Essex",
  "Kent",
] as const;

export const COMPLIANCE_CERTIFICATE_TYPES = [
  "Gas Safety (CP12)",
  "EICR",
  "EPC",
  "Fire Safety Certificate",
  "HMO Licence",
  "PAT Testing",
  "Legionella Risk Assessment",
  "Tenant Lease",
  "Guaranteed Rent Agreement",
  "Landlord Management Contract",
] as const;

export const COMPLIANCE_PROPERTIES: CompliancePropertyOption[] = [
  {
    propertyId: "prop-002",
    propertyName: "18 Oak Street",
    branch: "London",
    defaultLandlord: "James Carter",
    units: ["Whole Property", "Unit 1", "Unit 2", "Unit 3"],
  },
  {
    propertyId: "prop-001",
    propertyName: "44 Clemence Road",
    branch: "London",
    defaultLandlord: "James Carter",
    units: ["Whole Property", "Unit 1", "Unit 2", "Unit 3"],
  },
  {
    propertyId: "prop-003",
    propertyName: "12 Maple Avenue",
    branch: "Kent",
    defaultLandlord: "David Brown",
    units: ["Whole Property", "Unit 1", "Unit 2", "Unit 4"],
  },
  {
    propertyId: "prop-004",
    propertyName: "26 Langley Crescent",
    branch: "Essex",
    defaultLandlord: "James Carter",
    units: ["Whole Property", "Flat A", "Flat B"],
  },
  {
    propertyId: "prop-005",
    propertyName: "12 High Street",
    branch: "London",
    defaultLandlord: "Sarah Wilson",
    units: ["Whole Property", "Unit 1", "Unit 2", "Unit 3"],
  },
  {
    propertyId: "prop-006",
    propertyName: "78 Victoria Road",
    branch: "Essex",
    defaultLandlord: "Sarah Wilson",
    units: ["Whole Property", "Flat A", "Flat B"],
  },
];

export const REMINDER_RECIPIENT_PRESETS = [
  "Landlord",
  "Property Manager",
  "Branch Admin",
  "Compliance Team",
  "Tenant",
] as const;


export function isoDaysFromToday(days: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(): string {
  return isoDaysFromToday(0);
}


export function calculateDaysRemaining(expiryDateIso: string): number {
  const [y, m, d] = expiryDateIso.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const expiry = new Date(y, m - 1, d);
  expiry.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffMs = expiry.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function computeExpiryStatus(expiryDateIso: string): ComplianceExpiryStatus {
  const days = calculateDaysRemaining(expiryDateIso);
  if (days <= 0) return "Expired / Overdue";
  if (days <= 30) return "Expiring Soon";
  if (days <= 90) return "Upcoming";
  return "Valid";
}

export function formatDaysLeftLabel(expiryDateIso: string): string {
  const days = calculateDaysRemaining(expiryDateIso);
  if (days < 0) return `Expired (${Math.abs(days)}d ago)`;
  if (days === 0) return "Expires today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

export function formatUkDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "—";
  const [y, m, d] = isoDate.split("-").map(Number);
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

export function buildDefaultReminderRules(
  recordId: string,
  daysLeft: number
): ReminderRule[] {
  const definitions: { offsetDays: ReminderOffsetDays; label: string }[] = [
    { offsetDays: 90, label: "90 days before expiry" },
    { offsetDays: 60, label: "60 days before expiry" },
    { offsetDays: 30, label: "30 days before expiry" },
    { offsetDays: 14, label: "14 days before expiry" },
    { offsetDays: 7, label: "7 days before expiry" },
    { offsetDays: 0, label: "On expiry date" },
  ];

  return definitions.map((def) => {
    const alreadyPassed = daysLeft < def.offsetDays;
    return {
      id: `${recordId}-rem-${def.offsetDays}`,
      offsetDays: def.offsetDays,
      label: def.label,
      enabled: def.offsetDays !== 60,
      recipients:
        def.offsetDays <= 14
          ? ["Landlord", "Property Manager", "Branch Admin"]
          : ["Landlord", "Property Manager"],
      sent: alreadyPassed && def.offsetDays !== 60,
      sentAt:
        alreadyPassed && def.offsetDays !== 60
          ? formatUkDate(isoDaysFromToday(-(def.offsetDays - daysLeft)))
          : undefined,
    };
  });
}

function buildSeedRecord(seed: {
  id: string;
  code: string;
  recordType: ComplianceRecordType;
  certificateType: string;
  propertyIdx: number;
  unitName: string;
  relatedParty: string;
  relatedPartyRole: "Landlord" | "Tenant" | "Council" | "Contractor";
  issueOffsetDays: number;
  expiryOffsetDays: number;
  fileName: string;
  fileSize: string;
  uploadedBy: string;
  previousVersions?: {
    fileName: string;
    fileSize: string;
    issueOffsetDays: number;
    expiryOffsetDays: number;
    renewalOffsetDays: number;
    updatedBy: string;
  }[];
}): ComplianceRecord {
  const prop = COMPLIANCE_PROPERTIES[seed.propertyIdx % COMPLIANCE_PROPERTIES.length];
  const issueDate = isoDaysFromToday(seed.issueOffsetDays);
  const expiryDate = isoDaysFromToday(seed.expiryOffsetDays);

  const currentDoc: CertificateDocumentVersion = {
    id: `${seed.id}-doc-current`,
    fileName: seed.fileName,
    fileType: "PDF",
    fileSize: seed.fileSize,
    certificateType: seed.certificateType,
    issueDate,
    expiryDate,
    uploadedDate: issueDate,
    uploadedBy: seed.uploadedBy,
    isCurrent: true,
  };

  const previousDocs: CertificateDocumentVersion[] = [];
  const renewalHistory: RenewalHistoryEntry[] = [];

  (seed.previousVersions ?? []).forEach((prev, idx) => {
    const prevIssue = isoDaysFromToday(prev.issueOffsetDays);
    const prevExpiry = isoDaysFromToday(prev.expiryOffsetDays);
    const renewalDate = isoDaysFromToday(prev.renewalOffsetDays);
    const prevDoc: CertificateDocumentVersion = {
      id: `${seed.id}-doc-prev-${idx + 1}`,
      fileName: prev.fileName,
      fileType: "PDF",
      fileSize: prev.fileSize,
      certificateType: seed.certificateType,
      issueDate: prevIssue,
      expiryDate: prevExpiry,
      uploadedDate: prevIssue,
      uploadedBy: prev.updatedBy,
      isCurrent: false,
    };
    previousDocs.push(prevDoc);
    renewalHistory.push({
      id: `${seed.id}-ren-${idx + 1}`,
      issueDate: prevIssue,
      expiryDate: prevExpiry,
      previousDocument: prevDoc,
      updatedBy: prev.updatedBy,
      renewalDate,
    });
  });

  const reminders = buildDefaultReminderRules(seed.id, seed.expiryOffsetDays);
  const reminderHistory: ReminderLogEntry[] = reminders
    .filter((r) => r.sent && r.sentAt)
    .map((r, idx) => ({
      id: `${seed.id}-remlog-${idx + 1}`,
      offsetLabel: r.label,
      recipients: r.recipients,
      sentAt: r.sentAt ?? formatUkDate(todayIsoDate()),
      sentBy: "Automated Scheduler",
      channel: "Email",
      status: "Delivered",
    }));

  const auditTrail: ComplianceAuditEntry[] = [
    {
      id: `${seed.id}-aud-1`,
      action: "Certificate Uploaded",
      detail: `${seed.fileName} recorded for ${prop.propertyName} (${seed.unitName}).`,
      actor: seed.uploadedBy,
      timestamp: formatUkDate(issueDate),
    },
    ...(renewalHistory.length > 0
      ? [
          {
            id: `${seed.id}-aud-2`,
            action: "Previous Version Archived",
            detail: `${renewalHistory[0].previousDocument.fileName} preserved in Renewals History.`,
            actor: renewalHistory[0].updatedBy,
            timestamp: formatUkDate(renewalHistory[0].renewalDate),
          },
        ]
      : []),
  ];

  return {
    id: seed.id,
    recordCode: seed.code,
    recordType: seed.recordType,
    certificateType: seed.certificateType,
    propertyId: prop.propertyId,
    propertyName: prop.propertyName,
    branch: prop.branch,
    unitName: seed.unitName,
    relatedParty: seed.relatedParty,
    relatedPartyRole: seed.relatedPartyRole,
    issueDate,
    expiryDate,
    currentDocument: currentDoc,
    documents: [currentDoc, ...previousDocs],
    renewalHistory,
    reminders,
    reminderHistory,
    auditTrail,
  };
}

export const INITIAL_COMPLIANCE_RECORDS: ComplianceRecord[] = [
  buildSeedRecord({
    id: "cmp-001",
    code: "CMP-0101",
    recordType: "Compliance",
    certificateType: "Gas Safety (CP12)",
    propertyIdx: 0, // 18 Oak Street
    unitName: "Unit 3",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -356,
    expiryOffsetDays: 9,
    fileName: "CP12_Gas_Safety_2025.pdf",
    fileSize: "1.2 MB",
    uploadedBy: "John Miller",
    previousVersions: [
      {
        fileName: "CP12_Gas_Safety_2024.pdf",
        fileSize: "1.1 MB",
        issueOffsetDays: -721,
        expiryOffsetDays: -356,
        renewalOffsetDays: -356,
        updatedBy: "John Miller",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-002",
    code: "CMP-0102",
    recordType: "Compliance",
    certificateType: "EICR",
    propertyIdx: 1,
    unitName: "Unit 1",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -1806,
    expiryOffsetDays: 19,
    fileName: "EICR_44_Clemence_2021.pdf",
    fileSize: "2.4 MB",
    uploadedBy: "Sarah Jenkins",
    previousVersions: [
      {
        fileName: "EICR_44_Clemence_2016.pdf",
        fileSize: "1.9 MB",
        issueOffsetDays: -3630,
        expiryOffsetDays: -1806,
        renewalOffsetDays: -1806,
        updatedBy: "Sarah Jenkins",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-003",
    code: "CNT-0103",
    recordType: "Contract",
    certificateType: "Tenant Lease",
    propertyIdx: 2,
    unitName: "Unit 4",
    relatedParty: "Emily Carter",
    relatedPartyRole: "Tenant",
    issueOffsetDays: -332,
    expiryOffsetDays: 33,
    fileName: "AST_Tenant_Lease_Emily_Carter.pdf",
    fileSize: "1.6 MB",
    uploadedBy: "John Miller",
    previousVersions: [
      {
        fileName: "AST_Tenant_Lease_2024.pdf",
        fileSize: "1.5 MB",
        issueOffsetDays: -697,
        expiryOffsetDays: -332,
        renewalOffsetDays: -332,
        updatedBy: "John Miller",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-004",
    code: "CMP-0104",
    recordType: "Compliance",
    certificateType: "EPC",
    propertyIdx: 3,
    unitName: "Whole Property",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -3670,
    expiryOffsetDays: -20,
    fileName: "EPC_26_Langley_Crescent.pdf",
    fileSize: "840 KB",
    uploadedBy: "Samira Ali",
  }),
  buildSeedRecord({
    id: "cmp-005",
    code: "CMP-0105",
    recordType: "Compliance",
    certificateType: "Fire Safety Certificate",
    propertyIdx: 4, // 12 High Street
    unitName: "Whole Property",
    relatedParty: "Sarah Wilson",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -350,
    expiryOffsetDays: 15,
    fileName: "Fire_Risk_Assessment_12_HighSt.pdf",
    fileSize: "3.1 MB",
    uploadedBy: "Daniel Cooper",
    previousVersions: [
      {
        fileName: "Fire_Risk_Assessment_2024.pdf",
        fileSize: "2.8 MB",
        issueOffsetDays: -715,
        expiryOffsetDays: -350,
        renewalOffsetDays: -350,
        updatedBy: "Daniel Cooper",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-006",
    code: "CNT-0106",
    recordType: "Contract",
    certificateType: "Guaranteed Rent Agreement",
    propertyIdx: 5, // 78 Victoria Road
    unitName: "Whole Property",
    relatedParty: "Sarah Wilson",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -310,
    expiryOffsetDays: 55,
    fileName: "Guaranteed_Rent_78_Victoria.pdf",
    fileSize: "1.8 MB",
    uploadedBy: "Sarah Jenkins",
  }),
  buildSeedRecord({
    id: "cmp-007",
    code: "CMP-0107",
    recordType: "Compliance",
    certificateType: "HMO Licence",
    propertyIdx: 0, // 18 Oak Street
    unitName: "Whole Property",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -1835,
    expiryOffsetDays: -8,
    fileName: "HMO_Licence_18_Oak_Street.pdf",
    fileSize: "1.4 MB",
    uploadedBy: "John Miller",
    previousVersions: [
      {
        fileName: "HMO_Licence_2017.pdf",
        fileSize: "1.3 MB",
        issueOffsetDays: -3660,
        expiryOffsetDays: -1835,
        renewalOffsetDays: -1835,
        updatedBy: "John Miller",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-008",
    code: "CMP-0108",
    recordType: "Compliance",
    certificateType: "Gas Safety (CP12)",
    propertyIdx: 1, // 44 Clemence Road
    unitName: "Unit 2",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -120,
    expiryOffsetDays: 245,
    fileName: "CP12_44_Clemence_Unit2_2026.pdf",
    fileSize: "1.1 MB",
    uploadedBy: "John Miller",
    previousVersions: [
      {
        fileName: "CP12_44_Clemence_Unit2_2025.pdf",
        fileSize: "1.0 MB",
        issueOffsetDays: -485,
        expiryOffsetDays: -120,
        renewalOffsetDays: -120,
        updatedBy: "John Miller",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-009",
    code: "CMP-0109",
    recordType: "Compliance",
    certificateType: "PAT Testing",
    propertyIdx: 2, // 12 Maple Avenue
    unitName: "Unit 1",
    relatedParty: "David Brown",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -340,
    expiryOffsetDays: 25,
    fileName: "PAT_Certificate_12_Maple.pdf",
    fileSize: "620 KB",
    uploadedBy: "Daniel Cooper",
  }),
  buildSeedRecord({
    id: "cmp-011",
    code: "CNT-0110",
    recordType: "Contract",
    certificateType: "Landlord Management Contract",
    propertyIdx: 4, // 12 High Street
    unitName: "Whole Property",
    relatedParty: "Sarah Wilson",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -290,
    expiryOffsetDays: 75,
    fileName: "Management_Agreement_12_HighSt.pdf",
    fileSize: "2.0 MB",
    uploadedBy: "Sarah Jenkins",
  }),
  buildSeedRecord({
    id: "cmp-012",
    code: "CMP-0111",
    recordType: "Compliance",
    certificateType: "Legionella Risk Assessment",
    propertyIdx: 5, // 78 Victoria Road
    unitName: "Flat A",
    relatedParty: "Sarah Wilson",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -735,
    expiryOffsetDays: -5,
    fileName: "Legionella_Assessment_78_Victoria.pdf",
    fileSize: "970 KB",
    uploadedBy: "Samira Ali",
  }),
  buildSeedRecord({
    id: "cmp-013",
    code: "CMP-0112",
    recordType: "Compliance",
    certificateType: "Gas Safety (CP12)",
    propertyIdx: 3, // 26 Langley Crescent
    unitName: "Flat B",
    relatedParty: "James Carter",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -60,
    expiryOffsetDays: 305,
    fileName: "CP12_26_Langley_2026.pdf",
    fileSize: "1.3 MB",
    uploadedBy: "John Miller",
    previousVersions: [
      {
        fileName: "CP12_26_Langley_2025.pdf",
        fileSize: "1.2 MB",
        issueOffsetDays: -425,
        expiryOffsetDays: -60,
        renewalOffsetDays: -60,
        updatedBy: "John Miller",
      },
    ],
  }),
  buildSeedRecord({
    id: "cmp-014",
    code: "CNT-0113",
    recordType: "Contract",
    certificateType: "Tenant Lease",
    propertyIdx: 0, // 18 Oak Street
    unitName: "Unit 1",
    relatedParty: "John Smith",
    relatedPartyRole: "Tenant",
    issueOffsetDays: -348,
    expiryOffsetDays: 17,
    fileName: "Tenant_Lease_John_Smith_Unit1.pdf",
    fileSize: "1.7 MB",
    uploadedBy: "Sarah Jenkins",
  }),
  buildSeedRecord({
    id: "cmp-015",
    code: "CMP-0114",
    recordType: "Compliance",
    certificateType: "EICR",
    propertyIdx: 2, // 12 Maple Avenue
    unitName: "Whole Property",
    relatedParty: "David Brown",
    relatedPartyRole: "Landlord",
    issueOffsetDays: -1780,
    expiryOffsetDays: 45,
    fileName: "EICR_12_Maple_Avenue.pdf",
    fileSize: "2.2 MB",
    uploadedBy: "Daniel Cooper",
  }),
];

import type { ComplianceItem } from "@/types/entities";
import {
  buildDefaultReminderRules,
  calculateDaysRemaining,
  formatUkDate,
  todayIsoDate,
  type ComplianceBranch,
  type ComplianceRecord,
  type CertificateDocumentVersion,
} from "@/features/compliance/data/compliance-module-data";

function mapBranchLabel(branchName: string): ComplianceBranch {
  const lower = branchName.toLowerCase();
  if (lower.includes("essex") || lower.includes("dagenham") || lower.includes("barking")) {
    return "Essex";
  }
  if (lower.includes("kent")) return "Kent";
  return "London";
}

function mapCertificateLabel(certificateType: string): string {
  if (certificateType === "EICR Electrical") return "EICR";
  if (certificateType === "EPC Rating") return "EPC";
  if (certificateType === "Fire Risk Assessment") return "Fire Safety Certificate";
  if (certificateType === "Legionella Check") return "Legionella Risk Assessment";
  return certificateType;
}

export function mapApiComplianceItemToRecord(item: ComplianceItem): ComplianceRecord {
  const today = todayIsoDate();
  const issueDate = item.issuedDate ?? today;
  const expiryDate = item.expiryDate ?? today;
  const doc: CertificateDocumentVersion = {
    id: `${item.id}-doc-1`,
    fileName: item.documentName ?? `${item.certificateNumber || "certificate"}.pdf`,
    fileType: "application/pdf",
    fileSize: "—",
    certificateType: mapCertificateLabel(item.certificateType),
    issueDate,
    expiryDate,
    uploadedDate: issueDate,
    uploadedBy: item.provider || "System",
    isCurrent: true,
  };

  return {
    id: item.id,
    recordCode: item.certificateNumber || item.id.slice(0, 8).toUpperCase(),
    recordType: "Compliance",
    certificateType: mapCertificateLabel(item.certificateType),
    propertyId: item.propertyId,
    propertyName: item.propertyTitle,
    branchId: item.branchId,
    branch: mapBranchLabel(item.branchName),
    unitName: "Whole Property",
    relatedParty: item.provider || "Provider",
    relatedPartyRole: "Contractor",
    issueDate,
    expiryDate,
    currentDocument: doc,
    documents: [doc],
    renewalHistory: [],
    reminders: buildDefaultReminderRules(item.id, calculateDaysRemaining(expiryDate)),
    reminderHistory: [],
    auditTrail: [
      {
        id: `${item.id}-aud-1`,
        action: "Loaded from API",
        detail: `Synced ${item.certificateType} (${item.status}) from compliance API.`,
        actor: "System",
        timestamp: formatUkDate(today),
      },
    ],
  };
}

export function mapUiCertificateTypeToApi(
  certificateType: string
): ComplianceItem["certificateType"] {
  if (certificateType === "EICR") return "EICR Electrical";
  if (certificateType === "EPC") return "EPC Rating";
  if (certificateType === "Fire Safety Certificate") return "Fire Risk Assessment";
  if (certificateType === "Legionella Risk Assessment") return "Legionella Check";
  if (certificateType === "Gas Safety (CP12)") return "Gas Safety (CP12)";
  if (certificateType === "HMO Licence") return "HMO Licence";
  return "Gas Safety (CP12)";
}

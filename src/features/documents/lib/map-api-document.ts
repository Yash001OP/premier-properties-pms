import { getBranchDisplayName } from "@/lib/branch-display";
import type { CanonicalDocumentRecord, DocumentFile } from "@/types/entities";
import type {
  FileRepositoryRecord,
  FilesBranch,
  LinkedRecordType,
  ManagedFileType,
} from "@/features/documents/data/files-notifications-data";

function mapFileType(category: DocumentFile["category"]): ManagedFileType {
  if (category === "Compliance Certificate") return "Certificate";
  if (category === "Inspection Report") return "Inspection Report";
  if (category === "Invoice") return "Invoice";
  if (category === "Template") return "Template";
  if (category === "Tenant ID" || category === "Passport") return "Identification";
  if (category === "Repair Photo") return "Image";
  return "Contract";
}

function mapLinkedType(entityType: DocumentFile["entityType"]): LinkedRecordType {
  if (entityType === "Tenant") return "Tenant";
  if (entityType === "Landlord") return "Landlord";
  if (entityType === "System Template") return "Unlinked";
  return "Property";
}

function mapBranch(branchId: string): FilesBranch {
  const label = getBranchDisplayName(branchId, null);
  if (
    label === "Premier Properties Stratford" ||
    label === "Premier Properties Woodford" ||
    label === "Aymont Property"
  ) {
    return label;
  }
  return "Premier Properties Stratford";
}

export function mapApiDocumentToFileRecord(doc: DocumentFile): FileRepositoryRecord {
  const extension = doc.fileType === "JPG" ? "JPG" : doc.fileType;
  const linkedType = mapLinkedType(doc.entityType);
  const fileType = mapFileType(doc.category);
  return {
    id: doc.id,
    documentRef: doc.id.slice(0, 8).toUpperCase(),
    fileName: doc.name,
    extension,
    fileSize: doc.fileSize,
    fileType,
    linkedType,
    linkedLabel: doc.entityReference || "—",
    propertyId: doc.propertyId ?? undefined,
    branch: mapBranch(doc.branchId),
    uploadedOn: doc.uploadedAt,
    uploadedBy: doc.uploadedBy,
    accessRoles: doc.isConfidential ? ["Admin", "Director"] : ["Authorised Users"],
    previewUrl:
      doc.webViewUrl && /^https?:\/\//i.test(doc.webViewUrl)
        ? doc.webViewUrl
        : `/api/v1/files/${doc.id}/download`,
    kpiBucket:
      fileType === "Template"
        ? "template"
        : linkedType === "Tenant"
          ? "tenant"
          : linkedType === "Landlord"
            ? "landlord"
            : "property",
  };
}

export function mapApiDocumentToCanonical(
  doc: DocumentFile
): CanonicalDocumentRecord {
  return {
    id: doc.id,
    name: doc.name,
    category: doc.category,
    documentSlot: null,
    entityType: doc.entityType,
    entityReference: doc.entityReference,
    branchId: doc.branchId,
    uploadedBy: doc.uploadedBy,
    uploadedAt: doc.uploadedAt,
    expiryDate: null,
    fileSize: doc.fileSize,
    fileType: doc.fileType,
    previewUrl:
      doc.webViewUrl && /^https?:\/\//i.test(doc.webViewUrl)
        ? doc.webViewUrl
        : `/api/v1/files/${doc.id}/download`,
    scope: "property",
    scopeConfirmationStatus: "confirmed",
    propertyId: doc.propertyId,
    buildingGroupId: null,
    provenance: "api_record",
    sourceDataset: "CANONICAL_DERIVED",
    originalRecordId: doc.id,
    unresolvedIssues: [],
    manifestId: doc.id,
  };
}

export function mapManagedFileTypeToApiCategory(fileType: ManagedFileType): string {
  if (fileType === "Certificate") return "Compliance Certificate";
  if (fileType === "Inspection Report") return "Inspection Report";
  if (fileType === "Invoice" || fileType === "Receipt") return "Invoice";
  if (fileType === "Template") return "Template";
  if (fileType === "Identification") return "Tenant ID";
  if (fileType === "Image") return "Repair Photo";
  return "Lease Agreement";
}

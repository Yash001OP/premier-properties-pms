import type { DocumentFile, LeaseRecord, Property, Tenant } from "@/types/entities";
import {
  formatUkDateLabel,
  type ESignatureStatus,
  type TenantDocumentCategory,
  type TenantDocumentRecord,
  type TenantRecord,
  type TenantRecordStatus,
} from "@/features/tenants/data/tenants-module-data";
import { inferBranchFromAddress } from "@/features/landlords/data/landlords-module-data";

function mapTenantStatus(status: Tenant["status"]): TenantRecordStatus {
  if (status === "Former") return "Archived";
  if (status === "Notice Given") return "Notice";
  return "Active";
}

function mapESignStatus(status?: LeaseRecord["eSignStatus"]): ESignatureStatus {
  if (status === "SIGNED") return "Signed";
  if (status === "OUT_FOR_SIGNATURE") return "Sent / Pending";
  return "Not Sent";
}

function mapTenantDocumentCategory(category: DocumentFile["category"]): TenantDocumentCategory {
  if (category === "Lease Agreement") return "Tenancy Agreement";
  if (category === "Tenant ID" || category === "Passport") return "ID & Supporting";
  if (category === "Right to Rent") return "Right to Rent";
  return "Other";
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  return {
    firstName: parts[0] ?? fullName,
    lastName: parts.slice(1).join(" ") || parts[0] || fullName,
  };
}

function mapTenantDocument(doc: DocumentFile): TenantDocumentRecord {
  return {
    id: doc.id,
    name: doc.name,
    category: mapTenantDocumentCategory(doc.category),
    isTenancyAgreement: doc.category === "Lease Agreement",
    uploadedDate: doc.uploadedAt,
    uploadedBy: doc.uploadedBy,
    access: doc.isConfidential ? "Confidential" : "Internal",
    fileSize: doc.fileSize,
    previewUrl:
      doc.webViewUrl && /^https?:\/\//i.test(doc.webViewUrl)
        ? doc.webViewUrl
        : `/api/v1/files/${doc.id}/download`,
  };
}

export function mapApiTenantToRecord(
  tenant: Tenant,
  leases: LeaseRecord[] = [],
  properties: Property[] = [],
  documents: DocumentFile[] = []
): TenantRecord {
  const lease =
    leases.find((row) => row.tenantId === tenant.id) ??
    leases.find((row) => row.tenantName === tenant.name);
  const property = properties.find((row) => row.id === tenant.propertyId);
  const names = splitName(tenant.name);
  const tenantDocs = documents
    .filter(
      (doc) =>
        doc.ownerId === tenant.id ||
        (doc.entityType === "Tenant" &&
          (doc.entityReference.includes(tenant.code) ||
            doc.entityReference.includes(tenant.name)))
    )
    .map(mapTenantDocument);
  const agreement = tenantDocs.find((doc) => doc.isTenancyAgreement);
  const moveIn = tenant.moveInDate ? formatUkDateLabel(tenant.moveInDate) : "—";
  const leaseEnd = lease?.endDate ? formatUkDateLabel(lease.endDate) : "—";

  return {
    id: tenant.id,
    tenantCode: tenant.code,
    status: mapTenantStatus(tenant.status),
    profile: {
      title: "",
      firstName: names.firstName,
      lastName: names.lastName,
      fullName: tenant.name,
      dateOfBirth: "—",
      phone: tenant.phone,
      email: tenant.email,
      emergencyContact: {
        name: "Not provided",
        relationship: "Other",
        phone: "—",
      },
    },
    placement: {
      tenantType: tenant.type === "Council / Housing" ? "Council" : "Private",
      propertyId: tenant.propertyId,
      propertyName: property?.title ?? tenant.propertyTitle,
      postcode: property?.postcode ?? "",
      unitName: tenant.unitCode || lease?.unitCode || "—",
      branch: inferBranchFromAddress(
        property?.city ?? tenant.branchName,
        property?.postcode ?? ""
      ),
      moveInDate: moveIn,
      leaseEndDate: leaseEnd,
      monthlyRent: lease?.monthlyRent ?? tenant.monthlyRent,
      rentFrequency: "Monthly",
      depositAmount: lease?.depositAmount ?? 0,
      depositSchemeRef: lease?.depositScheme ?? "Pending",
      currentBalance: tenant.balance,
      guarantor: "No",
      rightToRent: "Pending",
      leaseId: lease?.leaseNumber ?? "—",
      leaseRecordId: lease?.id,
      agreementDocument: agreement?.name ?? "",
      agreementDocumentUrl: agreement?.previewUrl ?? null,
      eSignatureStatus: mapESignStatus(lease?.eSignStatus),
      signedOn: lease?.eSignStatus === "SIGNED" ? "Signed" : "Pending signature",
      councilAuthority: tenant.councilName ?? undefined,
      linkedLandlordId: property?.landlordId,
      linkedLandlordName: property?.landlordName,
    },
    documents: tenantDocs,
    tenancyHistory: lease
      ? [
          {
            id: `${tenant.id}-hist-1`,
            period: `${moveIn} – ${leaseEnd}`,
            propertyUnit: `${property?.title ?? tenant.propertyTitle} / ${tenant.unitCode || lease.unitCode}`,
            tenancyType: tenant.type === "Council / Housing" ? "Council" : "Private",
            rentLabel: `£${(lease.monthlyRent ?? tenant.monthlyRent).toLocaleString("en-GB")} / monthly`,
            status: "Current",
            leaseId: lease.leaseNumber,
            depositSchemeRef: lease.depositScheme,
            notes: "Current tenancy from live lease record.",
          },
        ]
      : [],
    recordHistory: [
      {
        id: `${tenant.id}-ev-1`,
        label: "Tenant record loaded",
        dateLabel: moveIn,
        recorded: true,
      },
      {
        id: `${tenant.id}-ev-2`,
        label: "Tenancy agreement signed",
        dateLabel: lease?.eSignStatus === "SIGNED" ? "Signed" : "Pending",
        recorded: lease?.eSignStatus === "SIGNED",
      },
    ],
  };
}

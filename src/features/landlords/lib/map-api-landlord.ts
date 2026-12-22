import type { DocumentFile, Landlord, Property } from "@/types/entities";
import {
  inferBranchFromAddress,
  type LandlordDocumentCategory,
  type LandlordDocumentRecord,
  type LandlordRecord,
} from "@/features/landlords/data/landlords-module-data";

function mapLandlordDocumentCategory(category: DocumentFile["category"]): LandlordDocumentCategory {
  if (category === "Landlord Contract" || category === "Lease Agreement") return "Agreement";
  if (category === "Bank Details") return "Bank Details";
  if (category === "Tenant ID" || category === "Passport") return "Landlord ID";
  return "Other";
}

function mapLandlordDocument(doc: DocumentFile): LandlordDocumentRecord {
  return {
    id: doc.id,
    name: doc.name,
    category: mapLandlordDocumentCategory(doc.category),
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

export function mapApiLandlordToRecord(
  landlord: Landlord,
  properties: Property[] = [],
  documents: DocumentFile[] = []
): LandlordRecord {
  const linked = properties
    .filter((property) => property.landlordId === landlord.id)
    .map((property) => ({
      propertyId: property.id,
      propertyAddress: `${property.addressLine1}, ${property.city} ${property.postcode}`,
      propertyType:
        property.type === "Commercial" ? ("Flat" as const) : property.type,
      branch: inferBranchFromAddress(property.city, property.postcode),
      guaranteedRentStatus: "None" as const,
    }));

  const address = landlord.postalAddress?.trim() || landlord.branchName;

  return {
    id: landlord.id,
    landlordCode: landlord.code,
    branch: inferBranchFromAddress(landlord.branchName, ""),
    status: landlord.status === "Inactive" ? "Archived" : "Active",
    profile: {
      landlordType: landlord.companyName ? "Company" : "Individual",
      fullName: landlord.name,
      email: landlord.email,
      phone: landlord.phone,
      address: {
        line1: address,
        townCity: landlord.branchName,
        postcode: "",
      },
    },
    bankDetails: {
      bankName: "On file",
      accountHolder: landlord.name,
      maskedAccountNumber: "****",
      maskedSortCode: "**-**-**",
      confidential: true,
    },
    linkedProperties: linked,
    guaranteedRentAgreement: {
      contractStartDate: landlord.contractEndDate,
      contractEndDate: landlord.contractEndDate,
      payoutAmount: landlord.monthlyPayoutEstimate,
      payoutFrequency: "Monthly",
      paidDuringVoidPeriods: "No",
    },
    documents: documents
      .filter(
        (doc) =>
          doc.ownerId === landlord.id ||
          (doc.entityType === "Landlord" &&
            (doc.entityReference.includes(landlord.code) ||
              doc.entityReference.includes(landlord.name)))
      )
      .map(mapLandlordDocument),
  };
}

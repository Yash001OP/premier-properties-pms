import type { Property } from "@/types/entities";
import type {
  BuildingGroup,
  PropertyCategory,
  RentableOccupancyStatus,
  RentableProperty,
} from "@/types/property-architecture";

function mapCategory(type: Property["type"]): PropertyCategory {
  if (type === "HMO") return "HMO Room";
  if (type === "House" || type === "Flat" || type === "Studio" || type === "Commercial") {
    return type;
  }
  return "Other";
}

function mapOccupancy(status: Property["occupancyStatus"]): RentableOccupancyStatus {
  if (status === "Booked") return "Occupied";
  if (status === "Unavailable") return "Unavailable";
  if (status === "Incomplete") return "Incomplete";
  return "Available";
}

export function mapCategoryToApiType(category: PropertyCategory): Property["type"] {
  if (category === "House") return "House";
  if (category === "Studio") return "Studio";
  if (category === "Commercial") return "Commercial";
  if (category === "Flat") return "Flat";
  if (category === "HMO Room" || category === "HMO") return "HMO";
  return "Flat";
}

export function attachBuildingGroupIds(
  properties: RentableProperty[],
  groups: BuildingGroup[]
): RentableProperty[] {
  return properties.map((property) => {
    const group = groups.find(
      (item) =>
        item.branchId === property.branchId &&
        item.address.postcode === property.address.postcode &&
        item.address.addressLine1 === property.address.addressLine1
    );
    return {
      ...property,
      buildingGroupId: group?.id ?? `bg-${property.id}`,
    };
  });
}

export function mapApiOccupancyToBackend(
  status?: RentableOccupancyStatus
): Property["occupancyStatus"] {
  if (status === "Occupied" || status === "Reserved") return "Booked";
  if (status === "Unavailable" || status === "Under Maintenance" || status === "On Hold") {
    return "Unavailable";
  }
  if (status === "Incomplete") return "Incomplete";
  return "Available";
}

export function mapApiPropertyToRentable(property: Property): RentableProperty {
  return {
    id: property.id,
    code: property.code,
    title: property.title,
    address: {
      unitLabel: null,
      buildingName: null,
      addressLine1: property.addressLine1,
      city: property.city,
      postcode: property.postcode,
      uprn: property.uprn || null,
    },
    propertyCategory: mapCategory(property.type),
    branchId: property.branchId,
    branchName: property.branchName,
    portfolioStatus: property.portfolioStatus,
    occupancyStatus: mapOccupancy(property.occupancyStatus),
    createdAt: property.createdAt,
    updatedAt: property.updatedAt,
    propertyIdNumber: property.propertyIdNumber,
    buildingGroupId: null,
    bedrooms: property.bedrooms,
    bathrooms: property.bathrooms,
    area: property.area,
    note: property.note,
    targetRent: property.monthlyRentTarget,
    landlordId: property.landlordId,
    landlordName: property.landlordName,
    heroImage: property.heroImage,
    images: property.images,
    provenance: "api_record",
    reviewStatus: "verified",
    unresolvedIssues: [],
    legacyRefs: {
      sourceDataset: "CANONICAL_DERIVED",
      originalRecordId: property.id,
      legacyPropertyId: property.id,
      manifestId: property.id,
    },
  };
}

export function deriveBuildingGroupsFromProperties(
  properties: RentableProperty[]
): BuildingGroup[] {
  const groups = new Map<string, BuildingGroup>();
  for (const property of properties) {
    const key = `${property.branchId}:${property.address.postcode}:${property.address.addressLine1}`;
    const existing = groups.get(key);
    if (existing) continue;
    groups.set(key, {
      id: `bg-${property.id}`,
      code: property.code,
      name: property.title,
      buildingType: property.propertyCategory === "Commercial" ? "Commercial Building" : "Other",
      address: {
        buildingName: property.address.buildingName,
        addressLine1: property.address.addressLine1,
        city: property.address.city,
        postcode: property.address.postcode,
        uprn: property.address.uprn,
      },
      branchId: property.branchId,
      branchName: property.branchName,
      landlordId: property.landlordId,
      landlordName: property.landlordName,
      managementMode: "unconfirmed",
      commercialHandling: "not_applicable",
      aggregationPolicy: {
        rollUpRentTargets: false,
        rollUpOccupancy: false,
        showSharedComplianceOnRooms: false,
        showSharedMaintenanceOnRooms: false,
      },
      scopeConfirmationStatus: "confirmed",
      provenance: "api_record",
      unresolvedIssues: [],
      manifestId: property.id,
      createdAt: property.createdAt,
      updatedAt: property.updatedAt,
    });
  }
  return Array.from(groups.values());
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

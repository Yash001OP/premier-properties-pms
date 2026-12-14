import type {
  ComplianceStatus,
  DocumentFile,
  ExpenseRecord,
  Inspection,
  KeyRecord,
  LeaseRecord,
  MaintenanceJob,
  PropertyImage,
  PropertyPortfolioTabStatus,
  RentIncomeRecord,
  Tenant,
} from "./entities";

/**
 * Provisional frontend view-models for Phase 1 Property Architecture Restructuring
 * (Option A: One canonical RentableProperty record per rentable address).
 *
 * IMPORTANT:
 * - These are frontend view-models only; no backend database schema or API contract is assumed.
 * - Legacy source fixtures remain untouched for full reversibility.
 */

export type DataProvenance =
  | "original_mock_entity"
  | "generated_list_fixture"
  | "helper_generated_demo"
  | "derived_from_parent_unit_count"
  | "session_preview";

export type RecordScope = "property" | "building" | "system" | "unconfirmed";

export type ScopeConfirmationStatus = "confirmed" | "requires_confirmation";

export type MigrationSourceDataset =
  | "MOCK_PROPERTIES"
  | "MOCK_UNITS"
  | "INITIAL_UNITS_LIST"
  | "MOCK_TENANTS"
  | "MOCK_LEASES"
  | "MOCK_MAINTENANCE_JOBS"
  | "MOCK_INSPECTIONS"
  | "MOCK_KEYS"
  | "MOCK_COMPLIANCE"
  | "MOCK_RENT_INCOME"
  | "MOCK_EXPENSES"
  | "MOCK_FILES"
  | "UNITS_HELPER_GENERATOR"
  | "PROPERTY_TAB_SEEDER"
  | "CANONICAL_DERIVED"
  | "FRONTEND_SESSION";

export type MigrationAction =
  | "create"
  | "map"
  | "preserve"
  | "requires_confirmation";

export interface PropertyAddress {
  unitLabel?: string | null;
  buildingName?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  postcode: string;
  uprn?: string | null;
}

export type BuildingType =
  | "HMO"
  | "Converted Block"
  | "Purpose-Built Block"
  | "Mixed-Use"
  | "Commercial Building"
  | "Multi-Unit Residential"
  | "Other"
  | (string & {});

export type BuildingManagementMode =
  | "per_unit"
  | "whole_block"
  | "mixed"
  | "unconfirmed";

export type CommercialUnitHandling =
  | "separate_property"
  | "building_level"
  | "not_applicable"
  | "unconfirmed";

export interface BuildingAggregationPolicy {
  rollUpRentTargets: boolean;
  rollUpOccupancy: boolean;
  showSharedComplianceOnRooms: boolean;
  showSharedMaintenanceOnRooms: boolean;
}

export interface BuildingLicensingMetadata {
  schemeType?: "Mandatory HMO" | "Additional HMO" | "Selective" | "Commercial" | (string & {});
  licenceNumber?: string | null;
  maxOccupants?: number | null;
  licensingAuthority?: string | null;
}

export interface BuildingGroup {
  id: string;
  code: string;
  legacyPropertyId?: string | null;
  name: string;
  buildingType: BuildingType;
  address: Omit<PropertyAddress, "unitLabel">;
  branchId: string;
  branchName: string;
  landlordId?: string | null;
  landlordName?: string | null;
  managementMode: BuildingManagementMode;
  commercialHandling: CommercialUnitHandling;
  aggregationPolicy: BuildingAggregationPolicy;
  licensingMetadata?: BuildingLicensingMetadata | null;
  scopeConfirmationStatus: ScopeConfirmationStatus;
  provenance: DataProvenance;
  note?: string | null;
  heroImage?: string | null;
  unresolvedIssues: string[];
  manifestId: string;
  createdAt: string;
  updatedAt: string;
}

export type PropertyCategory =
  | "House"
  | "Flat"
  | "Studio"
  | "HMO Room"
  | "Commercial"
  | "Other"
  | (string & {});

export type RentableOccupancyStatus =
  | "Occupied"
  | "Available"
  | "Reserved"
  | "Under Maintenance"
  | "On Hold"
  | "Unavailable"
  | "Incomplete";

export interface LegacyPropertyReference {
  sourceDataset: MigrationSourceDataset;
  originalRecordId: string;
  legacyPropertyId?: string | null;
  legacyPropertyIdNumber?: string | null;
  legacyUnitId?: string | null;
  legacyUnitCode?: string | null;
  manifestId: string;
}

export interface RentableProperty {
  // Core required identity & operational fields
  id: string;
  code: string;
  title: string;
  address: PropertyAddress;
  propertyCategory: PropertyCategory;
  branchId: string;
  branchName: string;
  portfolioStatus: PropertyPortfolioTabStatus;
  occupancyStatus: RentableOccupancyStatus;
  createdAt: string;
  updatedAt: string;

  // Optional / nullable fields (supporting Commercial & Incomplete records)
  propertyIdNumber?: string | null;
  buildingGroupId?: string | null;
  floor?: string | null;
  roomLayout?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  floorAreaSqm?: number | null;
  commercialUseClass?: string | null;
  area?: string | null;
  note?: string | null;
  targetRent?: number | null;
  depositAmount?: number | null;
  vacantSinceDate?: string | null;
  landlordId?: string | null;
  landlordName?: string | null;
  heroImage?: string | null;
  images?: PropertyImage[];

  // Provenance, reversibility & review metadata
  provenance: DataProvenance;
  reviewStatus: "verified" | "requires_confirmation" | "contradictory_requires_review";
  unresolvedIssues: string[];
  preservedSourceSnapshot?: Record<string, unknown>;
  legacyRefs: LegacyPropertyReference;
}

export interface ScopedRecordReference {
  scope: RecordScope;
  scopeConfirmationStatus: ScopeConfirmationStatus;
  propertyId: string | null;
  buildingGroupId: string | null;
  provenance: DataProvenance;
  sourceDataset: MigrationSourceDataset;
  originalRecordId: string;
  legacyPropertyId?: string | null;
  legacyUnitId?: string | null;
  legacyUnitCode?: string | null;
  scopeNote?: string | null;
  unresolvedIssues: string[];
  manifestId: string;
}

export interface CanonicalTenantRecord extends ScopedRecordReference {
  id: string;
  code: string;
  name: string;
  type: Tenant["type"];
  councilName: string | null;
  email: string | null;
  phone: string | null;
  branchId: string;
  branchName: string;
  moveInDate: string | null;
  leaseEndDate?: string | null;
  monthlyRent: number | null;
  balance: number | null;
  status: Tenant["status"] | "Ended";
  sourceRecordKind: "core_tenant" | "unit_inline_tenant" | "property_tab_tenant" | "unit_history_row";
  preservedSourceSnapshot?: Record<string, unknown>;
}

export interface CanonicalLeaseRecord extends ScopedRecordReference {
  id: string;
  leaseNumber: string;
  tenantId: string | null;
  tenantName: string;
  landlordName: string | null;
  branchId: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  depositAmount: number;
  depositScheme: LeaseRecord["depositScheme"] | null;
  status: LeaseRecord["status"] | "Ended";
  placementSource?: string | null;
  noticePeriod?: string | null;
  responsibleParty?: string | null;
  paymentFrequency?: "Monthly" | "Weekly" | "Quarterly";
}

export interface CanonicalPaymentRecord extends ScopedRecordReference {
  id: string;
  invoiceNumber: string;
  tenantName: string | null;
  payerType: RentIncomeRecord["payerType"] | "Unknown";
  branchId: string;
  period?: string | null;
  dueDate: string;
  paidDate: string | null;
  amountDue: number;
  amountPaid: number;
  paymentType: "Rent" | "Deposit" | "Adjustment";
  paymentMethod: RentIncomeRecord["paymentMethod"] | null;
  status: RentIncomeRecord["status"] | "Due";
  isUpcomingSchedule: boolean;
}

export interface CanonicalMaintenanceRecord extends ScopedRecordReference {
  id: string;
  jobNumber: string;
  title: string;
  category: MaintenanceJob["category"];
  branchId: string;
  branchName: string;
  reportedBy: string | null;
  contractorId: string | null;
  contractorName: string | null;
  priority: MaintenanceJob["priority"];
  status: MaintenanceJob["status"] | "Awaiting Invoice";
  reportedDate: string;
  scheduledDate: string | null;
  estimatedCost: number;
  description: string;
  photos?: CanonicalMaintenancePhoto[];
}

export interface CanonicalMaintenancePhoto {
  id: string;
  url: string;
  caption: string;
}

export interface CanonicalInspectionRecord extends ScopedRecordReference {
  id: string;
  reference: string;
  type: Inspection["type"] | (string & {});
  branchId: string;
  branchName: string;
  inspectorName: string;
  scheduledDate: string;
  completedDate: string | null;
  status: Inspection["status"] | "Due";
  findingsCount: number;
  summary: string;
}

export interface CanonicalKeyRecord extends ScopedRecordReference {
  id: string;
  keyTag: string;
  branchId: string;
  branchName: string;
  keyType: KeyRecord["keyType"];
  holderName: string | null;
  holderRole: string | null;
  signedOutAt: string | null;
  dueBackAt: string | null;
  status: KeyRecord["status"];
  notes?: string | null;
}

export interface CanonicalComplianceRecord extends ScopedRecordReference {
  id: string;
  certificateType: string;
  certificateNumber: string | null;
  branchId: string;
  branchName: string;
  issuedDate: string | null;
  expiryDate: string | null;
  provider: string | null;
  status: ComplianceStatus;
  documentName: string | null;
  fileSize?: string | null;
  notes?: string | null;
}

export interface CanonicalExpenseRecord extends ScopedRecordReference {
  id: string;
  reference: string;
  branchId: string;
  category: ExpenseRecord["category"];
  vendorName: string;
  date: string;
  amount: number;
  rechargeableToLandlord: boolean;
  status: ExpenseRecord["status"];
  description: string;
}

export type PropertyDocumentSlot =
  | "EPC"
  | "EICR"
  | "Gas Safety Certificate"
  | "Property Licence";

export const PROPERTY_DOCUMENT_SLOTS: readonly PropertyDocumentSlot[] = [
  "EPC",
  "EICR",
  "Gas Safety Certificate",
  "Property Licence",
] as const;

export interface CanonicalDocumentRecord extends ScopedRecordReference {
  id: string;
  name: string;
  category: DocumentFile["category"] | "Tenancy" | "Property" | "Maintenance" | "Compliance";
  documentSlot?: PropertyDocumentSlot | null;
  entityType: DocumentFile["entityType"];
  entityReference: string;
  branchId: string;
  uploadedBy: string;
  uploadedAt: string;
  expiryDate?: string | null;
  fileSize: string;
  fileType: DocumentFile["fileType"];
  previewUrl?: string | null;
}

export interface DerivedPropertyMetrics {
  propertyId: string;
  openMaintenanceCount: number;
  buildingOpenMaintenanceCount: number;
  hasRepair: boolean;
  hasComplaint: boolean;
  documentTypes: string[];
  documentCount: number;
  activeTenancyId: string | null;
  activeTenantId: string | null;
  activeTenantName: string | null;
  activeTenancyType: "Private" | "Council / Housing" | "Corporate" | null;
  currentRentAchieved: number | null;
  voidDays: number | null;
  complianceStatus: ComplianceStatus;
  hasUnconfirmedScopedRecords: boolean;
  hasContradictoryData: boolean;
  hasSessionPreviewRecords: boolean;
  sessionPreviewCounts: {
    tenancies: number;
    leases: number;
    payments: number;
    maintenance: number;
    documents: number;
  };
  excludedHelperDemoCounts: {
    tenancyHistory: number;
    payments: number;
    maintenance: number;
    documents: number;
  };
}

export interface DerivedBuildingMetrics {
  buildingGroupId: string;
  provisionalPropertyCount: number;
  occupiedCount: number;
  availableCount: number;
  underMaintenanceCount: number;
  otherStatusCount: number;
  totalTargetRent: number;
  totalAchievedRent: number;
  buildingOpenMaintenanceCount: number;
  unconfirmedScopedRecordCount: number;
  contradictoryPropertyCount: number;
  possibleDuplicateFlag: boolean;
}

export interface MigrationManifestEntry {
  manifestId: string;
  sourceDataset: MigrationSourceDataset;
  originalRecordId: string;
  originalRefs: {
    legacyPropertyId?: string | null;
    legacyPropertyIdNumber?: string | null;
    legacyUnitId?: string | null;
    legacyUnitCode?: string | null;
    originalAddress?: string | null;
  };
  destination: {
    canonicalPropertyId: string | null;
    canonicalPropertyCode?: string | null;
    buildingGroupId: string | null;
    recordScope: RecordScope;
  };
  migrationAction: MigrationAction;
  relatedRecordIds: {
    buildingGroupIds?: string[];
    canonicalPropertyIds?: string[];
    tenancyIds?: string[];
    leaseIds?: string[];
    paymentIds?: string[];
    maintenanceIds?: string[];
    inspectionIds?: string[];
    keyIds?: string[];
    complianceIds?: string[];
    expenseIds?: string[];
    documentIds?: string[];
  };
  provenance: DataProvenance;
  unresolvedIssues: string[];
  preservedSourceSnapshot?: Record<string, unknown>;
}

export interface MigrationManifest {
  version: "phase-1-v4";
  generatedAt: string;
  provisionalCounts: {
    canonicalPropertyRecords: number;
    buildingGroups: number;
    totalManifestEntries: number;
    recordsRequiringConfirmation: number;
    contradictoryRecords: number;
    helperGeneratedDemoRecords: number;
    derivedFromParentUnitCountRecords: number;
    possibleDuplicatePropertyRecords: number;
  };
  entries: MigrationManifestEntry[];
}

export interface CanonicalPortfolioStore {
  buildingGroups: BuildingGroup[];
  properties: RentableProperty[];
  tenants: CanonicalTenantRecord[];
  leases: CanonicalLeaseRecord[];
  payments: CanonicalPaymentRecord[];
  maintenanceJobs: CanonicalMaintenanceRecord[];
  inspections: CanonicalInspectionRecord[];
  keys: CanonicalKeyRecord[];
  complianceItems: CanonicalComplianceRecord[];
  expenses: CanonicalExpenseRecord[];
  documents: CanonicalDocumentRecord[];
  manifest: MigrationManifest;
}

export type LegacyRouteResolution =
  | {
      kind: "building_overview";
      buildingGroupId: string;
      matchedVia: "canonical_building_id" | "legacy_property_id";
    }
  | {
      kind: "property_details";
      propertyId: string;
      matchedVia: "canonical_property_id" | "legacy_unit_id" | "legacy_unit_code";
    }
  | {
      kind: "not_found";
      requestedId: string;
    };

/**
 * Safe route resolution outcomes for `/units/[unitId]`.
 * Never falls back silently to `unit-1` or redirects ambiguous references arbitrarily.
 */
export type UnitsRouteResolution =
  | {
      kind: "property";
      propertyId: string;
      requestedId: string;
      matchedVia:
        | "canonical_property_id"
        | "legacy_unit_id"
        | "legacy_single_let_unit"
        | "legacy_unit_code";
    }
  | {
      kind: "building_group";
      buildingGroupId: string;
      requestedId: string;
      matchedVia: "canonical_building_id" | "legacy_property_id";
    }
  | {
      kind: "ambiguous_legacy_ref";
      buildingGroupId: string | null;
      requestedId: string;
      candidatePropertyIds: string[];
      reason: string;
    }
  | {
      kind: "not_found";
      requestedId: string;
    };

export interface CanonicalTenancyTimelineEvent {
  id: string;
  propertyId: string;
  date: string;
  title: string;
  description: string;
  provenance: DataProvenance;
  sourceDataset: MigrationSourceDataset;
  originalRecordId: string;
}

export interface PropertyRentTermsMetadata {
  propertyId: string;
  paymentFrequency: "Monthly" | "Weekly" | "Quarterly";
  rentReviewDate: string | null;
  lastRentChange: string | null;
  rentIncreaseNext: string | null;
  updatedAt: string;
}

export interface PropertyPaymentSummary {
  propertyId: string;
  totalDue: number;
  totalPaid: number;
  outstandingBalance: number;
  paidCount: number;
  pendingOrOverdueCount: number;
  upcomingScheduledCount: number;
  upcomingScheduledTotal: number;
  sessionPreviewPaymentCount: number;
  sessionPreviewDueTotal: number;
  sessionPreviewPaidTotal: number;
  excludedDemoPaymentCount: number;
}

export type SessionOperationErrorCode =
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "DEMO_RECORD_IMMUTABLE"
  | "CONFLICT_REQUIRES_CONFIRMATION";

export type SessionOperationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: SessionOperationErrorCode; error: string };

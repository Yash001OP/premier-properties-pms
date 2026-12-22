import { API_BASE_URL, apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import { filesService, propertiesService } from "@/services/api";
import { mapApiDocumentToCanonical } from "@/features/documents/lib/map-api-document";
import {
  attachBuildingGroupIds,
  deriveBuildingGroupsFromProperties,
  isUuid,
  mapApiOccupancyToBackend,
  mapApiPropertyToRentable,
  mapCategoryToApiType,
} from "@/features/properties/lib/map-api-property";
import type { Property } from "@/types/entities";
import {
  CANONICAL_PORTFOLIO_STORE,
  deriveBuildingMetrics,
  derivePropertyMetrics,
  getBuildingGroupById,
  getPropertiesByBuildingGroup,
  getScopedRecordsForBuilding,
  getScopedRecordsForProperty,
  getSiblingProperties,
  getUnresolvedManifestEntries,
  MIGRATION_MANIFEST,
  resolveCanonicalTarget,
  resolveLegacyRouteTarget,
  resolveLegacySource,
  type BuildingScopedRecordBuckets,
  type PropertyScopedRecordBuckets,
  type ScopeFilterOptions,
} from "@/services/migration";
import {
  derivePropertyPaymentSummary,
  resolveUnitsRouteTarget,
} from "@/services/migration/canonical-selectors";
import type {
  BuildingGroup,
  CanonicalDocumentRecord,
  CanonicalInspectionRecord,
  CanonicalKeyRecord,
  CanonicalLeaseRecord,
  CanonicalMaintenancePhoto,
  CanonicalMaintenanceRecord,
  CanonicalPaymentRecord,
  CanonicalPortfolioStore,
  CanonicalTenancyTimelineEvent,
  CanonicalTenantRecord,
  DerivedBuildingMetrics,
  DerivedPropertyMetrics,
  DocumentFile,
  LegacyRouteResolution,
  MaintenanceJob,
  MigrationManifest,
  MigrationManifestEntry,
  MigrationSourceDataset,
  PropertyCategory,
  PropertyDocumentSlot,
  PropertyImage,
  PropertyPaymentSummary,
  PropertyPortfolioTabStatus,
  PropertyRentTermsMetadata,
  RentableOccupancyStatus,
  RentableProperty,
  RentIncomeRecord,
  SessionOperationResult,
  Tenant,
  UnitsRouteResolution,
} from "@/types/entities";

/**
 * Adaptable frontend service boundary for the canonical Option A architecture.
 *
 * - Keeps all frontend components decoupled from raw mock data and future backend contracts.
 * - Maintains a deep-cloned, temporary frontend session working store (`sessionStore`)
 *   so interactive prototype actions never mutate `CANONICAL_PORTFOLIO_STORE` or
 *   `MIGRATION_MANIFEST` (all 468 entries remain strictly immutable).
 * - Exposes a lightweight subscription mechanism so Properties and Units & Occupancy
 *   stay synchronized after any successful session mutation.
 * - Backend endpoints/field shapes are NOT assumed; session changes are prototype-only.
 */

const delay = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

let liveProperties: RentableProperty[] = [];
let liveBuildingGroups: BuildingGroup[] = [];
let liveDocuments: CanonicalDocumentRecord[] = [];

function applyLiveStoreOverlay(): void {
  sessionStore = {
    ...sessionStore,
    properties: liveProperties,
    buildingGroups: liveBuildingGroups,
    documents: liveDocuments,
    tenants: [],
    leases: [],
    payments: [],
    maintenanceJobs: [],
    inspections: [],
    keys: [],
    complianceItems: [],
    expenses: [],
  };
}

async function refreshLiveProperties(branchId?: string): Promise<RentableProperty[]> {
  const [rows, docs] = await Promise.all([
    propertiesService.list(branchId),
    filesService.list(branchId).catch(() => []),
  ]);
  const mapped = rows.map(mapApiPropertyToRentable);
  liveBuildingGroups = deriveBuildingGroupsFromProperties(mapped);
  liveProperties = attachBuildingGroupIds(mapped, liveBuildingGroups);
  liveDocuments = docs
    .filter((doc) => Boolean(doc.propertyId))
    .map(mapApiDocumentToCanonical);
  applyLiveStoreOverlay();
  notifySubscribers();
  return liveProperties;
}

const SUPPORTED_OCCUPANCY_STATUSES = new Set<RentableOccupancyStatus>([
  "Occupied",
  "Available",
  "Reserved",
  "Under Maintenance",
  "On Hold",
  "Unavailable",
  "Incomplete",
]);

function createInitialSessionStore(): CanonicalPortfolioStore {
  return {
    buildingGroups: structuredClone(CANONICAL_PORTFOLIO_STORE.buildingGroups),
    properties: structuredClone(CANONICAL_PORTFOLIO_STORE.properties),
    tenants: structuredClone(CANONICAL_PORTFOLIO_STORE.tenants),
    leases: structuredClone(CANONICAL_PORTFOLIO_STORE.leases),
    payments: structuredClone(CANONICAL_PORTFOLIO_STORE.payments),
    maintenanceJobs: structuredClone(CANONICAL_PORTFOLIO_STORE.maintenanceJobs),
    inspections: structuredClone(CANONICAL_PORTFOLIO_STORE.inspections),
    keys: structuredClone(CANONICAL_PORTFOLIO_STORE.keys),
    complianceItems: structuredClone(CANONICAL_PORTFOLIO_STORE.complianceItems),
    expenses: structuredClone(CANONICAL_PORTFOLIO_STORE.expenses),
    documents: structuredClone(CANONICAL_PORTFOLIO_STORE.documents),
    manifest: MIGRATION_MANIFEST,
  };
}

let sessionStore: CanonicalPortfolioStore = createInitialSessionStore();
let rentTermsByPropertyId: Record<string, PropertyRentTermsMetadata> = {};
let timelineEventsByPropertyId: Record<string, CanonicalTenancyTimelineEvent[]> = {};
let sessionVersion = 0;
let sessionSeq = 1;
const listeners = new Set<() => void>();

function nextSessionId(prefix: string): string {
  const id = `${prefix}-${Date.now()}-${sessionSeq}`;
  sessionSeq += 1;
  return id;
}

function notifySubscribers(): void {
  sessionVersion += 1;
  for (const listener of listeners) {
    listener();
  }
}

function appendTimelineEvent(
  propertyId: string,
  title: string,
  description: string,
  dateIso?: string
): CanonicalTenancyTimelineEvent {
  const dateStr =
    dateIso ??
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date());
  const id = nextSessionId("utl-sess");
  const event: CanonicalTenancyTimelineEvent = {
    id,
    propertyId,
    date: dateStr,
    title,
    description,
    provenance: "session_preview",
    sourceDataset: "FRONTEND_SESSION",
    originalRecordId: id,
  };
  const existing = timelineEventsByPropertyId[propertyId] ?? [];
  timelineEventsByPropertyId = {
    ...timelineEventsByPropertyId,
    [propertyId]: [event, ...existing],
  };
  return event;
}

function filterByBranch<T extends { branchId: string }>(items: T[], branchId?: string): T[] {
  if (branchId === undefined || branchId === "all") return [...items];
  const normalized = branchId.trim();
  if (!normalized || normalized === "__none__") return [];
  return items.filter((item) => item.branchId === normalized || item.branchId === "all");
}

function generateNextPropertyCode(
  buildingGroupId?: string | null,
  category?: PropertyCategory
): { code: string; linkedKeyTag: string } {
  const existingCodes = new Set(sessionStore.properties.map((p) => p.code));

  if (buildingGroupId) {
    const bg = sessionStore.buildingGroups.find((b) => b.id === buildingGroupId);
    const siblings = sessionStore.properties.filter((p) => p.buildingGroupId === buildingGroupId);
    const existingSiblingPrefix = siblings
      .map((s) => (s.code.includes("-") ? s.code.split("-")[0] : null))
      .find((p): p is string => Boolean(p));
    const prefix = existingSiblingPrefix ?? (bg?.code ? bg.code.replace(/^B/, "P") : "P099");
    const unitLetter = category === "HMO Room" ? "R" : "U";
    let seq = siblings.length + 1;
    let candidate = `${prefix}-${unitLetter}${seq}`;
    while (existingCodes.has(candidate)) {
      seq += 1;
      candidate = `${prefix}-${unitLetter}${seq}`;
    }
    return { code: candidate, linkedKeyTag: `KEY-${candidate}-M` };
  }

  let seq = 17;
  let candidate = `P${String(seq).padStart(3, "0")}`;
  while (existingCodes.has(candidate)) {
    seq += 1;
    candidate = `P${String(seq).padStart(3, "0")}`;
  }
  return { code: candidate, linkedKeyTag: `KEY-${candidate}-M` };
}

export interface InitialDocumentAttachmentInput {
  name: string;
  category: DocumentFile["category"];
  documentSlot?: PropertyDocumentSlot | null;
  fileSize: string;
  fileType: DocumentFile["fileType"];
  previewUrl?: string | null;
  file?: File;
}

export interface CreateCanonicalPropertyInput {
  unitLabel?: string | null;
  addressLine1: string;
  city: string;
  postcode: string;
  uprn?: string | null;
  propertyCategory: PropertyCategory;
  branchId: string;
  branchName: string;
  buildingGroupId?: string | null;
  floor?: string | null;
  roomLayout?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  area?: string | null;
  targetRent?: number | null;
  landlordId?: string | null;
  landlordName?: string | null;
  note?: string | null;
  portfolioStatus?: PropertyPortfolioTabStatus;
  occupancyStatus?: RentableOccupancyStatus;
  initialDocuments?: InitialDocumentAttachmentInput[];
}

export interface UpdateCanonicalPropertyPatch {
  unitLabel?: string | null;
  addressLine1?: string;
  city?: string;
  postcode?: string;
  uprn?: string | null;
  floor?: string | null;
  roomLayout?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  area?: string | null;
  targetRent?: number | null;
  note?: string | null;
  portfolioStatus?: PropertyPortfolioTabStatus;
  occupancyStatus?: RentableOccupancyStatus;
  images?: PropertyImage[];
}

export interface AddCanonicalDocumentInput {
  name: string;
  category: DocumentFile["category"];
  documentSlot?: PropertyDocumentSlot | null;
  fileSize: string;
  fileType: DocumentFile["fileType"];
  uploadedBy?: string;
  expiryDate?: string | null;
  previewUrl?: string | null;
  file?: File;
}

export function inferPropertyDocumentSlot(
  doc: Pick<CanonicalDocumentRecord, "documentSlot" | "name">
): PropertyDocumentSlot | null {
  if (doc.documentSlot) return doc.documentSlot;
  const n = doc.name.toLowerCase();
  if (n.includes("epc") || n.includes("energy performance")) return "EPC";
  if (n.includes("eicr") || n.includes("electrical")) return "EICR";
  if (n.includes("gas safety") || n.includes("cp12") || n.includes("gas cert")) {
    return "Gas Safety Certificate";
  }
  if (n.includes("licence") || n.includes("license")) return "Property Licence";
  return null;
}

async function uploadToBackendFilesApi(
  file: File,
  meta: {
    name: string;
    category: string;
    propertyId: string;
    branchId: string;
    entityReference: string;
  }
): Promise<{ id?: string; webViewUrl?: string | null } | null> {
  if (IS_MOCK_MODE) return null;
  const form = new FormData();
  form.append("file", file);
  form.append("name", meta.name);
  form.append("category", meta.category);
  form.append("entityType", "Property");
  form.append("propertyId", meta.propertyId);
  form.append("branchId", meta.branchId);
  form.append("entityReference", meta.entityReference);

  const response = await fetch(`${API_BASE_URL}/files`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!response.ok) {
    throw new Error(`Document upload failed (${response.status})`);
  }
  const json = (await response.json()) as {
    data?: { id?: string; webViewUrl?: string | null };
    id?: string;
    webViewUrl?: string | null;
  };
  return json.data ?? json;
}

async function deleteFromBackendFilesApi(documentId: string): Promise<void> {
  if (IS_MOCK_MODE) return;
  const response = await fetch(`${API_BASE_URL}/files/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Document removal failed (${response.status})`);
  }
}

export interface AddCanonicalInspectionInput {
  type: string;
  inspectorName: string;
  scheduledDate: string;
  summary: string;
}

export interface SignOutCanonicalKeyInput {
  holderName: string;
  holderRole: string;
  dueBackAt: string;
}

export interface AssignTenantToPropertyInput {
  tenantName: string;
  tenantType: Tenant["type"];
  councilName?: string | null;
  email?: string | null;
  phone?: string | null;
  monthlyRent: number;
  depositAmount?: number;
  startDate?: string;
  endDate?: string;
  paymentFrequency?: "Monthly" | "Weekly" | "Quarterly";
  placementSource?: string | null;
  noticePeriod?: string | null;
  responsibleParty?: string | null;
  /** Must be explicitly true when ending an existing active source tenancy. */
  endPreviousActiveTenancy?: boolean;
  /** Must be explicitly true when acting on a contradictory source record (e.g. unit-2). */
  acknowledgeContradiction?: boolean;
}

export interface EndPropertyTenancyInput {
  endDate?: string;
  reason?: string;
}

export interface MarkPropertyVoidInput {
  acknowledgeContradiction?: boolean;
  reason?: string;
}

export interface UpdatePropertyStatusOptions {
  acknowledgeContradiction?: boolean;
}

export interface UpdatePropertyTenancyPatch {
  name?: string;
  type?: Tenant["type"];
  councilName?: string | null;
  monthlyRent?: number;
  moveInDate?: string | null;
  leaseEndDate?: string | null;
  status?: CanonicalTenantRecord["status"];
  depositAmount?: number;
  paymentFrequency?: "Monthly" | "Weekly" | "Quarterly";
  placementSource?: string | null;
  noticePeriod?: string | null;
  responsibleParty?: string | null;
  leaseNumber?: string;
}

export interface AddPropertyPaymentInput {
  dueDate: string;
  paidDate?: string | null;
  period?: string | null;
  amountDue: number;
  amountPaid?: number;
  paymentType?: "Rent" | "Deposit" | "Adjustment";
  paymentMethod?: RentIncomeRecord["paymentMethod"] | null;
  status: CanonicalPaymentRecord["status"];
  invoiceNumber?: string;
  tenantName?: string | null;
  payerType?: CanonicalPaymentRecord["payerType"];
  isUpcomingSchedule?: boolean;
}

export interface AddPropertyMaintenanceJobInput {
  title: string;
  description: string;
  category?: MaintenanceJob["category"];
  priority: MaintenanceJob["priority"];
  assignedTo?: string | null;
  status?: CanonicalMaintenanceRecord["status"];
  estimatedCost?: number;
  reportedDate?: string;
  scheduledDate?: string | null;
  reportedBy?: string | null;
  photos?: CanonicalMaintenancePhoto[];
}

export interface UpdatePropertyMaintenanceJobPatch {
  title?: string;
  description?: string;
  category?: MaintenanceJob["category"];
  priority?: MaintenanceJob["priority"];
  contractorName?: string | null;
  status?: CanonicalMaintenanceRecord["status"];
  estimatedCost?: number;
  reportedDate?: string;
  scheduledDate?: string | null;
  photos?: CanonicalMaintenancePhoto[];
}

export interface UpdatePropertyRentTermsPatch {
  targetRent?: number | null;
  paymentFrequency?: "Monthly" | "Weekly" | "Quarterly";
  rentReviewDate?: string | null;
  lastRentChange?: string | null;
  rentIncreaseNext?: string | null;
}

export const canonicalPropertiesService = {
  // ---------------------------------------------------------------------------
  // SUBSCRIPTION & SESSION VERSIONING (STAGE C1)
  // ---------------------------------------------------------------------------

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSessionVersionSync(): number {
    return sessionVersion;
  },

  // ---------------------------------------------------------------------------
  // QUERIES & READ SELECTORS
  // ---------------------------------------------------------------------------

  async listProperties(branchId?: string): Promise<RentableProperty[]> {
    if (!IS_MOCK_MODE) {
      return refreshLiveProperties(branchId);
    }
    await delay();
    return filterByBranch(sessionStore.properties, branchId);
  },

  async getPropertyById(propertyId: string): Promise<RentableProperty | null> {
    if (!IS_MOCK_MODE) {
      const cached = liveProperties.find((p) => p.id === propertyId);
      if (cached) {
        if (liveDocuments.length === 0) {
          const docs = await filesService.list().catch(() => []);
          liveDocuments = docs
            .filter((doc) => Boolean(doc.propertyId))
            .map(mapApiDocumentToCanonical);
        }
        applyLiveStoreOverlay();
        notifySubscribers();
        return cached;
      }
      try {
        const row = await propertiesService.getById(propertyId);
        if (!row) return null;
        const mappedList = attachBuildingGroupIds(
          [mapApiPropertyToRentable(row)],
          deriveBuildingGroupsFromProperties([mapApiPropertyToRentable(row)])
        );
        const mapped = mappedList[0];
        liveProperties = [mapped, ...liveProperties.filter((p) => p.id !== mapped.id)];
        liveBuildingGroups = deriveBuildingGroupsFromProperties(liveProperties);
        liveProperties = attachBuildingGroupIds(liveProperties, liveBuildingGroups);
        const docs = await filesService.list(undefined, propertyId).catch(() => []);
        liveDocuments = [
          ...docs.filter((doc) => Boolean(doc.propertyId)).map(mapApiDocumentToCanonical),
          ...liveDocuments.filter((doc) => doc.propertyId !== propertyId),
        ];
        applyLiveStoreOverlay();
        notifySubscribers();
        return liveProperties.find((p) => p.id === mapped.id) ?? mapped;
      } catch {
        return null;
      }
    }
    await delay(40);
    return sessionStore.properties.find((p) => p.id === propertyId) ?? null;
  },

  async listBuildingGroups(branchId?: string): Promise<BuildingGroup[]> {
    if (!IS_MOCK_MODE) {
      if (liveBuildingGroups.length === 0) {
        await refreshLiveProperties(branchId);
      }
      return branchId && branchId !== "all"
        ? liveBuildingGroups.filter((g) => g.branchId === branchId)
        : liveBuildingGroups;
    }
    await delay();
    return filterByBranch(sessionStore.buildingGroups, branchId);
  },

  async getBuildingGroupById(buildingGroupId: string): Promise<BuildingGroup | null> {
    if (!IS_MOCK_MODE) {
      if (liveBuildingGroups.length === 0) {
        await refreshLiveProperties();
      }
      return (
        liveBuildingGroups.find(
          (g) => g.id === buildingGroupId || g.id === `bg-${buildingGroupId}`
        ) ?? null
      );
    }
    await delay(40);
    return getBuildingGroupById(sessionStore, buildingGroupId);
  },

  previewNextPropertyCodeSync(
    buildingGroupId?: string | null,
    category?: PropertyCategory
  ): { code: string; linkedKeyTag: string } {
    return generateNextPropertyCode(buildingGroupId, category);
  },

  // ---------------------------------------------------------------------------
  // PHASE B PROPERTY MUTATIONS (NOW IMMUTABLE + SUBSCRIBER-NOTIFYING)
  // ---------------------------------------------------------------------------

  async createProperty(input: CreateCanonicalPropertyInput): Promise<{
    property: RentableProperty;
    createdKey: CanonicalKeyRecord;
    createdDocuments: CanonicalDocumentRecord[];
  }> {
    if (!IS_MOCK_MODE) {
      const type = mapCategoryToApiType(input.propertyCategory);
      const created = await apiRequest<Property>("/properties", {
        method: "POST",
        body: {
          title: input.unitLabel
            ? `${input.unitLabel}, ${input.addressLine1}`
            : input.addressLine1,
          addressLine1: input.addressLine1,
          city: input.city,
          postcode: input.postcode,
          uprn: input.uprn ?? "",
          type,
          bedrooms: input.bedrooms ?? 1,
          bathrooms: input.bathrooms ?? 1,
          branchId: input.branchId,
          area: input.area ?? "",
          note: input.note ?? "",
          portfolioStatus: input.portfolioStatus ?? "Active",
          occupancyStatus: mapApiOccupancyToBackend(input.occupancyStatus),
          landlordId: input.landlordId ?? null,
          monthlyRentTarget: input.targetRent ?? 0,
        },
      });
      const createdMapped = mapApiPropertyToRentable(created);
      liveBuildingGroups = deriveBuildingGroupsFromProperties([
        createdMapped,
        ...liveProperties.filter((p) => p.id !== createdMapped.id),
      ]);
      liveProperties = attachBuildingGroupIds(
        [createdMapped, ...liveProperties.filter((p) => p.id !== createdMapped.id)],
        liveBuildingGroups
      );
      const property = liveProperties.find((p) => p.id === createdMapped.id) ?? createdMapped;
      const createdDocuments: CanonicalDocumentRecord[] = [];
      for (const doc of input.initialDocuments ?? []) {
        if (!doc.file) continue;
        const uploaded = await uploadToBackendFilesApi(doc.file, {
          name: doc.name,
          category: doc.category,
          propertyId: property.id,
          branchId: property.branchId,
          entityReference: `${property.code} — ${property.title}`,
        });
        if (uploaded?.id) {
          createdDocuments.push(
            mapApiDocumentToCanonical({
              id: uploaded.id,
              name: doc.name,
              category: doc.category,
              entityType: "Property",
              entityReference: `${property.code} — ${property.title}`,
              propertyId: property.id,
              branchId: property.branchId,
              uploadedBy: "Current User",
              uploadedAt: new Date().toISOString().slice(0, 10),
              fileSize: doc.fileSize,
              fileType: doc.fileType,
              webViewUrl: uploaded.webViewUrl ?? `/api/v1/files/${uploaded.id}/download`,
            })
          );
        }
      }
      liveDocuments = [...createdDocuments, ...liveDocuments];
      applyLiveStoreOverlay();
      notifySubscribers();
      return {
        property,
        createdKey: {
          id: `key-${property.id}`,
          keyTag: property.code,
          branchId: property.branchId,
          branchName: property.branchName,
          keyType: "Front Door",
          holderName: null,
          holderRole: null,
          signedOutAt: null,
          dueBackAt: null,
          status: "In Office",
          scope: "property",
          scopeConfirmationStatus: "confirmed",
          propertyId: property.id,
          buildingGroupId: null,
          provenance: "api_record",
          sourceDataset: "CANONICAL_DERIVED",
          originalRecordId: property.id,
          unresolvedIssues: [],
          manifestId: property.id,
        },
        createdDocuments,
      };
    }
    await delay(120);
    const today = new Date().toISOString().slice(0, 10);
    const { code, linkedKeyTag } = generateNextPropertyCode(
      input.buildingGroupId,
      input.propertyCategory
    );
    const id = nextSessionId("prop-new");
    const cleanPostcode = input.postcode.trim().toUpperCase();
    const cleanAddress = input.addressLine1.trim();
    const cleanUnitLabel = input.unitLabel?.trim() || null;
    const baseAddressTitle = `${cleanAddress}, ${input.city.trim()} ${cleanPostcode}`;
    const title = cleanUnitLabel ? `${cleanUnitLabel}, ${baseAddressTitle}` : baseAddressTitle;

    const createdProperty: RentableProperty = {
      id,
      code,
      title,
      address: {
        unitLabel: cleanUnitLabel,
        buildingName: null,
        addressLine1: cleanAddress,
        city: input.city.trim(),
        postcode: cleanPostcode,
        uprn: input.uprn?.trim() || null,
      },
      propertyCategory: input.propertyCategory,
      branchId: input.branchId,
      branchName: input.branchName,
      portfolioStatus: input.portfolioStatus ?? "Active",
      occupancyStatus:
        input.portfolioStatus === "Incomplete"
          ? "Incomplete"
          : input.occupancyStatus ?? "Available",
      createdAt: today,
      updatedAt: today,
      propertyIdNumber: null,
      buildingGroupId: input.buildingGroupId || null,
      floor: input.floor?.trim() || null,
      roomLayout: input.roomLayout?.trim() || null,
      bedrooms: input.bedrooms ?? null,
      bathrooms: input.bathrooms ?? null,
      floorAreaSqm: null,
      commercialUseClass: null,
      area: input.area?.trim() || null,
      note: input.note?.trim() || null,
      targetRent: input.targetRent ?? null,
      depositAmount: null,
      vacantSinceDate: today,
      landlordId: input.landlordId || null,
      landlordName: input.landlordName || null,
      heroImage: null,
      images: [],
      provenance: "session_preview",
      reviewStatus: "verified",
      unresolvedIssues: [],
      legacyRefs: {
        sourceDataset: "FRONTEND_SESSION",
        originalRecordId: id,
        legacyPropertyId: null,
        legacyPropertyIdNumber: null,
        legacyUnitId: null,
        legacyUnitCode: null,
        manifestId: `session-${id}`,
      },
    };

    const createdKey: CanonicalKeyRecord = {
      id: `key-${code.toLowerCase()}`,
      keyTag: linkedKeyTag,
      branchId: createdProperty.branchId,
      branchName: createdProperty.branchName,
      keyType: "Master Set",
      holderName: null,
      holderRole: null,
      signedOutAt: null,
      dueBackAt: null,
      status: "In Office",
      notes: `Auto-generated key linked to property code ${code}.`,
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: createdProperty.id,
      buildingGroupId: createdProperty.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: `key-${id}`,
      legacyPropertyId: null,
      legacyUnitId: null,
      legacyUnitCode: null,
      scopeNote: "Temporary browser-session property key linked to newly created session property.",
      unresolvedIssues: [],
      manifestId: `session-key-${id}`,
    };

    const createdDocuments: CanonicalDocumentRecord[] = [];
    for (let idx = 0; idx < (input.initialDocuments ?? []).length; idx += 1) {
      const doc = (input.initialDocuments ?? [])[idx];
      let docId = nextSessionId("doc-new");
      let previewUrl = doc.previewUrl ?? null;

      if (!IS_MOCK_MODE && doc.file) {
        const uploaded = await uploadToBackendFilesApi(doc.file, {
          name: doc.name,
          category: doc.category,
          propertyId: createdProperty.id,
          branchId: createdProperty.branchId,
          entityReference: `${code} — ${title}`,
        });
        if (uploaded?.id) docId = uploaded.id;
        if (uploaded?.webViewUrl) previewUrl = uploaded.webViewUrl;
      }

      createdDocuments.push({
        id: docId,
        name: doc.name,
        category: doc.category,
        documentSlot: doc.documentSlot ?? null,
        entityType: "Property",
        entityReference: `${code} — ${title}`,
        branchId: createdProperty.branchId,
        uploadedBy: "Current User",
        uploadedAt: today,
        expiryDate: null,
        fileSize: doc.fileSize,
        fileType: doc.fileType,
        previewUrl,
        scope: "property",
        scopeConfirmationStatus: "confirmed",
        propertyId: createdProperty.id,
        buildingGroupId: createdProperty.buildingGroupId ?? null,
        provenance: "session_preview",
        sourceDataset: "FRONTEND_SESSION",
        originalRecordId: `doc-${id}-${idx}`,
        legacyPropertyId: null,
        legacyUnitId: null,
        legacyUnitCode: null,
        scopeNote: IS_MOCK_MODE
          ? "Temporary browser-session document attached during property creation."
          : "Uploaded to backend Files API.",
        unresolvedIssues: [],
        manifestId: `session-doc-${id}-${idx}`,
      });
    }

    sessionStore = {
      ...sessionStore,
      properties: [createdProperty, ...sessionStore.properties],
      keys: [createdKey, ...sessionStore.keys],
      documents:
        createdDocuments.length > 0
          ? [...createdDocuments, ...sessionStore.documents]
          : sessionStore.documents,
    };
    notifySubscribers();

    return { property: createdProperty, createdKey, createdDocuments };
  },

  async updateProperty(
    propertyId: string,
    patch: UpdateCanonicalPropertyPatch
  ): Promise<RentableProperty> {
    if (!IS_MOCK_MODE) {
      const updated = await propertiesService.update(propertyId, {
        addressLine1: patch.addressLine1,
        city: patch.city,
        postcode: patch.postcode,
        uprn: patch.uprn ?? undefined,
        bedrooms: patch.bedrooms ?? undefined,
        bathrooms: patch.bathrooms ?? undefined,
        area: patch.area ?? undefined,
        note: patch.note ?? undefined,
        monthlyRentTarget: patch.targetRent ?? undefined,
        portfolioStatus: patch.portfolioStatus,
        occupancyStatus: patch.occupancyStatus
          ? mapApiOccupancyToBackend(patch.occupancyStatus)
          : undefined,
      });
      const mapped = mapApiPropertyToRentable(updated);
      liveBuildingGroups = deriveBuildingGroupsFromProperties(
        liveProperties.map((p) => (p.id === mapped.id ? mapped : p))
      );
      liveProperties = attachBuildingGroupIds(
        liveProperties.map((p) => (p.id === mapped.id ? mapped : p)),
        liveBuildingGroups
      );
      const property = liveProperties.find((p) => p.id === mapped.id) ?? mapped;
      applyLiveStoreOverlay();
      notifySubscribers();
      return property;
    }
    await delay(100);
    const today = new Date().toISOString().slice(0, 10);
    let updated: RentableProperty | null = null;

    const nextProperties = sessionStore.properties.map((p) => {
      if (p.id !== propertyId) return p;
      const nextAddressLine1 = patch.addressLine1 ?? p.address.addressLine1;
      const nextCity = patch.city ?? p.address.city;
      const nextPostcode = (patch.postcode ?? p.address.postcode).toUpperCase();
      const nextUnitLabel =
        patch.unitLabel !== undefined ? patch.unitLabel : p.address.unitLabel;
      const baseTitle = `${nextAddressLine1}, ${nextCity} ${nextPostcode}`;
      const nextTitle = nextUnitLabel ? `${nextUnitLabel}, ${baseTitle}` : baseTitle;

      updated = {
        ...p,
        title: nextTitle,
        address: {
          ...p.address,
          unitLabel: nextUnitLabel,
          addressLine1: nextAddressLine1,
          city: nextCity,
          postcode: nextPostcode,
          uprn: patch.uprn !== undefined ? patch.uprn : p.address.uprn,
        },
        floor: patch.floor !== undefined ? patch.floor : p.floor,
        roomLayout: patch.roomLayout !== undefined ? patch.roomLayout : p.roomLayout,
        bedrooms: patch.bedrooms !== undefined ? patch.bedrooms : p.bedrooms,
        bathrooms: patch.bathrooms !== undefined ? patch.bathrooms : p.bathrooms,
        area: patch.area !== undefined ? patch.area : p.area,
        targetRent: patch.targetRent !== undefined ? patch.targetRent : p.targetRent,
        note: patch.note !== undefined ? patch.note : p.note,
        portfolioStatus: patch.portfolioStatus ?? p.portfolioStatus,
        occupancyStatus: patch.occupancyStatus ?? p.occupancyStatus,
        images: patch.images ?? p.images,
        updatedAt: today,
      };
      return updated;
    });

    if (!updated) {
      throw new Error("Property not found");
    }

    sessionStore = { ...sessionStore, properties: nextProperties };
    notifySubscribers();
    return updated;
  },

  async addPropertyDocument(
    propertyId: string,
    input: AddCanonicalDocumentInput
  ): Promise<CanonicalDocumentRecord> {
    await delay(80);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) throw new Error("Property not found");
    const today = new Date().toISOString().slice(0, 10);
    let id = nextSessionId("doc-prop");
    let previewUrl = input.previewUrl ?? null;

    if (!IS_MOCK_MODE && input.file) {
      const uploaded = await uploadToBackendFilesApi(input.file, {
        name: input.name,
        category: input.category,
        propertyId: prop.id,
        branchId: prop.branchId,
        entityReference: `${prop.code} — ${prop.title}`,
      });
      if (uploaded?.id) id = uploaded.id;
      if (uploaded?.webViewUrl) previewUrl = uploaded.webViewUrl;
    }

    const created: CanonicalDocumentRecord = {
      id,
      name: input.name,
      category: input.category,
      documentSlot: input.documentSlot ?? null,
      entityType: "Property",
      entityReference: `${prop.code} — ${prop.title}`,
      branchId: prop.branchId,
      uploadedBy: input.uploadedBy ?? "Current User",
      uploadedAt: today,
      expiryDate: input.expiryDate ?? null,
      fileSize: input.fileSize,
      fileType: input.fileType,
      previewUrl,
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: IS_MOCK_MODE ? "session_preview" : "api_record",
      sourceDataset: IS_MOCK_MODE ? "FRONTEND_SESSION" : "CANONICAL_DERIVED",
      originalRecordId: id,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: IS_MOCK_MODE
        ? "Temporary browser-session document (not persisted)."
        : "Uploaded to backend Files API.",
      unresolvedIssues: [],
      manifestId: `session-${id}`,
    };
    if (!IS_MOCK_MODE) {
      liveDocuments = [created, ...liveDocuments.filter((d) => d.id !== created.id)];
      applyLiveStoreOverlay();
    } else {
      sessionStore = {
        ...sessionStore,
        documents: [created, ...sessionStore.documents],
      };
    }
    notifySubscribers();
    return created;
  },

  async upsertPropertySlotDocument(
    propertyId: string,
    slot: PropertyDocumentSlot,
    input: AddCanonicalDocumentInput
  ): Promise<CanonicalDocumentRecord> {
    const existingForSlot = sessionStore.documents.filter(
      (d) =>
        d.propertyId === propertyId &&
        d.scope === "property" &&
        d.provenance !== "helper_generated_demo" &&
        inferPropertyDocumentSlot(d) === slot
    );

    const created = await this.addPropertyDocument(propertyId, {
      ...input,
      documentSlot: slot,
    });

    if (existingForSlot.length > 0) {
      const existingIds = new Set(existingForSlot.map((d) => d.id));
      if (!IS_MOCK_MODE) {
        for (const oldDoc of existingForSlot) {
          await deleteFromBackendFilesApi(oldDoc.id).catch(() => {});
        }
      }
      if (!IS_MOCK_MODE) {
        liveDocuments = liveDocuments.filter((d) => !existingIds.has(d.id));
        applyLiveStoreOverlay();
      } else {
        sessionStore = {
          ...sessionStore,
          documents: sessionStore.documents.filter((d) => !existingIds.has(d.id)),
        };
      }
      notifySubscribers();
    }

    return created;
  },

  async removePropertyDocument(propertyId: string, documentId: string): Promise<boolean> {
    await delay(60);
    const target = sessionStore.documents.find(
      (d) => d.id === documentId && d.propertyId === propertyId
    );
    if (!target) return false;

    if (!IS_MOCK_MODE) {
      await deleteFromBackendFilesApi(documentId);
      liveDocuments = liveDocuments.filter((d) => d.id !== documentId);
      applyLiveStoreOverlay();
    } else {
      sessionStore = {
        ...sessionStore,
        documents: sessionStore.documents.filter((d) => d.id !== documentId),
      };
    }
    notifySubscribers();
    return true;
  },

  async addPropertyInspection(
    propertyId: string,
    input: AddCanonicalInspectionInput
  ): Promise<CanonicalInspectionRecord> {
    await delay(80);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) throw new Error("Property not found");
    const id = nextSessionId("ins-prop");
    const created: CanonicalInspectionRecord = {
      id,
      reference: `INS-${901 + sessionStore.inspections.length}`,
      type: input.type,
      branchId: prop.branchId,
      branchName: prop.branchName,
      inspectorName: input.inspectorName,
      scheduledDate: input.scheduledDate,
      completedDate: null,
      status: "Scheduled",
      findingsCount: 0,
      summary: input.summary || `Scheduled for ${prop.code}`,
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: id,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: "Temporary browser-session inspection (not persisted).",
      unresolvedIssues: [],
      manifestId: `session-${id}`,
    };
    sessionStore = {
      ...sessionStore,
      inspections: [created, ...sessionStore.inspections],
    };
    notifySubscribers();
    return created;
  },

  async signOutPropertyKey(
    propertyId: string,
    input: SignOutCanonicalKeyInput
  ): Promise<CanonicalKeyRecord> {
    await delay(80);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) throw new Error("Property not found");

    const existingInOffice = sessionStore.keys.find(
      (k) =>
        k.propertyId === propertyId &&
        k.scope === "property" &&
        k.provenance !== "helper_generated_demo" &&
        k.status === "In Office"
    );
    if (existingInOffice) {
      let updated: CanonicalKeyRecord | null = null;
      const nextKeys = sessionStore.keys.map((k) => {
        if (k.id !== existingInOffice.id) return k;
        updated = {
          ...k,
          holderName: input.holderName,
          holderRole: input.holderRole,
          signedOutAt: new Date().toISOString(),
          dueBackAt: input.dueBackAt,
          status: "Signed Out",
        };
        return updated;
      });
      if (updated) {
        sessionStore = { ...sessionStore, keys: nextKeys };
        notifySubscribers();
        return updated;
      }
    }

    const existingCount = sessionStore.keys.filter((k) => k.propertyId === propertyId).length;
    const id = nextSessionId("key-prop");
    const created: CanonicalKeyRecord = {
      id,
      keyTag: `KEY-${prop.code}-${existingCount + 1}`,
      branchId: prop.branchId,
      branchName: prop.branchName,
      keyType: "Spare Set",
      holderName: input.holderName,
      holderRole: input.holderRole,
      signedOutAt: new Date().toISOString(),
      dueBackAt: input.dueBackAt,
      status: "Signed Out",
      notes: `Linked to property code ${prop.code}.`,
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: id,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: "Temporary browser-session key sign-out (not persisted).",
      unresolvedIssues: [],
      manifestId: `session-${id}`,
    };
    sessionStore = { ...sessionStore, keys: [created, ...sessionStore.keys] };
    notifySubscribers();
    return created;
  },

  // ---------------------------------------------------------------------------
  // STAGE C1 OPERATIONAL SESSION MUTATIONS (UNITS & OCCUPANCY FOUNDATION)
  // ---------------------------------------------------------------------------

  async assignTenantToProperty(
    propertyId: string,
    input: AssignTenantToPropertyInput
  ): Promise<
    SessionOperationResult<{
      property: RentableProperty;
      tenant: CanonicalTenantRecord;
      lease: CanonicalLeaseRecord | null;
      endedPreviousTenancyIds: string[];
    }>
  > {
    await delay(60);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found in the canonical store.`,
      };
    }

    const cleanName = input.tenantName.trim();
    if (cleanName.length < 2 || !Number.isFinite(input.monthlyRent) || input.monthlyRent <= 0) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Valid tenant name (at least 2 characters) and positive monthly rent are required.",
      };
    }

    if (
      prop.reviewStatus === "contradictory_requires_review" &&
      !input.acknowledgeContradiction
    ) {
      return {
        ok: false,
        code: "CONFLICT_REQUIRES_CONFIRMATION",
        error: `Property '${prop.code}' has a contradictory source record that requires explicit acknowledgement before assigning a tenant.`,
      };
    }

    // Identify existing active non-demo source tenancies on this property
    const activeSourceTenants = sessionStore.tenants.filter(
      (t) =>
        t.propertyId === propertyId &&
        t.scope === "property" &&
        t.provenance !== "helper_generated_demo" &&
        (t.status === "Active" || t.status === "Arrears" || t.status === "Notice Given")
    );

    if (activeSourceTenants.length > 0 && !input.endPreviousActiveTenancy) {
      return {
        ok: false,
        code: "CONFLICT_REQUIRES_CONFIRMATION",
        error: `Property '${prop.code}' already has an active source tenancy (${activeSourceTenants[0].name}). Explicitly confirm ending the previous tenancy before assigning a new tenant.`,
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    const activeTenantIdSet = new Set(activeSourceTenants.map((t) => t.id));
    const endedPreviousTenancyIds = activeSourceTenants.map((t) => t.id);

    // Immutably mark prior active source tenants as Ended (preserving full history; demo untouched)
    const updatedTenants = sessionStore.tenants.map((t) =>
      activeTenantIdSet.has(t.id)
        ? { ...t, status: "Ended" as const, leaseEndDate: t.leaseEndDate ?? today }
        : t
    );

    // Immutably mark prior active non-demo leases for this property as Ended
    const updatedLeases = sessionStore.leases.map((l) =>
      l.propertyId === propertyId &&
      l.provenance !== "helper_generated_demo" &&
      (l.status === "Active" || l.status === "Expiring Soon" || l.status === "Pending Renewal")
        ? { ...l, status: "Ended" as const }
        : l
    );

    const newTenantId = nextSessionId("ten-sess");
    const newTenant: CanonicalTenantRecord = {
      id: newTenantId,
      code: `T-S${String(sessionSeq).padStart(3, "0")}`,
      name: cleanName,
      type: input.tenantType,
      councilName:
        input.tenantType === "Council / Housing"
          ? input.councilName?.trim() || "Local Housing Authority"
          : null,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      branchId: prop.branchId,
      branchName: prop.branchName,
      moveInDate: input.startDate ?? today,
      leaseEndDate: input.endDate ?? null,
      monthlyRent: input.monthlyRent,
      balance: 0,
      status: "Active",
      sourceRecordKind: "core_tenant",
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: newTenantId,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: "Temporary browser-session tenancy (not persisted).",
      unresolvedIssues: [],
      manifestId: `session-${newTenantId}`,
    };

    let createdLease: CanonicalLeaseRecord | null = null;
    if (input.startDate && input.endDate) {
      const newLeaseId = nextSessionId("ls-sess");
      createdLease = {
        id: newLeaseId,
        leaseNumber: `LSE-S-${String(sessionSeq).padStart(4, "0")}`,
        tenantId: newTenant.id,
        tenantName: cleanName,
        landlordName: prop.landlordName ?? null,
        branchId: prop.branchId,
        startDate: input.startDate,
        endDate: input.endDate,
        monthlyRent: input.monthlyRent,
        depositAmount: input.depositAmount ?? input.monthlyRent,
        depositScheme: null,
        status: "Active",
        placementSource: input.placementSource ?? null,
        noticePeriod: input.noticePeriod ?? "2 Months",
        responsibleParty:
          input.responsibleParty ??
          (input.tenantType === "Council / Housing" ? "Council Authority" : "Tenant"),
        paymentFrequency: input.paymentFrequency ?? "Monthly",
        scope: "property",
        scopeConfirmationStatus: "confirmed",
        propertyId: prop.id,
        buildingGroupId: prop.buildingGroupId ?? null,
        provenance: "session_preview",
        sourceDataset: "FRONTEND_SESSION",
        originalRecordId: newLeaseId,
        legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
        legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
        legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
        scopeNote: "Temporary browser-session lease (not persisted).",
        unresolvedIssues: [],
        manifestId: `session-${newLeaseId}`,
      };
    }

    let updatedProperty: RentableProperty = prop;
    const nextProperties = sessionStore.properties.map((p) => {
      if (p.id !== propertyId) return p;
      updatedProperty = {
        ...p,
        occupancyStatus: "Occupied",
        vacantSinceDate: null,
        updatedAt: today,
      };
      return updatedProperty;
    });

    sessionStore = {
      ...sessionStore,
      properties: nextProperties,
      tenants: [newTenant, ...updatedTenants],
      leases: createdLease ? [createdLease, ...updatedLeases] : updatedLeases,
    };

    appendTimelineEvent(
      propertyId,
      "Tenant Assigned",
      `Assigned ${cleanName} (${input.tenantType}) at £${input.monthlyRent}/mo (session preview).`
    );
    notifySubscribers();

    return {
      ok: true,
      data: {
        property: updatedProperty,
        tenant: newTenant,
        lease: createdLease,
        endedPreviousTenancyIds,
      },
    };
  },

  async endPropertyTenancy(
    propertyId: string,
    tenancyId: string,
    input?: EndPropertyTenancyInput
  ): Promise<SessionOperationResult<{ tenant: CanonicalTenantRecord }>> {
    await delay(50);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    const target = sessionStore.tenants.find(
      (t) => t.id === tenancyId && t.propertyId === propertyId
    );
    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Tenancy '${tenancyId}' was not found on property '${propertyId}'.`,
      };
    }

    if (target.provenance === "helper_generated_demo") {
      return {
        ok: false,
        code: "DEMO_RECORD_IMMUTABLE",
        error: `Tenancy '${tenancyId}' is a helper-generated demo fixture and cannot be mutated.`,
      };
    }

    const today = input?.endDate ?? new Date().toISOString().slice(0, 10);
    let updatedTenant: CanonicalTenantRecord = target;
    const nextTenants = sessionStore.tenants.map((t) => {
      if (t.id !== tenancyId) return t;
      updatedTenant = {
        ...t,
        status: "Ended",
        leaseEndDate: today,
      };
      return updatedTenant;
    });

    const nextLeases = sessionStore.leases.map((l) =>
      l.propertyId === propertyId &&
      l.tenantId === tenancyId &&
      l.provenance !== "helper_generated_demo"
        ? { ...l, status: "Ended" as const, endDate: today }
        : l
    );

    sessionStore = {
      ...sessionStore,
      tenants: nextTenants,
      leases: nextLeases,
    };

    appendTimelineEvent(
      propertyId,
      "Tenancy Ended",
      `Ended tenancy for ${target.name} (${target.id})${input?.reason ? ` — ${input.reason}` : ""}.`
    );
    notifySubscribers();

    return { ok: true, data: { tenant: updatedTenant } };
  },

  async markPropertyVoid(
    propertyId: string,
    input?: MarkPropertyVoidInput
  ): Promise<
    SessionOperationResult<{
      property: RentableProperty;
      endedTenancyIds: string[];
    }>
  > {
    await delay(60);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    if (
      prop.reviewStatus === "contradictory_requires_review" &&
      !input?.acknowledgeContradiction
    ) {
      return {
        ok: false,
        code: "CONFLICT_REQUIRES_CONFIRMATION",
        error: `Property '${prop.code}' has a contradictory source record that requires explicit acknowledgement before marking void.`,
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    const endedTenancyIds: string[] = [];

    const nextTenants = sessionStore.tenants.map((t) => {
      if (
        t.propertyId === propertyId &&
        t.scope === "property" &&
        t.provenance !== "helper_generated_demo" &&
        (t.status === "Active" || t.status === "Arrears" || t.status === "Notice Given")
      ) {
        endedTenancyIds.push(t.id);
        return { ...t, status: "Ended" as const, leaseEndDate: t.leaseEndDate ?? today };
      }
      return t;
    });

    const nextLeases = sessionStore.leases.map((l) =>
      l.propertyId === propertyId &&
      l.provenance !== "helper_generated_demo" &&
      (l.status === "Active" || l.status === "Expiring Soon" || l.status === "Pending Renewal")
        ? { ...l, status: "Ended" as const }
        : l
    );

    let updatedProperty: RentableProperty = prop;
    const nextProperties = sessionStore.properties.map((p) => {
      if (p.id !== propertyId) return p;
      updatedProperty = {
        ...p,
        occupancyStatus: "Available",
        vacantSinceDate: today,
        updatedAt: today,
      };
      return updatedProperty;
    });

    sessionStore = {
      ...sessionStore,
      properties: nextProperties,
      tenants: nextTenants,
      leases: nextLeases,
    };

    appendTimelineEvent(
      propertyId,
      "Marked Void / Available",
      `Property ${prop.code} marked Available / Void${
        endedTenancyIds.length > 0
          ? ` (${endedTenancyIds.length} active tenancy ended and preserved in history)`
          : ""
      }.`
    );
    notifySubscribers();

    return { ok: true, data: { property: updatedProperty, endedTenancyIds } };
  },

  async updatePropertyStatus(
    propertyId: string,
    status: RentableOccupancyStatus,
    options?: UpdatePropertyStatusOptions
  ): Promise<SessionOperationResult<{ property: RentableProperty }>> {
    await delay(50);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    if (!SUPPORTED_OCCUPANCY_STATUSES.has(status)) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: `Unsupported occupancy status '${String(status)}'.`,
      };
    }

    if (
      prop.reviewStatus === "contradictory_requires_review" &&
      !options?.acknowledgeContradiction
    ) {
      return {
        ok: false,
        code: "CONFLICT_REQUIRES_CONFIRMATION",
        error: `Property '${prop.code}' has a contradictory source record that requires explicit acknowledgement before changing status.`,
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    let updatedProperty: RentableProperty = prop;
    const nextProperties = sessionStore.properties.map((p) => {
      if (p.id !== propertyId) return p;
      updatedProperty = {
        ...p,
        occupancyStatus: status,
        vacantSinceDate:
          status === "Occupied" ? null : p.vacantSinceDate ?? today,
        updatedAt: today,
      };
      return updatedProperty;
    });

    sessionStore = { ...sessionStore, properties: nextProperties };
    notifySubscribers();

    return { ok: true, data: { property: updatedProperty } };
  },

  async updatePropertyTenancy(
    propertyId: string,
    tenancyId: string,
    patch: UpdatePropertyTenancyPatch
  ): Promise<
    SessionOperationResult<{
      tenant: CanonicalTenantRecord;
      lease: CanonicalLeaseRecord | null;
    }>
  > {
    await delay(60);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    const target = sessionStore.tenants.find(
      (t) => t.id === tenancyId && t.propertyId === propertyId
    );
    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Tenancy '${tenancyId}' was not found on property '${propertyId}'.`,
      };
    }

    if (target.provenance === "helper_generated_demo") {
      return {
        ok: false,
        code: "DEMO_RECORD_IMMUTABLE",
        error: `Tenancy '${tenancyId}' is a helper-generated demo fixture and cannot be modified.`,
      };
    }

    if (patch.name !== undefined && patch.name.trim().length < 2) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Tenant name must be at least 2 characters.",
      };
    }
    if (patch.monthlyRent !== undefined && (!Number.isFinite(patch.monthlyRent) || patch.monthlyRent <= 0)) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Monthly rent must be a positive number.",
      };
    }

    let updatedTenant: CanonicalTenantRecord = target;
    const nextTenants = sessionStore.tenants.map((t) => {
      if (t.id !== tenancyId) return t;
      updatedTenant = {
        ...t,
        name: patch.name !== undefined ? patch.name.trim() : t.name,
        type: patch.type ?? t.type,
        councilName: patch.councilName !== undefined ? patch.councilName : t.councilName,
        monthlyRent: patch.monthlyRent !== undefined ? patch.monthlyRent : t.monthlyRent,
        moveInDate: patch.moveInDate !== undefined ? patch.moveInDate : t.moveInDate,
        leaseEndDate: patch.leaseEndDate !== undefined ? patch.leaseEndDate : t.leaseEndDate,
        status: patch.status ?? t.status,
      };
      return updatedTenant;
    });

    let updatedLease: CanonicalLeaseRecord | null = null;
    const nextLeases = sessionStore.leases.map((l) => {
      if (
        l.propertyId === propertyId &&
        l.tenantId === tenancyId &&
        l.provenance !== "helper_generated_demo"
      ) {
        updatedLease = {
          ...l,
          tenantName: updatedTenant.name,
          monthlyRent: patch.monthlyRent !== undefined ? patch.monthlyRent : l.monthlyRent,
          startDate: patch.moveInDate ?? l.startDate,
          endDate: patch.leaseEndDate ?? l.endDate,
          depositAmount: patch.depositAmount !== undefined ? patch.depositAmount : l.depositAmount,
          leaseNumber: patch.leaseNumber !== undefined ? patch.leaseNumber.trim() : l.leaseNumber,
          paymentFrequency: patch.paymentFrequency ?? l.paymentFrequency,
          placementSource:
            patch.placementSource !== undefined ? patch.placementSource : l.placementSource,
          noticePeriod: patch.noticePeriod !== undefined ? patch.noticePeriod : l.noticePeriod,
          responsibleParty:
            patch.responsibleParty !== undefined ? patch.responsibleParty : l.responsibleParty,
          status: patch.status === "Ended" ? "Ended" : l.status,
        };
        return updatedLease;
      }
      return l;
    });

    sessionStore = {
      ...sessionStore,
      tenants: nextTenants,
      leases: nextLeases,
    };
    notifySubscribers();

    return { ok: true, data: { tenant: updatedTenant, lease: updatedLease } };
  },

  async addPropertyPayment(
    propertyId: string,
    input: AddPropertyPaymentInput
  ): Promise<
    SessionOperationResult<{
      payment: CanonicalPaymentRecord;
      summary: PropertyPaymentSummary;
    }>
  > {
    await delay(60);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    if (!Number.isFinite(input.amountDue) || input.amountDue < 0) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Payment amountDue must be zero or greater.",
      };
    }

    const isUpcoming = Boolean(input.isUpcomingSchedule);
    const computedPaid = isUpcoming
      ? 0
      : input.amountPaid !== undefined
        ? input.amountPaid
        : input.status === "Paid"
          ? input.amountDue
          : 0;

    const id = nextSessionId(isUpcoming ? "up-sess" : "pay-sess");
    const derivedMetrics = derivePropertyMetrics(sessionStore, propertyId, undefined, {
      includeSessionPreview: true,
    });

    const created: CanonicalPaymentRecord = {
      id,
      invoiceNumber:
        input.invoiceNumber?.trim() ||
        `${isUpcoming ? "SCHED" : "RP-S"}-${String(sessionSeq).padStart(4, "0")}`,
      tenantName: input.tenantName ?? derivedMetrics.activeTenantName,
      payerType:
        input.payerType ??
        (derivedMetrics.activeTenancyType === "Council / Housing"
          ? "Council"
          : derivedMetrics.activeTenantName
            ? "Tenant"
            : "Unknown"),
      branchId: prop.branchId,
      period: input.period?.trim() || null,
      dueDate: input.dueDate,
      paidDate: isUpcoming
        ? null
        : input.paidDate !== undefined
          ? input.paidDate
          : input.status === "Paid"
            ? input.dueDate
            : null,
      amountDue: input.amountDue,
      amountPaid: computedPaid,
      paymentType: input.paymentType ?? "Rent",
      paymentMethod: input.paymentMethod ?? null,
      status: isUpcoming ? "Due" : input.status,
      isUpcomingSchedule: isUpcoming,
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: id,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: isUpcoming
        ? "Temporary browser-session upcoming payment schedule (not persisted)."
        : "Temporary browser-session payment record (not persisted).",
      unresolvedIssues: [],
      manifestId: `session-${id}`,
    };

    sessionStore = {
      ...sessionStore,
      payments: [created, ...sessionStore.payments],
    };
    notifySubscribers();

    return {
      ok: true,
      data: {
        payment: created,
        summary: derivePropertyPaymentSummary(sessionStore, propertyId, {
          includeSessionPreview: true,
        }),
      },
    };
  },

  async addPropertyMaintenanceJob(
    propertyId: string,
    input: AddPropertyMaintenanceJobInput
  ): Promise<SessionOperationResult<{ job: CanonicalMaintenanceRecord }>> {
    await delay(60);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    if (input.title.trim().length < 2) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Maintenance job title must be at least 2 characters.",
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    const id = nextSessionId("mnt-sess");
    const created: CanonicalMaintenanceRecord = {
      id,
      jobNumber: `JOB-${4401 + sessionStore.maintenanceJobs.length}`,
      title: input.title.trim(),
      category: input.category ?? "General",
      branchId: prop.branchId,
      branchName: prop.branchName,
      reportedBy: input.reportedBy?.trim() || "Staff",
      contractorId: null,
      contractorName: input.assignedTo?.trim() || null,
      priority: input.priority,
      status: input.status ?? "Open",
      reportedDate: input.reportedDate ?? today,
      scheduledDate: input.scheduledDate ?? null,
      estimatedCost: input.estimatedCost ?? 0,
      description: input.description.trim(),
      photos: input.photos ? [...input.photos] : [],
      scope: "property",
      scopeConfirmationStatus: "confirmed",
      propertyId: prop.id,
      buildingGroupId: prop.buildingGroupId ?? null,
      provenance: "session_preview",
      sourceDataset: "FRONTEND_SESSION",
      originalRecordId: id,
      legacyPropertyId: prop.legacyRefs.legacyPropertyId ?? null,
      legacyUnitId: prop.legacyRefs.legacyUnitId ?? null,
      legacyUnitCode: prop.legacyRefs.legacyUnitCode ?? null,
      scopeNote: "Temporary browser-session maintenance job (not persisted).",
      unresolvedIssues: [],
      manifestId: `session-${id}`,
    };

    sessionStore = {
      ...sessionStore,
      maintenanceJobs: [created, ...sessionStore.maintenanceJobs],
    };
    notifySubscribers();

    return { ok: true, data: { job: created } };
  },

  async updatePropertyMaintenanceJob(
    propertyId: string,
    jobId: string,
    patch: UpdatePropertyMaintenanceJobPatch
  ): Promise<SessionOperationResult<{ job: CanonicalMaintenanceRecord }>> {
    await delay(50);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    const target = sessionStore.maintenanceJobs.find(
      (j) => j.id === jobId && j.propertyId === propertyId
    );
    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Maintenance job '${jobId}' was not found on property '${propertyId}'.`,
      };
    }

    if (target.provenance === "helper_generated_demo") {
      return {
        ok: false,
        code: "DEMO_RECORD_IMMUTABLE",
        error: `Maintenance job '${jobId}' is a helper-generated demo fixture and cannot be mutated.`,
      };
    }

    if (patch.title !== undefined && patch.title.trim().length < 2) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Maintenance job title must be at least 2 characters.",
      };
    }

    let updatedJob: CanonicalMaintenanceRecord = target;
    const nextJobs = sessionStore.maintenanceJobs.map((j) => {
      if (j.id !== jobId) return j;
      updatedJob = {
        ...j,
        title: patch.title !== undefined ? patch.title.trim() : j.title,
        description: patch.description !== undefined ? patch.description.trim() : j.description,
        category: patch.category ?? j.category,
        priority: patch.priority ?? j.priority,
        contractorName:
          patch.contractorName !== undefined ? patch.contractorName : j.contractorName,
        status: patch.status ?? j.status,
        estimatedCost: patch.estimatedCost !== undefined ? patch.estimatedCost : j.estimatedCost,
        reportedDate: patch.reportedDate ?? j.reportedDate,
        scheduledDate:
          patch.scheduledDate !== undefined ? patch.scheduledDate : j.scheduledDate,
        photos: patch.photos !== undefined ? [...patch.photos] : j.photos,
      };
      return updatedJob;
    });

    sessionStore = { ...sessionStore, maintenanceJobs: nextJobs };
    notifySubscribers();

    return { ok: true, data: { job: updatedJob } };
  },

  async updatePropertyRentTerms(
    propertyId: string,
    patch: UpdatePropertyRentTermsPatch
  ): Promise<
    SessionOperationResult<{
      property: RentableProperty;
      rentTerms: PropertyRentTermsMetadata;
    }>
  > {
    await delay(50);
    const prop = sessionStore.properties.find((p) => p.id === propertyId);
    if (!prop) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `Property '${propertyId}' was not found.`,
      };
    }

    if (
      patch.targetRent !== undefined &&
      patch.targetRent !== null &&
      (!Number.isFinite(patch.targetRent) || patch.targetRent < 0)
    ) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Target rent must be null or a non-negative number.",
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    let updatedProperty: RentableProperty = prop;
    if (patch.targetRent !== undefined) {
      const nextProperties = sessionStore.properties.map((p) => {
        if (p.id !== propertyId) return p;
        updatedProperty = {
          ...p,
          targetRent: patch.targetRent,
          updatedAt: today,
        };
        return updatedProperty;
      });
      sessionStore = { ...sessionStore, properties: nextProperties };
    }

    const existingTerms = rentTermsByPropertyId[propertyId];
    const nextTerms: PropertyRentTermsMetadata = {
      propertyId,
      paymentFrequency:
        patch.paymentFrequency ?? existingTerms?.paymentFrequency ?? "Monthly",
      rentReviewDate:
        patch.rentReviewDate !== undefined
          ? patch.rentReviewDate
          : existingTerms?.rentReviewDate ?? null,
      lastRentChange:
        patch.lastRentChange !== undefined
          ? patch.lastRentChange
          : existingTerms?.lastRentChange ?? null,
      rentIncreaseNext:
        patch.rentIncreaseNext !== undefined
          ? patch.rentIncreaseNext
          : existingTerms?.rentIncreaseNext ?? null,
      updatedAt: today,
    };

    rentTermsByPropertyId = {
      ...rentTermsByPropertyId,
      [propertyId]: nextTerms,
    };
    notifySubscribers();

    return { ok: true, data: { property: updatedProperty, rentTerms: nextTerms } };
  },

  // ---------------------------------------------------------------------------
  // SYNC SELECTORS, ROUTE RESOLVERS & TRACEABILITY HELPERS
  // ---------------------------------------------------------------------------

  getBuildingPropertiesSync(buildingGroupId: string): RentableProperty[] {
    return getPropertiesByBuildingGroup(sessionStore, buildingGroupId);
  },

  getSiblingPropertiesSync(propertyId: string): RentableProperty[] {
    return getSiblingProperties(sessionStore, propertyId);
  },

  derivePropertyMetricsSync(
    propertyId: string,
    options?: { includeSessionPreview?: boolean }
  ): DerivedPropertyMetrics {
    return derivePropertyMetrics(sessionStore, propertyId, undefined, options);
  },

  deriveBuildingMetricsSync(
    buildingGroupId: string,
    options?: { includeSessionPreview?: boolean }
  ): DerivedBuildingMetrics {
    return deriveBuildingMetrics(sessionStore, buildingGroupId, options);
  },

  getScopedRecordsForPropertySync(
    propertyId: string,
    options?: ScopeFilterOptions
  ): PropertyScopedRecordBuckets {
    return getScopedRecordsForProperty(sessionStore, propertyId, options);
  },

  getScopedRecordsForBuildingSync(
    buildingGroupId: string,
    options?: ScopeFilterOptions
  ): BuildingScopedRecordBuckets {
    return getScopedRecordsForBuilding(sessionStore, buildingGroupId, options);
  },

  getPropertyPaymentSummarySync(
    propertyId: string,
    options?: { includeSessionPreview?: boolean }
  ): PropertyPaymentSummary {
    return derivePropertyPaymentSummary(sessionStore, propertyId, options);
  },

  getPropertyRentTermsSync(propertyId: string): PropertyRentTermsMetadata | null {
    return rentTermsByPropertyId[propertyId] ?? null;
  },

  getPropertyTimelineSync(propertyId: string): CanonicalTenancyTimelineEvent[] {
    return timelineEventsByPropertyId[propertyId] ?? [];
  },

  resolveRouteTargetSync(idOrSlug: string): LegacyRouteResolution {
    if (!IS_MOCK_MODE && isUuid(idOrSlug)) {
      return {
        kind: "property_details",
        propertyId: idOrSlug,
        matchedVia: "canonical_property_id",
      };
    }
    return resolveLegacyRouteTarget(sessionStore, idOrSlug);
  },

  resolveUnitsRouteTargetSync(requestedId: string): UnitsRouteResolution {
    if (!IS_MOCK_MODE && isUuid(requestedId)) {
      return {
        kind: "property",
        propertyId: requestedId,
        requestedId,
        matchedVia: "canonical_property_id",
      };
    }
    return resolveUnitsRouteTarget(sessionStore, requestedId);
  },

  getMigrationManifestSync(): MigrationManifest {
    return MIGRATION_MANIFEST;
  },

  getUnresolvedManifestEntriesSync(): MigrationManifestEntry[] {
    return getUnresolvedManifestEntries(sessionStore);
  },

  resolveCanonicalTargetSync(
    sourceDataset: MigrationSourceDataset,
    originalRecordId: string
  ): MigrationManifestEntry | null {
    return resolveCanonicalTarget(sessionStore, sourceDataset, originalRecordId);
  },

  resolveLegacySourceSync(canonicalId: string): MigrationManifestEntry[] {
    return resolveLegacySource(sessionStore, canonicalId);
  },

  /**
   * Lists temporary browser-session keys created alongside auto-coded properties
   * so the Key Register reflects newly created properties immediately.
   */
  listSessionPropertyKeysSync(branchId?: string): Array<{
    key: CanonicalKeyRecord;
    propertyCode: string | null;
    propertyTitle: string | null;
  }> {
    return sessionStore.keys
      .filter((k) => k.provenance === "session_preview")
      .filter((k) => !branchId || branchId === "all" || k.branchId === branchId)
      .map((key) => {
        const prop = key.propertyId
          ? sessionStore.properties.find((p) => p.id === key.propertyId) ?? null
          : null;
        return {
          key,
          propertyCode: prop?.code ?? null,
          propertyTitle: prop?.title ?? null,
        };
      });
  },

  /**
   * Resolves the canonical property code (e.g. P001, P017) linked to a key record
   * by matching keyTag or legacyPropertyId against the canonical store.
   */
  getPropertyCodeForKeySync(keyTag: string, legacyPropertyId?: string): {
    propertyCode: string | null;
    canonicalPropertyId: string | null;
  } {
    const normalizedTag = keyTag.trim().toLowerCase();
    const canonicalKey = sessionStore.keys.find(
      (k) => k.keyTag.trim().toLowerCase() === normalizedTag
    );
    if (canonicalKey?.propertyId) {
      const prop = sessionStore.properties.find((p) => p.id === canonicalKey.propertyId);
      if (prop) {
        return { propertyCode: prop.code, canonicalPropertyId: prop.id };
      }
    }
    if (legacyPropertyId) {
      const byDirectId = sessionStore.properties.find(
        (p) => p.id === legacyPropertyId || p.legacyRefs.legacyPropertyId === legacyPropertyId
      );
      if (byDirectId) {
        return { propertyCode: byDirectId.code, canonicalPropertyId: byDirectId.id };
      }
      const building = sessionStore.buildingGroups.find(
        (b) => b.id === legacyPropertyId || b.legacyPropertyId === legacyPropertyId
      );
      if (building) {
        return { propertyCode: building.code, canonicalPropertyId: building.id };
      }
    }
    return { propertyCode: null, canonicalPropertyId: null };
  },
};

import type {
  BuildingGroup,
  CanonicalComplianceRecord,
  CanonicalDocumentRecord,
  CanonicalExpenseRecord,
  CanonicalInspectionRecord,
  CanonicalKeyRecord,
  CanonicalLeaseRecord,
  CanonicalMaintenanceRecord,
  CanonicalPaymentRecord,
  CanonicalPortfolioStore,
  CanonicalTenantRecord,
  ComplianceStatus,
  DataProvenance,
  DerivedBuildingMetrics,
  DerivedPropertyMetrics,
  LegacyRouteResolution,
  MigrationManifestEntry,
  MigrationSourceDataset,
  PropertyPaymentSummary,
  RentableProperty,
  ScopedRecordReference,
  UnitsRouteResolution,
} from "@/types/entities";

/**
 * Pure selectors and bidirectional traceability utilities over `CanonicalPortfolioStore`.
 *
 * SAFEGUARD RULES:
 * - All operational & financial KPI derivations EXCLUDE `helper_generated_demo` records by default.
 * - All source/verified selectors EXCLUDE `session_preview` records by default (`includeSessionPreview: false`);
 *   operational views must opt in explicitly with `{ includeSessionPreview: true }` and expose temporary provenance.
 * - Derived property metrics are computed purely from underlying scoped records (zero duplicate editable state).
 * - Contradictory records (e.g. `unit-2`) are flagged (`hasContradictoryData: true`) and never silently coerced.
 */

export interface ScopeFilterOptions {
  /** Defaults to `false` so synthetic helper demo rows never distort summaries. */
  includeHelperDemo?: boolean;
  /** Defaults to `true` so unconfirmed legacy items remain visible in review queues. */
  includeUnconfirmed?: boolean;
  /** Defaults to `false` so temporary browser-session records never inflate verified/source counts; pass `true` in live operational views. */
  includeSessionPreview?: boolean;
}

const REFERENCE_DATE_ISO = "2026-12-08";

const OPEN_MAINTENANCE_STATUSES = new Set([
  "Open",
  "Assigned",
  "In Progress",
  "Awaiting Parts",
  "Awaiting Invoice",
]);

function isAllowedByProvenance(
  record: Pick<ScopedRecordReference, "provenance" | "scopeConfirmationStatus">,
  options?: ScopeFilterOptions
): boolean {
  const includeHelperDemo = options?.includeHelperDemo ?? false;
  const includeUnconfirmed = options?.includeUnconfirmed ?? true;
  const includeSessionPreview = options?.includeSessionPreview ?? false;
  if (!includeHelperDemo && record.provenance === "helper_generated_demo") {
    return false;
  }
  if (!includeSessionPreview && record.provenance === "session_preview") {
    return false;
  }
  if (!includeUnconfirmed && record.scopeConfirmationStatus === "requires_confirmation") {
    return false;
  }
  return true;
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00Z`).getTime();
  const to = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.max(0, Math.round((to - from) / (1000 * 60 * 60 * 24)));
}

export function getPropertiesByBuildingGroup(
  store: CanonicalPortfolioStore,
  buildingGroupId: string
): RentableProperty[] {
  return store.properties.filter((p) => p.buildingGroupId === buildingGroupId);
}

export function getSiblingProperties(
  store: CanonicalPortfolioStore,
  propertyId: string
): RentableProperty[] {
  const target = store.properties.find((p) => p.id === propertyId);
  if (!target?.buildingGroupId) return [];
  return store.properties.filter(
    (p) => p.buildingGroupId === target.buildingGroupId && p.id !== propertyId
  );
}

export interface PropertyScopedRecordBuckets {
  propertyTenants: CanonicalTenantRecord[];
  propertyLeases: CanonicalLeaseRecord[];
  propertyPayments: CanonicalPaymentRecord[];
  propertyMaintenance: CanonicalMaintenanceRecord[];
  buildingMaintenance: CanonicalMaintenanceRecord[];
  unconfirmedMaintenance: CanonicalMaintenanceRecord[];
  propertyInspections: CanonicalInspectionRecord[];
  buildingInspections: CanonicalInspectionRecord[];
  unconfirmedInspections: CanonicalInspectionRecord[];
  propertyKeys: CanonicalKeyRecord[];
  buildingKeys: CanonicalKeyRecord[];
  unconfirmedKeys: CanonicalKeyRecord[];
  propertyCompliance: CanonicalComplianceRecord[];
  buildingCompliance: CanonicalComplianceRecord[];
  unconfirmedCompliance: CanonicalComplianceRecord[];
  propertyExpenses: CanonicalExpenseRecord[];
  buildingExpenses: CanonicalExpenseRecord[];
  unconfirmedExpenses: CanonicalExpenseRecord[];
  propertyDocuments: CanonicalDocumentRecord[];
  buildingDocuments: CanonicalDocumentRecord[];
  unconfirmedDocuments: CanonicalDocumentRecord[];
}

export function getScopedRecordsForProperty(
  store: CanonicalPortfolioStore,
  propertyId: string,
  options?: ScopeFilterOptions
): PropertyScopedRecordBuckets {
  const property = store.properties.find((p) => p.id === propertyId);
  const bgId = property?.buildingGroupId ?? null;

  const filterScoped = <T extends ScopedRecordReference>(items: T[]) => {
    const allowed = items.filter((item) => isAllowedByProvenance(item, options));
    const propertyOwned = allowed.filter(
      (item) => item.propertyId === propertyId && item.scope === "property"
    );
    const buildingInherited = bgId
      ? allowed.filter((item) => item.buildingGroupId === bgId && item.scope === "building")
      : [];
    const unconfirmed = allowed.filter(
      (item) =>
        item.scopeConfirmationStatus === "requires_confirmation" &&
        (item.propertyId === propertyId || (bgId !== null && item.buildingGroupId === bgId))
    );
    return { propertyOwned, buildingInherited, unconfirmed };
  };

  const mnt = filterScoped(store.maintenanceJobs);
  const ins = filterScoped(store.inspections);
  const keys = filterScoped(store.keys);
  const cmp = filterScoped(store.complianceItems);
  const exp = filterScoped(store.expenses);
  const doc = filterScoped(store.documents);

  const allowedTenants = store.tenants.filter((t) => isAllowedByProvenance(t, options));
  const allowedLeases = store.leases.filter((l) => isAllowedByProvenance(l, options));
  const allowedPayments = store.payments.filter((p) => isAllowedByProvenance(p, options));

  return {
    propertyTenants: allowedTenants.filter((t) => t.propertyId === propertyId),
    propertyLeases: allowedLeases.filter((l) => l.propertyId === propertyId),
    propertyPayments: allowedPayments.filter((p) => p.propertyId === propertyId),
    propertyMaintenance: mnt.propertyOwned,
    buildingMaintenance: mnt.buildingInherited,
    unconfirmedMaintenance: mnt.unconfirmed,
    propertyInspections: ins.propertyOwned,
    buildingInspections: ins.buildingInherited,
    unconfirmedInspections: ins.unconfirmed,
    propertyKeys: keys.propertyOwned,
    buildingKeys: keys.buildingInherited,
    unconfirmedKeys: keys.unconfirmed,
    propertyCompliance: cmp.propertyOwned,
    buildingCompliance: cmp.buildingInherited,
    unconfirmedCompliance: cmp.unconfirmed,
    propertyExpenses: exp.propertyOwned,
    buildingExpenses: exp.buildingInherited,
    unconfirmedExpenses: exp.unconfirmed,
    propertyDocuments: doc.propertyOwned,
    buildingDocuments: doc.buildingInherited,
    unconfirmedDocuments: doc.unconfirmed,
  };
}

export interface BuildingScopedRecordBuckets {
  buildingMaintenance: CanonicalMaintenanceRecord[];
  buildingInspections: CanonicalInspectionRecord[];
  buildingKeys: CanonicalKeyRecord[];
  buildingCompliance: CanonicalComplianceRecord[];
  buildingExpenses: CanonicalExpenseRecord[];
  buildingDocuments: CanonicalDocumentRecord[];
  unconfirmedTenants: CanonicalTenantRecord[];
  unconfirmedLeases: CanonicalLeaseRecord[];
  unconfirmedPayments: CanonicalPaymentRecord[];
  unconfirmedMaintenance: CanonicalMaintenanceRecord[];
  unconfirmedInspections: CanonicalInspectionRecord[];
  unconfirmedKeys: CanonicalKeyRecord[];
  unconfirmedCompliance: CanonicalComplianceRecord[];
  unconfirmedExpenses: CanonicalExpenseRecord[];
  unconfirmedDocuments: CanonicalDocumentRecord[];
}

export function getScopedRecordsForBuilding(
  store: CanonicalPortfolioStore,
  buildingGroupId: string,
  options?: ScopeFilterOptions
): BuildingScopedRecordBuckets {
  const filterBuilding = <T extends ScopedRecordReference>(items: T[]) => {
    const allowed = items.filter(
      (item) =>
        item.buildingGroupId === buildingGroupId && isAllowedByProvenance(item, options)
    );
    return {
      confirmed: allowed.filter(
        (item) => item.scope === "building" && item.scopeConfirmationStatus === "confirmed"
      ),
      unconfirmed: allowed.filter(
        (item) => item.scopeConfirmationStatus === "requires_confirmation"
      ),
    };
  };

  const mnt = filterBuilding(store.maintenanceJobs);
  const ins = filterBuilding(store.inspections);
  const keys = filterBuilding(store.keys);
  const cmp = filterBuilding(store.complianceItems);
  const exp = filterBuilding(store.expenses);
  const doc = filterBuilding(store.documents);

  const unconfirmedTenants = store.tenants.filter(
    (t) =>
      t.buildingGroupId === buildingGroupId &&
      t.scopeConfirmationStatus === "requires_confirmation" &&
      isAllowedByProvenance(t, options)
  );
  const unconfirmedLeases = store.leases.filter(
    (l) =>
      l.buildingGroupId === buildingGroupId &&
      l.scopeConfirmationStatus === "requires_confirmation" &&
      isAllowedByProvenance(l, options)
  );
  const unconfirmedPayments = store.payments.filter(
    (p) =>
      p.buildingGroupId === buildingGroupId &&
      p.scopeConfirmationStatus === "requires_confirmation" &&
      isAllowedByProvenance(p, options)
  );

  return {
    buildingMaintenance: mnt.confirmed,
    buildingInspections: ins.confirmed,
    buildingKeys: keys.confirmed,
    buildingCompliance: cmp.confirmed,
    buildingExpenses: exp.confirmed,
    buildingDocuments: doc.confirmed,
    unconfirmedTenants,
    unconfirmedLeases,
    unconfirmedPayments,
    unconfirmedMaintenance: mnt.unconfirmed,
    unconfirmedInspections: ins.unconfirmed,
    unconfirmedKeys: keys.unconfirmed,
    unconfirmedCompliance: cmp.unconfirmed,
    unconfirmedExpenses: exp.unconfirmed,
    unconfirmedDocuments: doc.unconfirmed,
  };
}

function computeAggregateComplianceStatus(
  items: CanonicalComplianceRecord[]
): ComplianceStatus {
  if (items.length === 0) return "Missing";
  if (items.some((c) => c.status === "Expired")) return "Expired";
  if (items.some((c) => c.status === "Missing")) return "Missing";
  if (items.some((c) => c.status === "Expiring Soon")) return "Expiring Soon";
  return "Valid";
}

/**
 * Purely derives all non-editable operational & compliance metrics for a single RentableProperty.
 * Excludes `helper_generated_demo` and (by default) `session_preview` records from verified/source counts
 * so summaries are never inflated. Operational views may pass `{ includeSessionPreview: true }` explicitly.
 */
export function derivePropertyMetrics(
  store: CanonicalPortfolioStore,
  propertyId: string,
  referenceDateIso: string = REFERENCE_DATE_ISO,
  options?: { includeSessionPreview?: boolean }
): DerivedPropertyMetrics {
  const property = store.properties.find((p) => p.id === propertyId);
  if (!property) {
    return {
      propertyId,
      openMaintenanceCount: 0,
      buildingOpenMaintenanceCount: 0,
      hasRepair: false,
      hasComplaint: false,
      documentTypes: [],
      documentCount: 0,
      activeTenancyId: null,
      activeTenantId: null,
      activeTenantName: null,
      activeTenancyType: null,
      currentRentAchieved: null,
      voidDays: null,
      complianceStatus: "Missing",
      hasUnconfirmedScopedRecords: false,
      hasContradictoryData: false,
      hasSessionPreviewRecords: false,
      sessionPreviewCounts: {
        tenancies: 0,
        leases: 0,
        payments: 0,
        maintenance: 0,
        documents: 0,
      },
      excludedHelperDemoCounts: {
        tenancyHistory: 0,
        payments: 0,
        maintenance: 0,
        documents: 0,
      },
    };
  }

  // Strictly exclude helper_generated_demo; exclude session_preview by default unless operational caller opts in
  const scoped = getScopedRecordsForProperty(store, propertyId, {
    includeHelperDemo: false,
    includeUnconfirmed: true,
    includeSessionPreview: options?.includeSessionPreview ?? false,
  });

  const openPropertyJobs = scoped.propertyMaintenance.filter((j) =>
    OPEN_MAINTENANCE_STATUSES.has(j.status)
  );
  const openBuildingJobs = scoped.buildingMaintenance.filter((j) =>
    OPEN_MAINTENANCE_STATUSES.has(j.status)
  );

  // Active tenancy derived strictly from non-helper tenant/lease records
  const activeTenant =
    scoped.propertyTenants.find(
      (t) => t.status === "Active" || t.status === "Arrears" || t.status === "Notice Given"
    ) ?? null;
  const activeLease =
    scoped.propertyLeases.find(
      (l) =>
        l.status === "Active" ||
        l.status === "Expiring Soon" ||
        l.status === "Pending Renewal"
    ) ?? null;

  const isContradictory = property.reviewStatus === "contradictory_requires_review";

  // Compliance & documents combined (property-owned + confirmed building-inherited)
  const effectiveCompliance = [...scoped.propertyCompliance, ...scoped.buildingCompliance];
  const effectiveDocuments = [...scoped.propertyDocuments, ...scoped.buildingDocuments];
  const documentTypeSet = new Set<string>([
    ...effectiveCompliance.filter((c) => c.status !== "Missing").map((c) => c.certificateType),
    ...effectiveDocuments.map((d) => d.category),
  ]);

  const hasUnconfirmedScopedRecords =
    scoped.unconfirmedMaintenance.length > 0 ||
    scoped.unconfirmedInspections.length > 0 ||
    scoped.unconfirmedKeys.length > 0 ||
    scoped.unconfirmedCompliance.length > 0 ||
    scoped.unconfirmedExpenses.length > 0 ||
    scoped.unconfirmedDocuments.length > 0 ||
    property.reviewStatus !== "verified";

  // Track temporary browser-session preview records separately from original source records
  const sessionPreviewCounts = {
    tenancies: store.tenants.filter(
      (t) => t.propertyId === propertyId && t.provenance === "session_preview"
    ).length,
    leases: store.leases.filter(
      (l) => l.propertyId === propertyId && l.provenance === "session_preview"
    ).length,
    payments: store.payments.filter(
      (p) => p.propertyId === propertyId && p.provenance === "session_preview"
    ).length,
    maintenance: store.maintenanceJobs.filter(
      (m) => m.propertyId === propertyId && m.provenance === "session_preview"
    ).length,
    documents: store.documents.filter(
      (d) => d.propertyId === propertyId && d.provenance === "session_preview"
    ).length,
  };
  const hasSessionPreviewRecords =
    property.provenance === "session_preview" ||
    sessionPreviewCounts.tenancies > 0 ||
    sessionPreviewCounts.leases > 0 ||
    sessionPreviewCounts.payments > 0 ||
    sessionPreviewCounts.maintenance > 0 ||
    sessionPreviewCounts.documents > 0;

  // Track how many helper_generated_demo rows exist for transparency without inflating counts
  const excludedHelperDemoCounts = {
    tenancyHistory: store.tenants.filter(
      (t) => t.propertyId === propertyId && t.provenance === "helper_generated_demo"
    ).length,
    payments: store.payments.filter(
      (p) => p.propertyId === propertyId && p.provenance === "helper_generated_demo"
    ).length,
    maintenance: store.maintenanceJobs.filter(
      (m) => m.propertyId === propertyId && m.provenance === "helper_generated_demo"
    ).length,
    documents: store.documents.filter(
      (d) => d.propertyId === propertyId && d.provenance === "helper_generated_demo"
    ).length,
  };

  const voidDays =
    property.occupancyStatus === "Occupied"
      ? null
      : property.vacantSinceDate
        ? diffDaysIso(property.vacantSinceDate, referenceDateIso)
        : null;

  return {
    propertyId,
    openMaintenanceCount: openPropertyJobs.length,
    buildingOpenMaintenanceCount: openBuildingJobs.length,
    hasRepair: openPropertyJobs.length > 0 || openBuildingJobs.length > 0,
    hasComplaint:
      openPropertyJobs.some((j) => j.priority === "Emergency") ||
      openBuildingJobs.some((j) => j.priority === "Emergency"),
    documentTypes: Array.from(documentTypeSet),
    documentCount: effectiveDocuments.length + effectiveCompliance.filter((c) => Boolean(c.documentName)).length,
    activeTenancyId: isContradictory ? null : activeLease?.id ?? activeTenant?.id ?? null,
    activeTenantId: isContradictory ? null : activeTenant?.id ?? null,
    activeTenantName: isContradictory ? null : activeTenant?.name ?? activeLease?.tenantName ?? null,
    activeTenancyType: isContradictory ? null : activeTenant?.type ?? null,
    currentRentAchieved: isContradictory
      ? null
      : activeLease?.monthlyRent ?? activeTenant?.monthlyRent ?? null,
    voidDays,
    complianceStatus: computeAggregateComplianceStatus(effectiveCompliance),
    hasUnconfirmedScopedRecords,
    hasContradictoryData: isContradictory,
    hasSessionPreviewRecords,
    sessionPreviewCounts,
    excludedHelperDemoCounts,
  };
}

/**
 * Purely derives building-level roll-ups across all RentableProperties in a BuildingGroup.
 * Excludes `helper_generated_demo` and (by default) `session_preview` records so verified/source
 * building totals are never inflated by temporary browser-session activity.
 */
export function deriveBuildingMetrics(
  store: CanonicalPortfolioStore,
  buildingGroupId: string,
  options?: { includeSessionPreview?: boolean }
): DerivedBuildingMetrics {
  const includeSessionPreview = options?.includeSessionPreview ?? false;
  const members = getPropertiesByBuildingGroup(store, buildingGroupId).filter(
    (p) => includeSessionPreview || p.provenance !== "session_preview"
  );
  const bg = store.buildingGroups.find((b) => b.id === buildingGroupId);
  const buildingRecords = getScopedRecordsForBuilding(store, buildingGroupId, {
    includeHelperDemo: false,
    includeUnconfirmed: true,
    includeSessionPreview,
  });

  let occupiedCount = 0;
  let availableCount = 0;
  let underMaintenanceCount = 0;
  let otherStatusCount = 0;
  let totalTargetRent = 0;
  let totalAchievedRent = 0;
  let contradictoryPropertyCount = 0;

  for (const prop of members) {
    if (prop.reviewStatus === "contradictory_requires_review") {
      contradictoryPropertyCount += 1;
    }
    if (prop.occupancyStatus === "Occupied") occupiedCount += 1;
    else if (prop.occupancyStatus === "Available") availableCount += 1;
    else if (prop.occupancyStatus === "Under Maintenance") underMaintenanceCount += 1;
    else otherStatusCount += 1;

    if (typeof prop.targetRent === "number") {
      totalTargetRent += prop.targetRent;
    }
    const derived = derivePropertyMetrics(store, prop.id, undefined, {
      includeSessionPreview,
    });
    if (typeof derived.currentRentAchieved === "number") {
      totalAchievedRent += derived.currentRentAchieved;
    }
  }

  const buildingOpenMaintenanceCount = buildingRecords.buildingMaintenance.filter((j) =>
    OPEN_MAINTENANCE_STATUSES.has(j.status)
  ).length;

  const unconfirmedScopedRecordCount =
    buildingRecords.unconfirmedTenants.length +
    buildingRecords.unconfirmedLeases.length +
    buildingRecords.unconfirmedPayments.length +
    buildingRecords.unconfirmedMaintenance.length +
    buildingRecords.unconfirmedInspections.length +
    buildingRecords.unconfirmedKeys.length +
    buildingRecords.unconfirmedCompliance.length +
    buildingRecords.unconfirmedExpenses.length +
    buildingRecords.unconfirmedDocuments.length;

  const possibleDuplicateFlag = Boolean(
    bg?.unresolvedIssues.some((issue) => issue.toLowerCase().includes("possible duplicate"))
  );

  return {
    buildingGroupId,
    provisionalPropertyCount: members.length,
    occupiedCount,
    availableCount,
    underMaintenanceCount,
    otherStatusCount,
    totalTargetRent,
    totalAchievedRent,
    buildingOpenMaintenanceCount,
    unconfirmedScopedRecordCount,
    contradictoryPropertyCount,
    possibleDuplicateFlag,
  };
}

// -----------------------------------------------------------------------------
// BIDIRECTIONAL TRACEABILITY & REVERSIBILITY HELPERS (SAFEGUARD 5)
// -----------------------------------------------------------------------------

export function resolveCanonicalTarget(
  store: CanonicalPortfolioStore,
  sourceDataset: MigrationSourceDataset,
  originalRecordId: string
): MigrationManifestEntry | null {
  return (
    store.manifest.entries.find(
      (entry) =>
        entry.sourceDataset === sourceDataset &&
        entry.originalRecordId === originalRecordId
    ) ?? null
  );
}

export function resolveLegacySource(
  store: CanonicalPortfolioStore,
  canonicalId: string
): MigrationManifestEntry[] {
  return store.manifest.entries.filter(
    (entry) =>
      entry.destination.canonicalPropertyId === canonicalId ||
      entry.destination.buildingGroupId === canonicalId ||
      entry.relatedRecordIds.canonicalPropertyIds?.includes(canonicalId) ||
      entry.relatedRecordIds.tenancyIds?.includes(canonicalId) ||
      entry.relatedRecordIds.leaseIds?.includes(canonicalId) ||
      entry.relatedRecordIds.paymentIds?.includes(canonicalId) ||
      entry.relatedRecordIds.maintenanceIds?.includes(canonicalId) ||
      entry.relatedRecordIds.inspectionIds?.includes(canonicalId) ||
      entry.relatedRecordIds.keyIds?.includes(canonicalId) ||
      entry.relatedRecordIds.complianceIds?.includes(canonicalId) ||
      entry.relatedRecordIds.expenseIds?.includes(canonicalId) ||
      entry.relatedRecordIds.documentIds?.includes(canonicalId)
  );
}

/**
 * Resolves any canonical or legacy ID for routing:
 * - Legacy multi-unit parent IDs (`prop-001`, `prop-006`, `prop-011`) -> Building Overview (NEVER redirects to Room 1)
 * - Building group IDs (`bldg-001`..`bldg-007`) -> Building Overview
 * - Canonical property IDs (`prop-006-r1`, `prop-003`, `prop-u001`..`prop-u025`) -> Property Details
 * - Legacy unit IDs (`unit-1`..`unit-25`, `unit-01`..`unit-09`, `unit-03-p1`, `unit-04-p1`) -> Property Details
 */
export function resolveLegacyRouteTarget(
  store: CanonicalPortfolioStore,
  idOrSlug: string
): LegacyRouteResolution {
  const byBuildingId = store.buildingGroups.find((b) => b.id === idOrSlug);
  if (byBuildingId) {
    return {
      kind: "building_overview",
      buildingGroupId: byBuildingId.id,
      matchedVia: "canonical_building_id",
    };
  }

  const byLegacyBuildingPropId = store.buildingGroups.find(
    (b) => b.legacyPropertyId === idOrSlug
  );
  if (byLegacyBuildingPropId) {
    return {
      kind: "building_overview",
      buildingGroupId: byLegacyBuildingPropId.id,
      matchedVia: "legacy_property_id",
    };
  }

  const byCanonicalProp = store.properties.find((p) => p.id === idOrSlug);
  if (byCanonicalProp) {
    return {
      kind: "property_details",
      propertyId: byCanonicalProp.id,
      matchedVia: "canonical_property_id",
    };
  }

  const byLegacyUnitId = store.properties.find(
    (p) => p.legacyRefs.legacyUnitId === idOrSlug
  );
  if (byLegacyUnitId) {
    return {
      kind: "property_details",
      propertyId: byLegacyUnitId.id,
      matchedVia: "legacy_unit_id",
    };
  }

  const byLegacyUnitCode = store.properties.find(
    (p) => p.legacyRefs.legacyUnitCode === idOrSlug
  );
  if (byLegacyUnitCode) {
    return {
      kind: "property_details",
      propertyId: byLegacyUnitCode.id,
      matchedVia: "legacy_unit_code",
    };
  }

  return { kind: "not_found", requestedId: idOrSlug };
}

export function getUnresolvedManifestEntries(
  store: CanonicalPortfolioStore
): MigrationManifestEntry[] {
  return store.manifest.entries.filter(
    (entry) =>
      entry.migrationAction === "requires_confirmation" ||
      entry.unresolvedIssues.length > 0
  );
}

export function getManifestCountsByDataset(
  store: CanonicalPortfolioStore
): Record<MigrationSourceDataset, number> {
  const counts = {} as Record<MigrationSourceDataset, number>;
  for (const entry of store.manifest.entries) {
    counts[entry.sourceDataset] = (counts[entry.sourceDataset] ?? 0) + 1;
  }
  return counts;
}

export function getManifestCountsByProvenance(
  store: CanonicalPortfolioStore
): Record<DataProvenance, number> {
  const counts: Record<DataProvenance, number> = {
    original_mock_entity: 0,
    generated_list_fixture: 0,
    helper_generated_demo: 0,
    derived_from_parent_unit_count: 0,
    session_preview: 0,
    api_record: 0,
  };
  for (const entry of store.manifest.entries) {
    counts[entry.provenance] += 1;
  }
  return counts;
}

export function getBuildingGroupById(
  store: CanonicalPortfolioStore,
  buildingGroupId: string
): BuildingGroup | null {
  return store.buildingGroups.find((b) => b.id === buildingGroupId) ?? null;
}

/**
 * Purely computes payment totals for a property, strictly excluding `helper_generated_demo`
 * payment rows and excluding `session_preview` rows by default (`includeSessionPreview: false`).
 * Preserves the distinction between posted payment records (`isUpcomingSchedule: false`) and
 * upcoming schedules (`isUpcomingSchedule: true`), and exposes `sessionPreview*` counts/totals separately.
 */
export function derivePropertyPaymentSummary(
  store: CanonicalPortfolioStore,
  propertyId: string,
  options?: { includeSessionPreview?: boolean }
): PropertyPaymentSummary {
  const includeSessionPreview = options?.includeSessionPreview ?? false;
  const allForProperty = store.payments.filter(
    (p) => p.propertyId === propertyId && p.scope === "property"
  );
  const excludedDemoPaymentCount = allForProperty.filter(
    (p) => p.provenance === "helper_generated_demo"
  ).length;
  const sessionPreviewPosted = allForProperty.filter(
    (p) => p.provenance === "session_preview" && !p.isUpcomingSchedule
  );
  const sessionPreviewPaymentCount = allForProperty.filter(
    (p) => p.provenance === "session_preview"
  ).length;
  const sessionPreviewDueTotal = sessionPreviewPosted.reduce((sum, p) => sum + p.amountDue, 0);
  const sessionPreviewPaidTotal = sessionPreviewPosted.reduce((sum, p) => sum + p.amountPaid, 0);

  const included = allForProperty.filter(
    (p) =>
      p.provenance !== "helper_generated_demo" &&
      (includeSessionPreview || p.provenance !== "session_preview")
  );

  const posted = included.filter((p) => !p.isUpcomingSchedule);
  const upcoming = included.filter((p) => p.isUpcomingSchedule);

  let totalDue = 0;
  let totalPaid = 0;
  let paidCount = 0;
  let pendingOrOverdueCount = 0;

  for (const row of posted) {
    totalDue += row.amountDue;
    totalPaid += row.amountPaid;
    if (row.status === "Paid") {
      paidCount += 1;
    } else {
      pendingOrOverdueCount += 1;
    }
  }

  let upcomingScheduledTotal = 0;
  for (const row of upcoming) {
    upcomingScheduledTotal += row.amountDue;
  }

  return {
    propertyId,
    totalDue,
    totalPaid,
    outstandingBalance: Math.max(0, totalDue - totalPaid),
    paidCount,
    pendingOrOverdueCount,
    upcomingScheduledCount: upcoming.length,
    upcomingScheduledTotal,
    sessionPreviewPaymentCount,
    sessionPreviewDueTotal,
    sessionPreviewPaidTotal,
    excludedDemoPaymentCount,
  };
}

/**
 * Safe route resolver for `/units/[unitId]`.
 *
 * - Supports canonical property IDs, `unit-1`..`unit-25`, `unit-01`..`unit-09`,
 *   `unit-03-p1`, `unit-04-p1`, unambiguous legacy unit codes, and legacy building IDs.
 * - Explicitly returns `ambiguous_legacy_ref` for unresolved multi-unit codes like `U-001A`.
 * - Explicitly returns `building_group` for multi-unit building IDs (`prop-001`, `prop-006`, `prop-011`, `bldg-*`).
 * - Never falls back silently to `unit-1` or redirects ambiguous references arbitrarily.
 */
export function resolveUnitsRouteTarget(
  store: CanonicalPortfolioStore,
  rawRequestedId: string
): UnitsRouteResolution {
  const requestedId = rawRequestedId.trim();
  if (!requestedId) {
    return { kind: "not_found", requestedId: rawRequestedId };
  }

  // 1. Canonical BuildingGroup ID (`bldg-001`..`bldg-007`)
  const byBuildingId = store.buildingGroups.find((b) => b.id === requestedId);
  if (byBuildingId) {
    return {
      kind: "building_group",
      buildingGroupId: byBuildingId.id,
      requestedId,
      matchedVia: "canonical_building_id",
    };
  }

  // 2. Legacy multi-unit parent property ID (`prop-001`, `prop-006`, `prop-011`)
  const byLegacyBuildingId = store.buildingGroups.find(
    (b) => b.legacyPropertyId === requestedId
  );
  if (byLegacyBuildingId) {
    return {
      kind: "building_group",
      buildingGroupId: byLegacyBuildingId.id,
      requestedId,
      matchedVia: "legacy_property_id",
    };
  }

  // 3. Canonical RentableProperty ID (`prop-006-r1`, `prop-003`, `prop-u001`..`prop-u025`, `prop-new-*`)
  const byCanonicalProp = store.properties.find((p) => p.id === requestedId);
  if (byCanonicalProp) {
    return {
      kind: "property",
      propertyId: byCanonicalProp.id,
      requestedId,
      matchedVia: "canonical_property_id",
    };
  }

  // 4. Legacy unit ID (`unit-1`..`unit-25`, `unit-01`..`unit-09`, `unit-03-p1`, `unit-04-p1`)
  const unitIdMatches = store.properties.filter(
    (p) => p.legacyRefs.legacyUnitId === requestedId
  );
  if (unitIdMatches.length === 1) {
    const match = unitIdMatches[0];
    const isSingleLet = match.legacyRefs.sourceDataset === "MOCK_PROPERTIES";
    return {
      kind: "property",
      propertyId: match.id,
      requestedId,
      matchedVia: isSingleLet ? "legacy_single_let_unit" : "legacy_unit_id",
    };
  }
  if (unitIdMatches.length > 1) {
    return {
      kind: "ambiguous_legacy_ref",
      buildingGroupId: unitIdMatches[0].buildingGroupId ?? null,
      requestedId,
      candidatePropertyIds: unitIdMatches.map((m) => m.id),
      reason: `Legacy unit ID '${requestedId}' matches multiple canonical properties and requires confirmation.`,
    };
  }

  // 5. Unambiguous legacy unit code (`U-006R1`, `U-003A`, `U-001`, etc.)
  const unitCodeMatches = store.properties.filter(
    (p) => p.legacyRefs.legacyUnitCode === requestedId
  );
  if (unitCodeMatches.length === 1) {
    return {
      kind: "property",
      propertyId: unitCodeMatches[0].id,
      requestedId,
      matchedVia: "legacy_unit_code",
    };
  }
  if (unitCodeMatches.length > 1) {
    return {
      kind: "ambiguous_legacy_ref",
      buildingGroupId: null,
      requestedId,
      candidatePropertyIds: unitCodeMatches.map((m) => m.id),
      reason: `Legacy unit code '${requestedId}' matches multiple canonical properties and requires confirmation.`,
    };
  }

  // 6. Unresolved / ambiguous legacy unit code referenced by child records (e.g. `U-001A` on `prop-001`)
  const unconfirmedRefs: ScopedRecordReference[] = [
    ...store.tenants,
    ...store.leases,
    ...store.payments,
    ...store.maintenanceJobs,
    ...store.inspections,
    ...store.documents,
  ].filter(
    (r) =>
      r.legacyUnitCode === requestedId &&
      r.scopeConfirmationStatus === "requires_confirmation" &&
      r.propertyId === null
  );

  if (unconfirmedRefs.length > 0) {
    const bgId = unconfirmedRefs[0].buildingGroupId ?? null;
    const candidates = bgId
      ? store.properties
          .filter((p) => p.buildingGroupId === bgId)
          .map((p) => p.id)
      : [];
    return {
      kind: "ambiguous_legacy_ref",
      buildingGroupId: bgId,
      requestedId,
      candidatePropertyIds: candidates,
      reason:
        unconfirmedRefs[0].unresolvedIssues[0] ??
        `Legacy unit reference '${requestedId}' is unconfirmed and cannot be mapped to a single canonical property without review.`,
    };
  }

  return { kind: "not_found", requestedId };
}

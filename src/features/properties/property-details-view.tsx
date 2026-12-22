"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  Home,
  Image as ImageIcon,
  Info,
  KeyRound,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Receipt,
  ShieldCheck,
  Upload,
  Users,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState, LoadingSkeleton } from "@/components/shared/state-views";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import { BranchAccessRestricted } from "@/components/shared/branch-access-restricted";
import {
  MultiDocumentUpload,
  type StagedDocumentItem,
} from "@/components/forms/multi-document-upload";
import {
  calculateDaysRemaining,
  computeExpiryStatus,
  formatDaysLeftLabel,
} from "@/features/compliance/data/compliance-module-data";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { getBranchDisplayName } from "@/lib/branch-display";
import { BuildingOverviewView } from "@/features/properties/building-overview-view";
import { LandlordContractTab } from "@/features/properties/landlord-contract/landlord-contract-tab";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import {
  PropertyDocumentsSection,
  type PropertyDocumentsDraftMap,
} from "@/features/properties/components/property-documents-section";
import { inferPropertyDocumentSlot } from "@/services/api/canonical-properties-service";
import {
  PROPERTY_DOCUMENT_SLOTS,
  type PropertyDocumentSlot,
} from "@/types/property-architecture";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import {
  buildInspectionReviewHref,
  buildKeyRegisterHref,
  buildMaintenanceJobHref,
  formatMaintenanceModuleJobCost,
  getVerifiedMaintenanceModuleJobsForBuilding,
  getVerifiedMaintenanceModuleJobsForStandaloneProperty,
  isVerifiedStaffInspectionSubtype,
} from "@/features/properties/shared/operational-links";
import { canonicalPropertiesService } from "@/services/api";
import type {
  BuildingGroup,
  CanonicalComplianceRecord,
  CanonicalDocumentRecord,
  DataProvenance,
  DerivedPropertyMetrics,
  DocumentFile,
  Inspection,
  Property,
  PropertyType,
  RentableProperty,
} from "@/types/entities";
import { cn, formatDate } from "@/lib/utils";

const DETAIL_TABS = [
  { id: "overview", label: "Overview" },
  { id: "tenancy", label: "Tenancy" },
  { id: "landlord", label: "Landlord & Contract" },
  { id: "maintenance", label: "Maintenance & Keys" },
  { id: "compliance", label: "Compliance & Certificates" },
  { id: "finances", label: "Finances" },
  { id: "documents", label: "Documents" },
] as const;

type DetailTabId = (typeof DETAIL_TABS)[number]["id"];

function formatGBP(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatProvenanceBadge(provenance: DataProvenance): {
  label: string;
  className: string;
} {
  switch (provenance) {
    case "original_mock_entity":
      return {
        label: "Source Record",
        className: "bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]",
      };
    case "generated_list_fixture":
      return {
        label: "Generated Fixture",
        className: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
      };
    case "derived_from_parent_unit_count":
      return {
        label: "Derived HMO Slot",
        className: "bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]",
      };
    case "helper_generated_demo":
      return {
        label: "Demo Sample (Unverified)",
        className: "bg-[#F7EFE1] text-[#8E6F3E] border-[#B8955C]/35",
      };
    case "session_preview":
      return {
        label: "Session Preview (Unsaved)",
        className: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]",
      };
    case "api_record":
      return {
        label: "Live Record",
        className: "bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]",
      };
  }
}

function formatSourceDatasetLabel(dataset: string): string {
  switch (dataset) {
    case "MOCK_TENANTS":
      return "MOCK_TENANTS (Core Tenants)";
    case "MOCK_UNITS":
      return "MOCK_UNITS (Legacy Unit Record)";
    case "MOCK_LEASES":
      return "MOCK_LEASES (Core Leases)";
    case "INITIAL_UNITS_LIST":
      return "INITIAL_UNITS_LIST (Units Directory Fixture)";
    case "PROPERTY_TAB_SEEDER":
      return "PROPERTY_TAB_SEEDER (Frontend Property Tab Demo)";
    case "UNITS_HELPER_GENERATOR":
      return "UNITS_HELPER_GENERATOR (Frontend Unit Helper Demo)";
    case "FRONTEND_SESSION":
      return "FRONTEND_SESSION (Temporary Browser Session)";
    default:
      return dataset;
  }
}

/**
 * Lightweight read-only adapter so the untouched LandlordContractTab can render
 * when a canonical RentableProperty has a linked landlord.
 */
function toLandlordTabPropertyAdapter(
  prop: RentableProperty,
  derived: DerivedPropertyMetrics
): Property {
  const mappedType: PropertyType =
    prop.propertyCategory === "HMO Room"
      ? "HMO"
      : prop.propertyCategory === "House"
        ? "House"
        : prop.propertyCategory === "Flat"
          ? "Flat"
          : prop.propertyCategory === "Studio"
            ? "Studio"
            : prop.propertyCategory === "Commercial"
              ? "Commercial"
              : "Flat";
  return {
    id: prop.id,
    code: prop.code,
    propertyIdNumber: prop.propertyIdNumber ?? prop.code,
    title: prop.title,
    addressLine1: prop.address.addressLine1,
    city: prop.address.city,
    postcode: prop.address.postcode,
    uprn: prop.address.uprn ?? "",
    type: mappedType,
    bedrooms: prop.bedrooms ?? 0,
    bathrooms: prop.bathrooms ?? 0,
    branchId: prop.branchId,
    branchName: prop.branchName,
    area: prop.area ?? "",
    note: prop.note ?? "",
    portfolioStatus: prop.portfolioStatus,
    occupancyStatus:
      prop.occupancyStatus === "Occupied"
        ? "Booked"
        : prop.occupancyStatus === "Available"
          ? "Available"
          : prop.occupancyStatus === "Incomplete"
            ? "Incomplete"
            : "Unavailable",
    unitCount: 1,
    openMaintenanceCount: derived.openMaintenanceCount,
    activeTenantName: derived.activeTenantName,
    landlordId: prop.landlordId ?? "",
    landlordName: prop.landlordName ?? "",
    hasRepair: derived.hasRepair,
    hasComplaint: derived.hasComplaint,
    documentTypes: derived.documentTypes,
    monthlyRentTarget: prop.targetRent ?? 0,
    heroImage: prop.heroImage ?? "/images/property-exterior.svg",
    images: prop.images ?? [],
    createdAt: prop.createdAt,
    updatedAt: prop.updatedAt,
  };
}

/**
 * Route dispatcher for `/properties/[id]`.
 * - Legacy multi-unit building IDs (`prop-001`, `prop-006`, `prop-011`) and building IDs
 *   (`bldg-001`..`bldg-007`) ALWAYS open Building Overview (never redirect to Room 1).
 * - Individual canonical property IDs and legacy unit IDs open SingleRentablePropertyView.
 */
export function PropertyDetailsView({ propertyId }: { propertyId: string }) {
  return (
    <RoleGuard requiredPermission="properties:view">
      <PropertyDetailsRouteContent propertyId={propertyId} />
    </RoleGuard>
  );
}

function PropertyDetailsRouteContent({ propertyId }: { propertyId: string }) {
  const resolution = useMemo(
    () => canonicalPropertiesService.resolveRouteTargetSync(propertyId),
    [propertyId]
  );

  if (resolution.kind === "building_overview") {
    return (
      <BuildingOverviewView
        buildingGroupId={resolution.buildingGroupId}
        requestedId={propertyId}
      />
    );
  }

  if (resolution.kind === "not_found") {
    return (
      <div className="space-y-4">
        <Link
          href="/properties"
          className="inline-flex items-center gap-1 text-sm font-medium text-[#6B7280] hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to Properties
        </Link>
        <ErrorState
          title="Property not found"
          description={`No canonical property or building record matches "${propertyId}".`}
        />
      </div>
    );
  }

  return (
    <SingleRentablePropertyView
      canonicalPropertyId={resolution.propertyId}
      matchedVia={resolution.matchedVia}
      requestedId={propertyId}
    />
  );
}

interface SingleRentablePropertyViewProps {
  canonicalPropertyId: string;
  matchedVia: "canonical_property_id" | "legacy_unit_id" | "legacy_unit_code";
  requestedId: string;
}

interface StagedPropertyDocEntry extends StagedDocumentItem {
  category: DocumentFile["category"];
  expiryDate: string;
}

const PROPERTY_DOCUMENT_CATEGORIES: readonly DocumentFile["category"][] = [
  "Compliance Certificate",
  "Lease Agreement",
  "Inspection Report",
  "Landlord Contract",
  "Invoice",
] as const;

function groupDocumentsByCategory(
  docs: CanonicalDocumentRecord[]
): Array<{ category: string; items: CanonicalDocumentRecord[] }> {
  const map = new Map<string, CanonicalDocumentRecord[]>();
  for (const doc of docs) {
    const existing = map.get(doc.category);
    if (existing) {
      existing.push(doc);
    } else {
      map.set(doc.category, [doc]);
    }
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
}

function SingleRentablePropertyView({
  canonicalPropertyId,
  matchedVia,
  requestedId,
}: SingleRentablePropertyViewProps) {
  const searchParams = useSearchParams();
  const { canAccessBranch } = useBranch();
  const { can } = usePermissions();
  const canEditProperty = can("properties:write");
  const canViewMaintenance = can("maintenance:view");
  const canViewInspections = can("inspections:view");
  const canViewKeys = can("keys:view");
  const canViewCompliance = can("compliance:view");
  const canViewFiles = can("files:view");
  const canWriteInspections = can("inspections:write");
  const canWriteKeys = can("keys:write");
  const canWriteCompliance = can("compliance:write");
  const canWriteFiles = can("files:write");
  const [activeTab, setActiveTab] = useState<DetailTabId>(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "tenants") return "tenancy";
    if (tabParam && DETAIL_TABS.some((t) => t.id === tabParam)) {
      return tabParam as DetailTabId;
    }
    return "overview";
  });

  const [loading, setLoading] = useState(true);
  const [property, setProperty] = useState<RentableProperty | null>(null);
  const [buildingGroup, setBuildingGroup] = useState<BuildingGroup | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Modal states
  const [editOpen, setEditOpen] = useState(false);
  const [editStagedDocs, setEditStagedDocs] = useState<PropertyDocumentsDraftMap>({});
  const [editRemovedSlots, setEditRemovedSlots] = useState<
    Partial<Record<PropertyDocumentSlot, boolean>>
  >({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewDocument, setPreviewDocument] = useState<PreviewDocumentData | null>(null);

  // Editable property fields ONLY (derived values are never editable here)
  const [editForm, setEditForm] = useState({
    unitLabel: "",
    addressLine1: "",
    city: "",
    postcode: "",
    uprn: "",
    floor: "",
    roomLayout: "",
    bedrooms: "",
    bathrooms: "",
    area: "",
    targetRent: "",
    note: "",
  });

  const [inspectionForm, setInspectionForm] = useState({
    type: "Routine Quarterly" as Inspection["type"],
    inspectorName: "Daniel Okafor",
    scheduledDate: "2026-12-18",
    summary: "",
  });
  const [keyForm, setKeyForm] = useState({
    holderName: "",
    holderRole: "Contractor",
    dueBackAt: "2026-12-12",
  });
  const [stagedDocs, setStagedDocs] = useState<StagedPropertyDocEntry[]>([]);
  const [defaultUploadCategory, setDefaultUploadCategory] =
    useState<DocumentFile["category"]>("Compliance Certificate");
  const [uploadResults, setUploadResults] = useState<
    Array<{ fileName: string; ok: boolean; message: string }>
  >([]);
  const [selectedDocCategory, setSelectedDocCategory] = useState<string>("All");

  useEffect(() => {
    let active = true;
    canonicalPropertiesService
      .getPropertyById(canonicalPropertyId)
      .then(async (prop) => {
        if (!active) return;
        setProperty(prop);
        if (!prop) return;
        setEditForm({
          unitLabel: prop.address.unitLabel ?? "",
          addressLine1: prop.address.addressLine1,
          city: prop.address.city,
          postcode: prop.address.postcode,
          uprn: prop.address.uprn ?? "",
          floor: prop.floor ?? "",
          roomLayout: prop.roomLayout ?? "",
          bedrooms: prop.bedrooms != null ? String(prop.bedrooms) : "",
          bathrooms: prop.bathrooms != null ? String(prop.bathrooms) : "",
          area: prop.area ?? "",
          targetRent: prop.targetRent != null ? String(prop.targetRent) : "",
          note: prop.note ?? "",
        });
        if (prop.buildingGroupId) {
          const bg = await canonicalPropertiesService.getBuildingGroupById(
            prop.buildingGroupId
          );
          if (active) setBuildingGroup(bg);
        } else {
          setBuildingGroup(null);
        }
        if (active) setRefreshTick((t) => t + 1);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canonicalPropertyId]);

  const derived = useMemo(() => {
    void refreshTick;
    return canonicalPropertiesService.derivePropertyMetricsSync(canonicalPropertyId, {
      includeSessionPreview: true,
    });
  }, [canonicalPropertyId, refreshTick]);

  // Strictly source-only (default includeSessionPreview: false) so Verified / Source Record sections
  // never include helper_generated_demo OR temporary session_preview records.
  const scopedVerified = useMemo(() => {
    void refreshTick;
    return canonicalPropertiesService.getScopedRecordsForPropertySync(canonicalPropertyId, {
      includeHelperDemo: false,
      includeUnconfirmed: true,
    });
  }, [canonicalPropertyId, refreshTick]);

  // Operational opt-in used solely to display clearly-badged Session Preview (Unsaved) records
  const scopedOperational = useMemo(() => {
    void refreshTick;
    return canonicalPropertiesService.getScopedRecordsForPropertySync(canonicalPropertyId, {
      includeHelperDemo: false,
      includeUnconfirmed: true,
      includeSessionPreview: true,
    });
  }, [canonicalPropertyId, refreshTick]);

  const scopedAll = useMemo(() => {
    void refreshTick;
    return canonicalPropertiesService.getScopedRecordsForPropertySync(canonicalPropertyId, {
      includeHelperDemo: true,
      includeUnconfirmed: true,
    });
  }, [canonicalPropertyId, refreshTick]);

  const siblings = useMemo(() => {
    void refreshTick;
    return canonicalPropertiesService.getSiblingPropertiesSync(canonicalPropertyId);
  }, [canonicalPropertyId, refreshTick]);

  const sessionTenants = useMemo(
    () => scopedOperational.propertyTenants.filter((t) => t.provenance === "session_preview"),
    [scopedOperational.propertyTenants]
  );
  const sessionLeases = useMemo(
    () => scopedOperational.propertyLeases.filter((l) => l.provenance === "session_preview"),
    [scopedOperational.propertyLeases]
  );
  const sessionPayments = useMemo(
    () => scopedOperational.propertyPayments.filter((p) => p.provenance === "session_preview"),
    [scopedOperational.propertyPayments]
  );
  const sessionMaintenance = useMemo(
    () => scopedOperational.propertyMaintenance.filter((m) => m.provenance === "session_preview"),
    [scopedOperational.propertyMaintenance]
  );
  const sessionInspections = useMemo(
    () => scopedOperational.propertyInspections.filter((i) => i.provenance === "session_preview"),
    [scopedOperational.propertyInspections]
  );
  const sessionKeys = useMemo(
    () => scopedOperational.propertyKeys.filter((k) => k.provenance === "session_preview"),
    [scopedOperational.propertyKeys]
  );
  const sessionDocuments = useMemo(
    () => scopedOperational.propertyDocuments.filter((d) => d.provenance === "session_preview"),
    [scopedOperational.propertyDocuments]
  );

  const demoPayments = useMemo(
    () => scopedAll.propertyPayments.filter((p) => p.provenance === "helper_generated_demo"),
    [scopedAll.propertyPayments]
  );
  const demoMaintenance = useMemo(
    () => scopedAll.propertyMaintenance.filter((m) => m.provenance === "helper_generated_demo"),
    [scopedAll.propertyMaintenance]
  );
  const demoDocuments = useMemo(
    () =>
      [
        ...scopedAll.propertyDocuments,
        ...scopedAll.unconfirmedDocuments,
      ].filter((d) => d.provenance === "helper_generated_demo"),
    [scopedAll.propertyDocuments, scopedAll.unconfirmedDocuments]
  );
  const demoCompliance = useMemo(
    () => scopedAll.unconfirmedCompliance.filter((c) => c.provenance === "helper_generated_demo"),
    [scopedAll.unconfirmedCompliance]
  );

  // Verified Maintenance Module jobs matched strictly by exact street address + UK postcode
  const verifiedBuildingMaintenanceModuleJobs = useMemo(
    () => getVerifiedMaintenanceModuleJobsForBuilding(property?.buildingGroupId),
    [property?.buildingGroupId]
  );
  const verifiedStandaloneMaintenanceModuleJobs = useMemo(
    () =>
      property
        ? getVerifiedMaintenanceModuleJobsForStandaloneProperty(
            property.id,
            Boolean(property.buildingGroupId)
          )
        : [],
    [property]
  );

  if (loading) {
    return (
      <Card>
        <LoadingSkeleton rows={7} />
      </Card>
    );
  }

  if (!property) {
    return (
      <ErrorState
        title="Property not found"
        description="The requested rentable property record does not exist in the current dataset."
      />
    );
  }

  if (!canAccessBranch(property.branchId)) {
    return <BranchAccessRestricted resourceType="property" />;
  }

  const verifiedKeyTag =
    scopedVerified.propertyKeys[0]?.keyTag ?? sessionKeys[0]?.keyTag ?? null;
  const fallbackSignOutKeyTag = verifiedKeyTag ?? `KEY-${property.code}-M`;
  const provenanceBadge = formatProvenanceBadge(property.provenance);
  const sessionPreviewBadge = formatProvenanceBadge("session_preview");
  const images = property.images ?? [];
  const totalExcludedDemo =
    derived.excludedHelperDemoCounts.tenancyHistory +
    derived.excludedHelperDemoCounts.payments +
    derived.excludedHelperDemoCounts.maintenance +
    derived.excludedHelperDemoCounts.documents;

  const buildDocumentPreviewPayload = (doc: CanonicalDocumentRecord): PreviewDocumentData => {
    const storageStatus =
      doc.provenance === "session_preview"
        ? "Temporary browser session preview (not permanently stored)"
        : "Frontend mock source record (backend storage pending)";
    const scopeLabel =
      doc.provenance === "session_preview"
        ? "Session Preview (Unsaved)"
        : doc.scope === "building"
          ? "Building-level source record"
          : "Property-level source record";
    return {
      name: doc.name,
      category: doc.category,
      subtitle: scopeLabel,
      fileSize: doc.fileSize,
      metadata: [
        { label: "Property", value: `${property.code} — ${property.title}` },
        { label: "Category", value: doc.category },
        { label: "File Type", value: doc.fileType },
        { label: "Uploaded", value: `${doc.uploadedAt} by ${doc.uploadedBy}` },
        ...(doc.expiryDate ? [{ label: "Expiry Date", value: doc.expiryDate }] : []),
        { label: "Storage Status", value: storageStatus },
      ],
    };
  };

  const existingSlotDocs: Partial<
    Record<PropertyDocumentSlot, CanonicalDocumentRecord>
  > = {};
  for (const doc of scopedOperational.propertyDocuments) {
    const slot = inferPropertyDocumentSlot(doc);
    if (slot && !existingSlotDocs[slot]) {
      existingSlotDocs[slot] = doc;
    }
  }

  const handleDownloadCanonicalDocument = (doc: CanonicalDocumentRecord) => {
    if (doc.previewUrl) {
      const link = document.createElement("a");
      link.href = doc.previewUrl;
      link.download = doc.name;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloaded ${doc.name}`);
      return;
    }
    triggerMockPdfDownload(doc.name, doc.name, [
      `Property: ${property.code} — ${property.title}`,
      `Category: ${doc.category}`,
      `File Type: ${doc.fileType}`,
      `File Size: ${doc.fileSize}`,
      `Uploaded: ${doc.uploadedAt} by ${doc.uploadedBy}`,
      ...(doc.expiryDate ? [`Expiry Date: ${doc.expiryDate}`] : []),
      `Scope: ${doc.scope === "building" ? "Building-level" : "Property-level"}`,
      ...(doc.provenance === "session_preview"
        ? ["Storage: Temporary browser session preview (not permanently stored)"]
        : ["Storage: Frontend mock source record"]),
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const buildCompliancePreviewPayload = (
    c: CanonicalComplianceRecord,
    isBuilding: boolean
  ): PreviewDocumentData => ({
    name: c.documentName ?? `${c.certificateType}.pdf`,
    category: c.certificateType,
    subtitle: isBuilding ? "Building-level compliance certificate" : "Property-level compliance certificate",
    fileSize: c.fileSize ?? undefined,
    metadata: [
      {
        label: isBuilding ? "Building" : "Property",
        value: isBuilding && buildingGroup ? `${buildingGroup.code} — ${buildingGroup.name}` : `${property.code} — ${property.title}`,
      },
      { label: "Certificate Category", value: c.certificateType },
      { label: "Reference", value: c.certificateNumber ?? "Not recorded" },
      { label: "Provider", value: c.provider ?? "Not recorded" },
      { label: "Issue Date", value: c.issuedDate ? formatDate(c.issuedDate) : "Not recorded" },
      { label: "Expiry Date", value: c.expiryDate ? formatDate(c.expiryDate) : "Not recorded" },
      { label: "Status", value: c.status },
      { label: "Storage Status", value: "Frontend mock source record (backend storage pending)" },
    ],
  });

  const handleDownloadComplianceCertificate = (
    c: CanonicalComplianceRecord,
    isBuilding: boolean
  ) => {
    const filename = c.documentName ?? `${c.certificateType}.pdf`;
    triggerMockPdfDownload(filename, c.certificateType, [
      `${isBuilding ? "Building" : "Property"}: ${property.code} — ${property.title}`,
      `Certificate: ${c.certificateType}`,
      `Reference: ${c.certificateNumber ?? "Not recorded"}`,
      `Provider: ${c.provider ?? "Not recorded"}`,
      `Issue Date: ${c.issuedDate ?? "Not recorded"}`,
      `Expiry Date: ${c.expiryDate ?? "Not recorded"}`,
      `Status: ${c.status}`,
    ]);
    toast.success(`Downloaded ${filename} (Mock preview)`);
  };

  const complianceSummaryCounts = (() => {
    const confirmed = [...scopedVerified.propertyCompliance, ...scopedVerified.buildingCompliance];
    let valid = 0;
    let expiringSoon = 0;
    let expired = 0;
    let missing = 0;
    for (const c of confirmed) {
      if (c.status === "Valid") valid += 1;
      else if (c.status === "Expiring Soon") expiringSoon += 1;
      else if (c.status === "Expired") expired += 1;
      else if (c.status === "Missing") missing += 1;
    }
    return {
      valid,
      expiringSoon,
      expired,
      missing,
      awaitingReview: scopedVerified.unconfirmedCompliance.length,
    };
  })();

  const sessionComplianceDocuments = sessionDocuments.filter(
    (d) => d.category === "Compliance Certificate"
  );

  const allCategorizedDocuments = [
    ...scopedVerified.propertyDocuments,
    ...sessionDocuments,
    ...scopedVerified.buildingDocuments,
  ];
  const documentCategoryCounts = (() => {
    const counts = new Map<string, number>();
    for (const doc of allCategorizedDocuments) {
      counts.set(doc.category, (counts.get(doc.category) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  })();
  const effectiveDocCategory =
    selectedDocCategory === "All" ||
    documentCategoryCounts.some(([cat]) => cat === selectedDocCategory)
      ? selectedDocCategory
      : "All";

  const filteredPropertyDocs =
    effectiveDocCategory === "All"
      ? scopedVerified.propertyDocuments
      : scopedVerified.propertyDocuments.filter((d) => d.category === effectiveDocCategory);
  const filteredSessionDocs =
    effectiveDocCategory === "All"
      ? sessionDocuments
      : sessionDocuments.filter((d) => d.category === effectiveDocCategory);
  const filteredBuildingDocs =
    effectiveDocCategory === "All"
      ? scopedVerified.buildingDocuments
      : scopedVerified.buildingDocuments.filter((d) => d.category === effectiveDocCategory);

  const renderDocumentExpiryPill = (expiryDate?: string | null) => {
    if (!expiryDate) return null;
    const days = calculateDaysRemaining(expiryDate);
    const expiryStatus = computeExpiryStatus(expiryDate);
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap",
          days <= 0
            ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
            : days <= 30
              ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
              : "border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]"
        )}
      >
        Expires {formatDate(expiryDate)} · {formatDaysLeftLabel(expiryDate)} ({expiryStatus})
      </span>
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditProperty || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      const updated = await canonicalPropertiesService.updateProperty(property.id, {
        unitLabel: editForm.unitLabel.trim() || null,
        addressLine1: editForm.addressLine1.trim(),
        city: editForm.city.trim(),
        postcode: editForm.postcode.trim(),
        uprn: editForm.uprn.trim() || null,
        floor: editForm.floor.trim() || null,
        roomLayout: editForm.roomLayout.trim() || null,
        bedrooms: editForm.bedrooms.trim() === "" ? null : Number(editForm.bedrooms),
        bathrooms: editForm.bathrooms.trim() === "" ? null : Number(editForm.bathrooms),
        area: editForm.area.trim() || null,
        targetRent: editForm.targetRent.trim() === "" ? null : Number(editForm.targetRent),
        note: editForm.note.trim() || null,
      });

      let docChanges = 0;
      if (canWriteFiles) {
        for (const slot of PROPERTY_DOCUMENT_SLOTS) {
          const staged = editStagedDocs[slot];
          const existing = existingSlotDocs[slot];
          if (staged) {
            await canonicalPropertiesService.upsertPropertySlotDocument(property.id, slot, {
              name: staged.file.name,
              category: "Compliance Certificate",
              documentSlot: slot,
              fileSize: staged.fileSize,
              fileType: staged.fileType,
              previewUrl: staged.previewUrl,
              file: staged.file,
            });
            docChanges += 1;
          } else if (editRemovedSlots[slot] && existing) {
            await canonicalPropertiesService.removePropertyDocument(property.id, existing.id);
            docChanges += 1;
          }
        }
      }

      setProperty(updated);
      setEditStagedDocs({});
      setEditRemovedSlots({});
      setRefreshTick((t) => t + 1);
      setEditOpen(false);
      const docNote =
        docChanges > 0
          ? ` and updated ${docChanges} document${docChanges > 1 ? "s" : ""}`
          : "";
      toast.success(`${updated.code} updated${docNote} (Frontend session preview)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save property changes.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleLogInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteInspections) return;
    const created = await canonicalPropertiesService.addPropertyInspection(property.id, {
      type: inspectionForm.type,
      inspectorName: inspectionForm.inspectorName,
      scheduledDate: inspectionForm.scheduledDate,
      summary: inspectionForm.summary,
    });
    setRefreshTick((t) => t + 1);
    setInspectionOpen(false);
    toast.success(`Inspection ${created.reference} scheduled for ${property.code}`);
  };

  const handleSignOutKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteKeys) return;
    if (!keyForm.holderName.trim()) {
      toast.error("Please enter the key holder's name.");
      return;
    }
    const result = await canonicalPropertiesService.signOutPropertyKey(property.id, {
      holderName: keyForm.holderName.trim(),
      holderRole: keyForm.holderRole.trim() || "Contractor",
      dueBackAt: keyForm.dueBackAt,
    });
    setRefreshTick((t) => t + 1);
    setKeyOpen(false);
    setKeyForm({ holderName: "", holderRole: "Contractor", dueBackAt: "2026-12-12" });
    toast.success(`Key ${result.keyTag} signed out to ${result.holderName}`);
  };

  const openUploadModal = (initialCategory: DocumentFile["category"] = "Compliance Certificate") => {
    setDefaultUploadCategory(initialCategory);
    setUploadResults([]);
    setUploadOpen(true);
  };

  const handleUploadDialogOpenChange = (open: boolean) => {
    setUploadOpen(open);
    if (!open) {
      setStagedDocs([]);
      setUploadResults([]);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteFiles) return;
    if (stagedDocs.length === 0) {
      toast.error("Please select at least one document or certificate.");
      return;
    }

    const existingKeys = new Set(
      [...scopedVerified.propertyDocuments, ...sessionDocuments].map(
        (d) => `${d.name.toLowerCase()}::${d.category.toLowerCase()}`
      )
    );

    const results: Array<{ fileName: string; ok: boolean; message: string }> = [];
    const failedIds = new Set<string>();
    let successCount = 0;

    for (const item of stagedDocs) {
      const dedupeKey = `${item.fileName.toLowerCase()}::${item.category.toLowerCase()}`;
      if (existingKeys.has(dedupeKey)) {
        results.push({
          fileName: item.fileName,
          ok: false,
          message: `Skipped — already attached under ${item.category} on ${property.code}.`,
        });
        failedIds.add(item.id);
        continue;
      }

      try {
        const mappedType: DocumentFile["fileType"] =
          item.fileType === "PNG" ? "JPG" : item.fileType;
        await canonicalPropertiesService.addPropertyDocument(property.id, {
          name: item.fileName,
          category: item.category,
          fileSize: item.fileSize,
          fileType: mappedType,
          expiryDate: item.expiryDate.trim() || null,
        });
        existingKeys.add(dedupeKey);
        successCount += 1;
        results.push({
          fileName: item.fileName,
          ok: true,
          message: `Attached as ${item.category}${
            item.expiryDate ? ` (expires ${formatDate(item.expiryDate)})` : ""
          } — temporary session preview.`,
        });
      } catch {
        results.push({
          fileName: item.fileName,
          ok: false,
          message: "Could not attach this file in session preview.",
        });
        failedIds.add(item.id);
      }
    }

    setUploadResults(results);
    setStagedDocs((prev) => prev.filter((item) => failedIds.has(item.id)));
    if (successCount > 0) {
      setRefreshTick((t) => t + 1);
      toast.success(
        `${successCount} ${successCount === 1 ? "document" : "documents"} attached to ${property.code} (Temporary browser session preview)`
      );
    } else {
      toast.error("No new documents were attached. Review the messages below.");
    }
  };

  const handleAddGalleryImage = async () => {
    if (!canEditProperty) return;
    const sampleImages = [
      "/images/property-exterior.svg",
      "/images/property-living.svg",
      "/images/property-kitchen.svg",
    ];
    const nextUrl = sampleImages[images.length % sampleImages.length];
    const nextImages = [
      ...images,
      {
        id: `img-${Date.now()}`,
        url: nextUrl,
        caption: `Property View #${images.length + 1}`,
        uploadedAt: new Date().toISOString().slice(0, 10),
      },
    ];
    const updated = await canonicalPropertiesService.updateProperty(property.id, {
      images: nextImages,
    });
    setProperty(updated);
    toast.success("Sample image added to property gallery (Frontend session preview)");
  };

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm">
        <Link
          href="/properties"
          className="inline-flex items-center gap-1 font-medium text-[#6B7280] hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Properties
        </Link>
        {buildingGroup && (
          <>
            <span className="text-[#8A8F98]">/</span>
            <Link
              href={`/properties/${buildingGroup.legacyPropertyId ?? buildingGroup.id}`}
              className="font-medium text-[#6B7280] hover:text-[#102541]"
            >
              {buildingGroup.address.addressLine1} (Building)
            </Link>
          </>
        )}
        <span className="text-[#8A8F98]">/</span>
        <span className="font-semibold text-[#102541]">
          {property.address.unitLabel ?? property.code}
        </span>
      </nav>

      {/* Hero Summary Card */}
      <Card className="border-[#E5E7EB] bg-white p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {property.heroImage ? (
              <Image
                src={property.heroImage}
                alt={property.title}
                width={176}
                height={112}
                className="h-28 w-full rounded-xl border border-[#E5E0D8] object-cover sm:w-44 shrink-0"
              />
            ) : (
              <div className="flex h-28 w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#D6CFC2] bg-[#FAF8F4] text-[#6B7280] sm:w-44 shrink-0">
                <Building2 className="h-6 w-6 text-[#B8955C]" aria-hidden="true" />
                <span className="mt-1 text-[11px] font-medium">No photo yet</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {property.address.unitLabel && (
                  <span className="inline-flex items-center rounded-md bg-[#102541] px-2.5 py-0.5 text-xs font-semibold text-white">
                    {property.address.unitLabel}
                  </span>
                )}
                <span className="rounded-md border border-[#E5E0D8] bg-[#FAF8F4] px-2 py-0.5 font-mono text-xs font-semibold text-[#102541]">
                  {property.code}
                </span>
                {canViewKeys && verifiedKeyTag && (
                  <Link
                    href={buildKeyRegisterHref(verifiedKeyTag)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E0D8] bg-white px-2 py-0.5 font-mono text-[11px] text-[#5C5346] hover:border-[#B8955C] hover:text-[#102541]"
                    title="Open key in Key Register"
                  >
                    <KeyRound className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                    {verifiedKeyTag}
                  </Link>
                )}
              </div>

              <h1 className="text-xl font-bold tracking-tight text-[#102541] sm:text-2xl">
                {property.address.unitLabel
                  ? `${property.address.addressLine1}, ${property.address.city} ${property.address.postcode}`
                  : property.title}
              </h1>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#F5F1E9] px-2.5 py-1 text-xs font-medium text-[#252B35]">
                  <Home className="h-3.5 w-3.5 text-[#102541]" aria-hidden="true" />
                  {property.propertyCategory}
                </span>
                <StatusBadge
                  status={
                    property.portfolioStatus === "Archived"
                      ? "Archived"
                      : property.portfolioStatus === "Incomplete"
                        ? "Incomplete"
                        : property.occupancyStatus
                  }
                  showDot
                />
                <span
                  className={cn(
                    "inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium",
                    provenanceBadge.className
                  )}
                >
                  {provenanceBadge.label}
                </span>
                {buildingGroup && (
                  <Link
                    href={`/properties/${buildingGroup.legacyPropertyId ?? buildingGroup.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[#102541]/20 bg-white px-2 py-0.5 text-xs font-medium text-[#102541] hover:border-[#B8955C]"
                  >
                    <Building2 className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                    Building Overview ({buildingGroup.code})
                  </Link>
                )}
              </div>

              <p className="text-[11px] text-[#6B7280]">
                Canonical ID: <span className="font-mono">{property.id}</span>
                {property.legacyRefs.legacyPropertyId && (
                  <>
                    {" · "}Legacy Ref:{" "}
                    <span className="font-mono">
                      {property.legacyRefs.legacyPropertyId}
                      {property.legacyRefs.legacyUnitId
                        ? ` / ${property.legacyRefs.legacyUnitId}`
                        : ""}
                      {property.legacyRefs.legacyUnitCode
                        ? ` (${property.legacyRefs.legacyUnitCode})`
                        : ""}
                    </span>
                  </>
                )}
                {matchedVia !== "canonical_property_id" && (
                  <> · Resolved from legacy ID &ldquo;{requestedId}&rdquo;</>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PermissionGate permission="properties:write">
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Property
              </Button>
            </PermissionGate>
            <PermissionGate permission="inspections:write">
              <Button variant="outline" size="sm" onClick={() => setInspectionOpen(true)}>
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Log Inspection
              </Button>
            </PermissionGate>
            <PermissionGate permission="keys:write">
              <Button variant="outline" size="sm" onClick={() => setKeyOpen(true)}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out Key
              </Button>
            </PermissionGate>
            <PermissionGate permission="files:write">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openUploadModal("Compliance Certificate")}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Documents
              </Button>
            </PermissionGate>
          </div>
        </div>
      </Card>

      {/* Unresolved Conflicts / Contradictory Source Data Banner */}
      {(property.reviewStatus !== "verified" || property.unresolvedIssues.length > 0) && (
        <div
          className={cn(
            "rounded-xl border p-4 text-xs",
            property.reviewStatus === "contradictory_requires_review"
              ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
              : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
          )}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-semibold">
                {property.reviewStatus === "contradictory_requires_review"
                  ? "Contradictory Source Data — Preserved Verbatim for Review"
                  : "Migration Review Required — Preserved Without Silent Merging"}
              </p>
              <ul className="list-disc space-y-0.5 pl-4">
                {property.unresolvedIssues.map((issue, idx) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
              {property.preservedSourceSnapshot && (
                <div className="mt-2 rounded-lg border border-current/20 bg-white/75 px-3 py-2 font-mono text-[11px] text-[#252B35]">
                  Preserved source snapshot:{" "}
                  {Object.entries(property.preservedSourceSnapshot)
                    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                    .join(" · ")}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Single-Property Tab Bar */}
      <div
        role="tablist"
        aria-label="Property sections"
        className="tabs-scroll-row gap-2 pb-1"
      >
        {DETAIL_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={(e) => {
                setActiveTab(tab.id);
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "shrink-0 rounded-lg border px-4 py-2 text-sm font-medium transition-colors snap-start whitespace-nowrap cursor-pointer",
                selected
                  ? "border-[#102541] bg-[#102541] text-white shadow-xs"
                  : "border-[#C9C1B4] bg-white text-[#252B35] hover:border-[#102541]"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Panel Content */}
      <div role="tabpanel" aria-label={activeTab}>
        {/* 1. OVERVIEW */}
        {activeTab === "overview" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {/* Card 1: Address & Identification */}
              <Card className="border-[#E5E7EB] bg-white p-5">
                <div className="mb-4 flex items-center gap-2 rounded-lg bg-[#F5F1E9] px-3 py-2 text-sm font-semibold text-[#102541]">
                  <MapPin className="h-4 w-4 text-[#102541]" aria-hidden="true" />
                  Address &amp; Identifiers
                </div>
                <dl className="divide-y divide-[#F0ECE4] text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Room / Flat ID</dt>
                    <dd className="text-right font-medium text-[#102541]">
                      {property.address.unitLabel ?? "Standalone"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Street Address</dt>
                    <dd className="text-right text-[#5C5346]">{property.address.addressLine1}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">City / Postcode</dt>
                    <dd className="text-right text-[#5C5346]">
                      {property.address.city}, {property.address.postcode}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Branch</dt>
                    <dd className="text-right text-[#5C5346]">
                      {getBranchDisplayName(property.branchId, property.branchName)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">UPRN</dt>
                    <dd className="font-mono text-xs text-[#5C5346]">
                      {property.address.uprn ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Linked Key</dt>
                    <dd className="text-right text-xs">
                      {!canViewKeys ? (
                        <span className="text-[#6B7280]">Restricted</span>
                      ) : verifiedKeyTag ? (
                        <Link
                          href={buildKeyRegisterHref(verifiedKeyTag)}
                          className="font-mono font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                        >
                          {verifiedKeyTag}
                        </Link>
                      ) : (
                        <span className="text-[#6B7280]">Not linked</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </Card>

              {/* Card 2: Property Specification (null-safe for Commercial & Incomplete) */}
              <Card className="border-[#E5E7EB] bg-white p-5">
                <div className="mb-4 flex items-center gap-2 rounded-lg bg-[#F5F1E9] px-3 py-2 text-sm font-semibold text-[#102541]">
                  <Home className="h-4 w-4 text-[#102541]" aria-hidden="true" />
                  Property Details
                </div>
                <dl className="divide-y divide-[#F0ECE4] text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Category</dt>
                    <dd className="text-right text-[#5C5346]">{property.propertyCategory}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Floor</dt>
                    <dd className="text-right text-[#5C5346]">{property.floor ?? "—"}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Layout</dt>
                    <dd className="text-right text-[#5C5346]">{property.roomLayout ?? "—"}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Bedrooms / Bathrooms</dt>
                    <dd className="text-right font-semibold text-[#102541]">
                      {property.bedrooms == null && property.bathrooms == null
                        ? "—"
                        : `${property.bedrooms ?? "—"} / ${property.bathrooms ?? "—"}`}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Target Rent</dt>
                    <dd className="text-right font-semibold text-[#102541]">
                      {formatGBP(property.targetRent)}
                      {property.targetRent != null ? "/mo" : ""}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Area</dt>
                    <dd className="text-right text-[#5C5346]">{property.area ?? "—"}</dd>
                  </div>
                </dl>
              </Card>

              {/* Card 3: Derived Operational Status (Read-Only) */}
              <Card className="border-[#E5E7EB] bg-white p-5">
                <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-[#F5F1E9] px-3 py-2 text-sm font-semibold text-[#102541]">
                  <span className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-[#102541]" aria-hidden="true" />
                    Derived Status
                  </span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                    Read-only
                  </span>
                </div>
                <dl className="divide-y divide-[#F0ECE4] text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Active Tenant</dt>
                    <dd className="text-right text-[#5C5346]">
                      {derived.hasContradictoryData
                        ? "Conflict — review"
                        : derived.activeTenantName ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Achieved Rent</dt>
                    <dd className="text-right font-semibold text-[#102541]">
                      {formatGBP(derived.currentRentAchieved)}
                      {derived.currentRentAchieved != null ? "/mo" : ""}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Open Maintenance</dt>
                    <dd className="text-right text-[#5C5346]">
                      {derived.openMaintenanceCount} property
                      {derived.buildingOpenMaintenanceCount > 0
                        ? ` · +${derived.buildingOpenMaintenanceCount} building`
                        : ""}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Compliance</dt>
                    <dd className="text-right">
                      <StatusBadge status={derived.complianceStatus} variant="pill" showDot />
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="font-semibold text-[#252B35]">Void Days</dt>
                    <dd className="text-right text-[#5C5346]">
                      {derived.voidDays != null ? `${derived.voidDays} days` : "—"}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-4 py-2.5">
                    <dt className="shrink-0 font-semibold text-[#252B35]">Note</dt>
                    <dd className="text-right text-xs text-[#5C5346]">{property.note ?? "—"}</dd>
                  </div>
                </dl>
                {derived.hasSessionPreviewRecords && (
                  <p className="mt-2 flex flex-wrap items-center gap-1.5 rounded border border-[#DDD6FE] bg-[#F5F3FF] px-2.5 py-1.5 text-[11px] text-[#6D28D9]">
                    <span className="font-semibold">{sessionPreviewBadge.label}:</span>
                    <span>
                      Operational status reflects temporary browser-session edits (not persisted).
                    </span>
                  </p>
                )}
                {totalExcludedDemo > 0 && (
                  <p className="mt-2 rounded bg-[#FAF8F4] px-2.5 py-1.5 text-[11px] text-[#6B7280]">
                    {totalExcludedDemo} helper-generated demo records excluded from verified counts.
                  </p>
                )}
              </Card>
            </div>

            {/* Same Building Properties Section (When Shared Street Address Applies) */}
            {buildingGroup && siblings.length > 0 && (
              <Card className="border-[#E5E7EB] bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#102541]">
                      Other Rentable Properties in {buildingGroup.address.addressLine1} (
                      {siblings.length})
                    </h2>
                    <p className="text-xs text-[#6B7280]">
                      Shared street address ({buildingGroup.buildingType}) — each property has its
                      own independent record and code.
                    </p>
                  </div>
                  <Link
                    href={`/properties/${buildingGroup.legacyPropertyId ?? buildingGroup.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E0D8] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold text-[#102541] hover:border-[#B8955C]"
                  >
                    <Building2 className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                    Open Building Overview
                  </Link>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {siblings.map((sib) => (
                    <Link
                      key={sib.id}
                      href={`/properties/${sib.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4]/60 px-3.5 py-2.5 transition-colors hover:border-[#B8955C] hover:bg-[#FAF8F4]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#102541]">
                            {sib.code}
                          </span>
                          <span className="truncate text-sm font-semibold text-[#102541]">
                            {sib.address.unitLabel ?? sib.title}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7280]">
                          <span>
                            {sib.propertyCategory}
                            {sib.roomLayout ? ` · ${sib.roomLayout}` : ""}
                          </span>
                          {sib.provenance === "derived_from_parent_unit_count" && (
                            <span className="inline-flex items-center rounded border border-[#D1D5DB] bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563]">
                              Derived Slot
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={sib.occupancyStatus} variant="pill" showDot />
                        <Eye className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                      </div>
                    </Link>
                  ))}
                </div>
              </Card>
            )}

            {/* Property Images Gallery */}
            <Card className="border-[#E5E7EB] bg-white p-5">
              <div className="mb-4 flex items-center gap-2 text-base font-semibold text-[#102541]">
                <ImageIcon className="h-4 w-4 text-[#102541]" aria-hidden="true" />
                Property Images
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {images.map((img) => (
                  <div
                    key={img.id}
                    className="group relative overflow-hidden rounded-xl border border-[#E5E0D8] bg-[#FAF8F4]"
                  >
                    <Image
                      src={img.url}
                      alt={img.caption}
                      width={400}
                      height={250}
                      className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div className="px-3 py-2 text-xs font-medium text-[#5C5346]">
                      {img.caption}
                    </div>
                  </div>
                ))}
                <PermissionGate permission="properties:write">
                  <button
                    type="button"
                    onClick={handleAddGalleryImage}
                    className="flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#102541]/40 bg-[#FAF8F4] text-sm font-medium text-[#102541] transition-colors hover:border-[#B8955C] hover:bg-[#F5F1E9] cursor-pointer"
                  >
                    <Plus className="h-5 w-5" aria-hidden="true" />
                    <span>Add Image</span>
                  </button>
                </PermissionGate>
              </div>
            </Card>
          </div>
        )}

        {/* 2. TENANCY */}
        {activeTab === "tenancy" && (() => {
          const verifiedActiveCount = scopedVerified.propertyTenants.filter(
            (t) =>
              t.status === "Active" ||
              t.status === "Arrears" ||
              t.status === "Notice Given"
          ).length;

          return (
            <div className="space-y-5">
              <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Users className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                    <h2 className="text-base font-bold text-[#102541]">
                      Property Tenancy &amp; Leases ({property.code})
                    </h2>
                    <span className="rounded border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
                      Source Tenancy Record
                    </span>
                  </div>
                  <span className="rounded-md border border-[#E5E7EB] bg-[#FAF8F4] px-2.5 py-1 text-xs font-medium text-[#252B35]">
                    {derived.hasContradictoryData
                      ? "0 Active Source Records (Conflict)"
                      : `${verifiedActiveCount} Active Source ${
                          verifiedActiveCount === 1 ? "Record" : "Records"
                        }`}
                  </span>
                </div>

                {derived.hasContradictoryData && property.preservedSourceSnapshot && (
                  <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
                    <p className="font-semibold">
                      Contradictory occupancy record preserved — no active source tenancy record assumed
                    </p>
                    <p className="mt-1">
                      Source record reports status{" "}
                      <strong>{String(property.preservedSourceSnapshot.status)}</strong> with{" "}
                      <strong>{String(property.preservedSourceSnapshot.voidDays)} void days</strong>{" "}
                      and <span className="font-mono">currentRent=null</span>, alongside tenant name{" "}
                      <strong>{String(property.preservedSourceSnapshot.currentTenant)}</strong>.
                    </p>
                  </div>
                )}

                {scopedVerified.propertyTenants.length === 0 &&
                scopedVerified.propertyLeases.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280] space-y-1">
                    <p className="font-medium text-[#252B35]">
                      No active source tenancy or lease record is linked directly to this property record.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {scopedVerified.propertyTenants.map((ten) => {
                      const tenProv = formatProvenanceBadge(ten.provenance);
                      return (
                        <div
                          key={ten.id}
                          className="flex flex-col gap-2 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4 text-xs sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#102541]">{ten.name}</span>
                              <span className="rounded border border-[#BBF7D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                                Source Tenancy Record
                              </span>
                              <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-[#5C5346] border border-[#E5E0D8]">
                                {ten.code}
                              </span>
                              <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[11px] font-medium text-[#102541]">
                                {ten.type}
                              </span>
                            </div>
                            <p className="text-[#5C5346]">
                              Rent: <strong>{formatGBP(ten.monthlyRent)}/mo</strong> · Move-in:{" "}
                              {ten.moveInDate ?? "—"} · Lease End: {ten.leaseEndDate ?? "—"}
                            </p>
                            <p className="text-[11px] text-[#6B7280]">
                              Source:{" "}
                              <span className="font-medium text-[#252B35]">
                                {formatSourceDatasetLabel(ten.sourceDataset)}
                              </span>{" "}
                              · ID: <span className="font-mono">{ten.originalRecordId}</span> ·
                              Provenance:{" "}
                              <span className="font-medium text-[#252B35]">{tenProv.label}</span>
                            </p>
                          </div>
                          <StatusBadge status={ten.status} variant="pill" showDot />
                        </div>
                      );
                    })}

                    {scopedVerified.propertyLeases.map((ls) => (
                      <div
                        key={ls.id}
                        className="flex flex-col gap-2 rounded-lg border border-[#E5E7EB] bg-white p-4 text-xs sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#102541]">
                              Lease {ls.leaseNumber} — {ls.tenantName}
                            </span>
                            <span className="rounded border border-[#BBF7D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                              Source Lease Record
                            </span>
                          </div>
                          <p className="text-[#5C5346]">
                            {ls.startDate} to {ls.endDate} · {formatGBP(ls.monthlyRent)}/mo ·
                            Deposit: {formatGBP(ls.depositAmount)} ({ls.depositScheme ?? "—"})
                          </p>
                          <p className="text-[11px] text-[#6B7280]">
                            Source:{" "}
                            <span className="font-medium text-[#252B35]">
                              {formatSourceDatasetLabel(ls.sourceDataset)}
                            </span>{" "}
                            · ID: <span className="font-mono">{ls.originalRecordId}</span>
                          </p>
                        </div>
                        <StatusBadge status={ls.status} variant="pill" showDot />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Temporary Browser-Session Tenancies & Leases (Separated from Source Records) */}
              {(sessionTenants.length > 0 || sessionLeases.length > 0) && (
                <Card className="border-[#DDD6FE] bg-[#F5F3FF]/50 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Users className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[#102541]">
                        Session Tenancy &amp; Leases ({sessionTenants.length + sessionLeases.length})
                      </h3>
                      <span
                        className={cn(
                          "rounded border px-2 py-0.5 text-[10px] font-semibold",
                          sessionPreviewBadge.className
                        )}
                      >
                        {sessionPreviewBadge.label}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-[#5C5346]">
                    Created during this browser session only. Excluded from Source Tenancy Record
                    counts until persisted.
                  </p>
                  <div className="space-y-2">
                    {sessionTenants.map((ten) => (
                      <div
                        key={ten.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDD6FE] bg-white p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#102541]">{ten.name}</span>
                            <span
                              className={cn(
                                "rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                                sessionPreviewBadge.className
                              )}
                            >
                              {sessionPreviewBadge.label}
                            </span>
                          </div>
                          <p className="text-[#5C5346]">
                            {formatGBP(ten.monthlyRent)}/mo · Move-in: {ten.moveInDate ?? "—"} ·
                            Lease End: {ten.leaseEndDate ?? "—"}
                          </p>
                        </div>
                        <StatusBadge status={ten.status} variant="pill" showDot />
                      </div>
                    ))}
                    {sessionLeases.map((ls) => (
                      <div
                        key={ls.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDD6FE] bg-white p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#102541]">
                              Lease {ls.leaseNumber} — {ls.tenantName}
                            </span>
                            <span
                              className={cn(
                                "rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                                sessionPreviewBadge.className
                              )}
                            >
                              {sessionPreviewBadge.label}
                            </span>
                          </div>
                          <p className="text-[#5C5346]">
                            {ls.startDate} to {ls.endDate} · {formatGBP(ls.monthlyRent)}/mo
                          </p>
                        </div>
                        <StatusBadge status={ls.status} variant="pill" showDot />
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          );
        })()}

        {/* 3. LANDLORD & CONTRACT */}
        {activeTab === "landlord" && (
          <div>
            {property.landlordId ? (
              <LandlordContractTab
                key={property.id}
                property={toLandlordTabPropertyAdapter(property, derived)}
              />
            ) : (
              <Card className="border-[#E5E7EB] bg-white p-6 space-y-2">
                <h2 className="text-base font-bold text-[#102541]">Landlord &amp; Contract</h2>
                <p className="text-sm text-[#6B7280]">
                  No landlord is currently linked to <strong>{property.code}</strong>. This
                  property record is preserved cleanly with a nullable landlord reference until a
                  landlord mandate is assigned.
                </p>
              </Card>
            )}
          </div>
        )}

        {/* 4. MAINTENANCE & KEYS */}
        {activeTab === "maintenance" && (
          <div className="space-y-5">
            {/* A. Maintenance Jobs */}
            <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Wrench className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#102541]">
                    Maintenance Jobs
                    {canViewMaintenance && (
                      <span className="ml-1.5 text-sm font-medium text-[#6B7280]">
                        (
                        {scopedVerified.propertyMaintenance.length +
                          verifiedStandaloneMaintenanceModuleJobs.length +
                          scopedVerified.buildingMaintenance.length +
                          verifiedBuildingMaintenanceModuleJobs.length}
                        )
                      </span>
                    )}
                  </h2>
                </div>
                {canViewMaintenance && (
                  <Link
                    href="/maintenance"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#102541] hover:text-[#B8955C]"
                  >
                    Open Maintenance Jobs
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>

              {!canViewMaintenance ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    You do not have permission to view Maintenance records for this property.
                  </span>
                </div>
              ) : scopedVerified.propertyMaintenance.length === 0 &&
                verifiedStandaloneMaintenanceModuleJobs.length === 0 &&
                scopedVerified.buildingMaintenance.length === 0 &&
                verifiedBuildingMaintenanceModuleJobs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  No verified maintenance jobs are linked to {property.code}. Unverified records
                  from legacy maintenance catalogs without an exact address and postcode match
                  remain unlinked.
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Property-scoped canonical maintenance records */}
                  {scopedVerified.propertyMaintenance.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#102541]">
                              {job.jobNumber}
                            </span>
                            <span className="font-semibold text-[#102541]">{job.title}</span>
                            <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                              Property-level
                            </span>
                          </div>
                          <p className="text-[#4B5563]">{job.description}</p>
                        </div>
                        <StatusBadge status={job.status} variant="pill" showDot />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E0D8] pt-2 text-[11px] text-[#6B7280]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>Reported {formatDate(job.reportedDate)}</span>
                          <span>
                            Cost:{" "}
                            <strong className="text-[#102541]">
                              Est. {formatGBP(job.estimatedCost)}
                            </strong>
                          </span>
                          {job.contractorName && <span>Contractor: {job.contractorName}</span>}
                        </div>
                        <Link
                          href="/maintenance"
                          className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                        >
                          View in Maintenance
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  ))}

                  {/* Standalone Maintenance Module jobs verified by exact address + postcode */}
                  {verifiedStandaloneMaintenanceModuleJobs.map((job) => {
                    const cost = formatMaintenanceModuleJobCost(job);
                    return (
                      <div
                        key={job.id}
                        className="rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[#102541]">
                                {job.ticketId}
                              </span>
                              <span className="font-semibold text-[#102541]">{job.issueTitle}</span>
                              <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                                Property-level
                              </span>
                              <span className="rounded border border-[#E5E0D8] bg-white px-1.5 py-0.5 text-[10px] text-[#5C5346]">
                                Source: {job.source}
                              </span>
                            </div>
                            <p className="text-[#4B5563] line-clamp-2">{job.issueDescription}</p>
                          </div>
                          <StatusBadge status={job.status} variant="pill" showDot />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E0D8] pt-2 text-[11px] text-[#6B7280]">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>Reported {formatDate(job.reportedDate)}</span>
                            <span>
                              Cost: <strong className="text-[#102541]">{cost.label}</strong>
                            </span>
                            {job.assignee && (
                              <span>
                                Assigned:{" "}
                                {job.assignee.assigneeType === "Contractor"
                                  ? job.assignee.companyName
                                  : job.assignee.employeeName}
                              </span>
                            )}
                          </div>
                          <Link
                            href={buildMaintenanceJobHref(job.id)}
                            className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                          >
                            View Job
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}

                  {/* Building-matched Maintenance Module jobs (exact street + postcode match) */}
                  {verifiedBuildingMaintenanceModuleJobs.map((job) => {
                    const cost = formatMaintenanceModuleJobCost(job);
                    return (
                      <div
                        key={job.id}
                        className="rounded-lg border border-[#E5E0D8] bg-white p-4 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[#102541]">
                                {job.ticketId}
                              </span>
                              <span className="font-semibold text-[#102541]">{job.issueTitle}</span>
                              <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                                Building-level · {job.unitName}
                              </span>
                              <span className="rounded border border-[#E5E0D8] bg-[#FAF8F4] px-1.5 py-0.5 text-[10px] text-[#5C5346]">
                                Source: {job.source}
                              </span>
                            </div>
                            <p className="text-[#4B5563] line-clamp-2">{job.issueDescription}</p>
                          </div>
                          <StatusBadge status={job.status} variant="pill" showDot />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2 text-[11px] text-[#6B7280]">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>Reported {formatDate(job.reportedDate)}</span>
                            <span>
                              Cost: <strong className="text-[#102541]">{cost.label}</strong>
                            </span>
                            {job.assignee && (
                              <span>
                                Assigned:{" "}
                                {job.assignee.assigneeType === "Contractor"
                                  ? job.assignee.companyName
                                  : job.assignee.employeeName}
                              </span>
                            )}
                          </div>
                          <Link
                            href={buildMaintenanceJobHref(job.id)}
                            className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                          >
                            View Job
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}

                  {/* Building-level canonical communal maintenance records */}
                  {scopedVerified.buildingMaintenance.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[#E5E0D8] bg-white p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#102541]">
                              {job.jobNumber}
                            </span>
                            <span className="font-semibold text-[#102541]">{job.title}</span>
                            <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                              Building-level (Communal)
                            </span>
                          </div>
                          <p className="text-[#4B5563]">{job.description}</p>
                        </div>
                        <StatusBadge status={job.status} variant="pill" showDot />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2 text-[11px] text-[#6B7280]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>Reported {formatDate(job.reportedDate)}</span>
                          <span>
                            Cost:{" "}
                            <strong className="text-[#102541]">
                              Est. {formatGBP(job.estimatedCost)}
                            </strong>
                          </span>
                          {job.contractorName && <span>Contractor: {job.contractorName}</span>}
                        </div>
                        <Link
                          href="/maintenance"
                          className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                        >
                          Open Maintenance
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* B. Inspections */}
            <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ClipboardCheck className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#102541]">
                    Inspections
                    {canViewInspections && (
                      <span className="ml-1.5 text-sm font-medium text-[#6B7280]">
                        (
                        {scopedVerified.propertyInspections.length +
                          scopedVerified.buildingInspections.length}
                        )
                      </span>
                    )}
                  </h2>
                </div>
                {canViewInspections && (
                  <Link
                    href="/maintenance/inspections"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#102541] hover:text-[#B8955C]"
                  >
                    Open Inspections
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>

              {!canViewInspections ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    You do not have permission to view Inspection records for this property.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {scopedVerified.propertyInspections.length === 0 &&
                  scopedVerified.buildingInspections.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                      No confirmed staff inspections or tenant questionnaires are linked to{" "}
                      {property.code}.
                    </p>
                  ) : (
                    <>
                      {[
                        ...scopedVerified.propertyInspections.map((ins) => ({
                          ins,
                          isBuilding: false,
                        })),
                        ...scopedVerified.buildingInspections.map((ins) => ({
                          ins,
                          isBuilding: true,
                        })),
                      ].map(({ ins, isBuilding }) => (
                        <div
                          key={ins.id}
                          className={cn(
                            "rounded-lg border p-4 text-xs space-y-2",
                            isBuilding
                              ? "border-[#E5E0D8] bg-white"
                              : "border-[#E5E7EB] bg-[#FAF8F4]"
                          )}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-[#102541]">
                                  {ins.reference}
                                </span>
                                {isVerifiedStaffInspectionSubtype(ins.type) && (
                                  <span className="inline-flex items-center rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                                    Staff Inspection
                                  </span>
                                )}
                                <span className="font-semibold text-[#102541]">{ins.type}</span>
                                <span
                                  className={cn(
                                    "rounded px-2 py-0.5 text-[10px] font-semibold",
                                    isBuilding
                                      ? "bg-[#102541]/10 text-[#102541]"
                                      : "border border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]"
                                  )}
                                >
                                  {isBuilding ? "Building-level" : "Property-level"}
                                </span>
                              </div>
                              {ins.summary && <p className="text-[#4B5563]">{ins.summary}</p>}
                            </div>
                            <StatusBadge status={ins.status} variant="pill" showDot />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2 text-[11px] text-[#6B7280]">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                Date:{" "}
                                <strong className="text-[#102541]">
                                  {formatDate(ins.completedDate ?? ins.scheduledDate)}
                                </strong>
                              </span>
                              <span>Inspector: {ins.inspectorName}</span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 font-semibold",
                                  ins.findingsCount > 0
                                    ? "border border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                                    : "bg-[#F3F4F6] text-[#4B5563]"
                                )}
                              >
                                {ins.findingsCount}{" "}
                                {ins.findingsCount === 1 ? "issue" : "issues"}
                              </span>
                            </div>
                            <Link
                              href={buildInspectionReviewHref(ins.originalRecordId)}
                              className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              Review Inspection
                            </Link>
                          </div>
                        </div>
                      ))}
                    </>
                  )}

                  {scopedVerified.unconfirmedInspections.length > 0 && (
                    <p className="text-[11px] text-[#6B7280]">
                      Note: {scopedVerified.unconfirmedInspections.length} inspection record
                      {scopedVerified.unconfirmedInspections.length === 1 ? "" : "s"} in this
                      building cannot be confirmed for this specific unit and{" "}
                      {scopedVerified.unconfirmedInspections.length === 1 ? "is" : "are"} excluded
                      from confirmed property inspections.
                    </p>
                  )}
                </div>
              )}
            </Card>

            {/* C. Linked Property Keys */}
            <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#102541]">
                    Linked Property Keys
                    {canViewKeys && (
                      <span className="ml-1.5 text-sm font-medium text-[#6B7280]">
                        ({scopedVerified.propertyKeys.length + scopedVerified.buildingKeys.length})
                      </span>
                    )}
                  </h2>
                </div>
                {canViewKeys && (
                  <Link
                    href="/maintenance/keys"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#102541] hover:text-[#B8955C]"
                  >
                    Open Key Register
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>

              {!canViewKeys ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    You do not have permission to view Key Register records for this property.
                  </span>
                </div>
              ) : scopedVerified.propertyKeys.length === 0 &&
                scopedVerified.buildingKeys.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  No key records are currently linked in the Key Register for {property.code}.
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    ...scopedVerified.propertyKeys.map((k) => ({ k, isBuilding: false })),
                    ...scopedVerified.buildingKeys.map((k) => ({ k, isBuilding: true })),
                  ].map(({ k, isBuilding }) => (
                    <div
                      key={k.id}
                      className={cn(
                        "rounded-lg border p-4 text-xs space-y-2",
                        isBuilding
                          ? "border-[#E5E0D8] bg-white"
                          : "border-[#E5E7EB] bg-[#FAF8F4]"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[#102541]">
                            {k.keyTag}
                          </span>
                          <span className="font-medium text-[#252B35]">{k.keyType}</span>
                          <span
                            className={cn(
                              "rounded px-2 py-0.5 text-[10px] font-semibold",
                              isBuilding
                                ? "bg-[#102541]/10 text-[#102541]"
                                : "border border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]"
                            )}
                          >
                            {isBuilding ? "Building-level (Communal)" : "Property-level"}
                          </span>
                        </div>
                        <StatusBadge status={k.status} variant="pill" showDot />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2 text-[11px] text-[#6B7280]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            Current holder:{" "}
                            <strong className="text-[#102541]">
                              {k.holderName
                                ? `${k.holderName}${k.holderRole ? ` (${k.holderRole})` : ""}`
                                : "Branch Key Cabinet"}
                            </strong>
                          </span>
                          {k.dueBackAt && <span>Due back: {formatDate(k.dueBackAt)}</span>}
                        </div>
                        <Link
                          href={buildKeyRegisterHref(k.keyTag)}
                          className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] hover:text-[#B8955C]"
                        >
                          Open in Key Register
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Session Preview Maintenance, Inspections & Keys (Unsaved Property Details Preview) */}
            {((canViewMaintenance && sessionMaintenance.length > 0) ||
              (canViewInspections && sessionInspections.length > 0) ||
              (canViewKeys && sessionKeys.length > 0)) && (
              <Card className="border-[#DDD6FE] bg-[#F5F3FF]/50 p-5 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Wrench className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#102541]">
                    Session Activity — Maintenance, Inspections &amp; Keys (
                    {(canViewMaintenance ? sessionMaintenance.length : 0) +
                      (canViewInspections ? sessionInspections.length : 0) +
                      (canViewKeys ? sessionKeys.length : 0)}
                    )
                  </h3>
                  <span
                    className={cn(
                      "rounded border px-2 py-0.5 text-[10px] font-semibold",
                      sessionPreviewBadge.className
                    )}
                  >
                    {sessionPreviewBadge.label}
                  </span>
                </div>
                <p className="text-xs text-[#5B21B6]">
                  Recorded in temporary browser session preview from Property Details. Does not
                  update the standalone Maintenance, Inspections, or Key Register modules and
                  resets on page reload.
                </p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                  {canViewMaintenance &&
                    sessionMaintenance.map((job) => (
                      <div
                        key={job.id}
                        className="rounded-lg border border-[#DDD6FE] bg-white p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#102541]">{job.title}</span>
                          <StatusBadge status={job.status} variant="pill" />
                        </div>
                        <p className="text-[#6B7280]">
                          {job.jobNumber} · {formatGBP(job.estimatedCost)}
                        </p>
                      </div>
                    ))}
                  {canViewInspections &&
                    sessionInspections.map((ins) => (
                      <div
                        key={ins.id}
                        className="rounded-lg border border-[#DDD6FE] bg-white p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#102541]">{ins.type}</span>
                          <StatusBadge status={ins.status} variant="pill" />
                        </div>
                        <p className="text-[#6B7280]">
                          {ins.reference} · {ins.scheduledDate} · {ins.inspectorName}
                        </p>
                      </div>
                    ))}
                  {canViewKeys &&
                    sessionKeys.map((k) => (
                      <div
                        key={k.id}
                        className="rounded-lg border border-[#DDD6FE] bg-white p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#102541]">{k.keyTag}</span>
                          <StatusBadge status={k.status} variant="pill" />
                        </div>
                        <p className="text-[#6B7280]">
                          {k.keyType}
                          {k.holderName ? ` · Held by ${k.holderName}` : ""}
                        </p>
                      </div>
                    ))}
                </div>
              </Card>
            )}

            {/* Demo Fixtures */}
            {canViewMaintenance && demoMaintenance.length > 0 && (
              <Card className="border-dashed border-[#C9C1B4] bg-[#FAF8F4]/70 p-5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#102541]">
                    Demo / Generated Maintenance Samples ({demoMaintenance.length})
                  </h3>
                  <span className="rounded border border-[#B8955C]/40 bg-[#F7EFE1] px-2 py-0.5 text-[10px] font-semibold text-[#8E6F3E]">
                    Demo Fixture — Excluded from Verified KPIs
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {demoMaintenance.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[#E5E0D8] bg-white p-3 text-xs space-y-1"
                    >
                      <div className="font-semibold text-[#102541]">{job.title}</div>
                      <div className="text-[#6B7280]">
                        {job.jobNumber} · {formatGBP(job.estimatedCost)} · {job.contractorName}
                      </div>
                      <StatusBadge status={job.status} variant="pill" />
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        {/* 5. COMPLIANCE */}
        {activeTab === "compliance" && (
          <div className="space-y-5">
            {!canViewCompliance ? (
              <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6">
                <div className="flex items-center gap-2.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    You do not have permission to view Compliance &amp; Certificate records for
                    this property.
                  </span>
                </div>
              </Card>
            ) : (
              <>
                {/* Compliance Status Overview Strip */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5]/60 px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#15803D]">
                      Valid
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[#102541] tabular-nums">
                      {complianceSummaryCounts.valid}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/70 px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309]">
                      Expiring Soon
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[#102541] tabular-nums">
                      {complianceSummaryCounts.expiringSoon}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/70 px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C]">
                      Expired
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[#102541] tabular-nums">
                      {complianceSummaryCounts.expired}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#FECACA] bg-white px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C]">
                      Missing
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[#102541] tabular-nums">
                      {complianceSummaryCounts.missing}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8E6F3E]">
                      Awaiting Review
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[#102541] tabular-nums">
                      {complianceSummaryCounts.awaitingReview}
                    </p>
                  </div>
                </div>

                <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                      <h2 className="text-base font-bold text-[#102541]">
                        Property-Specific Certificates ({scopedVerified.propertyCompliance.length})
                      </h2>
                      <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                        Property-level
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/compliance"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCD6CC] bg-white px-3 py-1.5 text-xs font-semibold text-[#102541] hover:border-[#B8955C]"
                      >
                        Open Compliance Module
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      {canWriteCompliance && canWriteFiles && (
                        <Button
                          variant="gold"
                          size="sm"
                          onClick={() => openUploadModal("Compliance Certificate")}
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          Upload Certificates
                        </Button>
                      )}
                    </div>
                  </div>

                  {scopedVerified.propertyCompliance.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                      No property-specific certificates are directly attached to {property.code}.
                      A complete certificate set is optional — use &ldquo;Upload Certificates&rdquo;
                      to attach one or multiple certificates as they arrive.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {scopedVerified.propertyCompliance.map((c) => {
                        const daysLeftLabel = c.expiryDate ? formatDaysLeftLabel(c.expiryDate) : null;
                        const daysRemaining = c.expiryDate
                          ? calculateDaysRemaining(c.expiryDate)
                          : null;
                        return (
                          <div
                            key={c.id}
                            className={cn(
                              "rounded-lg border bg-[#FAF8F4] p-4 text-xs space-y-2",
                              c.status === "Expired" || c.status === "Missing"
                                ? "border-[#FECACA] bg-[#FEF2F2]/40"
                                : c.status === "Expiring Soon"
                                  ? "border-[#FDE68A] bg-[#FFFBEB]/40"
                                  : "border-[#E5E7EB]"
                            )}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[#102541]">
                                    {c.certificateType}
                                  </span>
                                  <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                                    Property-level
                                  </span>
                                  {c.documentName ? (
                                    <span className="inline-flex items-center gap-1 rounded border border-[#E5E0D8] bg-white px-2 py-0.5 font-mono text-[10px] text-[#5C5346]">
                                      <FileText className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                                      {c.documentName}
                                    </span>
                                  ) : (
                                    <span className="rounded border border-[#FECACA] bg-white px-2 py-0.5 text-[10px] font-medium text-[#B91C1C]">
                                      No certificate file attached
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6B7280]">
                                  <span>
                                    Property: <strong className="text-[#102541]">{property.code}</strong>
                                  </span>
                                  <span>Ref: {c.certificateNumber ?? "Not recorded"}</span>
                                  <span>Provider: {c.provider ?? "Not recorded"}</span>
                                  <span>
                                    Issued: {c.issuedDate ? formatDate(c.issuedDate) : "Not recorded"}
                                  </span>
                                  <span>
                                    Expiry:{" "}
                                    <strong className="text-[#102541]">
                                      {c.expiryDate ? formatDate(c.expiryDate) : "Not recorded"}
                                    </strong>
                                  </span>
                                  {daysLeftLabel && (
                                    <span
                                      className={cn(
                                        "font-semibold",
                                        daysRemaining !== null && daysRemaining <= 0
                                          ? "text-[#B91C1C]"
                                          : daysRemaining !== null && daysRemaining <= 30
                                            ? "text-[#B45309]"
                                            : "text-[#15803D]"
                                      )}
                                    >
                                      ({daysLeftLabel})
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status={c.status} variant="pill" showDot />
                                {canViewFiles && c.documentName && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        setPreviewDocument(buildCompliancePreviewPayload(c, false))
                                      }
                                    >
                                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                      Preview
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => handleDownloadComplianceCertificate(c, false)}
                                    >
                                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                      Download
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {sessionComplianceDocuments.length > 0 && (
                  <Card className="border-[#DDD6FE] bg-[#F5F3FF]/50 p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[#102541]">
                        Session Uploaded Certificates ({sessionComplianceDocuments.length})
                      </h3>
                      <span
                        className={cn(
                          "rounded border px-2 py-0.5 text-[10px] font-semibold",
                          sessionPreviewBadge.className
                        )}
                      >
                        {sessionPreviewBadge.label}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B21B6]">
                      Attached in temporary browser session preview only. Not verified or
                      permanently stored until backend upload storage is connected.
                    </p>
                    <div className="space-y-2">
                      {sessionComplianceDocuments.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DDD6FE] bg-white px-4 py-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <FileText className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                              <span className="font-semibold text-[#102541]">{doc.name}</span>
                              {renderDocumentExpiryPill(doc.expiryDate)}
                            </div>
                            <p className="text-[11px] text-[#6B7280]">
                              {doc.fileType} · {doc.fileSize} · Attached {formatDate(doc.uploadedAt)}
                            </p>
                          </div>
                          {canViewFiles && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setPreviewDocument(buildDocumentPreviewPayload(doc))}
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                Preview
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleDownloadCanonicalDocument(doc)}
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                Download
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {scopedVerified.buildingCompliance.length > 0 && (
                  <Card className="border-[#E5E7EB] bg-[#FAF8F4]/50 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                        <h3 className="text-sm font-bold text-[#102541]">
                          Inherited Building-Level Certificates (Read-Only)
                        </h3>
                        <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                          Building-level
                        </span>
                      </div>
                      {buildingGroup && (
                        <Link
                          href={`/properties/${buildingGroup.legacyPropertyId ?? buildingGroup.id}`}
                          className="text-xs font-semibold text-[#102541] underline decoration-[#B8955C]"
                        >
                          View Building ({buildingGroup.code})
                        </Link>
                      )}
                    </div>
                    <div className="space-y-2.5">
                      {scopedVerified.buildingCompliance.map((c) => {
                        const daysLeftLabel = c.expiryDate ? formatDaysLeftLabel(c.expiryDate) : null;
                        const daysRemaining = c.expiryDate
                          ? calculateDaysRemaining(c.expiryDate)
                          : null;
                        return (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[#E5E0D8] bg-white px-4 py-3 text-xs"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[#102541]">
                                  {c.certificateType}
                                </span>
                                {c.documentName && (
                                  <span className="inline-flex items-center gap-1 rounded border border-[#E5E0D8] bg-[#FAF8F4] px-2 py-0.5 font-mono text-[10px] text-[#5C5346]">
                                    <FileText className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                                    {c.documentName}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6B7280]">
                                <span>Building: {buildingGroup?.name ?? "Building"}</span>
                                <span>Ref: {c.certificateNumber ?? "Not recorded"}</span>
                                <span>
                                  Issued: {c.issuedDate ? formatDate(c.issuedDate) : "Not recorded"}
                                </span>
                                <span>
                                  Expiry:{" "}
                                  <strong className="text-[#102541]">
                                    {c.expiryDate ? formatDate(c.expiryDate) : "Not recorded"}
                                  </strong>
                                </span>
                                {daysLeftLabel && (
                                  <span
                                    className={cn(
                                      "font-semibold",
                                      daysRemaining !== null && daysRemaining <= 0
                                        ? "text-[#B91C1C]"
                                        : daysRemaining !== null && daysRemaining <= 30
                                          ? "text-[#B45309]"
                                          : "text-[#15803D]"
                                    )}
                                  >
                                    ({daysLeftLabel})
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge status={c.status} variant="pill" showDot />
                              {canViewFiles && c.documentName && (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      setPreviewDocument(buildCompliancePreviewPayload(c, true))
                                    }
                                  >
                                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                    Preview
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleDownloadComplianceCertificate(c, true)}
                                  >
                                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                    Download
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                )}

                {scopedVerified.unconfirmedCompliance.length > 0 && (
                  <Card className="border-[#FDE68A] bg-[#FFFBEB]/60 p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#92400E]">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Certificates Awaiting Scope Review (
                        {scopedVerified.unconfirmedCompliance.length})
                      </span>
                      <StatusBadge status="Awaiting Review" variant="pill" showDot />
                    </div>
                    {scopedVerified.unconfirmedCompliance.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FDE68A] bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[#102541]">{c.certificateType}</span>{" "}
                          (<span className="font-mono">{c.id}</span>) — {c.scopeNote}
                        </div>
                        <StatusBadge status="Awaiting Review" variant="pill" showDot />
                      </div>
                    ))}
                  </Card>
                )}

                {demoCompliance.length > 0 && (
                  <Card className="border-dashed border-[#C9C1B4] bg-[#FAF8F4]/70 p-4 text-xs text-[#6B7280]">
                    {demoCompliance.length} detail-tab demo certificates exist for legacy parent
                    review (excluded from verified compliance totals).
                  </Card>
                )}
              </>
            )}
          </div>
        )}

        {/* 6. FINANCES */}
        {activeTab === "finances" && (
          <div className="space-y-5">
            <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#102541]">
                  Verified Property Rent &amp; Expenses ({property.code})
                </h2>
              </div>

              {scopedVerified.propertyPayments.length === 0 &&
              scopedVerified.propertyExpenses.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  No verified rent invoices or property expenses recorded directly on{" "}
                  {property.code}.
                </p>
              ) : (
                <div className="space-y-2">
                  {scopedVerified.propertyPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#102541]">{pay.invoiceNumber}</span> ·{" "}
                        {pay.tenantName ?? "—"} · Due {pay.dueDate}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-[#102541]">
                          {formatGBP(pay.amountPaid)} / {formatGBP(pay.amountDue)}
                        </span>
                        <StatusBadge status={pay.status} variant="pill" showDot />
                      </div>
                    </div>
                  ))}
                  {scopedVerified.propertyExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#102541]">{exp.reference}</span> —{" "}
                        {exp.description} ({exp.vendorName})
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-[#B91C1C]">
                          -{formatGBP(exp.amount)}
                        </span>
                        <StatusBadge status={exp.status} variant="pill" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {sessionPayments.length > 0 && (
              <Card className="border-[#DDD6FE] bg-[#F5F3FF]/50 p-5 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#102541]">
                    Session Payment Entries ({sessionPayments.length})
                  </h3>
                  <span
                    className={cn(
                      "rounded border px-2 py-0.5 text-[10px] font-semibold",
                      sessionPreviewBadge.className
                    )}
                  >
                    {sessionPreviewBadge.label}
                  </span>
                </div>
                <div className="space-y-2">
                  {sessionPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDD6FE] bg-white px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#102541]">{pay.invoiceNumber}</span> ·{" "}
                        {pay.tenantName ?? "—"} · Due {pay.dueDate}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-[#102541]">
                          {formatGBP(pay.amountPaid)} / {formatGBP(pay.amountDue)}
                        </span>
                        <StatusBadge status={pay.status} variant="pill" showDot />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {scopedVerified.buildingExpenses.length > 0 && (
              <Card className="border-[#E5E7EB] bg-[#FAF8F4]/50 p-5 space-y-2">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#102541]">
                    Building-Level Shared Expenses (Read-Only)
                  </h3>
                  <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                    Building-level
                  </span>
                </div>
                {scopedVerified.buildingExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-white px-4 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#102541]">{exp.reference}</span> —{" "}
                      {exp.description}
                    </div>
                    <span className="font-semibold text-[#102541]">{formatGBP(exp.amount)}</span>
                  </div>
                ))}
              </Card>
            )}

            {demoPayments.length > 0 && (
              <Card className="border-dashed border-[#C9C1B4] bg-[#FAF8F4]/70 p-5 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#102541]">
                    Demo / Generated Payment Rows ({demoPayments.length})
                  </h3>
                  <span className="rounded border border-[#B8955C]/40 bg-[#F7EFE1] px-2 py-0.5 text-[10px] font-semibold text-[#8E6F3E]">
                    Demo Fixture — Not Verified Financial Transactions
                  </span>
                </div>
                <p className="text-xs text-[#6B7280]">
                  Generated by frontend demo helpers. Preserved for preview continuity and excluded
                  from verified rent/financial summaries.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {demoPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#102541]">
                          {pay.period ?? pay.dueDate}
                        </div>
                        <div className="font-mono text-[10px] text-[#6B7280]">{pay.id}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#102541]">
                          {formatGBP(pay.amountDue)}
                        </span>
                        <StatusBadge status={pay.status} variant="pill" />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        {/* 7. DOCUMENTS */}
        {activeTab === "documents" && (
          <div className="space-y-5">
            {!canViewFiles ? (
              <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6">
                <div className="flex items-center gap-2.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    You do not have permission to view Files &amp; Documents for this property.
                  </span>
                </div>
              </Card>
            ) : (
              <>
                {/* Category Filter Pills */}
                {documentCategoryCounts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDocCategory("All")}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                        effectiveDocCategory === "All"
                          ? "border-[#102541] bg-[#102541] text-white"
                          : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                      )}
                    >
                      <span>All Categories</span>
                      <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-semibold">
                        {allCategorizedDocuments.length}
                      </span>
                    </button>
                    {documentCategoryCounts.map(([category, count]) => {
                      const active = effectiveDocCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          onClick={() => setSelectedDocCategory(category)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                            active
                              ? "border-[#102541] bg-[#102541] text-white"
                              : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                          )}
                        >
                          <span>{category}</span>
                          <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-semibold">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="h-5 w-5 text-[#102541]" aria-hidden="true" />
                      <h2 className="text-base font-bold text-[#102541]">
                        Property-Specific Documents ({filteredPropertyDocs.length})
                      </h2>
                      <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                        Property-level
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/files"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCD6CC] bg-white px-3 py-1.5 text-xs font-semibold text-[#102541] hover:border-[#B8955C]"
                      >
                        Open Files &amp; Templates
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      <PermissionGate permission="files:write">
                        <Button
                          variant="gold"
                          size="sm"
                          onClick={() => openUploadModal("Compliance Certificate")}
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          Attach Documents
                        </Button>
                      </PermissionGate>
                    </div>
                  </div>

                  {filteredPropertyDocs.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B7280]">
                      {effectiveDocCategory === "All"
                        ? `No verified property-specific documents are directly attached to ${property.code}. Files from legacy document catalogs without a confirmed property mapping remain unlinked in Files & Templates.`
                        : `No property-specific documents in the "${effectiveDocCategory}" category for ${property.code}.`}
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {groupDocumentsByCategory(filteredPropertyDocs).map((group) => (
                        <div key={group.category} className="space-y-2">
                          <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#5C5346]">
                            {group.category} ({group.items.length})
                          </h3>
                          {group.items.map((doc) => (
                            <div
                              key={doc.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] px-4 py-3 text-xs"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <FileText className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                                  <span className="font-semibold text-[#102541]">{doc.name}</span>
                                  <span className="rounded bg-white px-2 py-0.5 text-[10px] text-[#6B7280] border border-[#E5E0D8]">
                                    {doc.category}
                                  </span>
                                  <span className="rounded bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D] border border-[#BBF7D0]">
                                    Source Record
                                  </span>
                                  {renderDocumentExpiryPill(doc.expiryDate)}
                                </div>
                                <p className="text-[11px] text-[#6B7280]">
                                  {doc.fileType} · {doc.fileSize} · Uploaded{" "}
                                  {formatDate(doc.uploadedAt)} by {doc.uploadedBy}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setPreviewDocument(buildDocumentPreviewPayload(doc))
                                  }
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  Preview
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleDownloadCanonicalDocument(doc)}
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  Download
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {filteredSessionDocs.length > 0 && (
                  <Card className="border-[#DDD6FE] bg-[#F5F3FF]/50 p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[#102541]">
                        Session Uploaded Documents ({filteredSessionDocs.length})
                      </h3>
                      <span
                        className={cn(
                          "rounded border px-2 py-0.5 text-[10px] font-semibold",
                          sessionPreviewBadge.className
                        )}
                      >
                        {sessionPreviewBadge.label}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B21B6]">
                      Attached in temporary browser session preview only. Files are not permanently
                      stored or synced to Files &amp; Templates until backend storage is connected.
                    </p>
                    <div className="space-y-4">
                      {groupDocumentsByCategory(filteredSessionDocs).map((group) => (
                        <div key={group.category} className="space-y-2">
                          <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#5B21B6]">
                            {group.category} ({group.items.length})
                          </h4>
                          {group.items.map((doc) => (
                            <div
                              key={doc.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DDD6FE] bg-white px-4 py-3 text-xs"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <FileText className="h-4 w-4 text-[#6D28D9]" aria-hidden="true" />
                                  <span className="font-semibold text-[#102541]">{doc.name}</span>
                                  <span className="rounded bg-[#F5F3FF] px-2 py-0.5 text-[10px] text-[#6D28D9] border border-[#DDD6FE]">
                                    {doc.category}
                                  </span>
                                  {renderDocumentExpiryPill(doc.expiryDate)}
                                </div>
                                <p className="text-[11px] text-[#6B7280]">
                                  {doc.fileType} · {doc.fileSize} · Attached{" "}
                                  {formatDate(doc.uploadedAt)} (Temporary session preview — not
                                  permanently stored)
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setPreviewDocument(buildDocumentPreviewPayload(doc))
                                  }
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  Preview
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleDownloadCanonicalDocument(doc)}
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  Download
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {filteredBuildingDocs.length > 0 && (
                  <Card className="border-[#E5E7EB] bg-[#FAF8F4]/50 p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[#102541]">
                        Building-Level Documents (Inherited Read-Only)
                      </h3>
                      <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-[10px] font-semibold text-[#102541]">
                        Building-level
                      </span>
                    </div>
                    <div className="space-y-4">
                      {groupDocumentsByCategory(filteredBuildingDocs).map((group) => (
                        <div key={group.category} className="space-y-2">
                          <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#5C5346]">
                            {group.category} ({group.items.length})
                          </h4>
                          {group.items.map((doc) => (
                            <div
                              key={doc.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E0D8] bg-white px-4 py-3 text-xs"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <FileText className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                                  <span className="font-semibold text-[#102541]">{doc.name}</span>
                                  <span className="rounded bg-[#FAF8F4] px-2 py-0.5 text-[10px] text-[#5C5346] border border-[#E5E0D8]">
                                    {doc.category}
                                  </span>
                                  {renderDocumentExpiryPill(doc.expiryDate)}
                                </div>
                                <p className="text-[11px] text-[#6B7280]">
                                  {doc.fileType} · {doc.fileSize} · Uploaded{" "}
                                  {formatDate(doc.uploadedAt)} by {doc.uploadedBy}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setPreviewDocument(buildDocumentPreviewPayload(doc))
                                  }
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  Preview
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleDownloadCanonicalDocument(doc)}
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  Download
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {demoDocuments.length > 0 && (
                  <Card className="border-dashed border-[#C9C1B4] bg-[#FAF8F4]/70 p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#102541]">
                        Demo / Generated Document Samples ({demoDocuments.length})
                      </h3>
                      <span className="rounded border border-[#B8955C]/40 bg-[#F7EFE1] px-2 py-0.5 text-[10px] font-semibold text-[#8E6F3E]">
                        Demo Fixture — Not Verified Files
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {demoDocuments.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-white px-3.5 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#102541]">{doc.name}</span>
                            <span className="text-[#6B7280]">({doc.category})</span>
                            {doc.scopeConfirmationStatus === "requires_confirmation" && (
                              <span className="rounded bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] border border-[#FDE68A]">
                                Scope Unconfirmed
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-[#6B7280]">{doc.id}</span>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Edit Property Modal (Editable fields only — no derived fields) */}
      {canEditProperty && (
      <Dialog
        open={editOpen}
        onOpenChange={(nextOpen) => {
          setEditOpen(nextOpen);
          if (!nextOpen) {
            setEditStagedDocs({});
            setEditRemovedSlots({});
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Property ({property.code})</DialogTitle>
            <DialogDescription>
              Update editable property details. Derived metrics (active tenant, open maintenance,
              compliance status) are calculated automatically from canonical records.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ed-unit">Room / Flat Identifier</Label>
                <Input
                  id="ed-unit"
                  placeholder="Optional"
                  value={editForm.unitLabel}
                  onChange={(e) => setEditForm((f) => ({ ...f, unitLabel: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-uprn">UPRN (Optional)</Label>
                <Input
                  id="ed-uprn"
                  placeholder="Optional"
                  value={editForm.uprn}
                  onChange={(e) => setEditForm((f) => ({ ...f, uprn: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="ed-addr">Street Address</Label>
                <Input
                  id="ed-addr"
                  value={editForm.addressLine1}
                  onChange={(e) => setEditForm((f) => ({ ...f, addressLine1: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-city">City</Label>
                <Input
                  id="ed-city"
                  value={editForm.city}
                  onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-post">Postcode</Label>
                <Input
                  id="ed-post"
                  value={editForm.postcode}
                  onChange={(e) => setEditForm((f) => ({ ...f, postcode: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-floor">Floor (Optional)</Label>
                <Input
                  id="ed-floor"
                  value={editForm.floor}
                  onChange={(e) => setEditForm((f) => ({ ...f, floor: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-layout">Room Layout (Optional)</Label>
                <Input
                  id="ed-layout"
                  value={editForm.roomLayout}
                  onChange={(e) => setEditForm((f) => ({ ...f, roomLayout: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-beds">Bedrooms (Optional)</Label>
                <Input
                  id="ed-beds"
                  type="number"
                  min={0}
                  value={editForm.bedrooms}
                  onChange={(e) => setEditForm((f) => ({ ...f, bedrooms: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-baths">Bathrooms (Optional)</Label>
                <Input
                  id="ed-baths"
                  type="number"
                  min={0}
                  value={editForm.bathrooms}
                  onChange={(e) => setEditForm((f) => ({ ...f, bathrooms: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-rent">Target Rent (£/mo, Optional)</Label>
                <Input
                  id="ed-rent"
                  type="number"
                  min={0}
                  value={editForm.targetRent}
                  onChange={(e) => setEditForm((f) => ({ ...f, targetRent: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-area">Area (Optional)</Label>
                <Input
                  id="ed-area"
                  value={editForm.area}
                  onChange={(e) => setEditForm((f) => ({ ...f, area: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ed-note">Property Note (Optional)</Label>
              <Textarea
                id="ed-note"
                value={editForm.note}
                onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
              />
            </div>

            <PropertyDocumentsSection
              mode="edit"
              stagedFiles={editStagedDocs}
              existingBySlot={existingSlotDocs}
              removedSlots={editRemovedSlots}
              canUpload={canWriteFiles}
              canRemove={canWriteFiles}
              onSelectFile={(slot, staged) => {
                setEditStagedDocs((prev) => ({ ...prev, [slot]: staged }));
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: false }));
              }}
              onClearStagedFile={(slot) => {
                setEditStagedDocs((prev) => {
                  const next = { ...prev };
                  delete next[slot];
                  return next;
                });
              }}
              onMarkRemoveExisting={(slot) => {
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: true }));
              }}
              onUndoRemoveExisting={(slot) => {
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: false }));
              }}
              onViewExisting={(doc) => {
                if (doc.previewUrl) {
                  window.open(doc.previewUrl, "_blank", "noopener,noreferrer");
                  return;
                }
                setPreviewDocument(buildDocumentPreviewPayload(doc));
              }}
              onDownloadExisting={handleDownloadCanonicalDocument}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSavingEdit}
                onClick={() => setEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="gold" disabled={isSavingEdit}>
                {isSavingEdit ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* Log Inspection Modal */}
      {canWriteInspections && (
      <Dialog open={inspectionOpen} onOpenChange={setInspectionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log / Schedule Inspection</DialogTitle>
            <DialogDescription>
              Schedule a session preview inspection for {property.title}. Saved in temporary
              Property Details session state only — use the Inspections module for full manual
              inspection logging.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLogInspection} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ins-type">Inspection Type</Label>
              <select
                id="ins-type"
                className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                value={inspectionForm.type}
                onChange={(e) =>
                  setInspectionForm((f) => ({
                    ...f,
                    type: e.target.value as Inspection["type"],
                  }))
                }
              >
                <option value="Routine Quarterly">Routine Quarterly</option>
                <option value="Move-In Inventory">Move-In Inventory</option>
                <option value="Move-Out Check">Move-Out Check</option>
                <option value="HMO Safety">HMO Safety</option>
                <option value="Mid-Term">Mid-Term</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ins-inspector">Inspector</Label>
                <Input
                  id="ins-inspector"
                  value={inspectionForm.inspectorName}
                  onChange={(e) =>
                    setInspectionForm((f) => ({ ...f, inspectorName: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ins-date">Scheduled Date</Label>
                <Input
                  id="ins-date"
                  type="date"
                  value={inspectionForm.scheduledDate}
                  onChange={(e) =>
                    setInspectionForm((f) => ({ ...f, scheduledDate: e.target.value }))
                  }
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ins-notes">Notes</Label>
              <Textarea
                id="ins-notes"
                placeholder="Access instructions or items to verify..."
                value={inspectionForm.summary}
                onChange={(e) => setInspectionForm((f) => ({ ...f, summary: e.target.value }))}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInspectionOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold">
                Schedule Inspection
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* Sign Out Key Modal */}
      {canWriteKeys && (
      <Dialog open={keyOpen} onOpenChange={setKeyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign Out Property Key ({fallbackSignOutKeyTag})</DialogTitle>
            <DialogDescription>
              Record a temporary session preview handover for {property.title}. Does not update
              the standalone Key Register module.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSignOutKey} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="key-holder">Recipient Name</Label>
              <Input
                id="key-holder"
                placeholder="e.g. Thames Valley Heating Ltd"
                value={keyForm.holderName}
                onChange={(e) => setKeyForm((f) => ({ ...f, holderName: e.target.value }))}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="key-role">Role</Label>
                <Input
                  id="key-role"
                  value={keyForm.holderRole}
                  onChange={(e) => setKeyForm((f) => ({ ...f, holderRole: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="key-due">Due Back Date</Label>
                <Input
                  id="key-due"
                  type="date"
                  value={keyForm.dueBackAt}
                  onChange={(e) => setKeyForm((f) => ({ ...f, dueBackAt: e.target.value }))}
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setKeyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold">
                Confirm Sign-Out
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* Multi-Document / Multi-Certificate Upload Modal */}
      {canWriteFiles && (
      <Dialog open={uploadOpen} onOpenChange={handleUploadDialogOpenChange}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Upload Property Documents &amp; Certificates</DialogTitle>
            <DialogDescription>
              Select one or multiple certificates or documents for {property.code}. You can upload
              several files together or add them individually as they arrive. Stored in temporary
              browser session preview only (not permanently stored).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadDocument} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="doc-default-cat">Default Category for Newly Added Files</Label>
              <select
                id="doc-default-cat"
                className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                value={defaultUploadCategory}
                onChange={(e) =>
                  setDefaultUploadCategory(e.target.value as DocumentFile["category"])
                }
              >
                {PROPERTY_DOCUMENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <MultiDocumentUpload
              id="property-multi-doc-input"
              items={stagedDocs}
              onAddItems={(newItems) => {
                setUploadResults([]);
                setStagedDocs((prev) => [
                  ...prev,
                  ...newItems.map((item) => ({
                    ...item,
                    category: defaultUploadCategory,
                    expiryDate: "",
                  })),
                ]);
              }}
              onRemoveItem={(id) =>
                setStagedDocs((prev) => prev.filter((item) => item.id !== id))
              }
              renderItemControls={(item) => {
                const entry = stagedDocs.find((d) => d.id === item.id);
                if (!entry) return null;
                return (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor={`cat-${item.id}`} className="text-[11px]">
                        Document Category
                      </Label>
                      <select
                        id={`cat-${item.id}`}
                        className="flex h-9 w-full rounded-md border border-[#DCD6CC] bg-white px-2.5 text-xs"
                        value={entry.category}
                        onChange={(e) =>
                          setStagedDocs((prev) =>
                            prev.map((d) =>
                              d.id === item.id
                                ? { ...d, category: e.target.value as DocumentFile["category"] }
                                : d
                            )
                          )
                        }
                      >
                        {PROPERTY_DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`exp-${item.id}`} className="text-[11px]">
                        Expiry Date (Optional)
                      </Label>
                      <Input
                        id={`exp-${item.id}`}
                        type="date"
                        className="h-9 text-xs"
                        value={entry.expiryDate}
                        onChange={(e) =>
                          setStagedDocs((prev) =>
                            prev.map((d) =>
                              d.id === item.id ? { ...d, expiryDate: e.target.value } : d
                            )
                          )
                        }
                      />
                    </div>
                  </div>
                );
              }}
            />

            {uploadResults.length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] p-3 text-xs">
                <p className="font-semibold text-[#102541]">Upload Session Results</p>
                {uploadResults.map((res, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    {res.ok ? (
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B91C1C]"
                        aria-hidden="true"
                      />
                    )}
                    <span className={res.ok ? "text-[#15803D]" : "text-[#B91C1C]"}>
                      <strong>{res.fileName}:</strong> {res.message}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleUploadDialogOpenChange(false)}
              >
                Close
              </Button>
              <Button type="submit" variant="gold" disabled={stagedDocs.length === 0}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                Attach{" "}
                {stagedDocs.length > 0
                  ? `${stagedDocs.length} ${stagedDocs.length === 1 ? "File" : "Files"}`
                  : "Documents"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}
      <DocumentPreviewDialog
        document={previewDocument}
        onOpenChange={(open) => {
          if (!open) setPreviewDocument(null);
        }}
      />
    </div>
  );
}

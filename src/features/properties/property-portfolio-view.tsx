"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  Eye,
  FileText,
  KeyRound,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { DataTable, type DataTableColumn } from "@/components/tables/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import { BranchScopeBar } from "@/components/shared/branch-scope-bar";
import { FileUpload } from "@/components/forms/file-upload";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { canonicalPropertiesService, landlordsService } from "@/services/api";
import type { InitialDocumentAttachmentInput } from "@/services/api/canonical-properties-service";
import type {
  BuildingGroup,
  DerivedPropertyMetrics,
  DocumentFile,
  Landlord,
  PropertyCategory,
  PropertyPortfolioTabStatus,
  RentableProperty,
} from "@/types/entities";
import { cn } from "@/lib/utils";
import { getBranchDisplayName } from "@/lib/branch-display";

interface PropertyDirectoryRow {
  property: RentableProperty;
  derived: DerivedPropertyMetrics;
  buildingGroup: BuildingGroup | null;
}

interface FiltersState {
  addressQuery: string;
  documentType: string;
  propertyCategory: string;
  occupancyStatus: string;
  buildingGroupId: string;
  hasRepair: boolean;
  hasComplaint: boolean;
  needsReviewOnly: boolean;
  uprn: string;
}

const DEFAULT_FILTERS: FiltersState = {
  addressQuery: "",
  documentType: "any",
  propertyCategory: "any",
  occupancyStatus: "any",
  buildingGroupId: "any",
  hasRepair: false,
  hasComplaint: false,
  needsReviewOnly: false,
  uprn: "",
};

interface AddPropertyFormState {
  unitLabel: string;
  buildingGroupId: string;
  addressLine1: string;
  city: string;
  postcode: string;
  uprn: string;
  propertyCategory: PropertyCategory;
  floor: string;
  roomLayout: string;
  bedrooms: string;
  bathrooms: string;
  branchId: string;
  area: string;
  landlordId: string;
  targetRent: string;
  portfolioStatus: PropertyPortfolioTabStatus;
  note: string;
}

const INITIAL_ADD_FORM: AddPropertyFormState = {
  unitLabel: "",
  buildingGroupId: "standalone",
  addressLine1: "",
  city: "London",
  postcode: "",
  uprn: "",
  propertyCategory: "Flat",
  floor: "",
  roomLayout: "",
  bedrooms: "",
  bathrooms: "",
  branchId: "br-east",
  area: "",
  landlordId: "unassigned",
  targetRent: "",
  portfolioStatus: "Active",
  note: "",
};

function inferFileType(fileName: string): DocumentFile["fileType"] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".docx")) return "DOCX";
  if (lower.endsWith(".xlsx")) return "XLSX";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")) return "JPG";
  return "PDF";
}

function getReviewBadgeInfo(row: PropertyDirectoryRow): {
  label: string;
  toneClass: string;
  title: string;
} | null {
  const { property } = row;
  if (property.reviewStatus === "contradictory_requires_review") {
    return {
      label: "Conflict",
      toneClass: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
      title: property.unresolvedIssues[0] ?? "Contradictory source record requires review.",
    };
  }
  if (
    property.unresolvedIssues.some((issue) =>
      issue.toLowerCase().includes("possible duplicate")
    )
  ) {
    return {
      label: "Possible Duplicate",
      toneClass: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
      title: property.unresolvedIssues[0] ?? "Possible duplicate address requires confirmation.",
    };
  }
  if (property.provenance === "derived_from_parent_unit_count") {
    return {
      label: "Derived Slot",
      toneClass: "bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]",
      title:
        property.unresolvedIssues[0] ??
        "Scaffolded from legacy parent unitCount; individual room details require confirmation.",
    };
  }
  if (property.reviewStatus === "requires_confirmation" || row.derived.hasUnconfirmedScopedRecords) {
    return {
      label: "Review Scope",
      toneClass: "bg-[#F7EFE1] text-[#8E6F3E] border-[#B8955C]/35",
      title:
        property.unresolvedIssues[0] ??
        "One or more associated legacy records require scope confirmation.",
    };
  }
  return null;
}

export function PropertyPortfolioView() {
  return (
    <RoleGuard requiredPermission="properties:view">
      <PropertyPortfolioContent />
    </RoleGuard>
  );
}

function PropertyPortfolioContent() {
  const searchParams = useSearchParams();
  const {
    activeBranchId,
    accessibleBranches,
    hasBranchAssignment,
    canAccessBranch,
  } = useBranch();
  const { can } = usePermissions();
  const canWriteProperties = can("properties:write") && hasBranchAssignment;
  const effectiveBranchScope = hasBranchAssignment ? activeBranchId : "__none__";

  const [properties, setProperties] = useState<RentableProperty[]>([]);
  const [buildingGroups, setBuildingGroups] = useState<BuildingGroup[]>([]);
  const [landlords, setLandlords] = useState<Landlord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [storeVersion, setStoreVersion] = useState(0);

  const [activeTab, setActiveTab] = useState<"All" | PropertyPortfolioTabStatus>(() => {
    const statusParam = searchParams.get("status");
    if (statusParam === "Active" || statusParam === "Incomplete" || statusParam === "Archived") {
      return statusParam;
    }
    return "All";
  });
  const [sortBy, setSortBy] = useState<string>("code-asc");
  const [draftFilters, setDraftFilters] = useState<FiltersState>(DEFAULT_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<FiltersState>(DEFAULT_FILTERS);

  // Add Property Modal state — never auto-open via ?action=new unless user has properties:write
  const [addOpen, setAddOpen] = useState(
    () => searchParams.get("action") === "new" && canWriteProperties
  );
  const isAddModalOpen = canWriteProperties && addOpen;
  const [addForm, setAddForm] = useState<AddPropertyFormState>(INITIAL_ADD_FORM);
  const [addError, setAddError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingDocCategory, setPendingDocCategory] =
    useState<DocumentFile["category"]>("Compliance Certificate");
  const [attachedDocs, setAttachedDocs] = useState<InitialDocumentAttachmentInput[]>([]);

  const loadData = () => {
    setError(null);
    Promise.all([
      canonicalPropertiesService.listProperties(effectiveBranchScope),
      canonicalPropertiesService.listBuildingGroups(effectiveBranchScope),
      landlordsService.list(effectiveBranchScope),
    ])
      .then(([propsData, bgData, landlordsData]) => {
        setProperties(propsData);
        setBuildingGroups(bgData);
        setLandlords(landlordsData);
      })
      .catch(() => setError("Failed to load properties."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      canonicalPropertiesService.listProperties(effectiveBranchScope),
      canonicalPropertiesService.listBuildingGroups(effectiveBranchScope),
      landlordsService.list(effectiveBranchScope),
    ])
      .then(([propsData, bgData, landlordsData]) => {
        if (!active) return;
        setProperties(propsData);
        setBuildingGroups(bgData);
        setLandlords(landlordsData);
        setError(null);
      })
      .catch(() => {
        if (active) setError("Failed to load properties.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveBranchScope]);

  const visibleBuildingGroups = useMemo(
    () =>
      buildingGroups.filter(
        (bg) =>
          canAccessBranch(bg.branchId) &&
          (activeBranchId === "all" || bg.branchId === activeBranchId)
      ),
    [buildingGroups, canAccessBranch, activeBranchId]
  );

  const buildingGroupById = useMemo(
    () => new Map(visibleBuildingGroups.map((bg) => [bg.id, bg])),
    [visibleBuildingGroups]
  );

  const visibleProperties = useMemo(
    () =>
      properties.filter(
        (property) =>
          canAccessBranch(property.branchId) &&
          (activeBranchId === "all" || property.branchId === activeBranchId)
      ),
    [properties, canAccessBranch, activeBranchId]
  );

  const directoryRows = useMemo<PropertyDirectoryRow[]>(() => {
    void storeVersion;
    return visibleProperties.map((property) => ({
      property,
      derived: canonicalPropertiesService.derivePropertyMetricsSync(property.id, {
        includeSessionPreview: true,
      }),
      buildingGroup: property.buildingGroupId
        ? buildingGroupById.get(property.buildingGroupId) ?? null
        : null,
    }));
  }, [visibleProperties, buildingGroupById, storeVersion]);

  const reviewSummary = useMemo(() => {
    const manifestCounts = canonicalPropertiesService.getMigrationManifestSync().provisionalCounts;
    const needsReviewInView = directoryRows.filter(
      (r) =>
        r.property.reviewStatus !== "verified" || r.derived.hasUnconfirmedScopedRecords
    ).length;
    const possibleDuplicatesInView = directoryRows.filter((r) =>
      r.property.unresolvedIssues.some((i) => i.toLowerCase().includes("possible duplicate"))
    ).length;
    const derivedSlotsInView = directoryRows.filter(
      (r) => r.property.provenance === "derived_from_parent_unit_count"
    ).length;
    return {
      manifestCounts,
      needsReviewInView,
      possibleDuplicatesInView,
      derivedSlotsInView,
    };
  }, [directoryRows]);

  const nextCodePreview = useMemo(() => {
    void storeVersion;
    const targetBg =
      addForm.buildingGroupId !== "standalone" ? addForm.buildingGroupId : null;
    return canonicalPropertiesService.previewNextPropertyCodeSync(
      targetBg,
      addForm.propertyCategory
    );
  }, [addForm.buildingGroupId, addForm.propertyCategory, storeVersion]);

  const handleSelectBuildingForNew = (bgId: string) => {
    if (bgId === "standalone") {
      setAddForm((prev) => ({ ...prev, buildingGroupId: "standalone" }));
      return;
    }
    const bg = buildingGroupById.get(bgId);
    if (!bg) return;
    setAddForm((prev) => ({
      ...prev,
      buildingGroupId: bgId,
      addressLine1: bg.address.addressLine1,
      city: bg.address.city,
      postcode: bg.address.postcode,
      uprn: bg.address.uprn ?? "",
      branchId: bg.branchId,
      propertyCategory: bg.buildingType === "HMO" ? "HMO Room" : prev.propertyCategory,
    }));
  };

  const handleAttachPendingFile = () => {
    if (!canWriteProperties || !pendingFile) return;
    const item: InitialDocumentAttachmentInput = {
      name: pendingFile.name,
      category: pendingDocCategory,
      fileSize: `${Math.max(1, Math.round(pendingFile.size / 1024))} KB`,
      fileType: inferFileType(pendingFile.name),
    };
    setAttachedDocs((prev) => [...prev, item]);
    setPendingFile(null);
  };

  const effectiveAddBranchId = useMemo(() => {
    if (addForm.branchId && canAccessBranch(addForm.branchId)) {
      return addForm.branchId;
    }
    if (activeBranchId && activeBranchId !== "all" && canAccessBranch(activeBranchId)) {
      return activeBranchId;
    }
    return accessibleBranches[0]?.id ?? "";
  }, [addForm.branchId, canAccessBranch, activeBranchId, accessibleBranches]);

  const effectiveDraftBuildingGroupId =
    draftFilters.buildingGroupId === "any" ||
    draftFilters.buildingGroupId === "standalone" ||
    buildingGroupById.has(draftFilters.buildingGroupId)
      ? draftFilters.buildingGroupId
      : "any";

  const effectiveAppliedBuildingGroupId =
    appliedFilters.buildingGroupId === "any" ||
    appliedFilters.buildingGroupId === "standalone" ||
    buildingGroupById.has(appliedFilters.buildingGroupId)
      ? appliedFilters.buildingGroupId
      : "any";

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteProperties) return;
    setAddError(null);

    if (!effectiveAddBranchId || !canAccessBranch(effectiveAddBranchId)) {
      setAddError("You do not have permission to create a property in the selected branch.");
      return;
    }

    if (addForm.addressLine1.trim().length < 3) {
      setAddError("Street address is required (at least 3 characters).");
      return;
    }
    if (addForm.city.trim().length < 2) {
      setAddError("City / town is required.");
      return;
    }
    if (addForm.postcode.trim().length < 4) {
      setAddError("Valid UK postcode is required.");
      return;
    }
    if (
      (addForm.propertyCategory === "HMO Room" || addForm.buildingGroupId !== "standalone") &&
      !addForm.unitLabel.trim()
    ) {
      setAddError("Enter a room or flat identifier (e.g. Room 6, Flat 2A) for shared-address properties.");
      return;
    }

    // Include any currently selected file even if user didn't click "+ Add to list"
    const docsToAttach: InitialDocumentAttachmentInput[] = [...attachedDocs];
    if (pendingFile) {
      docsToAttach.push({
        name: pendingFile.name,
        category: pendingDocCategory,
        fileSize: `${Math.max(1, Math.round(pendingFile.size / 1024))} KB`,
        fileType: inferFileType(pendingFile.name),
      });
    }

    setIsSubmitting(true);
    try {
      const branch = accessibleBranches.find((b) => b.id === effectiveAddBranchId);
      const landlord =
        addForm.landlordId !== "unassigned"
          ? landlords.find((l) => l.id === addForm.landlordId)
          : null;

      const parsedBeds =
        addForm.bedrooms.trim() === "" ? null : Number(addForm.bedrooms);
      const parsedBaths =
        addForm.bathrooms.trim() === "" ? null : Number(addForm.bathrooms);
      const parsedRent =
        addForm.targetRent.trim() === "" ? null : Number(addForm.targetRent);

      const { property, createdKey, createdDocuments } =
        await canonicalPropertiesService.createProperty({
          unitLabel: addForm.unitLabel.trim() || null,
          buildingGroupId:
            addForm.buildingGroupId !== "standalone" ? addForm.buildingGroupId : null,
          addressLine1: addForm.addressLine1,
          city: addForm.city,
          postcode: addForm.postcode,
          uprn: addForm.uprn.trim() || null,
          propertyCategory: addForm.propertyCategory,
          floor: addForm.floor.trim() || null,
          roomLayout: addForm.roomLayout.trim() || null,
          bedrooms: Number.isFinite(parsedBeds) ? parsedBeds : null,
          bathrooms: Number.isFinite(parsedBaths) ? parsedBaths : null,
          branchId: effectiveAddBranchId,
          branchName: branch?.name ?? "Assigned Branch",
          area: addForm.area.trim() || null,
          landlordId: landlord?.id ?? null,
          landlordName: landlord?.name ?? null,
          targetRent: Number.isFinite(parsedRent) ? parsedRent : null,
          portfolioStatus: addForm.portfolioStatus,
          note: addForm.note.trim() || null,
          initialDocuments: docsToAttach,
        });

      setProperties((prev) => [property, ...prev]);
      setStoreVersion((v) => v + 1);
      setAddOpen(false);
      setAddForm(INITIAL_ADD_FORM);
      setAttachedDocs([]);
      setPendingFile(null);
      const docSummary =
        createdDocuments.length > 0
          ? ` with ${createdDocuments.length} attached document${createdDocuments.length > 1 ? "s" : ""}`
          : "";
      toast.success(
        `${property.code} created & linked to key ${createdKey.keyTag}${docSummary} (Frontend session preview)`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const tabCounts = useMemo(
    () => ({
      All: directoryRows.length,
      Active: directoryRows.filter((r) => r.property.portfolioStatus === "Active").length,
      Incomplete: directoryRows.filter((r) => r.property.portfolioStatus === "Incomplete").length,
      Archived: directoryRows.filter((r) => r.property.portfolioStatus === "Archived").length,
    }),
    [directoryRows]
  );

  const filteredRows = useMemo(() => {
    const list = directoryRows.filter((row) => {
      const { property, derived } = row;
      if (activeTab !== "All" && property.portfolioStatus !== activeTab) return false;

      if (appliedFilters.addressQuery.trim()) {
        const q = appliedFilters.addressQuery.toLowerCase();
        const matches =
          property.title.toLowerCase().includes(q) ||
          property.address.addressLine1.toLowerCase().includes(q) ||
          property.address.postcode.toLowerCase().includes(q) ||
          (property.address.unitLabel?.toLowerCase().includes(q) ?? false) ||
          property.code.toLowerCase().includes(q) ||
          (property.legacyRefs.legacyPropertyId?.toLowerCase().includes(q) ?? false) ||
          (property.legacyRefs.legacyUnitId?.toLowerCase().includes(q) ?? false);
        if (!matches) return false;
      }

      if (
        appliedFilters.documentType !== "any" &&
        !derived.documentTypes.includes(appliedFilters.documentType)
      ) {
        return false;
      }

      if (
        appliedFilters.propertyCategory !== "any" &&
        property.propertyCategory !== appliedFilters.propertyCategory
      ) {
        return false;
      }

      if (
        appliedFilters.occupancyStatus !== "any" &&
        property.occupancyStatus !== appliedFilters.occupancyStatus
      ) {
        return false;
      }

      if (effectiveAppliedBuildingGroupId === "standalone" && property.buildingGroupId !== null) {
        return false;
      }
      if (
        effectiveAppliedBuildingGroupId !== "any" &&
        effectiveAppliedBuildingGroupId !== "standalone" &&
        property.buildingGroupId !== effectiveAppliedBuildingGroupId
      ) {
        return false;
      }

      if (appliedFilters.hasRepair && !derived.hasRepair) return false;
      if (appliedFilters.hasComplaint && !derived.hasComplaint) return false;
      if (
        appliedFilters.needsReviewOnly &&
        property.reviewStatus === "verified" &&
        !derived.hasUnconfirmedScopedRecords
      ) {
        return false;
      }

      if (appliedFilters.uprn.trim()) {
        const uprnVal = property.address.uprn ?? "";
        if (!uprnVal.toLowerCase().includes(appliedFilters.uprn.trim().toLowerCase())) {
          return false;
        }
      }

      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "title-asc":
          return a.property.title.localeCompare(b.property.title);
        case "address-asc":
          return (
            a.property.address.addressLine1.localeCompare(b.property.address.addressLine1) ||
            (a.property.address.unitLabel ?? "").localeCompare(b.property.address.unitLabel ?? "")
          );
        case "rent-desc":
          return (b.property.targetRent ?? -1) - (a.property.targetRent ?? -1);
        case "updated-desc":
          return b.property.updatedAt.localeCompare(a.property.updatedAt);
        default:
          return a.property.code.localeCompare(b.property.code);
      }
    });
  }, [directoryRows, activeTab, appliedFilters, effectiveAppliedBuildingGroupId, sortBy]);

  const hasActiveFilters =
    appliedFilters.addressQuery !== "" ||
    appliedFilters.documentType !== "any" ||
    appliedFilters.propertyCategory !== "any" ||
    appliedFilters.occupancyStatus !== "any" ||
    effectiveAppliedBuildingGroupId !== "any" ||
    appliedFilters.hasRepair ||
    appliedFilters.hasComplaint ||
    appliedFilters.needsReviewOnly ||
    appliedFilters.uprn !== "";

  const columns = useMemo<DataTableColumn<PropertyDirectoryRow>[]>(
    () => [
      {
        id: "code",
        accessorFn: (row) => row.property.code,
        header: "Code",
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="font-mono text-xs font-semibold text-[#102541]">
              {row.original.property.code}
            </span>
          </div>
        ),
      },
      {
        id: "property",
        accessorFn: (row) => row.property.title,
        header: "Rentable Property",
        cell: ({ row }) => {
          const { property } = row.original;
          const reviewBadge = getReviewBadgeInfo(row.original);
          const sharedStreet = `${property.address.addressLine1}, ${property.address.postcode}`;

          return (
            <div className="min-w-[220px] max-w-[300px] space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {property.address.unitLabel && (
                  <span className="inline-flex items-center rounded bg-[#102541]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#102541]">
                    {property.address.unitLabel}
                  </span>
                )}
                <Link
                  href={`/properties/${property.id}`}
                  className="truncate font-semibold text-[#102541] transition-colors hover:text-[#B8955C]"
                  title={property.title}
                >
                  {property.address.unitLabel ? sharedStreet : property.title}
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7280]">
                <span>{getBranchDisplayName(property.branchId, property.branchName)}</span>
                {property.roomLayout && (
                  <>
                    <span>·</span>
                    <span>{property.roomLayout}</span>
                  </>
                )}
                {reviewBadge && (
                  <span
                    title={reviewBadge.title}
                    className={cn(
                      "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                      reviewBadge.toneClass
                    )}
                  >
                    <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                    {reviewBadge.label}
                  </span>
                )}
                {(property.provenance === "session_preview" ||
                  row.original.derived.hasSessionPreviewRecords) && (
                  <span
                    title="Includes temporary browser-session changes (not persisted to source data)"
                    className="inline-flex items-center rounded border border-[#DDD6FE] bg-[#F5F3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#6D28D9]"
                  >
                    Session Preview (Unsaved)
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: "category",
        accessorFn: (row) => row.property.propertyCategory,
        header: "Type",
        cell: ({ row }) => (
          <span className="text-sm font-medium text-[#252B35] whitespace-nowrap">
            {row.original.property.propertyCategory}
          </span>
        ),
      },
      {
        id: "building",
        accessorFn: (row) => row.buildingGroup?.name ?? "Standalone",
        header: "Building",
        cell: ({ row }) => {
          const bg = row.original.buildingGroup;
          if (!bg) {
            return <span className="text-xs text-[#6B7280] whitespace-nowrap">Standalone</span>;
          }
          return (
            <Link
              href={`/properties/${bg.legacyPropertyId ?? bg.id}`}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E0D8] bg-[#FAF8F4] px-2 py-1 text-xs font-medium text-[#102541] transition-colors hover:border-[#B8955C] whitespace-nowrap"
              title={`Open Building Overview for ${bg.name}`}
            >
              <Building2 className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
              <span>{bg.buildingType}</span>
            </Link>
          );
        },
      },
      {
        id: "maintenance",
        accessorFn: (row) =>
          row.derived.openMaintenanceCount + row.derived.buildingOpenMaintenanceCount,
        header: "Maintenance",
        cell: ({ row }) => {
          const { openMaintenanceCount, buildingOpenMaintenanceCount } = row.original.derived;
          if (openMaintenanceCount === 0 && buildingOpenMaintenanceCount === 0) {
            return <span className="text-sm text-[#6B7280]">—</span>;
          }
          return (
            <div className="flex flex-col text-xs whitespace-nowrap">
              {openMaintenanceCount > 0 && (
                <span className="font-medium text-[#B45309]">
                  {openMaintenanceCount} open
                </span>
              )}
              {buildingOpenMaintenanceCount > 0 && (
                <span className="text-[#6B7280]">
                  +{buildingOpenMaintenanceCount} building
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: "tenant",
        accessorFn: (row) => row.derived.activeTenantName ?? "",
        header: "Tenant",
        cell: ({ row }) => {
          const { derived } = row.original;
          if (derived.hasContradictoryData) {
            return (
              <span
                className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C]"
                title="Contradictory source occupancy — open property to inspect preserved values"
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Review conflict
              </span>
            );
          }
          return (
            <span className="block max-w-[160px] truncate text-sm text-[#252B35]">
              {derived.activeTenantName ?? <span className="text-[#6B7280]">—</span>}
            </span>
          );
        },
      },
      {
        id: "status",
        accessorFn: (row) => row.property.occupancyStatus,
        header: "Status",
        cell: ({ row }) => {
          const { property } = row.original;
          const displayStatus =
            property.portfolioStatus === "Archived"
              ? "Archived"
              : property.portfolioStatus === "Incomplete"
                ? "Incomplete"
                : property.occupancyStatus;
          return (
            <StatusBadge
              status={displayStatus}
              variant="pill"
              showDot
              className={
                displayStatus === "Archived"
                  ? "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]"
                  : undefined
              }
            />
          );
        },
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => (
          <Link
            href={`/properties/${row.original.property.id}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#102541] transition-colors hover:border-[#B8955C] hover:bg-[#FAF8F4] hover:text-[#102541] whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
            View
          </Link>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Properties"
        subtitle="One record per rentable address — individual houses, flats, and HMO rooms."
        icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
        actions={
          <PermissionGate permission="properties:write">
            <Button
              variant="gold"
              onClick={() => {
                if (!canWriteProperties) return;
                setAddOpen(true);
              }}
              className="h-10 px-4 font-semibold"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Property
            </Button>
          </PermissionGate>
        }
      />

      {/* Branch Scope Selector / Indicator */}
      <BranchScopeBar label="Branch Visibility" variant="dropdown" />

      {/* Provisional migration & review banner (non-intrusive, transparent) */}
      {!loading && reviewSummary.needsReviewInView > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-[#B8955C]/35 bg-[#FAF7F0] px-4 py-3 text-xs text-[#4B443B] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[#B8955C]"
              aria-hidden="true"
            />
            <p>
              <strong className="font-semibold text-[#102541]">
                Provisional migrated directory ({visibleProperties.length} records in view):
              </strong>{" "}
              Counts are provisional and not confirmed unique physical properties.{" "}
              {reviewSummary.possibleDuplicatesInView > 0 && (
                <span>
                  Includes {reviewSummary.possibleDuplicatesInView} preserved records at{" "}
                  <Link
                    href="/properties/bldg-007"
                    className="font-semibold text-[#102541] underline decoration-[#B8955C] underline-offset-2 hover:text-[#B8955C]"
                  >
                    26 Langley Crescent
                  </Link>{" "}
                  pending duplicate confirmation
                </span>
              )}
              {reviewSummary.derivedSlotsInView > 0 && (
                <span>
                  {reviewSummary.possibleDuplicatesInView > 0 ? " and " : "Includes "}
                  {reviewSummary.derivedSlotsInView} derived HMO room slots
                </span>
              )}
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !appliedFilters.needsReviewOnly;
              setDraftFilters((f) => ({ ...f, needsReviewOnly: next }));
              setAppliedFilters((f) => ({ ...f, needsReviewOnly: next }));
            }}
            className="shrink-0 self-start rounded-md border border-[#B8955C]/45 bg-white px-2.5 py-1 text-xs font-semibold text-[#102541] transition-colors hover:bg-[#F5F1E9] sm:self-auto cursor-pointer"
          >
            {appliedFilters.needsReviewOnly
              ? "Show All Records"
              : `Filter Review Items (${reviewSummary.needsReviewInView})`}
          </button>
        </div>
      )}

      {/* Two-column layout: filter sidebar + canonical rentable properties table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[290px_minmax(0,1fr)] items-start">
        {/* Left Filter Panel */}
        <Card className="border-[#E5E7EB] bg-white p-5 shadow-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedFilters({ ...draftFilters });
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="filter-address" className="text-sm font-semibold text-[#252B35]">
                Address / Room / Code
              </Label>
              <Input
                id="filter-address"
                placeholder="Search address, room, postcode, code..."
                value={draftFilters.addressQuery}
                onChange={(e) =>
                  setDraftFilters((f) => ({ ...f, addressQuery: e.target.value }))
                }
                className="border-[#E5E7EB] bg-white text-[#252B35]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-[#252B35]">Building / Group</Label>
              <Select
                value={effectiveDraftBuildingGroupId}
                onValueChange={(v) =>
                  setDraftFilters((f) => ({ ...f, buildingGroupId: v }))
                }
              >
                <SelectTrigger aria-label="Filter by building" className="border-[#E5E7EB]">
                  <SelectValue placeholder="All Buildings" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">All Properties & Buildings</SelectItem>
                  <SelectItem value="standalone">Standalone Only</SelectItem>
                  {visibleBuildingGroups.map((bg) => (
                    <SelectItem key={bg.id} value={bg.id}>
                      {bg.name} ({bg.buildingType})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-[#252B35]">Property Type</Label>
              <Select
                value={draftFilters.propertyCategory}
                onValueChange={(v) =>
                  setDraftFilters((f) => ({ ...f, propertyCategory: v }))
                }
              >
                <SelectTrigger aria-label="Filter by property type" className="border-[#E5E7EB]">
                  <SelectValue placeholder="Any" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any</SelectItem>
                  <SelectItem value="House">House</SelectItem>
                  <SelectItem value="Flat">Flat</SelectItem>
                  <SelectItem value="HMO Room">HMO Room</SelectItem>
                  <SelectItem value="Studio">Studio</SelectItem>
                  <SelectItem value="Commercial">Commercial</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-[#252B35]">Status</Label>
              <Select
                value={draftFilters.occupancyStatus}
                onValueChange={(v) =>
                  setDraftFilters((f) => ({ ...f, occupancyStatus: v }))
                }
              >
                <SelectTrigger aria-label="Filter by status" className="border-[#E5E7EB]">
                  <SelectValue placeholder="Any" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any Status</SelectItem>
                  <SelectItem value="Occupied">Occupied</SelectItem>
                  <SelectItem value="Available">Available</SelectItem>
                  <SelectItem value="Reserved">Reserved</SelectItem>
                  <SelectItem value="Under Maintenance">Under Maintenance</SelectItem>
                  <SelectItem value="Unavailable">Unavailable</SelectItem>
                  <SelectItem value="Incomplete">Incomplete</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-[#252B35]">Document Type</Label>
              <Select
                value={draftFilters.documentType}
                onValueChange={(v) => setDraftFilters((f) => ({ ...f, documentType: v }))}
              >
                <SelectTrigger aria-label="Filter by document type" className="border-[#E5E7EB]">
                  <SelectValue placeholder="Any" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any</SelectItem>
                  <SelectItem value="Gas Safety (CP12)">Gas Safety (CP12)</SelectItem>
                  <SelectItem value="EICR Electrical">EICR Electrical</SelectItem>
                  <SelectItem value="EPC Rating">EPC Rating</SelectItem>
                  <SelectItem value="HMO Licence">HMO Licence</SelectItem>
                  <SelectItem value="Fire Risk Assessment">Fire Risk Assessment</SelectItem>
                  <SelectItem value="Lease Agreement">Lease Agreement</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2.5 text-sm font-medium text-[#252B35] cursor-pointer">
                <Checkbox
                  checked={draftFilters.hasRepair}
                  onCheckedChange={(checked) =>
                    setDraftFilters((f) => ({ ...f, hasRepair: Boolean(checked) }))
                  }
                />
                <span>Has Repair</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-[#252B35] cursor-pointer">
                <Checkbox
                  checked={draftFilters.hasComplaint}
                  onCheckedChange={(checked) =>
                    setDraftFilters((f) => ({ ...f, hasComplaint: Boolean(checked) }))
                  }
                />
                <span>Has Emergency / Complaint</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-[#252B35] cursor-pointer">
                <Checkbox
                  checked={draftFilters.needsReviewOnly}
                  onCheckedChange={(checked) =>
                    setDraftFilters((f) => ({ ...f, needsReviewOnly: Boolean(checked) }))
                  }
                />
                <span>Needs Migration Review</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-uprn" className="text-sm font-semibold text-[#252B35]">
                UDPRN / UPRN (Optional)
              </Label>
              <Input
                id="filter-uprn"
                placeholder="Enter UPRN..."
                value={draftFilters.uprn}
                onChange={(e) => setDraftFilters((f) => ({ ...f, uprn: e.target.value }))}
                className="border-[#E5E7EB] bg-white text-[#252B35]"
              />
            </div>

            <div className="space-y-2 pt-2">
              <Button type="submit" variant="gold" className="w-full h-10 font-semibold">
                Update Results
              </Button>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-9 text-xs font-medium"
                  onClick={() => {
                    setDraftFilters(DEFAULT_FILTERS);
                    setAppliedFilters(DEFAULT_FILTERS);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear Filters
                </Button>
              )}
            </div>
          </form>
        </Card>

        {/* Right Portfolio Table Card */}
        <Card className="min-w-0 border-[#E5E7EB] bg-white p-5 sm:p-6 shadow-xs">
          <div className="mb-4 flex flex-col gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center sm:justify-between">
            {/* Portfolio Status Tabs */}
            <div
              role="tablist"
              aria-label="Property portfolio status"
              className="tabs-scroll-row gap-2"
            >
              {(
                [
                  { id: "All", label: `All Records (${tabCounts.All})` },
                  { id: "Active", label: `Active (${tabCounts.Active})` },
                  { id: "Incomplete", label: `Incomplete (${tabCounts.Incomplete})` },
                  { id: "Archived", label: `Archived (${tabCounts.Archived})` },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "shrink-0 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap",
                      selected
                        ? "bg-[#102541] text-white shadow-xs"
                        : "bg-[#F5F1E9] text-[#252B35] hover:bg-[#EAE2D3]"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="w-full sm:w-52 shrink-0">
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger aria-label="Sort properties" className="border-[#E5E7EB] bg-white">
                  <SelectValue placeholder="Sort By" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="code-asc">Sort: Code (A–Z)</SelectItem>
                  <SelectItem value="address-asc">Sort: Street & Room</SelectItem>
                  <SelectItem value="title-asc">Sort: Full Label</SelectItem>
                  <SelectItem value="rent-desc">Sort: Highest Target Rent</SelectItem>
                  <SelectItem value="updated-desc">Sort: Recently Updated</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
            <span>
              Showing{" "}
              <strong className="font-semibold text-[#252B35]">{filteredRows.length}</strong> of{" "}
              <strong className="font-semibold text-[#252B35]">{visibleProperties.length}</strong>{" "}
              provisional rentable {visibleProperties.length === 1 ? "record" : "records"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {effectiveAppliedBuildingGroupId !== "any" &&
                effectiveAppliedBuildingGroupId !== "standalone" && (
                  <Link
                    href={`/properties/${
                      buildingGroupById.get(effectiveAppliedBuildingGroupId)?.legacyPropertyId ??
                      effectiveAppliedBuildingGroupId
                    }`}
                    className="inline-flex items-center gap-1 rounded-full border border-[#102541]/20 bg-[#F5F1E9] px-2.5 py-0.5 font-semibold text-[#102541] hover:border-[#B8955C]"
                  >
                    <Building2 className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                    Open Building Overview
                  </Link>
                )}
              {hasActiveFilters && (
                <span className="rounded-full bg-[#F7EFE1] px-2.5 py-0.5 font-medium text-[#8E6F3E]">
                  Filters active
                </span>
              )}
            </div>
          </div>

          <DataTable
            data={filteredRows}
            columns={columns}
            caption="Canonical rentable properties directory"
            pageSize={10}
            isLoading={loading}
            error={error}
            onRetry={loadData}
            emptyTitle="No matching rentable properties"
            emptyDescription="Adjust the left filter panel or switch status tabs to see properties."
          />
        </Card>
      </div>

      {/* Add Property Modal — One record per rentable address + Auto Code + Key Link + Document Attachments */}
      {canWriteProperties && (
        <Dialog
          open={isAddModalOpen}
          onOpenChange={(open) => {
            if (open && !canWriteProperties) return;
            setAddOpen(open);
            if (!open) setAddError(null);
          }}
        >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add New Rentable Property</DialogTitle>
            <DialogDescription>
              Create one independent record for a house, flat, HMO room, or commercial unit.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddProperty} className="space-y-5">
            {/* Auto-generated Code & Linked Key preview */}
            <div className="space-y-1.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#6B7280]">Auto Property Code:</span>
                  <span className="rounded bg-[#102541] px-2 py-0.5 font-mono font-semibold text-white">
                    {nextCodePreview.code}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[#252B35]">
                  <KeyRound className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                  <span>
                    Linked Key: <strong className="font-mono">{nextCodePreview.linkedKeyTag}</strong>
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[#6B7280]">
                Generated automatically and linked to the Keys register (data model pending final confirmation with Swanand).
              </p>
            </div>

            {addError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {addError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="prop-type">Property Type</Label>
                <select
                  id="prop-type"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={addForm.propertyCategory}
                  onChange={(e) =>
                    setAddForm((f) => ({
                      ...f,
                      propertyCategory: e.target.value as PropertyCategory,
                    }))
                  }
                >
                  <option value="House">House</option>
                  <option value="Flat">Flat</option>
                  <option value="HMO Room">HMO Room</option>
                  <option value="Studio">Studio</option>
                  <option value="Commercial">Commercial</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-building">Shared Building (Optional)</Label>
                <select
                  id="prop-building"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={addForm.buildingGroupId}
                  onChange={(e) => handleSelectBuildingForNew(e.target.value)}
                >
                  <option value="standalone">Standalone Property</option>
                  {visibleBuildingGroups.map((bg) => (
                    <option key={bg.id} value={bg.id}>
                      {bg.name} ({bg.buildingType})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-unit-label">Room / Flat Identifier (Optional)</Label>
                <Input
                  id="prop-unit-label"
                  placeholder="e.g. Room 6, Flat 2B, Shop A"
                  value={addForm.unitLabel}
                  onChange={(e) => setAddForm((f) => ({ ...f, unitLabel: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-portfolio-status">Portfolio Status</Label>
                <select
                  id="prop-portfolio-status"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={addForm.portfolioStatus}
                  onChange={(e) =>
                    setAddForm((f) => ({
                      ...f,
                      portfolioStatus: e.target.value as PropertyPortfolioTabStatus,
                    }))
                  }
                >
                  <option value="Active">Active</option>
                  <option value="Incomplete">Incomplete (Onboarding Draft)</option>
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="prop-address">Street Address *</Label>
                <Input
                  id="prop-address"
                  placeholder="e.g. 18 Cheshunt Road"
                  value={addForm.addressLine1}
                  onChange={(e) => setAddForm((f) => ({ ...f, addressLine1: e.target.value }))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-city">City / Borough *</Label>
                <Input
                  id="prop-city"
                  value={addForm.city}
                  onChange={(e) => setAddForm((f) => ({ ...f, city: e.target.value }))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-postcode">Postcode *</Label>
                <Input
                  id="prop-postcode"
                  placeholder="E7 8JD"
                  value={addForm.postcode}
                  onChange={(e) => setAddForm((f) => ({ ...f, postcode: e.target.value }))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-uprn">UDPRN / UPRN (Optional)</Label>
                <Input
                  id="prop-uprn"
                  placeholder="Optional — may be shared across rooms"
                  value={addForm.uprn}
                  onChange={(e) => setAddForm((f) => ({ ...f, uprn: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-branch">Branch</Label>
                <select
                  id="prop-branch"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={effectiveAddBranchId}
                  onChange={(e) => setAddForm((f) => ({ ...f, branchId: e.target.value }))}
                  disabled={accessibleBranches.length <= 1}
                >
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {getBranchDisplayName(b.id, b.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-floor">Floor (Optional)</Label>
                <Input
                  id="prop-floor"
                  placeholder="e.g. 1st Floor"
                  value={addForm.floor}
                  onChange={(e) => setAddForm((f) => ({ ...f, floor: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-layout">Room Layout (Optional)</Label>
                <Input
                  id="prop-layout"
                  placeholder="e.g. En-suite Room, 2-Bed Flat"
                  value={addForm.roomLayout}
                  onChange={(e) => setAddForm((f) => ({ ...f, roomLayout: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-beds">Bedrooms (Optional)</Label>
                <Input
                  id="prop-beds"
                  type="number"
                  min={0}
                  max={20}
                  placeholder="Leave blank if N/A"
                  value={addForm.bedrooms}
                  onChange={(e) => setAddForm((f) => ({ ...f, bedrooms: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-baths">Bathrooms (Optional)</Label>
                <Input
                  id="prop-baths"
                  type="number"
                  min={0}
                  max={10}
                  placeholder="Leave blank if N/A"
                  value={addForm.bathrooms}
                  onChange={(e) => setAddForm((f) => ({ ...f, bathrooms: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-landlord">Landlord (Optional)</Label>
                <select
                  id="prop-landlord"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={addForm.landlordId}
                  onChange={(e) => setAddForm((f) => ({ ...f, landlordId: e.target.value }))}
                >
                  <option value="unassigned">Unassigned (Onboarding)</option>
                  {landlords.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prop-rent">Monthly Target Rent (£, Optional)</Label>
                <Input
                  id="prop-rent"
                  type="number"
                  min={0}
                  placeholder="Leave blank if incomplete"
                  value={addForm.targetRent}
                  onChange={(e) => setAddForm((f) => ({ ...f, targetRent: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="prop-area">Area / Neighbourhood (Optional)</Label>
                <Input
                  id="prop-area"
                  placeholder="e.g. Forest Gate, Islington"
                  value={addForm.area}
                  onChange={(e) => setAddForm((f) => ({ ...f, area: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="prop-note">Property Note (Optional)</Label>
                <Textarea
                  id="prop-note"
                  placeholder="Key characteristics or onboarding notes..."
                  value={addForm.note}
                  onChange={(e) => setAddForm((f) => ({ ...f, note: e.target.value }))}
                />
              </div>
            </div>

            {/* Attach Documents During Property Creation (Client Confirmed Requirement) */}
            <div className="space-y-3 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4]/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#102541]">
                    Attach Initial Documents (Optional)
                  </h3>
                  <p className="text-xs text-[#6B7280]">
                    Attach certificates, contracts, or onboarding files while creating this property.
                  </p>
                </div>
                <select
                  aria-label="Initial document category"
                  className="h-9 rounded-lg border border-[#DCD6CC] bg-white px-2.5 text-xs"
                  value={pendingDocCategory}
                  onChange={(e) =>
                    setPendingDocCategory(e.target.value as DocumentFile["category"])
                  }
                >
                  <option value="Compliance Certificate">Compliance Certificate</option>
                  <option value="Landlord Contract">Landlord Contract</option>
                  <option value="Lease Agreement">Lease Agreement</option>
                  <option value="Inspection Report">Inspection Report</option>
                  <option value="Invoice">Invoice</option>
                </select>
              </div>

              <FileUpload
                selectedFile={pendingFile}
                onFileSelect={setPendingFile}
                label="Click to select a document or drag and drop"
                helperText="PDF, DOCX, XLSX, PNG or JPG (stored in frontend session preview)"
              />

              {pendingFile && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAttachPendingFile}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add to Attachment List
                  </Button>
                </div>
              )}

              {attachedDocs.length > 0 && (
                <ul className="space-y-1.5">
                  {attachedDocs.map((doc, idx) => (
                    <li
                      key={`${doc.name}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 shrink-0 text-[#B8955C]" aria-hidden="true" />
                        <span className="truncate font-medium text-[#102541]">{doc.name}</span>
                        <span className="rounded bg-[#F5F1E9] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                          {doc.category}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachedDocs((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${doc.name}`}
                        className="rounded p-1 text-[#6B7280] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Save Property"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}

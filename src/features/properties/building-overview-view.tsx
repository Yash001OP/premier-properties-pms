"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  Eye,
  MapPin,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/state-views";
import { RoleGuard } from "@/components/shared/role-guard";
import { BranchAccessRestricted } from "@/components/shared/branch-access-restricted";
import { useBranch } from "@/hooks/use-branch";
import { canonicalPropertiesService } from "@/services/api";
import type { DataProvenance, RentableProperty } from "@/types/entities";
import { cn } from "@/lib/utils";
import { getBranchDisplayName } from "@/lib/branch-display";

function formatGBP(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatProvenanceLabel(provenance: DataProvenance): {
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
        label: "Derived Slot",
        className: "bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]",
      };
    case "helper_generated_demo":
      return {
        label: "Demo Sample",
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

interface BuildingOverviewViewProps {
  buildingGroupId: string;
  requestedId: string;
}

export function BuildingOverviewView({
  buildingGroupId,
  requestedId,
}: BuildingOverviewViewProps) {
  return (
    <RoleGuard requiredPermission="properties:view">
      <BuildingOverviewContent
        buildingGroupId={buildingGroupId}
        requestedId={requestedId}
      />
    </RoleGuard>
  );
}

function BuildingOverviewContent({
  buildingGroupId,
  requestedId,
}: BuildingOverviewViewProps) {
  const { canAccessBranch } = useBranch();
  const data = useMemo(() => {
    const properties = canonicalPropertiesService.getBuildingPropertiesSync(buildingGroupId);
    const derived = canonicalPropertiesService.deriveBuildingMetricsSync(buildingGroupId);

    const rows = properties.map((property) => ({
      property,
      // Strictly source-only (default includeSessionPreview: false) for the "Verified Tenant" column
      derived: canonicalPropertiesService.derivePropertyMetricsSync(property.id),
      // Operational opt-in solely to surface temporary session-preview provenance indicator
      operationalDerived: canonicalPropertiesService.derivePropertyMetricsSync(property.id, {
        includeSessionPreview: true,
      }),
    }));

    return { properties, rows, derived };
  }, [buildingGroupId]);

  const [buildingGroup, setBuildingGroup] = React.useState<
    Awaited<ReturnType<typeof canonicalPropertiesService.getBuildingGroupById>>
  >(null);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    canonicalPropertiesService
      .getBuildingGroupById(buildingGroupId)
      .then((bg) => {
        if (!active) return;
        setBuildingGroup(bg);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [buildingGroupId]);

  if (!loaded) {
    return (
      <Card className="p-6 text-sm text-[#6B7280]">Loading building overview...</Card>
    );
  }

  if (!buildingGroup) {
    return (
      <ErrorState
        title="Building not found"
        description="The requested building group does not exist in the canonical dataset."
      />
    );
  }

  if (!canAccessBranch(buildingGroup.branchId)) {
    return <BranchAccessRestricted resourceType="building" />;
  }

  const { rows, derived } = data;
  const derivedSlotCount = rows.filter(
    (r) => r.property.provenance === "derived_from_parent_unit_count"
  ).length;
  const confirmedSourceCount = rows.length - derivedSlotCount;

  const renderPropertyReviewPill = (property: RentableProperty) => {
    if (property.reviewStatus === "contradictory_requires_review") {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[11px] font-semibold text-[#B91C1C]">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          Conflict
        </span>
      );
    }
    if (
      property.unresolvedIssues.some((i) => i.toLowerCase().includes("possible duplicate"))
    ) {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-[11px] font-semibold text-[#B45309]">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          Possible Duplicate
        </span>
      );
    }
    const prov = formatProvenanceLabel(property.provenance);
    return (
      <span
        className={cn(
          "inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium",
          prov.className
        )}
      >
        {prov.label}
      </span>
    );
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
        <span className="text-[#8A8F98]">/</span>
        <span className="font-semibold text-[#102541]">Building Overview</span>
        <span className="text-[#8A8F98]">/</span>
        <span className="font-mono text-xs text-[#6B7280]">{buildingGroup.code}</span>
      </nav>

      {/* Hero Summary Card */}
      <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#102541] px-2.5 py-1 text-xs font-semibold text-white">
                <Building2 className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                Building Overview
              </span>
              <span className="rounded-md border border-[#E5E0D8] bg-[#FAF8F4] px-2.5 py-1 text-xs font-semibold text-[#102541]">
                {buildingGroup.buildingType}
              </span>
              <span className="font-mono text-xs font-semibold text-[#6B7280]">
                {buildingGroup.code}
              </span>
              {buildingGroup.legacyPropertyId && (
                <span className="rounded bg-[#F3F4F6] px-2 py-0.5 font-mono text-[11px] text-[#4B5563]">
                  Legacy ID: {buildingGroup.legacyPropertyId}
                </span>
              )}
              {requestedId !== buildingGroup.id && requestedId === buildingGroup.legacyPropertyId && (
                <span className="rounded bg-[#F7EFE1] px-2 py-0.5 text-[11px] font-medium text-[#8E6F3E]">
                  Opened via legacy building route
                </span>
              )}
            </div>

            <h1 className="text-xl font-bold tracking-tight text-[#102541] sm:text-2xl">
              {buildingGroup.name}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B7280]">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                {getBranchDisplayName(buildingGroup.branchId, buildingGroup.branchName)}
              </span>
              <span>UPRN: {buildingGroup.address.uprn ?? "— (Optional)"}</span>
              <span>Landlord: {buildingGroup.landlordName ?? "— (Unassigned)"}</span>
              <span>
                Management:{" "}
                <strong className="font-medium text-[#252B35]">
                  {buildingGroup.managementMode === "per_unit"
                    ? "Individual rentable records"
                    : "Configurable (unconfirmed)"}
                </strong>
              </span>
            </div>

            {buildingGroup.note && (
              <p className="text-xs text-[#5C5346]">{buildingGroup.note}</p>
            )}
          </div>

          <div className="rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2.5 text-xs text-[#5C5346] lg:max-w-xs">
            <p className="font-semibold text-[#102541]">One Record per Rentable Address</p>
            <p className="mt-1">
              Each room or flat below is an independent property record with its own code and
              details page. Whole-block and commercial handling remain configurable pending client
              confirmation.
            </p>
          </div>
        </div>
      </Card>

      {/* Unresolved Building Issues / Duplicate Warning Banner */}
      {buildingGroup.unresolvedIssues.length > 0 && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#92400E]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-[#78350F]">
                Unresolved Migration Notes — Preserved Without Silent Merging
              </p>
              <ul className="list-disc space-y-1 pl-4">
                {buildingGroup.unresolvedIssues.map((issue, idx) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Provisional Building KPI Roll-up */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="border-[#E5E7EB] bg-white p-4">
          <p className="text-xs font-medium text-[#6B7280]">Provisional Rentable Records</p>
          <p className="mt-1 text-2xl font-bold text-[#102541] tabular-nums">
            {derived.provisionalPropertyCount}
          </p>
          <p className="mt-1 text-[11px] text-[#6B7280]">
            {derivedSlotCount > 0
              ? `${confirmedSourceCount} source-backed · ${derivedSlotCount} derived HMO ${
                  derivedSlotCount === 1 ? "slot" : "slots"
                } pending physical confirmation`
              : derived.possibleDuplicateFlag
                ? "Includes preserved possible duplicates"
                : "Individual rooms / flats in this building"}
          </p>
        </Card>

        <Card className="border-[#E5E7EB] bg-white p-4">
          <p className="text-xs font-medium text-[#6B7280]">Occupancy Snapshot</p>
          <p className="mt-1 text-lg font-bold text-[#102541]">
            {derived.occupiedCount} Occupied · {derived.availableCount} Available
          </p>
          <p className="mt-1 text-[11px] text-[#6B7280]">
            {derived.underMaintenanceCount} Maintenance · {derived.otherStatusCount} Other /
            Incomplete
          </p>
        </Card>
      </div>

      {/* Associated Rentable Properties Table */}
      <Card className="border-[#E5E7EB] bg-white p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#102541]">
              Associated Rentable Properties ({rows.length} provisional)
            </h2>
            <p className="text-xs text-[#6B7280]">
              Select any individual room or flat to open its own Property Details page.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E5E7EB] bg-[#FAF8F4] text-xs font-semibold uppercase tracking-wide text-[#5C5346]">
              <tr>
                <th className="px-4 py-3">Property Code</th>
                <th className="px-4 py-3">Room / Flat</th>
                <th className="px-4 py-3">Type &amp; Layout</th>
                <th className="px-4 py-3">Target Rent</th>
                <th className="px-4 py-3">Verified Tenant</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Provenance / Review</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {rows.map(({ property, derived: propDerived, operationalDerived }) => (
                <tr key={property.id} className="hover:bg-[#FAF8F4]/70">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#102541] whitespace-nowrap">
                    {property.code}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#102541]">
                      {property.address.unitLabel ?? property.title}
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Legacy:{" "}
                      {property.legacyRefs.legacyUnitId ??
                        property.legacyRefs.legacyPropertyId ??
                        property.legacyRefs.originalRecordId}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#252B35]">
                    <div className="font-medium">{property.propertyCategory}</div>
                    <div className="text-[#6B7280]">
                      {[property.floor, property.roomLayout].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-[#102541] tabular-nums whitespace-nowrap">
                    {formatGBP(property.targetRent)}
                    {property.targetRent != null ? "/mo" : ""}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#252B35]">
                    {propDerived.hasContradictoryData ? (
                      <span className="font-medium text-[#B91C1C]">
                        Conflict — see property details
                      </span>
                    ) : (
                      propDerived.activeTenantName ?? <span className="text-[#6B7280]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={property.occupancyStatus} variant="pill" showDot />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      {renderPropertyReviewPill(property)}
                      {operationalDerived.hasSessionPreviewRecords &&
                        property.provenance !== "session_preview" && (
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold",
                              formatProvenanceLabel("session_preview").className
                            )}
                          >
                            {formatProvenanceLabel("session_preview").label}
                          </span>
                        )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/properties/${property.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#102541] transition-colors hover:border-[#B8955C] hover:bg-[#FAF8F4] whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                      Property Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

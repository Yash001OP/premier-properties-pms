"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Building2, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BranchAccessRestricted } from "@/components/shared/branch-access-restricted";
import { RoleGuard } from "@/components/shared/role-guard";
import { ErrorState } from "@/components/shared/state-views";
import { BuildingOverviewView } from "@/features/properties/building-overview-view";
import { PropertyDetailsView } from "@/features/properties/property-details-view";
import { UnitDetailsProvider } from "@/features/units/context/unit-details-context";
import {
  UnitDetailsHeader,
  UnitDetailsTabs,
} from "@/features/units/details/unit-details-shell";
import { INITIAL_UNITS_LIST } from "@/features/units/data/units-module-data";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { canonicalPropertiesService } from "@/services/api";
import type { BuildingGroup, RentableProperty } from "@/types/entities";

interface UnitRouteGateProps {
  unitId: string;
  children: React.ReactNode;
}

/**
 * Canonical route-resolution, RBAC, and branch-access gate for `/units/[unitId]`.
 *
 * - Eliminates the silent `unit-1` fallback in legacy `UnitDetailsProvider`.
 * - Routes canonical property IDs (`prop-006-r1`, `prop-u001`, `prop-002`) and
 *   unambiguous legacy unit IDs (`unit-1`..`unit-25`, `unit-01`..`unit-09`) to
 *   canonical `PropertyDetailsView` (which enforces `properties:view` + branch scope).
 * - Routes building IDs (`bldg-*`, `prop-001`, `prop-006`, `prop-011`) to
 *   canonical `BuildingOverviewView`.
 * - Surfaces an explicit disambiguation screen for ambiguous legacy references
 *   (e.g. `U-001A`) and a clean Not Found state for unknown IDs.
 */
export function UnitRouteGate({ unitId, children }: UnitRouteGateProps) {
  return (
    <RoleGuard requiredPermission="units:view">
      <UnitRouteGateContent unitId={unitId}>{children}</UnitRouteGateContent>
    </RoleGuard>
  );
}

function UnitRouteGateContent({ unitId, children }: UnitRouteGateProps) {
  const { can } = usePermissions();
  const { canAccessBranch } = useBranch();
  const canViewProperties = can("properties:view");

  const resolution = useMemo(
    () => canonicalPropertiesService.resolveUnitsRouteTargetSync(unitId),
    [unitId]
  );

  const [resolvedProperty, setResolvedProperty] = useState<RentableProperty | null>(null);
  const [resolvedBuilding, setResolvedBuilding] = useState<BuildingGroup | null>(null);
  const [metaLoaded, setMetaLoaded] = useState(
    resolution.kind === "not_found" ||
      (resolution.kind === "ambiguous_legacy_ref" && !resolution.buildingGroupId)
  );

  useEffect(() => {
    let active = true;

    if (resolution.kind === "property") {
      canonicalPropertiesService
        .getPropertyById(resolution.propertyId)
        .then((prop) => {
          if (active) setResolvedProperty(prop);
        })
        .finally(() => {
          if (active) setMetaLoaded(true);
        });
    } else if (resolution.kind === "building_group") {
      canonicalPropertiesService
        .getBuildingGroupById(resolution.buildingGroupId)
        .then((bg) => {
          if (active) setResolvedBuilding(bg);
        })
        .finally(() => {
          if (active) setMetaLoaded(true);
        });
    } else if (resolution.kind === "ambiguous_legacy_ref" && resolution.buildingGroupId) {
      canonicalPropertiesService
        .getBuildingGroupById(resolution.buildingGroupId)
        .then((bg) => {
          if (active) setResolvedBuilding(bg);
        })
        .finally(() => {
          if (active) setMetaLoaded(true);
        });
    }

    return () => {
      active = false;
    };
  }, [resolution]);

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
          title="Unit or property not found"
          description={`No canonical rentable property or legacy unit record matches "${unitId}".`}
        />
      </div>
    );
  }

  if (!metaLoaded) {
    return <Card className="p-6 text-sm text-[#6B7280]">Resolving unit record…</Card>;
  }

  if (resolution.kind === "ambiguous_legacy_ref") {
    const canViewParentBuilding =
      canViewProperties &&
      resolvedBuilding !== null &&
      canAccessBranch(resolvedBuilding.branchId);

    return (
      <div className="space-y-4">
        <Link
          href="/properties"
          className="inline-flex items-center gap-1 text-sm font-medium text-[#6B7280] hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to Properties
        </Link>
        <Card className="mx-auto max-w-2xl border-[#FDE68A] bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFFBEB] text-[#D97706]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-lg font-bold text-[#102541]">
                Ambiguous Legacy Reference ({resolution.requestedId})
              </h1>
              <p className="text-sm text-[#5C5346]">{resolution.reason}</p>
              <p className="text-xs text-[#6B7280]">
                To avoid opening an unrelated property, this reference is not automatically
                redirected. Open the parent building overview or return to Properties
                to select the exact rentable property record.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {canViewParentBuilding && resolvedBuilding && (
                  <Button asChild size="sm">
                    <Link href={`/properties/${resolvedBuilding.id}`}>
                      <Building2 className="h-4 w-4" aria-hidden="true" />
                      Open Building Overview ({resolvedBuilding.code})
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link href="/properties">Return to Properties</Link>
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (resolution.kind === "building_group") {
    if (!resolvedBuilding) {
      return (
        <ErrorState
          title="Building not found"
          description={`Building "${resolution.buildingGroupId}" could not be loaded.`}
        />
      );
    }
    if (!canAccessBranch(resolvedBuilding.branchId)) {
      return <BranchAccessRestricted resourceType="building" />;
    }
    return (
      <BuildingOverviewView
        buildingGroupId={resolution.buildingGroupId}
        requestedId={unitId}
      />
    );
  }

  // resolution.kind === "property"
  if (!resolvedProperty) {
    return (
      <ErrorState
        title="Property not found"
        description={`Canonical property "${resolution.propertyId}" could not be loaded.`}
      />
    );
  }

  if (!canAccessBranch(resolvedProperty.branchId)) {
    return <BranchAccessRestricted resourceType="property" />;
  }

  if (canViewProperties) {
    return <PropertyDetailsView propertyId={resolution.propertyId} />;
  }

  // Fallback only if a role has units:view without properties:view AND the exact legacy unit exists
  const exactLegacyUnit = INITIAL_UNITS_LIST.find((u) => u.id === unitId);
  if (!exactLegacyUnit) {
    return (
      <ErrorState
        title="Property view access required"
        description="Your current role does not include access to canonical property details."
      />
    );
  }

  return (
    <UnitDetailsProvider unitId={exactLegacyUnit.id}>
      <div className="space-y-5">
        <UnitDetailsHeader />
        <UnitDetailsTabs unitId={exactLegacyUnit.id} />
        {children}
      </div>
    </UnitDetailsProvider>
  );
}

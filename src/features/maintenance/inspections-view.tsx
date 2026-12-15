"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardPlus,
  Eye,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { ModuleRouteTabs } from "@/components/navigation/module-tabs";
import {
  MultiPhotoUpload,
  type StagedPhotoItem,
} from "@/components/forms/multi-photo-upload";
import { StatusBadge } from "@/components/shared/status-badge";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import { DataTable, type DataTableColumn } from "@/components/tables/data-table";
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
import { MAINTENANCE_TABS } from "@/features/maintenance/maintenance-jobs-view";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { inspectionsService, propertiesService, unitsService } from "@/services/api";
import type {
  Inspection,
  InspectionReportedIssue,
  Property,
  Unit,
} from "@/types/entities";
import { cn, formatDate } from "@/lib/utils";
import { getBranchDisplayName } from "@/lib/branch-display";

type InspectionFilterTab = "all" | "staff" | "questionnaire";

const STAFF_INSPECTION_SUBTYPES = new Set<Inspection["type"]>([
  "Routine Quarterly",
  "Move-In Inventory",
  "Move-Out Check",
  "HMO Safety",
  "Mid-Term",
]);

function isStaffInspection(item: Inspection): boolean {
  return STAFF_INSPECTION_SUBTYPES.has(item.type);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

interface LogIssueDraft {
  id: string;
  description: string;
}

interface LogInspectionFormState {
  propertyId: string;
  unitCode: string;
  type: Inspection["type"];
  inspectorName: string;
  inspectionDate: string;
  observations: string;
}

function createInitialLogForm(): LogInspectionFormState {
  return {
    propertyId: "",
    unitCode: "",
    type: "Routine Quarterly",
    inspectorName: "Daniel Okafor",
    inspectionDate: todayIsoDate(),
    observations: "",
  };
}

export function InspectionsView() {
  return (
    <RoleGuard requiredPermission="inspections:view">
      <InspectionsViewContent />
    </RoleGuard>
  );
}

function InspectionsViewContent() {
  const searchParams = useSearchParams();
  const { activeBranchId, hasBranchAssignment, canAccessBranch } = useBranch();
  const { can } = usePermissions();
  const canWriteInspections = can("inspections:write");
  const reviewParam = searchParams.get("review");
  const [dismissedReviewParam, setDismissedReviewParam] = useState<string | null>(null);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<InspectionFilterTab>("all");
  const [manualReviewItem, setManualReviewItem] = useState<Inspection | null>(null);
  const [addOpen, setAddOpen] = useState(
    () => searchParams.get("action") === "new" && canWriteInspections
  );

  // Manual Log Inspection dialog state
  const [logOpen, setLogOpen] = useState(false);
  const [logForm, setLogForm] = useState<LogInspectionFormState>(createInitialLogForm);
  const [logIssues, setLogIssues] = useState<LogIssueDraft[]>([]);
  const [logPhotos, setLogPhotos] = useState<StagedPhotoItem[]>([]);
  const [logPhotoError, setLogPhotoError] = useState<string | null>(null);
  const [logFormError, setLogFormError] = useState<string | null>(null);
  const [isSavingLog, setIsSavingLog] = useState(false);
  const issueSeqRef = useRef(0);

  const [formState, setFormState] = useState({
    propertyId: "prop-001",
    type: "Routine Quarterly" as Inspection["type"],
    inspectorName: "Daniel Okafor",
    scheduledDate: "2026-12-18",
    summary: "",
  });

  useEffect(() => {
    let active = true;
    if (!hasBranchAssignment || !activeBranchId) {
      return () => {
        active = false;
      };
    }
    Promise.all([
      inspectionsService.list(activeBranchId),
      propertiesService.list(activeBranchId),
      unitsService.list(activeBranchId),
    ])
      .then(([ins, props, unitList]) => {
        if (!active) return;
        const scopedIns = ins.filter((item) => canAccessBranch(item.branchId));
        const scopedProps = props.filter((p) => canAccessBranch(p.branchId));
        const scopedUnits = unitList.filter((u) => canAccessBranch(u.branchId));
        setInspections(scopedIns);
        setProperties(scopedProps);
        setUnits(scopedUnits);
        if (scopedProps[0]) setFormState((f) => ({ ...f, propertyId: scopedProps[0].id }));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, hasBranchAssignment, canAccessBranch]);

  const scopedInspections = useMemo(
    () =>
      hasBranchAssignment && activeBranchId
        ? inspections.filter((item) => canAccessBranch(item.branchId))
        : [],
    [inspections, hasBranchAssignment, activeBranchId, canAccessBranch]
  );

  const scopedProperties = useMemo(
    () =>
      hasBranchAssignment && activeBranchId
        ? properties.filter((p) => canAccessBranch(p.branchId))
        : [],
    [properties, hasBranchAssignment, activeBranchId, canAccessBranch]
  );

  const scopedUnits = useMemo(
    () =>
      hasBranchAssignment && activeBranchId
        ? units.filter((u) => canAccessBranch(u.branchId))
        : [],
    [units, hasBranchAssignment, activeBranchId, canAccessBranch]
  );

  const isTableLoading = hasBranchAssignment && activeBranchId ? loading : false;

  // Derive auto-opened Review Dialog for `?review=<inspectionId>` strictly within branch-scoped records
  const reviewItem = useMemo(() => {
    if (manualReviewItem) return manualReviewItem;
    if (!reviewParam || dismissedReviewParam === reviewParam) return null;
    const normalized = reviewParam.trim().toLowerCase();
    return (
      scopedInspections.find(
        (item) =>
          item.id.toLowerCase() === normalized ||
          item.reference.toLowerCase() === normalized
      ) ?? null
    );
  }, [manualReviewItem, reviewParam, dismissedReviewParam, scopedInspections]);

  const handleCloseReview = () => {
    setManualReviewItem(null);
    if (reviewParam) setDismissedReviewParam(reviewParam);
  };

  const unitsForSelectedLogProperty = useMemo(
    () =>
      logForm.propertyId
        ? scopedUnits.filter((u) => u.propertyId === logForm.propertyId)
        : [],
    [scopedUnits, logForm.propertyId]
  );

  const resetLogDialogState = useCallback((revokePreviewUrls: boolean) => {
    if (revokePreviewUrls) {
      setLogPhotos((prev) => {
        for (const photo of prev) {
          if (photo.previewUrl.startsWith("blob:")) {
            URL.revokeObjectURL(photo.previewUrl);
          }
        }
        return [];
      });
    } else {
      setLogPhotos([]);
    }
    setLogForm(createInitialLogForm());
    setLogIssues([]);
    setLogPhotoError(null);
    setLogFormError(null);
  }, []);

  const handleOpenLogDialog = () => {
    resetLogDialogState(true);
    setLogOpen(true);
  };

  const handleLogDialogOpenChange = (open: boolean) => {
    if (!open) {
      resetLogDialogState(true);
    }
    setLogOpen(open);
  };

  const handleAddIssueRow = () => {
    issueSeqRef.current += 1;
    setLogIssues((prev) => [
      ...prev,
      { id: `draft-issue-${Date.now()}-${issueSeqRef.current}`, description: "" },
    ]);
  };

  const handleIssueChange = (id: string, description: string) => {
    setLogIssues((prev) =>
      prev.map((item) => (item.id === id ? { ...item, description } : item))
    );
  };

  const handleRemoveIssueRow = (id: string) => {
    setLogIssues((prev) => prev.filter((item) => item.id !== id));
  };

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteInspections) return;
    setLogFormError(null);

    const selectedProperty = scopedProperties.find((p) => p.id === logForm.propertyId);
    if (!selectedProperty) {
      setLogFormError("Please select a valid property.");
      return;
    }

    const cleanInspector = logForm.inspectorName.trim();
    if (cleanInspector.length < 2) {
      setLogFormError("Please enter the inspector name.");
      return;
    }

    if (!logForm.inspectionDate) {
      setLogFormError("Please enter the actual inspection date.");
      return;
    }

    const cleanObservations = logForm.observations.trim();
    if (cleanObservations.length < 3) {
      setLogFormError("Please enter inspection observations.");
      return;
    }

    let resolvedUnitCode: string | null = null;
    if (logForm.unitCode) {
      const matchedUnit = unitsForSelectedLogProperty.find(
        (u) => u.code === logForm.unitCode
      );
      if (!matchedUnit) {
        setLogFormError("Selected unit / room could not be resolved for this property.");
        return;
      }
      resolvedUnitCode = matchedUnit.code;
    }

    const reportedIssues: InspectionReportedIssue[] = logIssues
      .map((item) => item.description.trim())
      .filter((desc) => desc.length > 0)
      .map((description, idx) => ({
        id: `ins-issue-${Date.now()}-${idx + 1}`,
        description,
      }));

    const findingsCount = reportedIssues.length;
    const status: Inspection["status"] =
      findingsCount > 0 ? "Action Required" : "Completed";

    setIsSavingLog(true);
    try {
      const created = await inspectionsService.create({
        type: logForm.type,
        propertyId: selectedProperty.id,
        propertyTitle: selectedProperty.title,
        unitCode: resolvedUnitCode,
        branchId: selectedProperty.branchId,
        branchName: selectedProperty.branchName,
        inspectorName: cleanInspector,
        scheduledDate: logForm.inspectionDate,
        completedDate: logForm.inspectionDate,
        status,
        findingsCount,
        summary: cleanObservations,
        reportedIssues,
        photos:
          logPhotos.length > 0
            ? logPhotos.map(({ id, name, previewUrl, fileSize }) => ({
                id,
                name,
                previewUrl,
                fileSize,
              }))
            : undefined,
      });

      setInspections((prev) => [created, ...prev]);
      setLogOpen(false);
      resetLogDialogState(false);
      toast.success(`Inspection ${created.reference} logged as ${created.status}`);
    } finally {
      setIsSavingLog(false);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteInspections) return;
    const prop = scopedProperties.find((p) => p.id === formState.propertyId);
    if (!prop) {
      toast.error("Please select an accessible property.");
      return;
    }
    const created = await inspectionsService.create({
      type: formState.type,
      propertyId: prop.id,
      propertyTitle: prop.title,
      unitCode: null,
      branchId: prop.branchId,
      branchName: prop.branchName,
      inspectorName: formState.inspectorName,
      scheduledDate: formState.scheduledDate,
      completedDate: null,
      status: "Scheduled",
      findingsCount: 0,
      summary: formState.summary || "Routine inspection scheduled",
    });
    setInspections((prev) => [created, ...prev]);
    setAddOpen(false);
    setFormState((f) => ({ ...f, summary: "" }));
    toast.success(`Inspection ${created.reference} scheduled`);
  };

  const handleComplete = useCallback(async (item: Inspection) => {
    if (!canWriteInspections) return;
    const updated = await inspectionsService.updateStatus(item.id, "Completed");
    setInspections((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    setManualReviewItem((prev) => (prev?.id === updated.id ? updated : prev));
    toast.success(`${item.reference} marked as completed`);
  }, [canWriteInspections]);

  const tabCounts = useMemo(() => {
    const staff = scopedInspections.filter(isStaffInspection).length;
    return {
      all: scopedInspections.length,
      staff,
      questionnaire: 0,
    };
  }, [scopedInspections]);

  const filteredInspections = useMemo(() => {
    if (activeFilter === "staff") {
      return scopedInspections.filter(isStaffInspection);
    }
    if (activeFilter === "questionnaire") {
      // No tenant questionnaire submissions exist in the current dataset yet.
      return [];
    }
    return scopedInspections;
  }, [scopedInspections, activeFilter]);

  const columns = useMemo<DataTableColumn<Inspection>[]>(
    () => [
      {
        accessorKey: "reference",
        header: "Ref",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#0B1F3B] whitespace-nowrap">
            {row.original.reference}
          </span>
        ),
      },
      {
        id: "propertyTitle",
        accessorFn: (row) =>
          `${row.propertyTitle} ${row.unitCode ?? ""} ${getBranchDisplayName(row.branchId, row.branchName)}`,
        header: "Property",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="min-w-[180px]">
              <p className="font-semibold text-[#0B1F3B]">{item.propertyTitle}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#6B7280]">
                {item.unitCode && (
                  <span className="inline-flex items-center rounded border border-[#E5E0D8] bg-[#FAF8F4] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#102541]">
                    {item.unitCode}
                  </span>
                )}
                <span>{getBranchDisplayName(item.branchId, item.branchName)}</span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "type",
        header: "Inspection Type",
        cell: ({ row }) => {
          const item = row.original;
          const isStaff = isStaffInspection(item);
          return (
            <div className="whitespace-nowrap">
              {isStaff && (
                <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F8F9FB] px-2 py-0.5 text-[11px] font-semibold text-[#102541]">
                  Staff Inspection
                </span>
              )}
              <p className="mt-0.5 text-xs text-[#6B7280]">{item.type}</p>
            </div>
          );
        },
      },
      { accessorKey: "inspectorName", header: "Inspector" },
      {
        accessorKey: "scheduledDate",
        header: "Date",
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="font-medium text-[#252B35]">
              {formatDate(row.original.scheduledDate)}
            </span>
            {row.original.completedDate && (
              <p className="text-[11px] text-[#6B7280]">
                Completed {formatDate(row.original.completedDate)}
              </p>
            )}
          </div>
        ),
      },
      {
        accessorKey: "findingsCount",
        header: "Issues Found",
        cell: ({ row }) => {
          const count = row.original.findingsCount;
          if (count > 0) {
            return (
              <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-semibold text-[#B45309] tabular-nums whitespace-nowrap">
                {count} {count === 1 ? "issue" : "issues"}
              </span>
            );
          }
          return (
            <span className="text-xs font-medium text-[#6B7280] tabular-nums whitespace-nowrap">
              0 issues
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} showDot />,
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="inline-flex items-center gap-2 whitespace-nowrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setManualReviewItem(item)}
                aria-label={`Review inspection ${item.reference}`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Review
              </Button>
              {item.status !== "Completed" && (
                <PermissionGate permission="inspections:write">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleComplete(item)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Complete
                  </Button>
                </PermissionGate>
              )}
            </div>
          );
        },
      },
    ],
    [handleComplete]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inspections"
        subtitle="Schedule and track routine, move-in/move-out, and HMO safety inspections."
        icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
        actions={
          <PermissionGate permission="inspections:write">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={handleOpenLogDialog}>
                <ClipboardPlus className="h-4 w-4" aria-hidden="true" />
                Log Inspection
              </Button>
              <Button variant="gold" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Schedule Inspection
              </Button>
            </div>
          </PermissionGate>
        }
      />

      <ModuleRouteTabs items={MAINTENANCE_TABS} ariaLabel="Maintenance module sections" />

      <Card className="p-5">
        <DataTable
          data={filteredInspections}
          columns={columns}
          caption="Property inspections schedule"
          showSearch
          searchPlaceholder="Search inspection reference, property, unit, or inspector..."
          isLoading={isTableLoading}
          emptyTitle={
            activeFilter === "questionnaire"
              ? "No tenant questionnaire submissions yet"
              : "No inspections found"
          }
          emptyDescription={
            activeFilter === "questionnaire"
              ? "Tenant questionnaire submissions will appear here once tenants submit inspection questionnaires."
              : "Try adjusting your search criteria or schedule a new inspection."
          }
          emptyAction={
            activeFilter === "questionnaire" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveFilter("all")}
              >
                View All Inspections
              </Button>
            ) : undefined
          }
          toolbarLeft={
            <div
              role="tablist"
              aria-label="Filter inspections by source"
              className="tabs-scroll-row gap-1.5"
            >
              {(
                [
                  { id: "all", label: "All", count: tabCounts.all },
                  { id: "staff", label: "Staff Inspections", count: tabCounts.staff },
                  {
                    id: "questionnaire",
                    label: "Tenant Questionnaires",
                    count: tabCounts.questionnaire,
                  },
                ] as const
              ).map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveFilter(tab.id)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                      active
                        ? "bg-[#0B1F3B] text-white"
                        : "bg-[#F4EFE6] text-[#2F2F2F] hover:bg-[#EAE2D3]"
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums",
                        active ? "bg-white/20 text-white" : "bg-white/80 text-[#4B5563]"
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          }
        />
      </Card>

      {/* Read-Only Inspection Review Dialog */}
      <Dialog open={reviewItem !== null} onOpenChange={(open) => !open && handleCloseReview()}>
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto">
          {reviewItem && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                  <DialogTitle className="flex items-center gap-2 text-[#0B1F3B]">
                    <ClipboardCheck className="h-5 w-5 text-[#B08D57]" aria-hidden="true" />
                    <span>Inspection {reviewItem.reference}</span>
                  </DialogTitle>
                  <StatusBadge status={reviewItem.status} showDot />
                </div>
                <DialogDescription>
                  Read-only inspection record summary
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <dl className="divide-y divide-[#EFECE6] rounded-lg border border-[#E5E0D8] bg-[#FAF8F4]/50 px-4 py-1 text-sm">
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Reference</dt>
                    <dd className="font-mono text-xs font-semibold text-[#0B1F3B]">
                      {reviewItem.reference}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Property</dt>
                    <dd className="text-right font-medium text-[#111111]">
                      {reviewItem.propertyTitle}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Unit / Room Code</dt>
                    <dd className="text-right font-mono text-xs text-[#111111]">
                      {reviewItem.unitCode ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Branch</dt>
                    <dd className="text-right text-[#111111]">
                      {getBranchDisplayName(reviewItem.branchId, reviewItem.branchName)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Inspection Type</dt>
                    <dd className="text-right text-[#111111]">
                      {isStaffInspection(reviewItem)
                        ? `Staff Inspection — ${reviewItem.type}`
                        : reviewItem.type}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Inspector</dt>
                    <dd className="text-right text-[#111111]">{reviewItem.inspectorName}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Scheduled Date</dt>
                    <dd className="text-right text-[#111111]">
                      {formatDate(reviewItem.scheduledDate)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Completion Date</dt>
                    <dd className="text-right text-[#111111]">
                      {reviewItem.completedDate ? formatDate(reviewItem.completedDate) : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-[#6E6A63]">Issues Found</dt>
                    <dd className="text-right font-semibold text-[#111111] tabular-nums">
                      {reviewItem.findingsCount}{" "}
                      {reviewItem.findingsCount === 1 ? "issue" : "issues"}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-1.5 rounded-lg border border-[#E5E0D8] bg-white p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#6E6A63]">
                    Inspection Observations / Summary
                  </p>
                  <p className="whitespace-pre-line text-sm text-[#252B35]">
                    {reviewItem.summary?.trim() ? reviewItem.summary : "No summary recorded."}
                  </p>
                </div>

                {reviewItem.reportedIssues && reviewItem.reportedIssues.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB]/60 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#B45309]">
                      Identified Maintenance Issues ({reviewItem.reportedIssues.length})
                    </p>
                    <ul className="space-y-1.5 text-sm text-[#252B35]">
                      {reviewItem.reportedIssues.map((issue, idx) => (
                        <li
                          key={issue.id}
                          className="flex items-start gap-2 rounded-md border border-[#FDE68A]/70 bg-white px-3 py-2"
                        >
                          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7] text-[11px] font-semibold text-[#B45309]">
                            {idx + 1}
                          </span>
                          <span>{issue.description}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {reviewItem.photos && reviewItem.photos.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-[#E5E0D8] bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#6E6A63]">
                        Supporting Photos ({reviewItem.photos.length})
                      </p>
                      <span className="text-[11px] text-[#6B7280]">
                        Temporary session preview (not persisted)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {reviewItem.photos.map((photo) => (
                        <div
                          key={photo.id}
                          className="overflow-hidden rounded-lg border border-[#E5E0D8] bg-[#FAF8F4]"
                        >
                          <div className="aspect-[4/3] w-full bg-[#F5F1E9]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photo.previewUrl}
                              alt={photo.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="px-2 py-1.5">
                            <p
                              className="truncate text-[11px] font-medium text-[#0B1F3B]"
                              title={photo.name}
                            >
                              {photo.name}
                            </p>
                            {photo.fileSize && (
                              <p className="text-[10px] text-[#6B7280]">{photo.fileSize}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={handleCloseReview}>
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Log Completed Physical Inspection Dialog */}
      <Dialog open={logOpen} onOpenChange={handleLogDialogOpenChange}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#0B1F3B]">
              <ClipboardPlus className="h-5 w-5 text-[#B08D57]" aria-hidden="true" />
              <span>Log Property Inspection</span>
            </DialogTitle>
            <DialogDescription>
              Record observations, identified maintenance issues, and supporting photos after a
              physical property visit.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleLogSubmit} noValidate className="space-y-4">
            {/* Property & Unit / Room */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="log-prop">
                  Property <span className="text-[#DC2626]">*</span>
                </Label>
                <select
                  id="log-prop"
                  required
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#0B1F3B] focus:outline-none focus:ring-2 focus:ring-[#0B1F3B]/15"
                  value={logForm.propertyId}
                  onChange={(e) =>
                    setLogForm((f) => ({
                      ...f,
                      propertyId: e.target.value,
                      unitCode: "",
                    }))
                  }
                >
                  <option value="">Select a property...</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title} ({getBranchDisplayName(p.branchId, p.branchName)})
                    </option>
                  ))}
                </select>
              </div>

              {unitsForSelectedLogProperty.length > 0 && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="log-unit">Unit / Room (Optional)</Label>
                  <select
                    id="log-unit"
                    className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#0B1F3B] focus:outline-none focus:ring-2 focus:ring-[#0B1F3B]/15"
                    value={logForm.unitCode}
                    onChange={(e) =>
                      setLogForm((f) => ({ ...f, unitCode: e.target.value }))
                    }
                  >
                    <option value="">Whole Property / Communal</option>
                    {unitsForSelectedLogProperty.map((u) => (
                      <option key={u.id} value={u.code}>
                        {u.code} — {u.unitNumber} ({u.floor}, {u.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="log-type">
                  Inspection Type <span className="text-[#DC2626]">*</span>
                </Label>
                <select
                  id="log-type"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#0B1F3B] focus:outline-none focus:ring-2 focus:ring-[#0B1F3B]/15"
                  value={logForm.type}
                  onChange={(e) =>
                    setLogForm((f) => ({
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

              <div className="space-y-1.5">
                <Label htmlFor="log-date">
                  Actual Inspection Date <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="log-date"
                  type="date"
                  required
                  value={logForm.inspectionDate}
                  onChange={(e) =>
                    setLogForm((f) => ({ ...f, inspectionDate: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="log-inspector">
                  Inspector Name <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="log-inspector"
                  required
                  placeholder="Enter staff inspector name"
                  value={logForm.inspectorName}
                  onChange={(e) =>
                    setLogForm((f) => ({ ...f, inspectorName: e.target.value }))
                  }
                />
              </div>
            </div>

            {/* Inspection Observations */}
            <div className="space-y-1.5">
              <Label htmlFor="log-observations">
                Inspection Observations <span className="text-[#DC2626]">*</span>
              </Label>
              <Textarea
                id="log-observations"
                rows={3}
                required
                placeholder="Describe overall property condition, smoke/CO checks, access notes, and visit observations..."
                value={logForm.observations}
                onChange={(e) =>
                  setLogForm((f) => ({ ...f, observations: e.target.value }))
                }
              />
            </div>

            {/* Identified Maintenance Issues */}
            <div className="space-y-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4]/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label className="text-sm font-semibold text-[#0B1F3B]">
                    Identified Maintenance Issues (Optional)
                  </Label>
                  <p className="text-xs text-[#6B7280]">
                    Add each repair or defect observed. Records with issues are saved as{" "}
                    <strong className="text-[#252B35]">Action Required</strong>; zero issues saves
                    as <strong className="text-[#252B35]">Completed</strong>.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddIssueRow}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Issue
                </Button>
              </div>

              {logIssues.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-white px-3 py-2.5 text-xs text-[#6B7280]">
                  No maintenance issues added. Click &ldquo;Add Issue&rdquo; if any repairs were
                  identified during the visit.
                </p>
              ) : (
                <div className="space-y-2">
                  {logIssues.map((issue, idx) => (
                    <div key={issue.id} className="flex items-center gap-2">
                      <Input
                        aria-label={`Maintenance issue ${idx + 1}`}
                        placeholder={`Issue ${idx + 1} description (e.g. Hallway fire door closer loose)`}
                        value={issue.description}
                        onChange={(e) => handleIssueChange(issue.id, e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => handleRemoveIssueRow(issue.id)}
                        aria-label={`Remove issue ${idx + 1}`}
                        className="shrink-0 text-[#6B7280] hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Supporting Photos */}
            <div className="space-y-1.5">
              <Label htmlFor="log-inspection-photos">Supporting Photos (Optional)</Label>
              <MultiPhotoUpload
                id="log-inspection-photos"
                photos={logPhotos}
                onPhotosChange={setLogPhotos}
                error={logPhotoError}
                onError={setLogPhotoError}
              />
            </div>

            {logFormError && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {logFormError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleLogDialogOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="gold" disabled={isSavingLog}>
                {isSavingLog ? "Saving..." : "Save Inspection"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule Property Inspection</DialogTitle>
            <DialogDescription>Assign an officer and inspection date.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSchedule} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="in-prop">Property</Label>
              <select
                id="in-prop"
                className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                value={formState.propertyId}
                onChange={(e) => setFormState((f) => ({ ...f, propertyId: e.target.value }))}
              >
                {scopedProperties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="in-type">Type</Label>
                <select
                  id="in-type"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  value={formState.type}
                  onChange={(e) => setFormState((f) => ({ ...f, type: e.target.value as Inspection["type"] }))}
                >
                  <option value="Routine Quarterly">Routine Quarterly</option>
                  <option value="Move-In Inventory">Move-In Inventory</option>
                  <option value="Move-Out Check">Move-Out Check</option>
                  <option value="HMO Safety">HMO Safety</option>
                  <option value="Mid-Term">Mid-Term</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="in-date">Date</Label>
                <Input
                  id="in-date"
                  type="date"
                  required
                  value={formState.scheduledDate}
                  onChange={(e) => setFormState((f) => ({ ...f, scheduledDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="in-who">Inspector Name</Label>
              <Input
                id="in-who"
                required
                value={formState.inspectorName}
                onChange={(e) => setFormState((f) => ({ ...f, inspectorName: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="in-sum">Checklist Notes</Label>
              <Textarea
                id="in-sum"
                value={formState.summary}
                onChange={(e) => setFormState((f) => ({ ...f, summary: e.target.value }))}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button type="submit" variant="gold">Save Inspection</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

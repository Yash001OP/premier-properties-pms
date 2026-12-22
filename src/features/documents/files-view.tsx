"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  Lock,
  MoreVertical,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { EmptyState } from "@/components/shared/state-views";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import {
  exportRowsToCsv,
  triggerMockPdfDownload,
  triggerUrlFileDownload,
} from "@/features/properties/shared/download-helper";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  FilesModuleTabs,
  FilesPageHeader,
} from "@/features/documents/components/files-module-shell";
import {
  FilesKpiCards,
  type KpiQuickFilter,
} from "@/features/documents/components/files-kpi-cards";
import {
  AddTemplateDialog,
  FileEditMetadataDialog,
  FilePermissionsDialog,
  FilePreviewDialog,
  FileReplaceDialog,
  FileUploadDialog,
} from "@/features/documents/components/file-dialogs";
import { useFilesNotifications } from "@/features/documents/context/files-notifications-context";
import {
  FILES_BRANCHES,
  LINKED_RECORD_TYPES,
  MANAGED_FILE_TYPES,
  type FileRepositoryRecord,
  type FilesBranch,
} from "@/features/documents/data/files-notifications-data";
import { useAuth } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { getBranchDisplayName } from "@/lib/branch-display";
import { cn } from "@/lib/utils";

export const FILES_TABS = [
  { label: "Files & Templates", href: "/files" },
  { label: "Notifications", href: "/files/notifications" },
];

const PAGE_SIZE = 5;

export function FilesView() {
  return (
    <RoleGuard requiredPermission="files:view">
      <FilesViewContent />
    </RoleGuard>
  );
}

function FilesViewContent() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const canWriteFiles = can("files:write");
  const {
    accessibleBranches,
    canAccessAllBranches,
    hasBranchAssignment,
    activeBranchName,
    activeBranchId,
  } = useBranch();
  const {
    files,
    kpis,
    uploadFile,
    updateFileMetadata,
    replaceFileBinary,
    updateFilePermissions,
    deleteFile,
    bulkDeleteFiles,
    addTemplate,
    updateTemplate,
  } = useFilesNotifications();

  const allowedBranchNames = useMemo<FilesBranch[]>(() => {
    if (!hasBranchAssignment) return [];
    if (canAccessAllBranches) return [...FILES_BRANCHES];
    const allowedSet = new Set(
      accessibleBranches.map((b) => getBranchDisplayName(b.id, b.name))
    );
    return FILES_BRANCHES.filter((b) => allowedSet.has(b));
  }, [accessibleBranches, canAccessAllBranches, hasBranchAssignment]);

  // Filter draft & applied state
  const [kpiFilter, setKpiFilter] = useState<KpiQuickFilter>("all");
  const [searchDraft, setSearchDraft] = useState("");
  const [fileTypeDraft, setFileTypeDraft] = useState("All");
  const [linkedToDraft, setLinkedToDraft] = useState("All");
  const [branchDraft, setBranchDraft] = useState("All");

  const [appliedSearch, setAppliedSearch] = useState("");
  const [appliedFileType, setAppliedFileType] = useState("All");
  const [appliedLinkedTo, setAppliedLinkedTo] = useState("All");
  const [appliedBranch, setAppliedBranch] = useState("All");
  const [page, setPage] = useState(1);

  // Selection & Dialog state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<FileRepositoryRecord | null>(null);
  const [previewFile, setPreviewFile] = useState<FileRepositoryRecord | null>(null);
  const [editMetadataFile, setEditMetadataFile] =
    useState<FileRepositoryRecord | null>(null);
  const [replaceFile, setReplaceFile] = useState<FileRepositoryRecord | null>(null);
  const [permissionsFile, setPermissionsFile] =
    useState<FileRepositoryRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileRepositoryRecord | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // Role-aware + branch-aware access check:
  // 1. Fail-closed branch scoping: users only see documents in their accessible branches.
  // 2. Hide strictly Admin-only files from non-privileged mock roles.
  const visibleByRole = useMemo(() => {
    if (!hasBranchAssignment) return [];
    const allowedBranchSet = new Set<string>(allowedBranchNames);
    const branchScoped = canAccessAllBranches
      ? files
      : files.filter((file) => allowedBranchSet.has(file.branch));

    const roleName = (user?.role ?? "Super Admin").toLowerCase();
    const isAdminOrManager =
      roleName.includes("admin") ||
      roleName.includes("director") ||
      roleName.includes("manager");
    if (isAdminOrManager) return branchScoped;
    return branchScoped.filter((file) => {
      const onlyAdmin =
        file.accessRoles.length > 0 &&
        file.accessRoles.every((r) => r.toLowerCase() === "admin");
      return !onlyAdmin;
    });
  }, [files, user?.role, hasBranchAssignment, canAccessAllBranches, allowedBranchNames]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of visibleByRole) {
      counts.set(f.fileType, (counts.get(f.fileType) ?? 0) + 1);
    }
    return MANAGED_FILE_TYPES.filter((t) => (counts.get(t) ?? 0) > 0).map((t) => ({
      type: t,
      count: counts.get(t) ?? 0,
    }));
  }, [visibleByRole]);

  const handleApply = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedSearch(searchDraft.trim());
    setAppliedFileType(fileTypeDraft);
    setAppliedLinkedTo(linkedToDraft);
    setAppliedBranch(branchDraft);
    setPage(1);
  };

  const handleReset = () => {
    setKpiFilter("all");
    setSearchDraft("");
    setFileTypeDraft("All");
    setLinkedToDraft("All");
    setBranchDraft("All");
    setAppliedSearch("");
    setAppliedFileType("All");
    setAppliedLinkedTo("All");
    setAppliedBranch("All");
    setSelectedIds([]);
    setPage(1);
  };

  const filteredFiles = useMemo(() => {
    const q = (appliedSearch || searchDraft).trim().toLowerCase();
    const typeFilter = appliedFileType !== "All" ? appliedFileType : fileTypeDraft;
    const linkedFilter = appliedLinkedTo !== "All" ? appliedLinkedTo : linkedToDraft;
    const branchFilter = !canAccessAllBranches
      ? "All"
      : appliedBranch !== "All"
        ? appliedBranch
        : branchDraft;

    return visibleByRole.filter((file) => {
      if (kpiFilter !== "all" && file.kpiBucket !== kpiFilter) return false;
      if (typeFilter !== "All" && file.fileType !== typeFilter) return false;
      if (linkedFilter !== "All" && file.linkedType !== linkedFilter) return false;
      if (branchFilter !== "All" && file.branch !== branchFilter) return false;

      if (q) {
        const hay = [
          file.fileName,
          file.documentRef,
          file.fileType,
          file.linkedLabel,
          file.propertyName ?? "",
          file.tenantName ?? "",
          file.landlordName ?? "",
          file.maintenanceJobId ?? "",
          file.branch,
          file.accessRoles.join(" "),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    visibleByRole,
    kpiFilter,
    appliedSearch,
    searchDraft,
    appliedFileType,
    fileTypeDraft,
    appliedLinkedTo,
    linkedToDraft,
    appliedBranch,
    branchDraft,
    canAccessAllBranches,
  ]);

  const totalItems = filteredFiles.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredFiles.slice(startIdx, startIdx + PAGE_SIZE);

  const visiblePageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push("ellipsis");
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push("ellipsis");
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  const allOnPageSelected =
    pageItems.length > 0 && pageItems.every((item) => selectedIds.includes(item.id));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageIdSet = new Set(pageItems.map((i) => i.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      pageItems.forEach((i) => next.add(i.id));
      setSelectedIds(Array.from(next));
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDownloadSingle = (file: FileRepositoryRecord) => {
    if (file.previewUrl) {
      void triggerUrlFileDownload(file.previewUrl, file.fileName)
        .then(() => toast.success(`Downloaded ${file.fileName}`))
        .catch(() => toast.error(`Unable to download ${file.fileName}`));
      return;
    }
    if (IS_MOCK_MODE) {
      triggerMockPdfDownload(file.fileName, file.fileName, [
        `Document Ref: ${file.documentRef}`,
        `Type: ${file.fileType}`,
        `Linked To: ${file.linkedLabel}`,
        `Branch: ${file.branch}`,
        `Uploaded On: ${file.uploadedOn} by ${file.uploadedBy}`,
        `Access: ${file.accessRoles.join(", ")}`,
      ]);
      toast.success(`Downloaded ${file.fileName} (Mock preview)`);
      return;
    }
    toast.error(`Unable to download ${file.fileName}`);
  };

  const handleBulkExportIndex = () => {
    const chosen = files.filter((f) => selectedIds.includes(f.id));
    exportRowsToCsv(
      "premier_properties_selected_files.csv",
      ["Document Ref", "File Name", "File Type", "Linked To", "Branch", "Uploaded On", "Access"],
      chosen.map((f) => [
        f.documentRef,
        f.fileName,
        f.fileType,
        f.linkedLabel,
        f.branch,
        f.uploadedOn,
        f.accessRoles.join("; "),
      ])
    );
    toast.success(`Exported metadata index for ${chosen.length} selected files`);
  };

  const selectClass =
    "h-10 rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

  return (
    <div className="space-y-5">
      {/* Shared Module Header & Tabs */}
      <FilesPageHeader />
      <FilesModuleTabs />

      {/* Files & Templates Section Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-[#252B35]">Files &amp; Templates</h2>
          <p className="text-sm text-[#667085]">
            A central repository for property documents and master contract templates.
          </p>
        </div>

        <PermissionGate permission="files:write">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUploadOpen(true)}
              className="h-10 rounded-lg border-[#DCD6CC] bg-white px-4 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Upload File
            </Button>
            <Button
              type="button"
              onClick={() => {
                setEditingTemplate(null);
                setTemplateOpen(true);
              }}
              className="h-10 rounded-lg bg-[#102541] px-4 text-sm font-medium text-white hover:bg-[#19355B]"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              Add Template
            </Button>
          </div>
        </PermissionGate>
      </div>

      {/* 6 KPI Summary Cards */}
      <FilesKpiCards
        kpis={kpis}
        activeFilter={kpiFilter}
        onSelectFilter={(next) => {
          setKpiFilter(next);
          setPage(1);
        }}
      />

      {/* Category Quick-Filter Pills */}
      {categoryCounts.length > 0 && (
        <div
          role="group"
          aria-label="Filter files by document category"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={() => {
              setFileTypeDraft("All");
              setAppliedFileType("All");
              setPage(1);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
              fileTypeDraft === "All"
                ? "border-[#102541] bg-[#102541] text-white"
                : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
            )}
          >
            <span>All Categories</span>
            <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-semibold tabular-nums">
              {visibleByRole.length}
            </span>
          </button>
          {categoryCounts.map(({ type, count }) => {
            const active = fileTypeDraft === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  setFileTypeDraft(type);
                  setAppliedFileType(type);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-[#102541] bg-[#102541] text-white"
                    : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                )}
              >
                <span>{type}</span>
                <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-semibold tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Multi-Filter Toolbar */}
      <form
        onSubmit={handleApply}
        className="flex flex-col gap-3 lg:flex-row lg:items-center"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search files"
            value={searchDraft}
            onChange={(e) => {
              setSearchDraft(e.target.value);
              setPage(1);
            }}
            placeholder="Search files (e.g. contract, certificate, property, tenant...)"
            className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by File Type"
            value={fileTypeDraft}
            onChange={(e) => {
              setFileTypeDraft(e.target.value);
              setPage(1);
            }}
            className={selectClass}
          >
            <option value="All">File Type</option>
            {MANAGED_FILE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Linked To"
            value={linkedToDraft}
            onChange={(e) => {
              setLinkedToDraft(e.target.value);
              setPage(1);
            }}
            className={selectClass}
          >
            <option value="All">Linked To</option>
            {LINKED_RECORD_TYPES.map((lt) => (
              <option key={lt} value={lt}>
                {lt}
              </option>
            ))}
          </select>

          {canAccessAllBranches ? (
            <select
              aria-label="Filter by Branch"
              value={branchDraft}
              onChange={(e) => {
                setBranchDraft(e.target.value);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="All">All Branches</option>
              {allowedBranchNames.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex h-10 items-center gap-1.5 rounded-lg border border-[#DCD6CC] bg-[#FAF8F4] px-3 text-xs font-medium text-[#102541]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#B8955C]" aria-hidden="true" />
              <span>{activeBranchName}</span>
            </div>
          )}

          <Button
            type="submit"
            className="h-10 rounded-lg bg-[#102541] px-4 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            Apply
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleReset}
            className="h-10 rounded-lg border-[#DCD6CC] bg-white px-4 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
          >
            Reset
          </Button>
        </div>
      </form>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#102541]/20 bg-white px-4 py-2.5 text-sm shadow-2xs">
          <span className="font-semibold text-[#102541]">
            {selectedIds.length} file{selectedIds.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleBulkExportIndex}
              className="h-8 text-xs"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Selected CSV
            </Button>
            <PermissionGate permission="files:write">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => setBulkDeleteOpen(true)}
                className="h-8 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Selected
              </Button>
            </PermissionGate>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-8 text-xs"
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Files Data Table Card */}
      <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xs">
        {pageItems.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No files match your filters"
              description="Try clearing your search query or adjusting the active filters."
              action={
                <Button variant="outline" onClick={handleReset}>
                  Reset Filters
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F1F3F6] text-[#252B35]">
                  <th className="w-12 px-4 py-3.5">
                    <Checkbox
                      checked={allOnPageSelected}
                      onCheckedChange={toggleSelectAllOnPage}
                      aria-label="Select all files on current page"
                    />
                  </th>
                  <th className="px-3 py-3.5 font-semibold">File Name</th>
                  <th className="px-4 py-3.5 text-center font-semibold">File Type</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Linked To</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Uploaded On</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Access</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {pageItems.map((file) => {
                  const isSelected = selectedIds.includes(file.id);
                  const isImage = file.extension === "JPG" || file.extension === "PNG";
                  return (
                    <tr
                      key={file.id}
                      className={cn(
                        "transition-colors hover:bg-[#FAF8F4]",
                        isSelected && "bg-[#F5F1E9]/60"
                      )}
                    >
                      <td className="px-4 py-4">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleRowSelection(file.id)}
                          aria-label={`Select ${file.fileName}`}
                        />
                      </td>
                      <td className="px-3 py-4">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          className="flex items-center gap-2.5 text-left font-medium text-[#252B35] hover:text-[#102541] cursor-pointer"
                        >
                          {isImage ? (
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#2563EB]/10 text-[#2563EB]">
                              <FileImage className="h-4 w-4" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#DC2626]/10 text-[#DC2626]">
                              <FileText className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                          <span className="hover:underline">{file.fileName}</span>
                        </button>
                      </td>
                      <td className="px-4 py-4 text-center text-[#252B35]">
                        <span className="inline-flex items-center rounded-md border border-[#E5E0D8] bg-[#FAF8F4] px-2 py-0.5 text-xs font-medium text-[#102541]">
                          {file.fileType}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-center text-[#252B35]">
                        <div>
                          {file.linkedHref?.startsWith("/properties/") ? (
                            <SafePropertyLink
                              reference={{ propertyName: file.propertyName }}
                              showUnlinkedBadge
                              className="hover:text-[#102541] hover:underline"
                              unresolvedClassName="justify-center text-[#252B35]"
                            >
                              {file.linkedLabel}
                            </SafePropertyLink>
                          ) : file.linkedHref ? (
                            <Link
                              href={file.linkedHref}
                              className="hover:text-[#102541] hover:underline"
                            >
                              {file.linkedLabel}
                            </Link>
                          ) : (
                            <span className="text-[#667085]">{file.linkedLabel}</span>
                          )}
                          <span className="mt-0.5 block text-[11px] text-[#667085]">
                            {file.branch}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center whitespace-nowrap text-[#252B35]">
                        {file.uploadedOn}
                      </td>
                      <td className="px-4 py-4 text-center text-[#252B35]">
                        {file.accessRoles.join(", ")}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(file)}
                            title="Preview document"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] transition-colors hover:text-[#102541] cursor-pointer"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            View
                          </button>

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label={`More actions for ${file.fileName}`}
                                title="More file actions"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#4B5563] hover:bg-[#F3EFE8] hover:text-[#102541] cursor-pointer"
                              >
                                <MoreVertical className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem
                                onSelect={() => handleDownloadSingle(file)}
                              >
                                <Download
                                  className="h-4 w-4 text-[#667085]"
                                  aria-hidden="true"
                                />
                                Download
                              </DropdownMenuItem>
                              {canWriteFiles && (
                                <>
                                  {file.fileType === "Template" ? (
                                    <DropdownMenuItem
                                      onSelect={() => {
                                        setEditingTemplate(file);
                                        setTemplateOpen(true);
                                      }}
                                    >
                                      <Pencil
                                        className="h-4 w-4 text-[#667085]"
                                        aria-hidden="true"
                                      />
                                      Edit Template
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      onSelect={() => setEditMetadataFile(file)}
                                    >
                                      <Pencil
                                        className="h-4 w-4 text-[#667085]"
                                        aria-hidden="true"
                                      />
                                      Edit Metadata
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onSelect={() => setReplaceFile(file)}
                                  >
                                    <RefreshCw
                                      className="h-4 w-4 text-[#667085]"
                                      aria-hidden="true"
                                    />
                                    Replace File
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => setPermissionsFile(file)}
                                  >
                                    <Lock
                                      className="h-4 w-4 text-[#667085]"
                                      aria-hidden="true"
                                    />
                                    Change Access Permissions
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onSelect={() => setDeleteTarget(file)}
                                    className="text-[#DC2626] focus:text-[#DC2626]"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    Delete File
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination Footer */}
      {totalItems > 0 && (
        <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-[#252B35]">
            Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, totalItems)} of{" "}
            {totalItems} records
          </p>

          <nav
            aria-label="Files pagination"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-[#667085] hover:bg-white disabled:opacity-45 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>

            {visiblePageNumbers.map((item, idx) =>
              item === "ellipsis" ? (
                <span
                  key={`el-${idx}`}
                  className="px-1.5 text-xs font-semibold text-[#667085]"
                >
                  ···
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={safePage === item ? "page" : undefined}
                  onClick={() => setPage(item)}
                  className={cn(
                    "flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold cursor-pointer",
                    safePage === item
                      ? "border-[#102541] bg-[#102541] text-white"
                      : "border-[#E5E7EB] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                  )}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-[#252B35] hover:bg-white disabled:opacity-45 cursor-pointer"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </nav>
        </div>
      )}

      {/* Dialogs */}
      {canWriteFiles && (
        <>
          <FileUploadDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            allowedBranches={allowedBranchNames}
            onUpload={(payload) => {
              if (!canWriteFiles) return;
              uploadFile({
                ...payload,
                branchId:
                  activeBranchId !== "all"
                    ? activeBranchId
                    : accessibleBranches[0]?.id,
              });
            }}
          />

          <AddTemplateDialog
            key={editingTemplate?.id ?? "new-template"}
            open={templateOpen}
            onOpenChange={(open) => {
              setTemplateOpen(open);
              if (!open) setEditingTemplate(null);
            }}
            editingTemplate={editingTemplate}
            onSave={(payload, editingId) => {
              if (!canWriteFiles) return;
              if (editingId) {
                updateTemplate(editingId, payload);
                toast.success(`Updated template ${payload.templateName}`);
              } else {
                const created = addTemplate(payload);
                toast.success(`Added template ${created.fileName}`);
              }
            }}
          />
        </>
      )}

      <FilePreviewDialog
        file={previewFile}
        onOpenChange={(open) => !open && setPreviewFile(null)}
      />

      {canWriteFiles && (
        <>
          <FileEditMetadataDialog
            key={editMetadataFile?.id ?? "edit-meta"}
            file={editMetadataFile}
            onOpenChange={(open) => !open && setEditMetadataFile(null)}
            onSave={(fileId, patch) => {
              if (!canWriteFiles) return;
              updateFileMetadata(fileId, patch);
              toast.success("Updated file metadata");
            }}
          />

          <FileReplaceDialog
            key={replaceFile?.id ?? "replace-file"}
            file={replaceFile}
            onOpenChange={(open) => !open && setReplaceFile(null)}
            onReplace={(fileId, replacement) => {
              if (!canWriteFiles) return;
              replaceFileBinary(fileId, replacement);
              toast.success(`Replaced file with ${replacement.fileName}`);
            }}
          />

          <FilePermissionsDialog
            key={permissionsFile?.id ?? "edit-perms"}
            file={permissionsFile}
            onOpenChange={(open) => !open && setPermissionsFile(null)}
            onSave={(fileId, roles) => {
              if (!canWriteFiles) return;
              updateFilePermissions(fileId, roles);
              toast.success("Updated access permissions");
            }}
          />

          <ConfirmDialog
            open={deleteTarget !== null}
            onOpenChange={(open) => !open && setDeleteTarget(null)}
            title="Delete File"
            description={
              deleteTarget
                ? `Permanently remove "${deleteTarget.fileName}" from Files & Templates?`
                : ""
            }
            confirmLabel="Delete File"
            destructive
            onConfirm={() => {
              if (!canWriteFiles || !deleteTarget) return;
              deleteFile(deleteTarget.id);
              setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
              toast.success(`Deleted ${deleteTarget.fileName}`);
              setDeleteTarget(null);
            }}
          />

          <ConfirmDialog
            open={bulkDeleteOpen}
            onOpenChange={setBulkDeleteOpen}
            title="Delete Selected Files"
            description={`Remove ${selectedIds.length} selected file${selectedIds.length === 1 ? "" : "s"} from Files & Templates? This action cannot be undone.`}
            confirmLabel="Delete Selected"
            destructive
            onConfirm={() => {
              if (!canWriteFiles) return;
              const count = selectedIds.length;
              bulkDeleteFiles(selectedIds);
              setSelectedIds([]);
              setBulkDeleteOpen(false);
              toast.success(`Deleted ${count} selected files`);
            }}
          />
        </>
      )}
    </div>
  );
}

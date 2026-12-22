"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  MoreVertical,
  Plus,
  Receipt,
  Search,
  UserPlus,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/state-views";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import {
  JobStatusBadge,
  PriorityBadge,
} from "@/features/maintenance/components/maintenance-badges";
import { useMaintenanceStore } from "@/features/maintenance/context/maintenance-store-context";
import {
  MAINTENANCE_BRANCHES,
  formatCurrencyGbp,
  getAssigneeDisplayName,
  type MaintenanceJobRecord,
  type MaintenanceJobStatus,
  type MaintenancePriority,
  type MaintenanceSource,
} from "@/features/maintenance/data/maintenance-module-data";
import { cn } from "@/lib/utils";

export const MAINTENANCE_TABS = [
  { label: "Maintenance Jobs", href: "/maintenance" },
  { label: "Inspections", href: "/maintenance/inspections" },
  { label: "Key Management", href: "/maintenance/keys" },
];

type StatusTabValue = "All" | MaintenanceJobStatus;
type SourceFilterValue = "All" | MaintenanceSource;
type SortField = "reportedDate" | "ticketId" | "propertyName" | "cost" | "status";
type SortDirection = "asc" | "desc";

const STATUS_TABS: { value: StatusTabValue; label: string }[] = [
  { value: "All", label: "All Jobs" },
  { value: "New / Reported", label: "Reported / New" },
  { value: "Assigned", label: "Assigned" },
  { value: "In Progress", label: "In Progress" },
  { value: "Awaiting Invoice", label: "Awaiting Invoice" },
  { value: "Completed", label: "Completed" },
];

const MAINTENANCE_SOURCES: readonly MaintenanceSource[] = [
  "Inspection",
  "Tenant Portal",
  "Staff",
] as const;

const STATUS_SORT_ORDER: Record<MaintenanceJobStatus, number> = {
  "New / Reported": 0,
  Assigned: 1,
  "In Progress": 2,
  "Awaiting Invoice": 3,
  Completed: 4,
};

const SOURCE_BADGE_STYLES: Record<MaintenanceSource, string> = {
  Inspection: "border-[#B8955C]/45 bg-[#B8955C]/12 text-[#85622C]",
  "Tenant Portal": "border-[#102541]/20 bg-[#102541]/8 text-[#102541]",
  Staff: "border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]",
};

const PAGE_SIZE = 5;

function parseTicketNumber(ticketId: string): number {
  const match = ticketId.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function parseReportedDateMs(reportedDate: string): number {
  const parsed = Date.parse(reportedDate);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getEffectiveJobCost(job: MaintenanceJobRecord): number | null {
  if (job.invoiceSubmitted && job.invoice) {
    return job.invoice.finalAmount;
  }
  return job.estimatedCost;
}

function SortHeaderButton({
  label,
  field,
  activeField,
  direction,
  onToggle,
  align = "left",
}: {
  label: string;
  field: SortField;
  activeField: SortField;
  direction: SortDirection;
  onToggle: (field: SortField) => void;
  align?: "left" | "center" | "right";
}) {
  const isActive = activeField === field;
  return (
    <button
      type="button"
      onClick={() => onToggle(field)}
      className={cn(
        "inline-flex items-center gap-1.5 font-semibold text-[#111827] transition-colors hover:text-[#102541] cursor-pointer",
        align === "center" && "justify-center",
        align === "right" && "justify-end"
      )}
    >
      <span>{label}</span>
      {isActive ? (
        direction === "asc" ? (
          <ArrowUp className="h-3.5 w-3.5 text-[#102541]" aria-hidden="true" />
        ) : (
          <ArrowDown className="h-3.5 w-3.5 text-[#102541]" aria-hidden="true" />
        )
      ) : (
        <ArrowUpDown className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
      )}
    </button>
  );
}

export function MaintenanceJobsView() {
  const router = useRouter();
  const { jobs, jobsReady, contractors, properties, staff } = useMaintenanceStore();

  const [activeTab, setActiveTab] = useState<StatusTabValue>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [propertyFilter, setPropertyFilter] = useState("All");
  const [branchFilter, setBranchFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState<"All" | MaintenancePriority>("All");
  const [sourceFilter, setSourceFilter] = useState<SourceFilterValue>("All");
  const [assigneeFilter, setAssigneeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<StatusTabValue>("All");
  const [sortField, setSortField] = useState<SortField>("reportedDate");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [page, setPage] = useState(1);

  const assigneeOptions = useMemo(() => {
    const names = [
      ...contractors.map((c) => c.companyName),
      ...staff.map((s) => s.employeeName),
    ];
    return Array.from(new Set(names));
  }, [contractors, staff]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusTabValue, number> = {
      All: jobs.length,
      "New / Reported": 0,
      Assigned: 0,
      "In Progress": 0,
      "Awaiting Invoice": 0,
      Completed: 0,
    };
    for (const job of jobs) {
      counts[job.status] += 1;
    }
    return counts;
  }, [jobs]);

  const handleTabSelect = (tab: StatusTabValue) => {
    setActiveTab(tab);
    setStatusFilter(tab);
    setPage(1);
  };

  const handleStatusDropdownChange = (next: StatusTabValue) => {
    setStatusFilter(next);
    setActiveTab(next);
    setPage(1);
  };

  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "reportedDate" || field === "cost" ? "desc" : "asc");
    }
    setPage(1);
  };

  const handleReset = () => {
    setActiveTab("All");
    setSearchQuery("");
    setPropertyFilter("All");
    setBranchFilter("All");
    setPriorityFilter("All");
    setSourceFilter("All");
    setAssigneeFilter("All");
    setStatusFilter("All");
    setSortField("reportedDate");
    setSortDirection("desc");
    setPage(1);
  };

  const filteredAndSortedJobs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = jobs.filter((job) => {
      if (statusFilter !== "All" && job.status !== statusFilter) return false;
      if (propertyFilter !== "All" && job.propertyId !== propertyFilter) return false;
      if (branchFilter !== "All" && job.branch !== branchFilter) return false;
      if (priorityFilter !== "All" && job.priority !== priorityFilter) return false;
      if (sourceFilter !== "All" && job.source !== sourceFilter) return false;

      const assigneeName = getAssigneeDisplayName(job.assignee);
      if (assigneeFilter !== "All") {
        if (assigneeFilter === "Unassigned" && job.assignee !== null) return false;
        if (assigneeFilter !== "Unassigned" && assigneeName !== assigneeFilter) {
          return false;
        }
      }

      if (query) {
        const haystack = [
          job.ticketId,
          job.issueTitle,
          job.issueDescription,
          job.source,
          job.propertyName,
          job.unitName,
          job.postcode,
          assigneeName,
          job.assignee?.assigneeType ?? "unassigned",
          job.paymentResponsibility,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });

    const dir = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === "cost") {
        const costA = getEffectiveJobCost(a);
        const costB = getEffectiveJobCost(b);
        if (costA === null && costB === null) {
          return parseTicketNumber(b.ticketId) - parseTicketNumber(a.ticketId);
        }
        if (costA === null) return 1;
        if (costB === null) return -1;
        if (costA !== costB) return (costA - costB) * dir;
        return parseTicketNumber(b.ticketId) - parseTicketNumber(a.ticketId);
      }

      if (sortField === "ticketId") {
        const diff = parseTicketNumber(a.ticketId) - parseTicketNumber(b.ticketId);
        if (diff !== 0) return diff * dir;
        return a.ticketId.localeCompare(b.ticketId) * dir;
      }

      if (sortField === "propertyName") {
        const propCmp = a.propertyName.localeCompare(b.propertyName);
        if (propCmp !== 0) return propCmp * dir;
        return a.unitName.localeCompare(b.unitName) * dir;
      }

      if (sortField === "status") {
        const statusCmp = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
        if (statusCmp !== 0) return statusCmp * dir;
        return parseTicketNumber(b.ticketId) - parseTicketNumber(a.ticketId);
      }

      // Default: reportedDate
      const dateCmp =
        parseReportedDateMs(a.reportedDate) - parseReportedDateMs(b.reportedDate);
      if (dateCmp !== 0) return dateCmp * dir;
      return (parseTicketNumber(a.ticketId) - parseTicketNumber(b.ticketId)) * dir;
    });
  }, [
    jobs,
    statusFilter,
    propertyFilter,
    branchFilter,
    priorityFilter,
    sourceFilter,
    assigneeFilter,
    searchQuery,
    sortField,
    sortDirection,
  ]);

  const totalItems = filteredAndSortedJobs.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredAndSortedJobs.slice(startIdx, startIdx + PAGE_SIZE);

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

  const selectClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

  const ariaSortFor = (field: SortField): "ascending" | "descending" | "none" => {
    if (sortField !== field) return "none";
    return sortDirection === "asc" ? "ascending" : "descending";
  };

  if (!jobsReady) {
    return <p className="text-sm text-[#6B7280]">Loading maintenance jobs...</p>;
  }

  return (
    <RoleGuard requiredPermission="maintenance:view">
      <div className="space-y-5">
        {/* Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center text-[#102541]">
              <Wrench className="h-7 w-7 stroke-[1.75]" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#1E242E]">
                Maintenance &amp; Jobs
              </h1>
              <p className="mt-0.5 text-sm text-[#6B7280]">
                Manage, track and resolve property maintenance jobs.
              </p>
            </div>
          </div>

          <PermissionGate permission="maintenance:write">
            <Button
              asChild
              className="h-10 rounded-lg bg-[#B8955C] px-4 text-sm font-medium text-white shadow-xs hover:bg-[#A6834B]"
            >
              <Link href="/maintenance/new">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create Job
              </Link>
            </Button>
          </PermissionGate>
        </div>

        {/* Status Category Tabs */}
        <div
          role="tablist"
          aria-label="Maintenance job status tabs"
          className="flex flex-wrap items-center gap-2.5"
        >
          {STATUS_TABS.map((tab) => {
            const isActive = activeTab === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleTabSelect(tab.value)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-md border px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer",
                  isActive
                    ? "border-[#102541] bg-[#102541] text-white shadow-xs"
                    : "border-[#94A3B8]/60 bg-white text-[#1E242E] hover:bg-[#FAF8F4]"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-[#F5F1E9] text-[#475569]"
                  )}
                >
                  {statusCounts[tab.value]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quick Search + Multi-Filter Card */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
          }}
          className="space-y-3.5 rounded-xl border border-[#E5E0D8] bg-white px-5 py-4 shadow-xs"
        >
          {/* Row 1: Quick Search + Search / Reset */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Quick search maintenance jobs"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by Job ID, property, unit, issue description, source, or contractor / staff..."
                className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                className="h-10 rounded-lg bg-[#102541] px-4 text-sm font-medium text-white hover:bg-[#19355B]"
              >
                Search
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
          </div>

          {/* Row 2: Property, Branch, Source, Priority, Assigned To, Job Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="space-y-1">
              <label
                htmlFor="mj-filter-property"
                className="block text-xs font-medium text-[#252B35]"
              >
                Property
              </label>
              <select
                id="mj-filter-property"
                value={propertyFilter}
                onChange={(e) => {
                  setPropertyFilter(e.target.value);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="All">All Properties</option>
                {properties.map((prop) => (
                  <option key={prop.propertyId} value={prop.propertyId}>
                    {prop.propertyName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mj-filter-branch"
                className="block text-xs font-medium text-[#252B35]"
              >
                Branch
              </label>
              <select
                id="mj-filter-branch"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="All">All Branches</option>
                {MAINTENANCE_BRANCHES.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mj-filter-source"
                className="block text-xs font-medium text-[#252B35]"
              >
                Source
              </label>
              <select
                id="mj-filter-source"
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value as SourceFilterValue);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="All">All Sources</option>
                {MAINTENANCE_SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mj-filter-priority"
                className="block text-xs font-medium text-[#252B35]"
              >
                Priority
              </label>
              <select
                id="mj-filter-priority"
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value as "All" | MaintenancePriority);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="All">All Priorities</option>
                <option value="Emergency">Emergency</option>
                <option value="Urgent">Urgent</option>
                <option value="Routine">Routine</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mj-filter-assignee"
                className="block text-xs font-medium text-[#252B35]"
              >
                Assigned To
              </label>
              <select
                id="mj-filter-assignee"
                value={assigneeFilter}
                onChange={(e) => {
                  setAssigneeFilter(e.target.value);
                  setPage(1);
                }}
                className={selectClass}
              >
                <option value="All">All Staff / Contractors</option>
                <option value="Unassigned">Not Assigned</option>
                {assigneeOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mj-filter-status"
                className="block text-xs font-medium text-[#252B35]"
              >
                Job Status
              </label>
              <select
                id="mj-filter-status"
                value={statusFilter}
                onChange={(e) =>
                  handleStatusDropdownChange(e.target.value as StatusTabValue)
                }
                className={selectClass}
              >
                <option value="All">All Statuses</option>
                <option value="New / Reported">New / Reported</option>
                <option value="Assigned">Assigned</option>
                <option value="In Progress">In Progress</option>
                <option value="Awaiting Invoice">Awaiting Invoice</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          {/* Row 3: Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF0F4] pt-3">
            <p className="text-xs font-medium text-[#64748B]">
              {totalItems} {totalItems === 1 ? "maintenance job" : "maintenance jobs"} matched
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="mj-sort-field"
                className="text-xs font-medium text-[#252B35]"
              >
                Sort by
              </label>
              <select
                id="mj-sort-field"
                value={sortField}
                onChange={(e) => {
                  setSortField(e.target.value as SortField);
                  setPage(1);
                }}
                className="h-8 rounded-md border border-[#DCD6CC] bg-white px-2.5 text-xs font-medium text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              >
                <option value="reportedDate">Reported Date</option>
                <option value="ticketId">Job ID</option>
                <option value="propertyName">Property</option>
                <option value="cost">Job Cost</option>
                <option value="status">Status</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
                  setPage(1);
                }}
                aria-label={`Toggle sort order (currently ${sortDirection === "asc" ? "ascending" : "descending"})`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DCD6CC] bg-white px-2.5 text-xs font-medium text-[#252B35] transition-colors hover:bg-[#FAF8F4] cursor-pointer"
              >
                {sortDirection === "asc" ? (
                  <>
                    <ArrowUp className="h-3.5 w-3.5 text-[#102541]" aria-hidden="true" />
                    Asc
                  </>
                ) : (
                  <>
                    <ArrowDown className="h-3.5 w-3.5 text-[#102541]" aria-hidden="true" />
                    Desc
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Maintenance Jobs Table Card */}
        <div className="overflow-hidden rounded-xl border border-[#E5E0D8] bg-white shadow-xs">
          {pageItems.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Wrench className="h-6 w-6" />}
                title="No maintenance jobs match your filters"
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
                  <tr className="border-b border-[#E8EDF3] bg-[#F6F8FB] text-[#111827]">
                    <th
                      className="px-4 py-3.5 font-semibold whitespace-nowrap"
                      aria-sort={ariaSortFor("ticketId")}
                    >
                      <SortHeaderButton
                        label="Job ID"
                        field="ticketId"
                        activeField={sortField}
                        direction={sortDirection}
                        onToggle={handleSortToggle}
                      />
                    </th>
                    <th
                      className="px-4 py-3.5 font-semibold whitespace-nowrap"
                      aria-sort={ariaSortFor("propertyName")}
                    >
                      <SortHeaderButton
                        label="Property / Unit"
                        field="propertyName"
                        activeField={sortField}
                        direction={sortDirection}
                        onToggle={handleSortToggle}
                      />
                    </th>
                    <th className="px-4 py-3.5 font-semibold">Issue Description</th>
                    <th className="px-4 py-3.5 text-center font-semibold whitespace-nowrap">
                      Source
                    </th>
                    <th className="px-4 py-3.5 font-semibold whitespace-nowrap">
                      Contractor / Assigned To
                    </th>
                    <th
                      className="px-4 py-3.5 text-right font-semibold whitespace-nowrap"
                      aria-sort={ariaSortFor("cost")}
                    >
                      <SortHeaderButton
                        label="Job Cost"
                        field="cost"
                        activeField={sortField}
                        direction={sortDirection}
                        onToggle={handleSortToggle}
                        align="right"
                      />
                    </th>
                    <th
                      className="px-4 py-3.5 text-center font-semibold whitespace-nowrap"
                      aria-sort={ariaSortFor("status")}
                    >
                      <SortHeaderButton
                        label="Status"
                        field="status"
                        activeField={sortField}
                        direction={sortDirection}
                        onToggle={handleSortToggle}
                        align="center"
                      />
                    </th>
                    <th className="px-4 py-3.5 text-center font-semibold whitespace-nowrap">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F4]">
                  {pageItems.map((job) => {
                    const hasInvoiceAmount = job.invoiceSubmitted && job.invoice !== null;
                    const invoiceAmount = hasInvoiceAmount ? job.invoice!.finalAmount : null;

                    return (
                      <tr
                        key={job.id}
                        className="transition-colors hover:bg-[#FAF8F4]"
                      >
                        {/* 1. Job ID (+ Reported Date subtitle) */}
                        <td className="px-4 py-3.5 whitespace-nowrap align-top">
                          <Link
                            href={`/maintenance/${job.id}`}
                            className="font-semibold text-[#102541] hover:underline"
                          >
                            {job.ticketId}
                          </Link>
                          <p className="mt-0.5 text-xs text-[#64748B]">{job.reportedDate}</p>
                        </td>

                        {/* 2. Property / Unit */}
                        <td className="px-4 py-3.5 align-top text-[#252B35]">
                          <p className="font-medium leading-snug">{job.propertyName}</p>
                          <p className="mt-0.5 text-xs text-[#64748B]">
                            {job.unitName ? `${job.unitName} · ${job.branch}` : job.branch}
                          </p>
                        </td>

                        {/* 3. Issue Description (Title + Concise Clamped Description + Priority) */}
                        <td className="max-w-[280px] px-4 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/maintenance/${job.id}`}
                              className="font-semibold text-[#1E242E] hover:text-[#102541] hover:underline"
                            >
                              {job.issueTitle}
                            </Link>
                            <PriorityBadge
                              priority={job.priority}
                              className="px-2 py-0 text-[10px]"
                            />
                          </div>
                          <p
                            title={job.issueDescription}
                            className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#64748B]"
                          >
                            {job.issueDescription}
                          </p>
                        </td>

                        {/* 4. Source */}
                        <td className="px-4 py-3.5 text-center align-top whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-medium",
                              SOURCE_BADGE_STYLES[job.source]
                            )}
                          >
                            {job.source}
                          </span>
                        </td>

                        {/* 5. Contractor / Assigned To */}
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          {job.assignee ? (
                            <div>
                              <p className="font-medium text-[#252B35]">
                                {getAssigneeDisplayName(job.assignee)}
                              </p>
                              <span
                                className={cn(
                                  "mt-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                  job.assignee.assigneeType === "Contractor"
                                    ? "bg-[#B8955C]/15 text-[#85622C]"
                                    : "bg-[#102541]/10 text-[#102541]"
                                )}
                              >
                                {job.assignee.assigneeType === "Contractor"
                                  ? "External Contractor"
                                  : "Internal Staff"}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-[#64748B]">
                              Not Assigned
                            </span>
                          )}
                        </td>

                        {/* 6. Job Cost */}
                        <td className="px-4 py-3.5 text-right align-top whitespace-nowrap tabular-nums">
                          {invoiceAmount !== null ? (
                            <div>
                              <p className="font-semibold text-[#102541]">
                                {formatCurrencyGbp(invoiceAmount)}
                              </p>
                              <p className="mt-0.5 text-[11px] font-medium text-[#0F766E]">
                                Invoice
                              </p>
                            </div>
                          ) : job.estimatedCost !== null ? (
                            <div>
                              <p className="font-semibold text-[#252B35]">
                                {formatCurrencyGbp(job.estimatedCost)}
                              </p>
                              <p className="mt-0.5 text-[11px] font-medium text-[#64748B]">
                                Est.
                              </p>
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-[#64748B]">
                              Not set
                            </span>
                          )}
                        </td>

                        {/* 7. Status */}
                        <td className="px-4 py-3.5 text-center align-top">
                          <div className="flex flex-col items-center gap-1">
                            <JobStatusBadge status={job.status} />
                            {job.invoiceSubmitted && job.status !== "Completed" && (
                              <span className="text-[11px] font-medium text-[#0F766E]">
                                Invoice Submitted
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 8. Actions */}
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex items-center justify-center gap-2">
                            <Link
                              href={`/maintenance/${job.id}`}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] transition-colors hover:text-[#102541]"
                            >
                              <Eye className="h-4 w-4" aria-hidden="true" />
                              View
                            </Link>
                            <PermissionGate permission="maintenance:write">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`More actions for ${job.ticketId}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#4B5563] transition-colors hover:bg-[#F3EFE8] hover:text-[#102541] cursor-pointer"
                                  >
                                    <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-52">
                                  <DropdownMenuItem
                                    onSelect={() => router.push(`/maintenance/${job.id}`)}
                                  >
                                    <Eye
                                      className="h-4 w-4 text-[#6B7280]"
                                      aria-hidden="true"
                                    />
                                    View Job Details
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      router.push(`/maintenance/${job.id}/assign`)
                                    }
                                  >
                                    <UserPlus
                                      className="h-4 w-4 text-[#6B7280]"
                                      aria-hidden="true"
                                    />
                                    {job.assignee
                                      ? "Reassign Job"
                                      : "Assign Contractor / Staff"}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      router.push(`/maintenance/${job.id}/invoice`)
                                    }
                                  >
                                    <Receipt
                                      className="h-4 w-4 text-[#6B7280]"
                                      aria-hidden="true"
                                    />
                                    Attach Contractor Invoice
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </PermissionGate>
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
            <p className="text-sm font-semibold text-[#1E242E]">
              Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, totalItems)} of{" "}
              {totalItems} jobs
            </p>

            <nav
              aria-label="Maintenance directory pagination"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-[#4B5563] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>

              {visiblePageNumbers.map((item, idx) =>
                item === "ellipsis" ? (
                  <span
                    key={`ellipsis-${idx}`}
                    className="px-1.5 text-xs font-semibold text-[#6B7280]"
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
                      "flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors cursor-pointer",
                      safePage === item
                        ? "border-[#102541] bg-[#102541] text-white"
                        : "border-[#E5E0D8] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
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
                className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-[#252B35] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </nav>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}

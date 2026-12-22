"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  Info,
  Mail,
  MoreVertical,
  Phone,
  Plus,
  PlusCircle,
  Power,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { RoleGuard } from "@/components/shared/role-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { BranchStatusBadge } from "@/features/administration/components/admin-badges";
import { AuditLogPanel } from "@/features/administration/components/audit-log-panel";
import {
  BranchFormDialog,
  BranchFormFields,
} from "@/features/administration/components/branch-dialogs";
import { useAdminStore } from "@/features/administration/context/admin-store-context";
import {
  formatGBPWhole,
  getEmployeeFullName,
  type BranchStatus,
  type ManagedBranch,
} from "@/features/administration/data/admin-module-data";
import { cn } from "@/lib/utils";

type BranchDirectoryTab = "list" | "add" | "audit";

const PAGE_SIZE = 6;

export function BranchesView() {
  const router = useRouter();
  const {
    branches,
    employees,
    getBranchMetrics,
    getEmployeeById,
    addBranch,
    updateBranch,
    setBranchStatus,
  } = useAdminStore();

  const [activeTab, setActiveTab] = useState<BranchDirectoryTab>("list");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [managerFilter, setManagerFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  // Dialogs
  const [editingBranch, setEditingBranch] = useState<ManagedBranch | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    branch: ManagedBranch;
    nextStatus: BranchStatus;
  } | null>(null);

  const managerOptions = useMemo(() => {
    const ids = new Set(branches.map((b) => b.managerEmployeeId).filter(Boolean));
    return Array.from(ids)
      .map((id) => getEmployeeById(id))
      .filter((emp): emp is NonNullable<typeof emp> => Boolean(emp));
  }, [branches, getEmployeeById]);

  const filteredBranches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branches.filter((br) => {
      if (statusFilter !== "all" && br.status !== statusFilter) return false;
      if (managerFilter !== "all" && br.managerEmployeeId !== managerFilter) return false;
      if (q) {
        const manager = getEmployeeById(br.managerEmployeeId);
        const managerName = manager ? getEmployeeFullName(manager) : "";
        const hay =
          `${br.name} ${br.code} ${br.address} ${br.email} ${br.phone} ${managerName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [branches, getEmployeeById, managerFilter, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredBranches.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedBranches = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredBranches.slice(start, start + PAGE_SIZE);
  }, [filteredBranches, safePage]);

  const hasActiveFilters =
    Boolean(search.trim()) || statusFilter !== "all" || managerFilter !== "all";

  const startIndex = filteredBranches.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(safePage * PAGE_SIZE, filteredBranches.length);

  const handleConfirmBranchStatus = () => {
    if (!statusConfirmTarget) return;
    const { branch, nextStatus } = statusConfirmTarget;
    setBranchStatus(branch.id, nextStatus);
    toast.success(`${branch.name} is now ${nextStatus}.`);
    setStatusConfirmTarget(null);
  };

  return (
    <RoleGuard requiredPermission="branches:view">
      <div className="space-y-5">
        {/* Breadcrumb matching Screenshot 7 */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 font-medium text-[#667085] transition-colors hover:text-[#102541]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Admin
          </Link>
          <span className="text-[#9CA3AF]">/</span>
          <span className="font-semibold text-[#102541]">Branch Management</span>
        </nav>

        {/* Page Heading */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#102541] sm:text-[28px]">
            Branch Management
          </h1>
          <p className="mt-1 text-sm text-[#667085]">
            Manage company branches and their performance.
          </p>
        </div>

        {/* Module Sub-Tabs matching Screenshot 7: Branch List | Add Branch | Activity / Audit Log */}
        <div
          role="tablist"
          aria-label="Branch management sections"
          className="flex flex-wrap items-center gap-2 border-b border-[#E5E0D8] pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "list"}
            onClick={() => setActiveTab("list")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "list"
                ? "border-[#B8955C]/40 bg-white text-[#B8955C] shadow-xs"
                : "border-[#E5E7EB] bg-white/75 text-[#252B35] hover:bg-white hover:text-[#102541]"
            )}
          >
            <Building2 className="h-4 w-4" aria-hidden="true" />
            Branch List
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "add"}
            onClick={() => setActiveTab("add")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "add"
                ? "border-[#B8955C]/40 bg-white text-[#B8955C] shadow-xs"
                : "border-[#E5E7EB] bg-white/75 text-[#252B35] hover:bg-white hover:text-[#102541]"
            )}
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            Add Branch
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "audit"}
            onClick={() => setActiveTab("audit")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "audit"
                ? "border-[#B8955C]/40 bg-white text-[#B8955C] shadow-xs"
                : "border-[#E5E7EB] bg-white/75 text-[#252B35] hover:bg-white hover:text-[#102541]"
            )}
          >
            <Info className="h-4 w-4" aria-hidden="true" />
            Activity / Audit Log
          </button>
        </div>

        {/* TAB 1: BRANCH LIST */}
        {activeTab === "list" && (
          <div className="space-y-4">
            {/* Toolbar matching Screenshot 7 */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[240px] max-w-lg">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                    aria-hidden="true"
                  />
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search branches (Name, Code, Address or Manager)"
                    aria-label="Search branches by Name, Code, Address or Manager"
                    className="h-10 border-[#DCD6CC] bg-white pl-9 text-sm"
                  />
                </div>

                <select
                  aria-label="Filter branches by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-[140px] rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm font-medium text-[#252B35] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
                >
                  <option value="all">Status</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>

                <select
                  aria-label="Filter branches by manager"
                  value={managerFilter}
                  onChange={(e) => {
                    setManagerFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-[165px] rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm font-medium text-[#252B35] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
                >
                  <option value="all">Manager</option>
                  {managerOptions.map((mgr) => (
                    <option key={mgr.id} value={mgr.id}>
                      {getEmployeeFullName(mgr)}
                    </option>
                  ))}
                </select>

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                      setManagerFilter("all");
                      setPage(1);
                    }}
                    className="h-10 text-xs font-medium text-[#667085] hover:text-[#102541]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </Button>
                )}
              </div>

              <Button
                type="button"
                onClick={() => setActiveTab("add")}
                className="h-10 shrink-0 bg-[#102541] px-4 text-sm font-semibold text-white hover:bg-[#19365E] shadow-xs"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Branch
              </Button>
            </div>

            {/* Branch Directory Table */}
            <Card className="overflow-hidden border-[#E5E7EB] bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1060px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F1F3F6]">
                      <th scope="col" className="px-5 py-3.5 text-sm font-semibold text-[#102541]">
                        Branch Name
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3.5 text-center text-sm font-semibold text-[#102541]"
                      >
                        Branch Code
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Address
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Phone / Email
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Branch Manager
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3.5 text-center text-sm font-semibold text-[#102541]"
                      >
                        Active Properties
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3.5 text-center text-sm font-semibold text-[#102541]"
                      >
                        Occupancy %
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3.5 text-right text-sm font-semibold text-[#102541]"
                      >
                        Monthly Rent Roll
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3.5 text-center text-sm font-semibold text-[#102541]"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3.5 text-right text-sm font-semibold text-[#102541]"
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {paginatedBranches.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-6 py-12 text-center">
                          <p className="text-sm font-semibold text-[#102541]">
                            No branches found
                          </p>
                          <p className="mt-1 text-xs text-[#667085]">
                            Try clearing your search or status/manager filters, or create a new branch.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      paginatedBranches.map((branch) => {
                        const metrics = getBranchMetrics(branch.id);
                        const manager = getEmployeeById(branch.managerEmployeeId);
                        const managerName = manager ? getEmployeeFullName(manager) : "Unassigned";

                        return (
                          <tr
                            key={branch.id}
                            className="transition-colors hover:bg-[#FAF8F4]"
                          >
                            <td className="px-5 py-4">
                              <Link
                                href={`/admin/branches/${branch.id}`}
                                className="font-semibold text-[#102541] hover:text-[#B8955C] hover:underline"
                              >
                                {branch.name}
                              </Link>
                            </td>
                            <td className="px-3 py-4 text-center">
                              <span className="inline-flex rounded-md bg-[#F3F4F6] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#102541]">
                                {branch.code}
                              </span>
                            </td>
                            <td className="px-4 py-4 text-sm text-[#252B35]">
                              {branch.address}
                            </td>
                            <td className="px-4 py-4">
                              <div className="space-y-1 text-xs text-[#252B35]">
                                <div className="flex items-center gap-1.5">
                                  <Mail
                                    className="h-3.5 w-3.5 shrink-0 text-[#667085]"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{branch.email}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Phone
                                    className="h-3.5 w-3.5 shrink-0 text-[#667085]"
                                    aria-hidden="true"
                                  />
                                  <span>{branch.phone}</span>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-4 text-sm font-medium text-[#252B35] whitespace-nowrap">
                              {managerName}
                            </td>
                            <td className="px-3 py-4 text-center text-sm font-semibold text-[#102541]">
                              {metrics.activeProperties}
                            </td>
                            <td className="px-3 py-4 text-center text-sm font-semibold text-[#102541]">
                              {metrics.occupancyPercent}%
                            </td>
                            <td className="px-4 py-4 text-right text-sm font-semibold text-[#102541] whitespace-nowrap">
                              {formatGBPWhole(metrics.monthlyRentRoll)}
                            </td>
                            <td className="px-3 py-4 text-center">
                              <BranchStatusBadge status={branch.status} />
                            </td>
                            <td className="px-4 py-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <Link
                                  href={`/admin/branches/${branch.id}`}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#252B35] transition-colors hover:border-[#B8955C] hover:text-[#102541]"
                                >
                                  <Eye className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
                                  View
                                </Link>

                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label={`More actions for ${branch.name}`}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[#667085] transition-colors hover:border-[#E5E7EB] hover:bg-white hover:text-[#102541] cursor-pointer"
                                    >
                                      <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-48">
                                    <DropdownMenuItem
                                      onClick={() => router.push(`/admin/branches/${branch.id}`)}
                                    >
                                      <Eye className="h-4 w-4 text-[#667085]" aria-hidden="true" />
                                      View Branch
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setEditingBranch(branch);
                                        setEditDialogOpen(true);
                                      }}
                                    >
                                      <Edit3 className="h-4 w-4 text-[#667085]" aria-hidden="true" />
                                      Edit Branch
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() =>
                                        setStatusConfirmTarget({
                                          branch,
                                          nextStatus:
                                            branch.status === "Active" ? "Inactive" : "Active",
                                        })
                                      }
                                      className={
                                        branch.status === "Active"
                                          ? "text-[#DC2626] focus:text-[#DC2626]"
                                          : "text-[#16A34A] focus:text-[#16A34A]"
                                      }
                                    >
                                      <Power className="h-4 w-4" aria-hidden="true" />
                                      {branch.status === "Active"
                                        ? "Deactivate Branch"
                                        : "Activate Branch"}
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Pagination Footer matching Screenshot 7 */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[#667085]">
                Showing {startIndex}–{endIndex} of {filteredBranches.length} branch
                {filteredBranches.length === 1 ? "" : "es"}
              </p>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCD6CC] bg-white text-[#252B35] transition-colors hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setPage(num)}
                    className={cn(
                      "inline-flex h-8 w-8 items-center justify-center rounded-md text-xs font-semibold transition-colors cursor-pointer",
                      num === safePage
                        ? "bg-[#102541] text-white"
                        : "border border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                    )}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCD6CC] bg-white text-[#252B35] transition-colors hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ADD BRANCH */}
        {activeTab === "add" && (
          <Card className="border-[#E5E7EB] bg-white p-6 shadow-xs">
            <div className="mb-5 border-b border-[#F0ECE4] pb-4">
              <h2 className="text-lg font-bold text-[#102541]">Add New Branch</h2>
              <p className="mt-1 text-sm text-[#667085]">
                Create a regional Premier Properties office and assign an existing employee as Branch Manager.
              </p>
            </div>
            <BranchFormFields
              key={`add-branch-${branches.length}`}
              employees={employees}
              existingCodes={branches.map((b) => b.code)}
              submitLabel="Create Branch"
              onCancel={() => setActiveTab("list")}
              onSubmit={async (input) => {
                try {
                  const created = await addBranch(input);
                  toast.success(`${created.name} (${created.code}) created.`);
                  setActiveTab("list");
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Unable to create branch.");
                }
              }}
            />
          </Card>
        )}

        {/* TAB 3: ACTIVITY / AUDIT LOG */}
        {activeTab === "audit" && <AuditLogPanel />}

        {/* Edit Branch Dialog */}
        <BranchFormDialog
          key={editingBranch?.id ?? "edit-closed"}
          open={editDialogOpen}
          onOpenChange={(open) => {
            setEditDialogOpen(open);
            if (!open) setEditingBranch(null);
          }}
          branch={editingBranch}
          employees={employees}
          existingCodes={branches.map((b) => b.code)}
          onSubmit={(input) => {
            if (!editingBranch) return;
            updateBranch(editingBranch.id, input);
            toast.success(`Updated ${input.name}.`);
          }}
        />

        {/* Activate / Deactivate Branch Confirmation */}
        <ConfirmDialog
          open={Boolean(statusConfirmTarget)}
          onOpenChange={(open) => {
            if (!open) setStatusConfirmTarget(null);
          }}
          title={
            statusConfirmTarget?.nextStatus === "Inactive"
              ? "Deactivate Branch?"
              : "Activate Branch?"
          }
          description={
            statusConfirmTarget
              ? statusConfirmTarget.nextStatus === "Inactive"
                ? `Deactivating ${statusConfirmTarget.branch.name} (${statusConfirmTarget.branch.code}) will mark it Inactive and prevent new property reassignments into this branch.`
                : `Activating ${statusConfirmTarget.branch.name} (${statusConfirmTarget.branch.code}) will restore it to Active status.`
              : ""
          }
          confirmLabel={
            statusConfirmTarget?.nextStatus === "Inactive"
              ? "Deactivate Branch"
              : "Activate Branch"
          }
          destructive={statusConfirmTarget?.nextStatus === "Inactive"}
          onConfirm={handleConfirmBranchStatus}
        />
      </div>
    </RoleGuard>
  );
}

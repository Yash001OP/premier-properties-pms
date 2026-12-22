"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  History,
  KeyRound,
  MoreVertical,
  Play,
  Plus,
  Search,
  Shield,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { RoleGuard } from "@/components/shared/role-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { EmployeeStatusBadge } from "@/features/administration/components/admin-badges";
import { AuditLogPanel } from "@/features/administration/components/audit-log-panel";
import { EmployeeFormDialog } from "@/features/administration/components/employee-dialogs";
import { RolesPermissionsPanel } from "@/features/administration/components/roles-permissions-panel";
import { useAdminStore } from "@/features/administration/context/admin-store-context";
import {
  ADMIN_ROLES,
  formatAssignedBranchesLabel,
  getEmployeeFullName,
  ROLE_LABEL_MAP,
  type AdminRoleKey,
  type EmployeeStatus,
  type ManagedEmployee,
} from "@/features/administration/data/admin-module-data";
import { cn } from "@/lib/utils";

export type EmployeeTabKey = "employees" | "roles" | "audit";

const PAGE_SIZE = 5;

export function EmployeesView({ initialTab = "employees" }: { initialTab?: EmployeeTabKey }) {
  const router = useRouter();
  const {
    employees,
    branches,
    addEmployee,
    updateEmployee,
    setEmployeeStatus,
    bulkSetEmployeeStatus,
    resetEmployeePassword,
  } = useAdminStore();

  const [activeTab, setActiveTab] = useState<EmployeeTabKey>(initialTab);
  const [selectedRoleForMatrix, setSelectedRoleForMatrix] = useState<AdminRoleKey>("director");
  const [auditActorFilter, setAuditActorFilter] = useState<string>("all");

  // Directory filters
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  // Selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Dialog states
  const [formOpen, setFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<ManagedEmployee | null>(null);
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    employee: ManagedEmployee;
    nextStatus: EmployeeStatus;
  } | null>(null);
  const [bulkStatusTarget, setBulkStatusTarget] = useState<EmployeeStatus | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<ManagedEmployee | null>(null);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (roleFilter !== "all" && emp.role !== roleFilter) return false;
      if (statusFilter !== "all" && emp.status !== statusFilter) return false;
      if (branchFilter !== "all") {
        if (!emp.allBranches && !emp.branchIds.includes(branchFilter)) return false;
      }
      if (q) {
        const hay =
          `${emp.firstName} ${emp.lastName} ${emp.email} ${emp.phone} ${emp.jobTitle} ${ROLE_LABEL_MAP[emp.role]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [branchFilter, employees, roleFilter, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedEmployees = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEmployees.slice(start, start + PAGE_SIZE);
  }, [filteredEmployees, safePage]);

  const allOnPageSelected =
    paginatedEmployees.length > 0 &&
    paginatedEmployees.every((emp) => selectedIds.includes(emp.id));

  const toggleSelectAllOnPage = (checked: boolean) => {
    if (checked) {
      const merged = new Set([...selectedIds, ...paginatedEmployees.map((e) => e.id)]);
      setSelectedIds(Array.from(merged));
    } else {
      const pageIds = new Set(paginatedEmployees.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    }
  };

  const toggleRowSelection = (employeeId: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? Array.from(new Set([...prev, employeeId])) : prev.filter((id) => id !== employeeId)
    );
  };

  const handleOpenEdit = (emp: ManagedEmployee) => {
    setEditingEmployee(emp);
    setFormOpen(true);
  };

  const handleEditPermissionsForRole = (role: AdminRoleKey) => {
    setSelectedRoleForMatrix(role);
    setActiveTab("roles");
  };

  const handleViewAuditForEmployee = (emp: ManagedEmployee) => {
    setAuditActorFilter(getEmployeeFullName(emp));
    setActiveTab("audit");
  };

  const handleRequestStatusToggle = (emp: ManagedEmployee) => {
    const nextStatus: EmployeeStatus = emp.status === "Active" ? "Suspended" : "Active";
    setStatusConfirmTarget({ employee: emp, nextStatus });
  };

  const handleConfirmStatusChange = () => {
    if (!statusConfirmTarget) return;
    const { employee, nextStatus } = statusConfirmTarget;
    setEmployeeStatus(employee.id, nextStatus);
    toast.success(
      `${getEmployeeFullName(employee)} is now ${nextStatus}.`
    );
    setStatusConfirmTarget(null);
  };

  const handleConfirmResetPassword = () => {
    if (!resetPasswordTarget) return;
    resetEmployeePassword(resetPasswordTarget.id);
    toast.success(
      `Mock password reset recorded for ${resetPasswordTarget.email} (no email sent in frontend preview).`
    );
    setResetPasswordTarget(null);
  };

  const handleExportSelectedCsv = () => {
    const chosen = employees.filter((e) => selectedIds.includes(e.id));
    if (chosen.length === 0) return;
    const header = ["Full Name", "Email", "Phone", "Role", "Assigned Branches", "Status", "Last Login"];
    const rows = chosen.map((e) => [
      getEmployeeFullName(e),
      e.email,
      e.phone,
      ROLE_LABEL_MAP[e.role],
      formatAssignedBranchesLabel(e, branches),
      e.status,
      e.lastLogin ?? "No login yet",
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "premier-properties-employees.csv";
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${chosen.length} employee record${chosen.length === 1 ? "" : "s"} to CSV.`);
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    roleFilter !== "all" ||
    branchFilter !== "all" ||
    statusFilter !== "all";

  const startIndex = filteredEmployees.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(safePage * PAGE_SIZE, filteredEmployees.length);

  return (
    <RoleGuard requiredPermission="employees:view">
      <div className="space-y-5">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 font-medium text-[#667085] transition-colors hover:text-[#102541]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Admin
          </Link>
          <span className="text-[#9CA3AF]">/</span>
          <span className="font-semibold text-[#102541]">Employee Management</span>
        </nav>

        {/* Page Heading */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#102541] sm:text-[28px]">
            Employee Management
          </h1>
          <p className="mt-1 text-sm text-[#667085]">
            Manage employees, roles and access across branches.
          </p>
        </div>

        {/* Module Sub-Tabs: Employees | Roles & Permissions | Activity / Audit Log */}
        <div
          role="tablist"
          aria-label="Employee management sections"
          className="flex flex-wrap items-center gap-2 border-b border-[#E5E0D8] pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "employees"}
            onClick={() => setActiveTab("employees")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "employees"
                ? "bg-[#B8955C] text-white shadow-xs"
                : "text-[#252B35] hover:bg-white/70 hover:text-[#102541]"
            )}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            Employees
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "roles"}
            onClick={() => setActiveTab("roles")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "roles"
                ? "bg-[#B8955C] text-white shadow-xs"
                : "text-[#252B35] hover:bg-white/70 hover:text-[#102541]"
            )}
          >
            <Shield className="h-4 w-4" aria-hidden="true" />
            Roles &amp; Permissions
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "audit"}
            onClick={() => {
              setAuditActorFilter("all");
              setActiveTab("audit");
            }}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
              activeTab === "audit"
                ? "bg-[#B8955C] text-white shadow-xs"
                : "text-[#252B35] hover:bg-white/70 hover:text-[#102541]"
            )}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            Activity / Audit Log
          </button>
        </div>

        {/* TAB 1: EMPLOYEE DIRECTORY */}
        {activeTab === "employees" && (
          <div className="space-y-4">
            {/* Toolbar matching Screenshot 8 */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[230px] max-w-md">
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
                    placeholder="Search Employees (Name, Email or Phone)"
                    aria-label="Search Employees by Name, Email or Phone"
                    className="h-10 border-[#DCD6CC] bg-white pl-9 text-sm"
                  />
                </div>

                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-[140px] rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm font-medium text-[#252B35] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
                >
                  <option value="all">Role</option>
                  {ADMIN_ROLES.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by assigned branch"
                  value={branchFilter}
                  onChange={(e) => {
                    setBranchFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-[155px] rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm font-medium text-[#252B35] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
                >
                  <option value="all">Assigned Branch</option>
                  {branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.shortName}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-[125px] rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm font-medium text-[#252B35] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
                >
                  <option value="all">Status</option>
                  <option value="Active">Active</option>
                  <option value="Invited">Invited</option>
                  <option value="Suspended">Suspended</option>
                </select>

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setRoleFilter("all");
                      setBranchFilter("all");
                      setStatusFilter("all");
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
                asChild
                className="h-10 shrink-0 bg-[#B8955C] px-4 text-sm font-semibold text-white hover:bg-[#A3814B] shadow-xs"
              >
                <Link href="/admin/employees/new">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Employee
                </Link>
              </Button>
            </div>

            {/* Bulk Selection Bar */}
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#B8955C]/40 bg-[#FAF6EE] px-4 py-2.5 text-sm">
                <span className="font-medium text-[#102541]">
                  {selectedIds.length} employee{selectedIds.length === 1 ? "" : "s"} selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setBulkStatusTarget("Active")}
                    className="h-8 border-[#BBF7D0] bg-white text-xs text-[#16A34A] hover:bg-[#DCFCE7]"
                  >
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Activate Selected
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setBulkStatusTarget("Suspended")}
                    className="h-8 border-[#FECACA] bg-white text-xs text-[#DC2626] hover:bg-[#FEE2E2]"
                  >
                    <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    Suspend Selected
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleExportSelectedCsv}
                    className="h-8 border-[#DCD6CC] bg-white text-xs"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export Selected CSV
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds([])}
                    className="h-8 text-xs text-[#64748B]"
                  >
                    Clear Selection
                  </Button>
                </div>
              </div>
            )}

            {/* Employee Directory Table */}
            <Card className="overflow-hidden border-[#E5E7EB] bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F1F3F6]">
                      <th scope="col" className="w-12 px-4 py-3.5 text-center">
                        <Checkbox
                          checked={allOnPageSelected}
                          onCheckedChange={(checked) => toggleSelectAllOnPage(checked === true)}
                          aria-label="Select all employees on current page"
                        />
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Full Name
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Email
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Phone
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Role
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Assigned Branch(es)
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-sm font-semibold text-[#102541]">
                        Last Login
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
                    {paginatedEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-12 text-center">
                          <p className="text-sm font-semibold text-[#102541]">
                            No employees found
                          </p>
                          <p className="mt-1 text-xs text-[#667085]">
                            Try adjusting your search query or filters, or add a new employee.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      paginatedEmployees.map((emp) => {
                        const fullName = getEmployeeFullName(emp);
                        const branchLabel = formatAssignedBranchesLabel(emp, branches);
                        const checked = selectedIds.includes(emp.id);
                        return (
                          <tr
                            key={emp.id}
                            className={cn(
                              "transition-colors hover:bg-[#FAF8F4]",
                              checked && "bg-[#FAF6EE]/60"
                            )}
                          >
                            <td className="px-4 py-3.5 text-center">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(c) => toggleRowSelection(emp.id, c === true)}
                                aria-label={`Select ${fullName}`}
                              />
                            </td>
                            <td className="px-4 py-3.5">
                              <Link
                                href={`/admin/employees/${emp.id}`}
                                className="text-left font-semibold text-[#102541] hover:text-[#B8955C] hover:underline"
                              >
                                {fullName}
                              </Link>
                            </td>
                            <td className="px-4 py-3.5 text-sm text-[#252B35]">{emp.email}</td>
                            <td className="px-4 py-3.5 text-sm text-[#252B35] whitespace-nowrap">
                              {emp.phone}
                            </td>
                            <td className="px-4 py-3.5 text-sm text-[#252B35] whitespace-nowrap">
                              {ROLE_LABEL_MAP[emp.role]}
                            </td>
                            <td className="px-4 py-3.5 text-sm text-[#252B35]">
                              {branchLabel}
                            </td>
                            <td className="px-4 py-3.5">
                              <EmployeeStatusBadge status={emp.status} />
                            </td>
                            <td className="px-4 py-3.5 text-sm text-[#252B35] whitespace-nowrap">
                              {emp.lastLogin ? (
                                emp.lastLogin
                              ) : (
                                <span className="text-[#667085]">No login yet</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <Link
                                  href={`/admin/employees/${emp.id}`}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#252B35] transition-colors hover:border-[#B8955C] hover:text-[#102541]"
                                >
                                  <Eye className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                                  View
                                </Link>

                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label={`More actions for ${fullName}`}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[#64748B] transition-colors hover:border-[#E5E7EB] hover:bg-white hover:text-[#102541] cursor-pointer"
                                    >
                                      <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-52">
                                    <DropdownMenuItem
                                      onClick={() => router.push(`/admin/employees/${emp.id}`)}
                                    >
                                      <Eye className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                                      View Employee
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleOpenEdit(emp)}>
                                      <Edit3 className="h-4 w-4 text-[#667085]" aria-hidden="true" />
                                      Edit Employee
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() => setResetPasswordTarget(emp)}
                                    >
                                      <KeyRound
                                        className="h-4 w-4 text-[#667085]"
                                        aria-hidden="true"
                                      />
                                      Reset Password
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handleEditPermissionsForRole(emp.role)}
                                    >
                                      <Shield
                                        className="h-4 w-4 text-[#667085]"
                                        aria-hidden="true"
                                      />
                                      Edit Permissions
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handleRequestStatusToggle(emp)}
                                      className={
                                        emp.status === "Active"
                                          ? "text-[#DC2626] focus:text-[#DC2626]"
                                          : "text-[#16A34A] focus:text-[#16A34A]"
                                      }
                                    >
                                      {emp.status === "Active" ? (
                                        <>
                                          <UserX className="h-4 w-4" aria-hidden="true" />
                                          Suspend Employee
                                        </>
                                      ) : (
                                        <>
                                          <Play className="h-4 w-4" aria-hidden="true" />
                                          Activate Employee
                                        </>
                                      )}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() => handleViewAuditForEmployee(emp)}
                                    >
                                      <History
                                        className="h-4 w-4 text-[#667085]"
                                        aria-hidden="true"
                                      />
                                      View Audit Trail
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

            {/* Pagination Footer matching Screenshot 8 */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[#667085]">
                Showing {startIndex}–{endIndex} of {filteredEmployees.length} employee
                {filteredEmployees.length === 1 ? "" : "s"}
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

        {/* TAB 2: ROLES & PERMISSIONS */}
        {activeTab === "roles" && (
          <RolesPermissionsPanel
            selectedRole={selectedRoleForMatrix}
            onSelectRole={setSelectedRoleForMatrix}
          />
        )}

        {/* TAB 3: ACTIVITY / AUDIT LOG */}
        {activeTab === "audit" && (
          <AuditLogPanel key={auditActorFilter} initialActorName={auditActorFilter} />
        )}

        {/* Add / Edit Employee Dialog */}
        <EmployeeFormDialog
          key={editingEmployee?.id ?? (formOpen ? "new-open" : "new-closed")}
          open={formOpen}
          onOpenChange={setFormOpen}
          employee={editingEmployee}
          branches={branches}
          existingEmails={employees.map((e) => e.email)}
          onSubmit={async (input) => {
            if (editingEmployee) {
              updateEmployee(editingEmployee.id, input);
              toast.success(`Updated ${input.firstName} ${input.lastName}.`);
            } else {
              try {
                const created = await addEmployee(input);
                toast.success(
                  `${getEmployeeFullName(created)} added to Employee Directory (${created.status}).`
                );
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Unable to create employee.");
              }
            }
          }}
        />

        {/* Activate / Suspend Confirmation */}
        <ConfirmDialog
          open={Boolean(statusConfirmTarget)}
          onOpenChange={(open) => {
            if (!open) setStatusConfirmTarget(null);
          }}
          title={
            statusConfirmTarget?.nextStatus === "Suspended"
              ? "Suspend Employee Account?"
              : "Activate Employee Account?"
          }
          description={
            statusConfirmTarget
              ? statusConfirmTarget.nextStatus === "Suspended"
                ? `Suspending ${getEmployeeFullName(statusConfirmTarget.employee)} will revoke their active status across all assigned branches until reactivated.`
                : `Activating ${getEmployeeFullName(statusConfirmTarget.employee)} will restore their Active status in the directory and assigned branches.`
              : ""
          }
          confirmLabel={
            statusConfirmTarget?.nextStatus === "Suspended"
              ? "Suspend Employee"
              : "Activate Employee"
          }
          destructive={statusConfirmTarget?.nextStatus === "Suspended"}
          onConfirm={handleConfirmStatusChange}
        />

        {/* Bulk Activate / Suspend Confirmation */}
        <ConfirmDialog
          open={Boolean(bulkStatusTarget)}
          onOpenChange={(open) => {
            if (!open) setBulkStatusTarget(null);
          }}
          title={
            bulkStatusTarget === "Suspended"
              ? `Suspend ${selectedIds.length} Selected Employee(s)?`
              : `Activate ${selectedIds.length} Selected Employee(s)?`
          }
          description={
            bulkStatusTarget === "Suspended"
              ? `All ${selectedIds.length} selected accounts will be set to Suspended across their assigned branches.`
              : `All ${selectedIds.length} selected accounts will be restored to Active status.`
          }
          confirmLabel={
            bulkStatusTarget === "Suspended" ? "Suspend Selected" : "Activate Selected"
          }
          destructive={bulkStatusTarget === "Suspended"}
          onConfirm={() => {
            if (!bulkStatusTarget) return;
            bulkSetEmployeeStatus(selectedIds, bulkStatusTarget);
            toast.success(
              `Updated ${selectedIds.length} selected employee account(s) to ${bulkStatusTarget}.`
            );
            setSelectedIds([]);
            setBulkStatusTarget(null);
          }}
        />

        {/* Reset Password Confirmation */}
        <ConfirmDialog
          open={Boolean(resetPasswordTarget)}
          onOpenChange={(open) => {
            if (!open) setResetPasswordTarget(null);
          }}
          title="Reset Employee Password?"
          description={
            resetPasswordTarget
              ? `Log a password reset request for ${getEmployeeFullName(resetPasswordTarget)} (${resetPasswordTarget.email})? This is a frontend mock action; no real email will be dispatched.`
              : ""
          }
          confirmLabel="Confirm Reset"
          onConfirm={handleConfirmResetPassword}
        />
      </div>
    </RoleGuard>
  );
}

"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import type { Branch, Employee, Property } from "@/types/entities";
import {
  mapLiveAuditLog,
  mapLiveBranch,
  mapLiveEmployee,
  mapLiveProperty,
  matrixRowToPermissionCodes,
  permissionCodesToMatrix,
} from "@/features/administration/lib/map-live-admin";
import { resolveCrossModulePropertyLink } from "@/features/properties/shared/resolve-property-link";
import {
  computeBranchMetrics,
  formatCurrentAuditTimestamp,
  getEmployeeFullName,
  INITIAL_AUDIT_LOGS,
  INITIAL_BRANCH_PROPERTIES,
  INITIAL_BRANCHES,
  INITIAL_EMPLOYEES,
  INITIAL_PERMISSION_MATRIX,
  ROLE_LABEL_MAP,
  type AdminRoleKey,
  type AuditActionType,
  type AuditLogEntry,
  type BranchPropertyRecord,
  type BranchStatus,
  type ComputedBranchMetrics,
  type EmployeeStatus,
  type ManagedBranch,
  type ManagedEmployee,
  type PermissionModuleKey,
  type PermissionRowState,
  type RolePermissionMatrix,
} from "@/features/administration/data/admin-module-data";

export interface EmployeeFormInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  jobTitle: string;
  role: AdminRoleKey;
  allBranches: boolean;
  branchIds: string[];
  status: EmployeeStatus;
  sendInvitation?: boolean;
  notes?: string;
}

export interface BranchFormInput {
  name: string;
  code: string;
  address: string;
  phone: string;
  email: string;
  managerEmployeeId: string;
  status: BranchStatus;
  notes?: string;
}

interface AdminStoreContextValue {
  employees: ManagedEmployee[];
  branches: ManagedBranch[];
  branchProperties: BranchPropertyRecord[];
  permissionMatrix: RolePermissionMatrix;
  auditLogs: AuditLogEntry[];

  // Employee actions
  addEmployee: (input: EmployeeFormInput) => Promise<ManagedEmployee>;
  updateEmployee: (employeeId: string, input: EmployeeFormInput) => void;
  setEmployeeStatus: (employeeId: string, status: EmployeeStatus) => void;
  bulkSetEmployeeStatus: (employeeIds: string[], status: EmployeeStatus) => void;
  resetEmployeePassword: (employeeId: string) => void;

  // Branch & staff assignment actions
  addBranch: (input: BranchFormInput) => Promise<ManagedBranch>;
  updateBranch: (branchId: string, input: BranchFormInput) => void;
  setBranchStatus: (branchId: string, status: BranchStatus) => void;
  assignEmployeeToBranch: (
    employeeId: string,
    branchId: string,
    updatedRole?: AdminRoleKey
  ) => void;
  removeEmployeeFromBranch: (employeeId: string, branchId: string) => void;

  // Property reassignment
  reassignProperty: (propertyId: string, destinationBranchId: string) => void;

  // Role permissions
  saveRolePermissions: (
    role: AdminRoleKey,
    nextPermissions: Record<PermissionModuleKey, PermissionRowState>
  ) => void;

  // Derived selectors
  getBranchById: (branchId: string) => ManagedBranch | undefined;
  getEmployeeById: (employeeId: string) => ManagedEmployee | undefined;
  getBranchStaff: (branchId: string) => ManagedEmployee[];
  getBranchProperties: (branchId: string) => BranchPropertyRecord[];
  getBranchMetrics: (branchId: string) => ComputedBranchMetrics;
}

const AdminStoreContext = createContext<AdminStoreContextValue | null>(null);

function deriveShortName(branchName: string): string {
  const cleaned = branchName.replace(/^Premier Properties\s+/i, "").trim();
  return cleaned || branchName.trim();
}

function formatTodayDisplay(): string {
  const now = new Date();
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(now.getDate()).padStart(2, "0")} ${months[now.getMonth()]} ${now.getFullYear()}`;
}

export function AdminStoreProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [employees, setEmployees] = useState<ManagedEmployee[]>(
    IS_MOCK_MODE ? INITIAL_EMPLOYEES : []
  );
  const [branches, setBranches] = useState<ManagedBranch[]>(
    IS_MOCK_MODE ? INITIAL_BRANCHES : []
  );
  const [branchProperties, setBranchProperties] = useState<BranchPropertyRecord[]>(
    IS_MOCK_MODE ? INITIAL_BRANCH_PROPERTIES : []
  );
  const [permissionMatrix, setPermissionMatrix] = useState<RolePermissionMatrix>(() => {
    const cloned = {} as RolePermissionMatrix;
    (Object.keys(INITIAL_PERMISSION_MATRIX) as AdminRoleKey[]).forEach((role) => {
      cloned[role] = { ...INITIAL_PERMISSION_MATRIX[role] };
      (Object.keys(cloned[role]) as PermissionModuleKey[]).forEach((mod) => {
        cloned[role][mod] = { ...INITIAL_PERMISSION_MATRIX[role][mod] };
      });
    });
    return cloned;
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    IS_MOCK_MODE ? INITIAL_AUDIT_LOGS : []
  );

  const reloadLiveAdmin = useCallback(async () => {
    if (IS_MOCK_MODE || !isAuthenticated) return;

    let liveEmployees: Employee[] = [];
    try {
      liveEmployees = await apiRequest<Employee[]>("/users");
      setEmployees(liveEmployees.map(mapLiveEmployee));
    } catch {
      setEmployees([]);
    }

    try {
      const liveBranches = await apiRequest<Branch[]>("/branches");
      setBranches(
        liveBranches.map((branch) =>
          mapLiveBranch(
            branch,
            liveEmployees.find((emp) => emp.name === branch.managerName)?.id ?? ""
          )
        )
      );
    } catch {
      setBranches([]);
    }

    try {
      const liveProperties = await apiRequest<Property[]>("/properties");
      setBranchProperties(liveProperties.map(mapLiveProperty));
    } catch {
      setBranchProperties([]);
    }

    try {
      const roles = await apiRequest<{
        roles: Array<{ code: string; permissions: string[] }>;
      }>("/roles");
      setPermissionMatrix(permissionCodesToMatrix(roles.roles));
    } catch {
      // Role matrix remains at the last known local copy when the caller lacks roles:view.
    }

    try {
      const logs = await apiRequest<
        Array<{
          id: string;
          action: string;
          entityType: string;
          entityId: string;
          createdAt: string;
          actor?: { fullName?: string; id?: string } | null;
          branch?: { id?: string; name?: string } | null;
        }>
      >("/audit-logs", { params: { page: 1, pageSize: 100 } });
      setAuditLogs(logs.map(mapLiveAuditLog));
    } catch {
      setAuditLogs([]);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void reloadLiveAdmin();
  }, [reloadLiveAdmin]);

  const appendAudit = useCallback(
    (entry: {
      action: AuditActionType;
      record: string;
      recordHref?: string;
      branchId: string | "all";
      branchLabel: string;
      details: string;
    }) => {
      const { dateTimeLabel, isoDate } = formatCurrentAuditTimestamp();
      const actorName = user?.name ?? "Alice Morgan";
      const actorRole: AdminRoleKey = (user?.role as AdminRoleKey) ?? "director";
      const newEntry: AuditLogEntry = {
        id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        actorName,
        actorRole,
        action: entry.action,
        record: entry.record,
        recordHref: entry.recordHref,
        dateTimeLabel,
        isoDate,
        timestampMs: Date.now(),
        branchId: entry.branchId,
        branchLabel: entry.branchLabel,
        details: entry.details,
      };
      setAuditLogs((prev) => [newEntry, ...prev]);
    },
    [user]
  );

  const addEmployee = useCallback(
    async (input: EmployeeFormInput): Promise<ManagedEmployee> => {
      if (!IS_MOCK_MODE) {
        const branchId = input.branchIds[0] ?? branches[0]?.id;
        if (!branchId) {
          throw new Error("A branch is required to create an employee");
        }
        const createdEmployee = await apiRequest<Employee>("/users", {
          method: "POST",
          body: {
            name: `${input.firstName.trim()} ${input.lastName.trim()}`.trim(),
            email: input.email.trim().toLowerCase(),
            phone: input.phone.trim(),
            role: input.role,
            jobTitle: input.jobTitle.trim(),
            branchId,
            additionalBranchIds: input.allBranches ? branches.map((b) => b.id) : input.branchIds,
            status: input.sendInvitation ? "Invited" : input.status === "Suspended" ? "Suspended" : "Active",
          },
        });
        await reloadLiveAdmin();
        return mapLiveEmployee(createdEmployee);
      }
      const resolvedStatus: EmployeeStatus = input.sendInvitation ? "Invited" : input.status;
      const created: ManagedEmployee = {
        id: `emp-${String(Date.now()).slice(-5)}`,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        jobTitle: input.jobTitle.trim(),
        role: input.role,
        allBranches: input.allBranches,
        branchIds: input.allBranches ? [] : Array.from(new Set(input.branchIds)),
        status: resolvedStatus,
        lastLogin:
          resolvedStatus === "Invited" ? null : formatCurrentAuditTimestamp().dateTimeLabel,
        createdDate: formatTodayDisplay(),
        notes: input.notes?.trim() || undefined,
      };
      setEmployees((prev) => [created, ...prev]);

      const firstBranch = branches.find((b) => created.branchIds.includes(b.id));
      appendAudit({
        action: "Created",
        record: `Employee: ${getEmployeeFullName(created)}`,
        recordHref: `/admin/employees/${created.id}`,
        branchId: firstBranch?.id ?? "all",
        branchLabel: firstBranch?.shortName ?? "All Branches",
        details: `Created ${ROLE_LABEL_MAP[created.role]} account (${created.status}) for ${getEmployeeFullName(created)}${input.sendInvitation ? " with mock invitation queued" : ""}.`,
      });
      return created;
    },
    [appendAudit, branches, reloadLiveAdmin]
  );

  const updateEmployee = useCallback(
    (employeeId: string, input: EmployeeFormInput) => {
      if (!IS_MOCK_MODE) {
        void apiRequest(`/users/${employeeId}`, {
          method: "PATCH",
          body: {
            name: `${input.firstName.trim()} ${input.lastName.trim()}`.trim(),
            phone: input.phone.trim(),
            role: input.role,
            jobTitle: input.jobTitle.trim(),
            branchId: input.branchIds[0],
            branchIds: input.allBranches ? branches.map((b) => b.id) : input.branchIds,
            status: input.status === "Suspended" ? "Suspended" : input.status === "Invited" ? "Invited" : "Active",
          },
        }).then(() => reloadLiveAdmin());
        return;
      }
      const fullName = `${input.firstName.trim()} ${input.lastName.trim()}`;
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === employeeId
            ? {
                ...emp,
                firstName: input.firstName.trim(),
                lastName: input.lastName.trim(),
                email: input.email.trim().toLowerCase(),
                phone: input.phone.trim(),
                jobTitle: input.jobTitle.trim(),
                role: input.role,
                allBranches: input.allBranches,
                branchIds: input.allBranches ? [] : Array.from(new Set(input.branchIds)),
                status: input.status,
                notes: input.notes?.trim() || undefined,
              }
            : emp
        )
      );

      const firstBranch = branches.find((b) => input.branchIds.includes(b.id));
      appendAudit({
        action: "Updated",
        record: `Employee: ${fullName}`,
        recordHref: `/admin/employees/${employeeId}`,
        branchId: firstBranch?.id ?? "all",
        branchLabel: input.allBranches ? "All Branches" : firstBranch?.shortName ?? "All Branches",
        details: `Updated profile, role (${ROLE_LABEL_MAP[input.role]}), and branch assignment for ${fullName}.`,
      });
    },
    [appendAudit, branches, reloadLiveAdmin]
  );

  const setEmployeeStatus = useCallback(
    (employeeId: string, status: EmployeeStatus) => {
      if (!IS_MOCK_MODE) {
        void apiRequest(`/users/${employeeId}`, {
          method: "PATCH",
          body: { status: status === "Suspended" ? "Suspended" : status === "Invited" ? "Invited" : "Active" },
        }).then(() => reloadLiveAdmin());
        return;
      }
      const target = employees.find((e) => e.id === employeeId);
      if (!target) return;

      setEmployees((prev) =>
        prev.map((emp) => (emp.id === employeeId ? { ...emp, status } : emp))
      );

      const firstBranch = branches.find((b) => target.branchIds.includes(b.id));
      const action: AuditActionType =
        status === "Suspended"
          ? "Employee Suspended"
          : status === "Active"
            ? "Employee Activated"
            : "Updated";

      appendAudit({
        action,
        record: `Employee: ${getEmployeeFullName(target)}`,
        recordHref: `/admin/employees/${employeeId}`,
        branchId: firstBranch?.id ?? "all",
        branchLabel: firstBranch?.shortName ?? "All Branches",
        details: `Changed account status for ${getEmployeeFullName(target)} from ${target.status} to ${status}.`,
      });
    },
    [appendAudit, branches, employees, reloadLiveAdmin]
  );

  const bulkSetEmployeeStatus = useCallback(
    (employeeIds: string[], status: EmployeeStatus) => {
      const idSet = new Set(employeeIds);
      const affected = employees.filter((e) => idSet.has(e.id) && e.status !== status);
      if (affected.length === 0) return;

      setEmployees((prev) =>
        prev.map((emp) => (idSet.has(emp.id) ? { ...emp, status } : emp))
      );

      const action: AuditActionType =
        status === "Suspended"
          ? "Employee Suspended"
          : status === "Active"
            ? "Employee Activated"
            : "Updated";

      appendAudit({
        action,
        record: `Bulk Employees (${affected.length} accounts)`,
        recordHref: "/admin/employees",
        branchId: "all",
        branchLabel: "All Branches",
        details: `Updated ${affected.length} employee account(s) to ${status}: ${affected
          .map((e) => getEmployeeFullName(e))
          .join(", ")}.`,
      });
    },
    [appendAudit, employees]
  );

  const resetEmployeePassword = useCallback(
    (employeeId: string) => {
      const target = employees.find((e) => e.id === employeeId);
      if (!target) return;
      const firstBranch = branches.find((b) => target.branchIds.includes(b.id));
      appendAudit({
        action: "Password Reset",
        record: `Employee: ${getEmployeeFullName(target)}`,
        recordHref: `/admin/employees/${employeeId}`,
        branchId: firstBranch?.id ?? "all",
        branchLabel: firstBranch?.shortName ?? "All Branches",
        details: `Issued mock password reset request for ${target.email} (frontend preview only).`,
      });
    },
    [appendAudit, branches, employees]
  );

  const addBranch = useCallback(
    async (input: BranchFormInput): Promise<ManagedBranch> => {
      if (!IS_MOCK_MODE) {
        const manager = employees.find((e) => e.id === input.managerEmployeeId);
        const createdBranch = await apiRequest<Branch>("/branches", {
          method: "POST",
          body: {
            name: input.name.trim(),
            code: input.code.trim().toUpperCase(),
            address: input.address.trim(),
            postcode: "SW1A 1AA",
            phone: input.phone.trim(),
            email: input.email.trim().toLowerCase(),
            managerName: manager ? `${manager.firstName} ${manager.lastName}` : "Unassigned",
            managerUserId: input.managerEmployeeId || null,
            status: input.status,
          },
        });
        await reloadLiveAdmin();
        return mapLiveBranch(createdBranch, input.managerEmployeeId);
      }
      const code = input.code.trim().toUpperCase();
      const id = `br-${code.toLowerCase().replace(/[^a-z0-9]/g, "")}-${String(Date.now()).slice(-3)}`;
      const created: ManagedBranch = {
        id,
        name: input.name.trim(),
        shortName: deriveShortName(input.name),
        code,
        address: input.address.trim(),
        phone: input.phone.trim(),
        email: input.email.trim().toLowerCase(),
        managerEmployeeId: input.managerEmployeeId,
        status: input.status,
        notes: input.notes?.trim() || undefined,
        createdDate: formatTodayDisplay(),
        baseline: {
          activeProperties: 0,
          privateProperties: 0,
          councilProperties: 0,
          totalUnits: 0,
          occupiedUnits: 0,
          monthlyRentRoll: 0,
        },
      };

      setBranches((prev) => [...prev, created]);

      // Ensure chosen manager is assigned to the newly created branch
      if (input.managerEmployeeId) {
        setEmployees((prev) =>
          prev.map((emp) => {
            if (emp.id !== input.managerEmployeeId) return emp;
            if (emp.branchIds.includes(id)) return emp;
            return { ...emp, branchIds: [...emp.branchIds, id] };
          })
        );
      }

      appendAudit({
        action: "Created",
        record: `Branch: ${created.name} (${created.code})`,
        recordHref: `/admin/branches/${created.id}`,
        branchId: created.id,
        branchLabel: created.shortName,
        details: `Registered new branch office ${created.name} (${created.code}) at ${created.address}.`,
      });
      return created;
    },
    [appendAudit, employees, reloadLiveAdmin]
  );

  const updateBranch = useCallback(
    (branchId: string, input: BranchFormInput) => {
      if (!IS_MOCK_MODE) {
        const manager = employees.find((e) => e.id === input.managerEmployeeId);
        void apiRequest(`/branches/${branchId}`, {
          method: "PATCH",
          body: {
            name: input.name.trim(),
            code: input.code.trim().toUpperCase(),
            address: input.address.trim(),
            phone: input.phone.trim(),
            email: input.email.trim().toLowerCase(),
            managerName: manager ? `${manager.firstName} ${manager.lastName}` : "Unassigned",
            managerUserId: input.managerEmployeeId || null,
            status: input.status,
          },
        }).then(() => reloadLiveAdmin());
        return;
      }
      const code = input.code.trim().toUpperCase();
      const shortName = deriveShortName(input.name);
      setBranches((prev) =>
        prev.map((br) =>
          br.id === branchId
            ? {
                ...br,
                name: input.name.trim(),
                shortName,
                code,
                address: input.address.trim(),
                phone: input.phone.trim(),
                email: input.email.trim().toLowerCase(),
                managerEmployeeId: input.managerEmployeeId,
                status: input.status,
                notes: input.notes?.trim() || undefined,
              }
            : br
        )
      );

      // Keep manager assigned to this branch so Branch Details & Assigned Staff stay consistent
      if (input.managerEmployeeId) {
        setEmployees((prev) =>
          prev.map((emp) => {
            if (emp.id !== input.managerEmployeeId) return emp;
            if (emp.branchIds.includes(branchId)) return emp;
            return { ...emp, branchIds: [...emp.branchIds, branchId] };
          })
        );
      }

      appendAudit({
        action: "Branch Updated",
        record: `Branch: ${input.name.trim()} (${code})`,
        recordHref: `/admin/branches/${branchId}`,
        branchId,
        branchLabel: shortName,
        details: `Updated office details, contact information, and manager for ${input.name.trim()}.`,
      });
    },
    [appendAudit, employees, reloadLiveAdmin]
  );

  const setBranchStatus = useCallback(
    (branchId: string, status: BranchStatus) => {
      const target = branches.find((b) => b.id === branchId);
      if (!target) return;

      setBranches((prev) =>
        prev.map((br) => (br.id === branchId ? { ...br, status } : br))
      );

      appendAudit({
        action: "Branch Updated",
        record: `Branch: ${target.name}`,
        recordHref: `/admin/branches/${branchId}`,
        branchId,
        branchLabel: target.shortName,
        details: `Changed branch status for ${target.name} (${target.code}) from ${target.status} to ${status}.`,
      });
    },
    [appendAudit, branches]
  );

  const assignEmployeeToBranch = useCallback(
    (employeeId: string, branchId: string, updatedRole?: AdminRoleKey) => {
      const emp = employees.find((e) => e.id === employeeId);
      const branch = branches.find((b) => b.id === branchId);
      if (!emp || !branch) return;

      setEmployees((prev) =>
        prev.map((item) => {
          if (item.id !== employeeId) return item;
          const nextBranchIds = item.branchIds.includes(branchId)
            ? item.branchIds
            : [...item.branchIds, branchId];
          return {
            ...item,
            branchIds: nextBranchIds,
            role: updatedRole ?? item.role,
          };
        })
      );

      appendAudit({
        action: "Assigned",
        record: `Staff: ${getEmployeeFullName(emp)} → ${branch.shortName}`,
        recordHref: `/admin/branches/${branch.id}`,
        branchId: branch.id,
        branchLabel: branch.shortName,
        details: `Assigned ${getEmployeeFullName(emp)} (${ROLE_LABEL_MAP[updatedRole ?? emp.role]}) to ${branch.name}.`,
      });
    },
    [appendAudit, branches, employees]
  );

  const removeEmployeeFromBranch = useCallback(
    (employeeId: string, branchId: string) => {
      const emp = employees.find((e) => e.id === employeeId);
      const branch = branches.find((b) => b.id === branchId);
      if (!emp || !branch) return;

      setEmployees((prev) =>
        prev.map((item) => {
          if (item.id !== employeeId) return item;
          return {
            ...item,
            branchIds: item.branchIds.filter((id) => id !== branchId),
          };
        })
      );

      appendAudit({
        action: "Removed",
        record: `Staff: ${getEmployeeFullName(emp)} from ${branch.shortName}`,
        recordHref: `/admin/branches/${branch.id}`,
        branchId: branch.id,
        branchLabel: branch.shortName,
        details: `Removed ${getEmployeeFullName(emp)} from ${branch.name} staff roster (employee record preserved).`,
      });
    },
    [appendAudit, branches, employees]
  );

  const reassignProperty = useCallback(
    (propertyId: string, destinationBranchId: string) => {
      const prop = branchProperties.find((p) => p.id === propertyId);
      const destBranch = branches.find((b) => b.id === destinationBranchId);
      if (!prop || !destBranch || prop.branchId === destinationBranchId) return;

      const sourceBranch = branches.find((b) => b.id === prop.branchId);

      setBranchProperties((prev) =>
        prev.map((item) =>
          item.id === propertyId ? { ...item, branchId: destinationBranchId } : item
        )
      );

      const resolvedPropertyLink = resolveCrossModulePropertyLink({
        address: prop.address,
        postcode: prop.postcode,
      });

      appendAudit({
        action: "Reassigned",
        record: `Property: ${prop.propertyCode} (${prop.address.split(",")[0]})`,
        recordHref: resolvedPropertyLink.resolved
          ? resolvedPropertyLink.href
          : undefined,
        branchId: destBranch.id,
        branchLabel: destBranch.shortName,
        details: `Reassigned ${prop.propertyCode} (${prop.address}) from ${sourceBranch?.name ?? "Previous Branch"} to ${destBranch.name}.`,
      });
    },
    [appendAudit, branchProperties, branches]
  );

  const saveRolePermissions = useCallback(
    (
      role: AdminRoleKey,
      nextPermissions: Record<PermissionModuleKey, PermissionRowState>
    ) => {
      setPermissionMatrix((prev) => ({
        ...prev,
        [role]: nextPermissions,
      }));

      if (!IS_MOCK_MODE) {
        void apiRequest("/roles", {
          method: "POST",
          body: {
            roleCode: role,
            permissionCodes: matrixRowToPermissionCodes(nextPermissions),
          },
        }).then(() => reloadLiveAdmin());
        return;
      }

      appendAudit({
        action: "Permission Changed",
        record: `Role Matrix: ${ROLE_LABEL_MAP[role]}`,
        recordHref: "/admin/roles",
        branchId: "all",
        branchLabel: "All Branches",
        details: `Saved updated module permissions for the ${ROLE_LABEL_MAP[role]} role in frontend preview state.`,
      });
    },
    [appendAudit, reloadLiveAdmin]
  );

  const getBranchById = useCallback(
    (branchId: string) => branches.find((b) => b.id === branchId),
    [branches]
  );

  const getEmployeeById = useCallback(
    (employeeId: string) => employees.find((e) => e.id === employeeId),
    [employees]
  );

  const getBranchStaff = useCallback(
    (branchId: string) => employees.filter((e) => e.branchIds.includes(branchId)),
    [employees]
  );

  const getBranchProperties = useCallback(
    (branchId: string) => branchProperties.filter((p) => p.branchId === branchId),
    [branchProperties]
  );

  const getBranchMetrics = useCallback(
    (branchId: string): ComputedBranchMetrics => {
      const branch = branches.find((b) => b.id === branchId);
      if (!branch) {
        return {
          activeProperties: 0,
          privateProperties: 0,
          councilProperties: 0,
          privatePercent: 0,
          councilPercent: 0,
          totalUnits: 0,
          occupiedUnits: 0,
          occupancyPercent: 0,
          vacantPercent: 0,
          monthlyRentRoll: 0,
        };
      }
      return computeBranchMetrics(branch, branchProperties);
    },
    [branchProperties, branches]
  );

  const value = useMemo<AdminStoreContextValue>(
    () => ({
      employees,
      branches,
      branchProperties,
      permissionMatrix,
      auditLogs,
      addEmployee,
      updateEmployee,
      setEmployeeStatus,
      bulkSetEmployeeStatus,
      resetEmployeePassword,
      addBranch,
      updateBranch,
      setBranchStatus,
      assignEmployeeToBranch,
      removeEmployeeFromBranch,
      reassignProperty,
      saveRolePermissions,
      getBranchById,
      getEmployeeById,
      getBranchStaff,
      getBranchProperties,
      getBranchMetrics,
    }),
    [
      employees,
      branches,
      branchProperties,
      permissionMatrix,
      auditLogs,
      addEmployee,
      updateEmployee,
      setEmployeeStatus,
      bulkSetEmployeeStatus,
      resetEmployeePassword,
      addBranch,
      updateBranch,
      setBranchStatus,
      assignEmployeeToBranch,
      removeEmployeeFromBranch,
      reassignProperty,
      saveRolePermissions,
      getBranchById,
      getEmployeeById,
      getBranchStaff,
      getBranchProperties,
      getBranchMetrics,
    ]
  );

  return (
    <AdminStoreContext.Provider value={value}>{children}</AdminStoreContext.Provider>
  );
}

export function useAdminStore(): AdminStoreContextValue {
  const ctx = useContext(AdminStoreContext);
  if (!ctx) {
    throw new Error("useAdminStore must be used within AdminStoreProvider");
  }
  return ctx;
}

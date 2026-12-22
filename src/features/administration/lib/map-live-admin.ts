import type { Branch, Employee, Property } from "@/types/entities";
import {
  INITIAL_PERMISSION_MATRIX,
  type AdminRoleKey,
  type AuditActionType,
  type AuditLogEntry,
  type BranchPropertyRecord,
  type EmployeeStatus,
  type ManagedBranch,
  type ManagedEmployee,
  type PermissionModuleKey,
  type PermissionRowState,
  type RolePermissionMatrix,
} from "@/features/administration/data/admin-module-data";

export function mapEmployeeStatus(status: Employee["status"]): EmployeeStatus {
  if (status === "Invited") return "Invited";
  if (status === "Suspended" || status === "Inactive" || status === "On Leave") {
    return "Suspended";
  }
  return "Active";
}

export function mapLiveEmployee(employee: Employee): ManagedEmployee {
  const [firstName, ...rest] = employee.name.split(" ");
  return {
    id: employee.id,
    firstName: employee.firstName ?? firstName ?? employee.name,
    lastName: employee.lastName ?? rest.join(" "),
    email: employee.email,
    phone: employee.phone,
    jobTitle: employee.jobTitle ?? employee.roleLabel,
    role: employee.role,
    allBranches: employee.allBranches ?? employee.role === "director",
    branchIds: employee.branchIds ?? (employee.branchId !== "all" ? [employee.branchId] : []),
    status: mapEmployeeStatus(employee.status),
    lastLogin: employee.lastLoginAt ?? null,
    createdDate: employee.startDate,
  };
}

export function mapLiveBranch(branch: Branch, managerEmployeeId = ""): ManagedBranch {
  const shortName = branch.name.replace(/^Premier Properties\s+/i, "").trim() || branch.name;
  return {
    id: branch.id,
    name: branch.name,
    shortName,
    code: branch.code,
    address: `${branch.address}, ${branch.postcode}`,
    phone: branch.phone,
    email: branch.email,
    managerEmployeeId,
    status: branch.status,
    createdDate: "",
    baseline: {
      activeProperties: branch.propertyCount,
      privateProperties: 0,
      councilProperties: 0,
      totalUnits: branch.unitCount,
      occupiedUnits: 0,
      monthlyRentRoll: 0,
    },
  };
}

export function mapLiveProperty(property: Property): BranchPropertyRecord {
  return {
    id: property.id,
    propertyCode: property.code,
    propertyRouteId: property.id,
    address: property.title,
    postcode: property.postcode,
    type: "Private",
    landlord: property.landlordName ?? "",
    status:
      property.occupancyStatus === "Booked"
        ? "Active"
        : property.openMaintenanceCount > 0
          ? "Maintenance"
          : "Vacant",
    branchId: property.branchId,
    totalUnits: property.unitCount,
    occupiedUnits: property.occupancyStatus === "Booked" ? property.unitCount : 0,
    monthlyRent: property.monthlyRentTarget ?? 0,
  };
}

function emptyRow(): PermissionRowState {
  return { view: false, create: false, edit: false, delete: false, export: false };
}

const MODULE_PERMISSIONS: Record<
  PermissionModuleKey,
  { view: string[]; write: string[]; export?: string[] }
> = {
  dashboard: { view: ["dashboard:view"], write: ["dashboard:view"] },
  properties: { view: ["properties:view"], write: ["properties:write"] },
  units: { view: ["units:view"], write: ["units:write"] },
  tenants: { view: ["tenants:view"], write: ["tenants:write"] },
  landlords: { view: ["landlords:view"], write: ["landlords:write"] },
  maintenance: { view: ["maintenance:view"], write: ["maintenance:write"] },
  compliance: { view: ["compliance:view"], write: ["compliance:write"] },
  finance: { view: ["finance:view"], write: ["finance:write"] },
  reports: { view: ["reports:view"], write: ["reports:view"], export: ["reports:export"] },
  files: { view: ["files:view"], write: ["files:write"] },
  administration: {
    view: ["admin:view", "employees:view", "branches:view", "roles:view"],
    write: ["admin:write", "employees:write", "branches:write", "roles:write"],
  },
};

export function permissionCodesToMatrix(
  roles: Array<{ code: string; permissions: string[] }>
): RolePermissionMatrix {
  const matrix = structuredClone(INITIAL_PERMISSION_MATRIX);
  for (const role of roles) {
    const key = role.code as AdminRoleKey;
    if (!matrix[key]) continue;
    const granted = new Set(role.permissions);
    (Object.keys(MODULE_PERMISSIONS) as PermissionModuleKey[]).forEach((moduleKey) => {
      const map = MODULE_PERMISSIONS[moduleKey];
      const view = map.view.some((code) => granted.has(code));
      const write = map.write.some((code) => granted.has(code));
      const exp = (map.export ?? []).some((code) => granted.has(code));
      matrix[key][moduleKey] = {
        view,
        create: write,
        edit: write,
        delete: write,
        export: exp || write,
      };
    });
  }
  return matrix;
}

export function matrixRowToPermissionCodes(
  grid: Record<PermissionModuleKey, PermissionRowState>
): string[] {
  const codes = new Set<string>();
  (Object.keys(MODULE_PERMISSIONS) as PermissionModuleKey[]).forEach((moduleKey) => {
    const row = grid[moduleKey] ?? emptyRow();
    const map = MODULE_PERMISSIONS[moduleKey];
    if (row.view) map.view.forEach((code) => codes.add(code));
    if (row.create || row.edit || row.delete) map.write.forEach((code) => codes.add(code));
    if (row.export) (map.export ?? map.write).forEach((code) => codes.add(code));
  });
  if (codes.size === 0) codes.add("dashboard:view");
  return Array.from(codes);
}

export function mapLiveAuditLog(row: {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor?: { fullName?: string; id?: string } | null;
  branch?: { id?: string; name?: string } | null;
  afterJson?: unknown;
}): AuditLogEntry {
  const created = new Date(row.createdAt);
  const action: AuditActionType = row.action.includes("create")
    ? "Created"
    : row.action.includes("role") || row.action.includes("permission")
      ? "Permission Changed"
      : row.action.includes("suspend")
        ? "Employee Suspended"
        : "Updated";
  return {
    id: row.id,
    actorName: row.actor?.fullName ?? "System",
    actorEmployeeId: row.actor?.id,
    actorRole: "director",
    action,
    record: `${row.entityType} ${row.entityId}`,
    dateTimeLabel: created.toLocaleString("en-GB"),
    isoDate: created.toISOString().slice(0, 10),
    timestampMs: created.getTime(),
    branchId: row.branch?.id ?? "all",
    branchLabel: row.branch?.name ?? "All Branches",
    details: row.action,
  };
}

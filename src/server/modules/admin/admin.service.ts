import { z } from "zod";
import { RecordStatus, UserStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertDirector,
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { BusinessRuleError, ConflictError, NotFoundError } from "@/server/http/errors";
import { computeInitials, formatDateOnly, toNumber } from "@/server/modules/common/mappers";
import { hashPassword } from "@/server/utils/crypto";
import type { Branch, Employee, SystemSettings, UserRole } from "@/types/entities";

// ============================================================================
// DTOs
// ============================================================================

export const createBranchSchema = z.object({
  code: z.string().trim().min(2).max(20).optional(),
  name: z.string().trim().min(2).max(120),
  area: z.string().trim().min(2).max(160).default("London"),
  address: z.string().trim().min(2).max(255),
  postcode: z.string().trim().min(2).max(16),
  phone: z.string().trim().min(3).max(40).default(""),
  email: z.string().trim().email(),
  managerName: z.string().trim().min(2).max(120).default("Unassigned"),
  managerUserId: z.string().uuid().optional().nullable(),
  status: z.enum(["Active", "Inactive"]).default("Active"),
});

export const updateBranchSchema = createBranchSchema.partial();

export const createEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().default(""),
  role: z.enum([
    "director",
    "branch_manager",
    "compliance_officer",
    "property_officer",
    "finance_accountant",
    "maintenance_coordinator",
    "hr",
  ]),
  department: z.string().trim().default("Operations"),
  jobTitle: z.string().trim().optional(),
  branchId: z.string().uuid(),
  additionalBranchIds: z.array(z.string().uuid()).optional(),
  startDate: z.string().optional(),
  status: z.enum(["Active", "On Leave", "Inactive", "Invited", "Suspended"]).default("Active"),
  password: z.string().min(8).optional(),
});

export const updateEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().optional(),
  role: createEmployeeSchema.shape.role.optional(),
  department: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  branchId: z.string().uuid().optional(),
  branchIds: z.array(z.string().uuid()).optional(),
  status: z.enum(["Active", "On Leave", "Inactive", "Invited", "Suspended"]).optional(),
});

export const updateRolePermissionsSchema = z.object({
  roleCode: createEmployeeSchema.shape.role,
  permissionCodes: z.array(z.string().min(3)).min(1),
});

export const updateSettingsSchema = z.object({
  organisationName: z.string().trim().min(2).max(160).optional(),
  tradingName: z.string().trim().min(2).max(160).optional(),
  companyRegistrationNo: z.string().trim().max(40).optional(),
  dateFormat: z.enum(["DD/MM/YYYY", "YYYY-MM-DD"]).optional(),
  complianceAlertDays: z.coerce.number().int().min(1).max(180).optional(),
  leaseRenewalNoticeDays: z.coerce.number().int().min(7).max(180).optional(),
  defaultManagementFeePercent: z.coerce.number().min(0).max(50).optional(),
  emailDigestEnabled: z.boolean().optional(),
  smsUrgentAlertsEnabled: z.boolean().optional(),
  autoAssignMaintenance: z.boolean().optional(),
});

// ============================================================================
// Mappers
// ============================================================================

function mapBranch(
  b: {
    id: string;
    code: string;
    name: string;
    area: string;
    address: string;
    postcode: string;
    phone: string;
    email: string;
    managerName: string;
    status: RecordStatus;
    _count?: { properties: number; units: number; userBranches: number };
  }
): Branch {
  return {
    id: b.id,
    code: b.code,
    name: b.name,
    area: b.area,
    address: b.address,
    postcode: b.postcode,
    phone: b.phone,
    email: b.email,
    managerName: b.managerName,
    propertyCount: b._count?.properties ?? 0,
    unitCount: b._count?.units ?? 0,
    staffCount: b._count?.userBranches ?? 0,
    status: b.status === RecordStatus.ACTIVE ? "Active" : "Inactive",
  };
}

function mapUserStatusToEmployee(status: UserStatus): Employee["status"] {
  if (status === UserStatus.ON_LEAVE) return "On Leave";
  if (status === UserStatus.INVITED) return "Invited";
  if (status === UserStatus.SUSPENDED) return "Suspended";
  if (status === UserStatus.ACTIVE) return "Active";
  return "Inactive";
}

function mapEmployeeStatusToUser(status: string): UserStatus {
  if (status === "On Leave") return UserStatus.ON_LEAVE;
  if (status === "Suspended") return UserStatus.SUSPENDED;
  if (status === "Invited") return UserStatus.INVITED;
  if (status === "Inactive") return UserStatus.INACTIVE;
  return UserStatus.ACTIVE;
}

// ============================================================================
// Service Functions
// ============================================================================

export async function listBranches(ctx: AuthContext): Promise<Branch[]> {
  assertPermission(ctx, "branches:view");
  const whereBranch = ctx.isAllBranches ? {} : { id: { in: ctx.allowedBranchIds } };
  const rows = await prisma.branch.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...whereBranch,
    },
    include: {
      _count: {
        select: {
          properties: { where: { deletedAt: null } },
          units: { where: { deletedAt: null } },
          userBranches: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });
  return rows.map(mapBranch);
}

export async function getBranchById(ctx: AuthContext, branchId: string) {
  assertPermission(ctx, "branches:view");
  assertBranchAccess(ctx, branchId);
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, companyId: ctx.companyId, deletedAt: null },
    include: {
      _count: {
        select: {
          properties: { where: { deletedAt: null } },
          units: { where: { deletedAt: null } },
          userBranches: true,
        },
      },
    },
  });
  if (!branch) throw new NotFoundError("Branch");
  return mapBranch(branch);
}

export async function createBranch(
  ctx: AuthContext,
  input: z.infer<typeof createBranchSchema>,
  requestId: string
): Promise<Branch> {
  assertPermission(ctx, "branches:write");
  const count = await prisma.branch.count({ where: { companyId: ctx.companyId } });
  const code =
    input.code ??
    `BR-${String(count + 1).padStart(2, "0")}`;

  const created = await withTransaction(async (tx) => {
    const branch = await tx.branch.create({
      data: {
        companyId: ctx.companyId,
        code,
        name: input.name,
        area: input.area,
        address: input.address,
        postcode: input.postcode.toUpperCase(),
        phone: input.phone,
        email: input.email.toLowerCase(),
        managerUserId: input.managerUserId ?? null,
        managerName: input.managerName,
        status: input.status === "Active" ? RecordStatus.ACTIVE : RecordStatus.INACTIVE,
      },
      include: {
        _count: { select: { properties: true, units: true, userBranches: true } },
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: branch.id,
        actorUserId: ctx.userId,
        action: "branch.create",
        entityType: "Branch",
        entityId: branch.id,
        afterJson: branch,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return branch;
  });

  return mapBranch(created);
}

export async function updateBranch(
  ctx: AuthContext,
  branchId: string,
  input: z.infer<typeof updateBranchSchema>,
  requestId: string
): Promise<Branch> {
  assertPermission(ctx, "branches:write");
  const existing = await prisma.branch.findFirst({
    where: { id: branchId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Branch");
  assertBranchAccess(ctx, existing.id);

  const updated = await withTransaction(async (tx) => {
    const branch = await tx.branch.update({
      where: { id: branchId },
      data: {
        ...(input.code ? { code: input.code } : {}),
        ...(input.name ? { name: input.name } : {}),
        ...(input.area ? { area: input.area } : {}),
        ...(input.address ? { address: input.address } : {}),
        ...(input.postcode ? { postcode: input.postcode.toUpperCase() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email ? { email: input.email.toLowerCase() } : {}),
        ...(input.managerName ? { managerName: input.managerName } : {}),
        ...(input.managerUserId !== undefined ? { managerUserId: input.managerUserId } : {}),
        ...(input.status
          ? { status: input.status === "Active" ? RecordStatus.ACTIVE : RecordStatus.INACTIVE }
          : {}),
      },
      include: {
        _count: { select: { properties: true, units: true, userBranches: true } },
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId,
        actorUserId: ctx.userId,
        action: "branch.update",
        entityType: "Branch",
        entityId: branchId,
        beforeJson: {
          name: existing.name,
          status: existing.status,
          managerName: existing.managerName,
        },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return branch;
  });

  return mapBranch(updated);
}

export async function archiveBranch(
  ctx: AuthContext,
  branchId: string,
  requestId: string
): Promise<Branch> {
  assertDirector(ctx);
  const existing = await prisma.branch.findFirst({
    where: { id: branchId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Branch");

  const activeLeases = await prisma.lease.count({
    where: {
      branchId,
      deletedAt: null,
      status: { in: ["ACTIVE", "EXPIRING_SOON", "PENDING_RENEWAL"] },
    },
  });
  if (activeLeases > 0) {
    throw new BusinessRuleError(
      `Cannot archive branch while ${activeLeases} active booking(s)/lease(s) exist. Reassign properties first.`
    );
  }

  const archived = await withTransaction(async (tx) => {
    const updated = await tx.branch.update({
      where: { id: branchId },
      data: { status: RecordStatus.ARCHIVED, deletedAt: new Date() },
      include: {
        _count: { select: { properties: true, units: true, userBranches: true } },
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId,
        actorUserId: ctx.userId,
        action: "branch.archive",
        entityType: "Branch",
        entityId: branchId,
        beforeJson: existing,
        afterJson: updated,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return updated;
  });

  return mapBranch(archived);
}

export async function listEmployees(
  ctx: AuthContext,
  branchId?: string
): Promise<Employee[]> {
  assertPermission(ctx, "employees:view");
  const branchFilter = buildBranchWhereFilter(ctx, branchId);

  const users = await prisma.user.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...(branchFilter.branchId
        ? { userBranches: { some: { branchId: branchFilter.branchId } } }
        : {}),
    },
    include: {
      userRoles: { include: { role: true } },
      userBranches: { include: { branch: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return users.map((u) => {
    const primaryRole = u.userRoles[0];
    const primaryBranch =
      u.userBranches.find((ub) => ub.isPrimary) ?? u.userBranches[0];
    const roleCode = (primaryRole?.role.code ?? "property_officer") as UserRole;
    return {
      id: u.id,
      employeeCode: u.employeeCode,
      name: u.fullName,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      phone: u.phone,
      role: roleCode,
      roleLabel: primaryRole?.role.name ?? "Property Officer",
      department: u.department,
      jobTitle: u.jobTitle,
      branchId: roleCode === "director" ? "all" : (primaryBranch?.branchId ?? "all"),
      branchName: roleCode === "director" ? "All Branches" : (primaryBranch?.branch.name ?? "All Branches"),
      branchIds: u.userBranches.map((ub) => ub.branchId),
      allBranches: roleCode === "director",
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      startDate: formatDateOnly(u.startDate),
      status: mapUserStatusToEmployee(u.status),
    };
  });
}

export async function createEmployee(
  ctx: AuthContext,
  input: z.infer<typeof createEmployeeSchema>,
  requestId: string
): Promise<Employee> {
  assertPermission(ctx, "employees:write");
  assertBranchAccess(ctx, input.branchId);

  const email = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError("An employee with this email already exists");
  }

  const role = await prisma.role.findUnique({ where: { code: input.role } });
  if (!role) throw new NotFoundError("Role");

  const branch = await prisma.branch.findFirst({
    where: { id: input.branchId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!branch) throw new NotFoundError("Branch");

  const parts = input.name.trim().split(/\s+/);
  const firstName = parts[0] || input.name;
  const lastName = parts.slice(1).join(" ") || "-";
  const existingCodes = await prisma.user.findMany({
    where: { companyId: ctx.companyId },
    select: { employeeCode: true },
  });
  const maxSeq = existingCodes.reduce((max, row) => {
    const match = /^EMP-(\d+)$/.exec(row.employeeCode);
    return Math.max(max, match ? Number(match[1]) : 0);
  }, 100);
  const employeeCode = `EMP-${maxSeq + 1}`;

  const rawPassword = input.password ?? "WelcomePP2026!";
  const passwordHash = hashPassword(rawPassword);

  const created = await withTransaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        companyId: ctx.companyId,
        employeeCode,
        email,
        passwordHash,
        firstName,
        lastName,
        fullName: input.name,
        phone: input.phone,
        department: input.department,
        jobTitle: input.jobTitle ?? role.name,
        avatarInitials: computeInitials(input.name),
        startDate: input.startDate ? new Date(input.startDate) : new Date(),
        status: mapEmployeeStatusToUser(input.status),
      },
    });

    await tx.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
        companyId: ctx.companyId,
        branchId: input.role === "director" ? null : input.branchId,
      },
    });

    const branchIds = Array.from(
      new Set([input.branchId, ...(input.additionalBranchIds ?? [])])
    );
    for (let i = 0; i < branchIds.length; i += 1) {
      await tx.userBranch.create({
        data: {
          userId: user.id,
          branchId: branchIds[i],
          isPrimary: i === 0,
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: input.branchId,
        actorUserId: ctx.userId,
        action: "employee.create",
        entityType: "User",
        entityId: user.id,
        afterJson: {
          id: user.id,
          email: user.email,
          role: role.code,
          branchId: input.branchId,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return user;
  });

  return {
    id: created.id,
    employeeCode: created.employeeCode,
    name: created.fullName,
    email: created.email,
    phone: created.phone,
    role: role.code as UserRole,
    roleLabel: role.name,
    department: created.department,
    branchId: branch.id,
    branchName: branch.name,
    startDate: formatDateOnly(created.startDate),
    status: mapUserStatusToEmployee(created.status),
  };
}

export async function updateEmployee(
  ctx: AuthContext,
  userId: string,
  input: z.infer<typeof updateEmployeeSchema>,
  requestId: string
): Promise<Employee> {
  assertPermission(ctx, "employees:write");
  const existing = await prisma.user.findFirst({
    where: { id: userId, companyId: ctx.companyId, deletedAt: null },
    include: { userRoles: { include: { role: true } }, userBranches: { include: { branch: true } } },
  });
  if (!existing) throw new NotFoundError("Employee");

  await withTransaction(async (tx) => {
    const parts = input.name?.trim().split(/\s+/);
    await tx.user.update({
      where: { id: userId },
      data: {
        ...(input.name
          ? {
              fullName: input.name,
              firstName: parts?.[0] || input.name,
              lastName: parts?.slice(1).join(" ") || "-",
              avatarInitials: computeInitials(input.name),
            }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.department !== undefined ? { department: input.department } : {}),
        ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
        ...(input.status ? { status: mapEmployeeStatusToUser(input.status) } : {}),
      },
    });

    if (input.role) {
      assertPermission(ctx, "roles:write");
      const role = await tx.role.findUnique({ where: { code: input.role } });
      if (!role) throw new NotFoundError("Role");
      await tx.userRole.deleteMany({ where: { userId, companyId: ctx.companyId } });
      await tx.userRole.create({
        data: {
          userId,
          roleId: role.id,
          companyId: ctx.companyId,
          branchId: input.role === "director" ? null : (input.branchId ?? existing.userBranches[0]?.branchId ?? null),
        },
      });
      if (existing.userRoles[0]?.role.code !== input.role) {
        await recordAuditLog(
          {
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            action: "employee.role_change",
            entityType: "User",
            entityId: userId,
            beforeJson: { role: existing.userRoles[0]?.role.code ?? null },
            afterJson: { role: input.role },
            ip: ctx.ip,
            userAgent: ctx.userAgent,
            requestId,
          },
          tx
        );
      }
    }

    if (input.status && mapEmployeeStatusToUser(input.status) !== UserStatus.ACTIVE) {
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    if (input.branchIds && input.branchIds.length > 0) {
      await tx.userBranch.deleteMany({ where: { userId } });
      for (let i = 0; i < input.branchIds.length; i += 1) {
        await tx.userBranch.create({
          data: { userId, branchId: input.branchIds[i], isPrimary: i === 0 },
        });
      }
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "employee.update",
        entityType: "User",
        entityId: userId,
        beforeJson: { status: existing.status, fullName: existing.fullName },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });

  const all = await listEmployees(ctx);
  const found = all.find((e) => e.id === userId);
  if (!found) throw new NotFoundError("Employee");
  return found;
}

export async function listRolesAndPermissions(ctx: AuthContext) {
  assertPermission(ctx, "roles:view");
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: { include: { permission: true } },
    },
    orderBy: { name: "asc" },
  });
  const permissions = await prisma.permission.findMany({
    orderBy: [{ module: "asc" }, { code: "asc" }],
  });

  return {
    roles: roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      permissions: r.rolePermissions.map((rp) => rp.permission.code),
    })),
    permissions: permissions.map((p) => ({
      id: p.id,
      code: p.code,
      module: p.module,
      action: p.action,
      description: p.description,
    })),
  };
}

export async function updateRolePermissions(
  ctx: AuthContext,
  input: z.infer<typeof updateRolePermissionsSchema>,
  requestId: string
) {
  assertPermission(ctx, "roles:write");
  const role = await prisma.role.findUnique({
    where: { code: input.roleCode },
    include: { rolePermissions: { include: { permission: true } } },
  });
  if (!role) throw new NotFoundError("Role");

  const perms = await prisma.permission.findMany({
    where: { code: { in: input.permissionCodes } },
  });

  await withTransaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    await tx.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "role.permissions_updated",
        entityType: "Role",
        entityId: role.id,
        beforeJson: role.rolePermissions.map((rp) => rp.permission.code),
        afterJson: perms.map((p) => p.code),
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });

  return listRolesAndPermissions(ctx);
}

export async function getSystemSettings(ctx: AuthContext): Promise<SystemSettings> {
  assertPermission(ctx, "admin:view");
  const company = await prisma.company.findUnique({
    where: { id: ctx.companyId },
  });
  if (!company) throw new NotFoundError("Company");

  return {
    organisationName: company.legalName,
    tradingName: company.tradingName,
    companyRegistrationNo: company.companyRegistrationNo,
    defaultCurrency: "GBP",
    dateFormat: company.dateFormat === "YYYY-MM-DD" ? "YYYY-MM-DD" : "DD/MM/YYYY",
    complianceAlertDays: company.complianceAlertDays,
    leaseRenewalNoticeDays: company.leaseRenewalNoticeDays,
    defaultManagementFeePercent: toNumber(company.defaultManagementFeePercent),
    emailDigestEnabled: company.emailDigestEnabled,
    smsUrgentAlertsEnabled: company.smsUrgentAlertsEnabled,
    autoAssignMaintenance: company.autoAssignMaintenance,
  };
}

export async function updateSystemSettings(
  ctx: AuthContext,
  input: z.infer<typeof updateSettingsSchema>,
  requestId: string
): Promise<SystemSettings> {
  assertPermission(ctx, "admin:write");
  const existing = await prisma.company.findUnique({ where: { id: ctx.companyId } });
  if (!existing) throw new NotFoundError("Company");

  const updated = await withTransaction(async (tx) => {
    const company = await tx.company.update({
      where: { id: ctx.companyId },
      data: {
        ...(input.organisationName ? { legalName: input.organisationName } : {}),
        ...(input.tradingName ? { tradingName: input.tradingName } : {}),
        ...(input.companyRegistrationNo !== undefined
          ? { companyRegistrationNo: input.companyRegistrationNo }
          : {}),
        ...(input.dateFormat ? { dateFormat: input.dateFormat } : {}),
        ...(input.complianceAlertDays !== undefined
          ? { complianceAlertDays: input.complianceAlertDays }
          : {}),
        ...(input.leaseRenewalNoticeDays !== undefined
          ? { leaseRenewalNoticeDays: input.leaseRenewalNoticeDays }
          : {}),
        ...(input.defaultManagementFeePercent !== undefined
          ? { defaultManagementFeePercent: input.defaultManagementFeePercent }
          : {}),
        ...(input.emailDigestEnabled !== undefined
          ? { emailDigestEnabled: input.emailDigestEnabled }
          : {}),
        ...(input.smsUrgentAlertsEnabled !== undefined
          ? { smsUrgentAlertsEnabled: input.smsUrgentAlertsEnabled }
          : {}),
        ...(input.autoAssignMaintenance !== undefined
          ? { autoAssignMaintenance: input.autoAssignMaintenance }
          : {}),
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "settings.update",
        entityType: "Company",
        entityId: ctx.companyId,
        beforeJson: existing,
        afterJson: company,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return company;
  });

  return {
    organisationName: updated.legalName,
    tradingName: updated.tradingName,
    companyRegistrationNo: updated.companyRegistrationNo,
    defaultCurrency: "GBP",
    dateFormat: updated.dateFormat === "YYYY-MM-DD" ? "YYYY-MM-DD" : "DD/MM/YYYY",
    complianceAlertDays: updated.complianceAlertDays,
    leaseRenewalNoticeDays: updated.leaseRenewalNoticeDays,
    defaultManagementFeePercent: toNumber(updated.defaultManagementFeePercent),
    emailDigestEnabled: updated.emailDigestEnabled,
    smsUrgentAlertsEnabled: updated.smsUrgentAlertsEnabled,
    autoAssignMaintenance: updated.autoAssignMaintenance,
  };
}

export async function listAuditLogs(
  ctx: AuthContext,
  filters: { userId?: string; branchId?: string; entityType?: string; page: number; pageSize: number }
) {
  assertDirector(ctx);
  const where = {
    companyId: ctx.companyId,
    ...(filters.userId ? { actorUserId: filters.userId } : {}),
    ...(filters.branchId && filters.branchId !== "all" ? { branchId: filters.branchId } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: {
        actor: { select: { id: true, fullName: true, email: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return { items, total };
}

import { z } from "zod";
import {
  DepositScheme,
  ESignStatus,
  LeaseStatus,
  Prisma,
  PropertyOccupancyStatus,
  TenancyType,
  TenantStatus,
  TenantType,
  UnitStatus,
} from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { BusinessRuleError, NotFoundError } from "@/server/http/errors";
import {
  assertLeaseDateOrder,
  assertNoLeaseOverlap,
} from "@/server/modules/tenants/lease-rules";
import { enqueueEntityFolderTree } from "@/server/modules/documents/folder-tree";
import { formatDateOnly, toNumber } from "@/server/modules/common/mappers";
import type {
  LeaseRecord,
  Tenant,
  TenantStatus as FrontendTenantStatus,
  TenantType as FrontendTenantType,
} from "@/types/entities";

// ============================================================================
// DTOs
// ============================================================================

export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(["Private", "Council / Housing", "Corporate"]).default("Private"),
  councilName: z.string().trim().nullable().optional(),
  councilPlacementRef: z.string().trim().nullable().optional(),
  email: z.string().trim().email(),
  phone: z.string().trim().min(3).max(40),
  emergencyContactName: z.string().trim().optional().nullable(),
  emergencyContactPhone: z.string().trim().optional().nullable(),
  propertyId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  unitCode: z.string().trim().default(""),
  branchId: z.string().uuid(),
  moveInDate: z.string().optional().nullable(),
  monthlyRent: z.coerce.number().min(0).default(0),
  balance: z.coerce.number().default(0),
  rightToRentVerified: z.boolean().default(false),
  status: z.enum(["Active", "Notice Given", "Arrears", "Former"]).default("Active"),
});

export const createLeaseSchema = z.object({
  propertyId: z.string().uuid(),
  unitId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  unitCode: z.string().trim().optional(),
  tenantId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  tenantName: z.string().trim().optional(),
  landlordId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  branchId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  startDate: z.string(),
  endDate: z.string(),
  monthlyRent: z.coerce.number().min(0),
  depositAmount: z.coerce.number().min(0).default(0),
  depositScheme: z.enum(["DPS", "TDS", "MyDeposits"]).default("DPS"),
  tenancyType: z.enum(["PRIVATE_AST", "COUNCIL_TA", "CORPORATE"]).default("PRIVATE_AST"),
  status: z
    .enum(["Active", "Expiring Soon", "Pending Renewal", "Expired", "Terminated"])
    .default("Active"),
});

export const updateTenantSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(3).max(40).optional(),
  emergencyContactName: z.string().trim().nullable().optional(),
  emergencyContactPhone: z.string().trim().nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
  status: z.enum(["Active", "Notice Given", "Arrears", "Former"]).optional(),
  rightToRentVerified: z.boolean().optional(),
});

export const updateLeaseSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  monthlyRent: z.coerce.number().min(0).optional(),
  depositAmount: z.coerce.number().min(0).optional(),
  status: z
    .enum(["Active", "Expiring Soon", "Pending Renewal", "Expired", "Terminated"])
    .optional(),
});

export const renewLeaseSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  monthlyRent: z.coerce.number().min(0),
});

export const recordNoticeSchema = z.object({
  noticeDate: z.string(),
  moveOutDate: z.string(),
  reason: z.string().trim().min(1).max(500),
});

// ============================================================================
// Mappers
// ============================================================================

function toPrismaTenantType(val: FrontendTenantType): TenantType {
  if (val === "Council / Housing") return TenantType.COUNCIL_HOUSING;
  if (val === "Corporate") return TenantType.CORPORATE;
  return TenantType.PRIVATE;
}

function fromPrismaTenantType(val: TenantType): FrontendTenantType {
  if (val === TenantType.COUNCIL_HOUSING) return "Council / Housing";
  if (val === TenantType.CORPORATE) return "Corporate";
  return "Private";
}

function toPrismaTenantStatus(val: FrontendTenantStatus): TenantStatus {
  if (val === "Notice Given") return TenantStatus.NOTICE_GIVEN;
  if (val === "Arrears") return TenantStatus.ARREARS;
  if (val === "Former") return TenantStatus.FORMER;
  return TenantStatus.ACTIVE;
}

function fromPrismaTenantStatus(val: TenantStatus): FrontendTenantStatus {
  if (val === TenantStatus.NOTICE_GIVEN) return "Notice Given";
  if (val === TenantStatus.ARREARS) return "Arrears";
  if (val === TenantStatus.FORMER) return "Former";
  return "Active";
}

function toPrismaLeaseStatus(val: LeaseRecord["status"]): LeaseStatus {
  if (val === "Expiring Soon") return LeaseStatus.EXPIRING_SOON;
  if (val === "Pending Renewal") return LeaseStatus.PENDING_RENEWAL;
  if (val === "Expired") return LeaseStatus.EXPIRED;
  if (val === "Terminated") return LeaseStatus.TERMINATED;
  return LeaseStatus.ACTIVE;
}

function fromPrismaLeaseStatus(val: LeaseStatus): LeaseRecord["status"] {
  if (val === LeaseStatus.EXPIRING_SOON) return "Expiring Soon";
  if (val === LeaseStatus.PENDING_RENEWAL) return "Pending Renewal";
  if (val === LeaseStatus.EXPIRED) return "Expired";
  if (val === LeaseStatus.TERMINATED) return "Terminated";
  return "Active";
}

function toPrismaDepositScheme(val: LeaseRecord["depositScheme"]): DepositScheme {
  if (val === "TDS") return DepositScheme.TDS;
  if (val === "MyDeposits") return DepositScheme.MYDEPOSITS;
  return DepositScheme.DPS;
}

function fromPrismaDepositScheme(val: DepositScheme): LeaseRecord["depositScheme"] {
  if (val === DepositScheme.TDS) return "TDS";
  if (val === DepositScheme.MYDEPOSITS) return "MyDeposits";
  return "DPS";
}

type TenantWithRelations = Prisma.TenantGetPayload<{
  include: { branch: true; property: true };
}>;

export function mapTenantDto(t: TenantWithRelations): Tenant {
  return {
    id: t.id,
    code: t.code,
    name: t.fullName,
    type: fromPrismaTenantType(t.type),
    councilName: t.councilName,
    email: t.email,
    phone: t.phone,
    propertyId: t.propertyId ?? "",
    propertyTitle: t.property?.title ?? "Unassigned",
    unitCode: t.unitCode,
    branchId: t.branchId,
    branchName: t.branch.name,
    moveInDate: formatDateOnly(t.moveInDate),
    monthlyRent: toNumber(t.monthlyRent),
    balance: toNumber(t.balance),
    status: fromPrismaTenantStatus(t.status),
  };
}

type LeaseWithRelations = Prisma.LeaseGetPayload<{
  include: {
    property: true;
    unit: true;
    primaryTenant: true;
    landlord: true;
  };
}>;

export function mapLeaseDto(l: LeaseWithRelations): LeaseRecord {
  return {
    id: l.id,
    leaseNumber: l.leaseNumber,
    propertyId: l.propertyId,
    propertyTitle: l.property.title,
    unitCode: l.unit.code,
    tenantId: l.primaryTenantId,
    tenantName: l.primaryTenant.fullName,
    landlordName: l.landlord?.name ?? "Premier Properties Managed",
    branchId: l.branchId,
    startDate: formatDateOnly(l.startDate),
    endDate: formatDateOnly(l.endDate),
    monthlyRent: toNumber(l.rentAmount),
    depositAmount: toNumber(l.depositAmount),
    depositScheme: fromPrismaDepositScheme(l.depositScheme),
    status: fromPrismaLeaseStatus(l.status),
    eSignStatus: l.eSignStatus,
  };
}

// ============================================================================
// Service Functions
// ============================================================================


export async function listTenants(
  ctx: AuthContext,
  filters: { branchId?: string; search?: string; type?: string } = {}
): Promise<Tenant[]> {
  assertPermission(ctx, "tenants:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const q = filters.search?.trim();

  const rows = await prisma.tenant.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.type === "Council"
        ? { type: TenantType.COUNCIL_HOUSING }
        : filters.type === "Private"
        ? { type: TenantType.PRIVATE }
        : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { code: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { councilPlacementRef: { contains: q, mode: "insensitive" } },
              { property: { addressLine1: { contains: q, mode: "insensitive" } } },
              { property: { postcode: { contains: q, mode: "insensitive" } } },
              { property: { title: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: { branch: true, property: true },
    orderBy: { createdAt: "desc" },
  });

  return rows.map(mapTenantDto);
}

export async function createTenant(
  ctx: AuthContext,
  input: z.infer<typeof createTenantSchema>,
  requestId: string
): Promise<Tenant> {
  assertPermission(ctx, "tenants:write");
  assertBranchAccess(ctx, input.branchId);

  const count = await prisma.tenant.count({ where: { companyId: ctx.companyId } });
  const code = `T-${String(101 + count).padStart(6, "0")}`;

  const parts = input.name.trim().split(/\s+/);
  const firstName = parts[0] || input.name;
  const lastName = parts.slice(1).join(" ") || "-";

  const created = await withTransaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        propertyId: input.propertyId || null,
        unitCode: input.unitCode,
        code,
        firstName,
        lastName,
        fullName: input.name,
        type: toPrismaTenantType(input.type),
        councilName: input.councilName ?? null,
        councilPlacementRef: input.councilPlacementRef ?? null,
        email: input.email.toLowerCase(),
        phone: input.phone,
        emergencyContactName: input.emergencyContactName ?? null,
        emergencyContactPhone: input.emergencyContactPhone ?? null,
        rightToRentVerified: input.rightToRentVerified,
        moveInDate: input.moveInDate ? new Date(input.moveInDate) : new Date(),
        monthlyRent: input.monthlyRent,
        balance: input.balance,
        status: toPrismaTenantStatus(input.status),
      },
      include: { branch: true, property: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: tenant.branchId,
        actorUserId: ctx.userId,
        action: "tenant.create",
        entityType: "Tenant",
        entityId: tenant.id,
        afterJson: { id: tenant.id, code: tenant.code, fullName: tenant.fullName },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return tenant;
  });

  await enqueueEntityFolderTree({
    companyId: ctx.companyId,
    ownerType: "TENANT",
    ownerId: created.id,
    code: created.code,
    name: created.fullName,
    createdByUserId: ctx.userId,
  });

  return mapTenantDto(created);
}

export async function listLeases(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<LeaseRecord[]> {
  assertPermission(ctx, "tenants:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.lease.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: {
      property: true,
      unit: true,
      primaryTenant: true,
      landlord: true,
    },
    orderBy: { endDate: "asc" },
  });

  const mapped = rows.map(mapLeaseDto);
  if ((process.env.NEXT_PUBLIC_USE_MOCK_DATA ?? "true") !== "false" || mapped.length === 0) {
    return mapped;
  }

  const agreements = await prisma.externalAgreement.findMany({
    where: {
      companyId: ctx.companyId,
      entityType: "LEASE",
      entityId: { in: mapped.map((row) => row.id) },
      NOT: { agreementId: { startsWith: "adobe-sandbox-" } },
    },
    orderBy: { createdAt: "desc" },
  });
  const latestByLease = new Map<string, (typeof agreements)[number]>();
  for (const agreement of agreements) {
    if (!latestByLease.has(agreement.entityId)) {
      latestByLease.set(agreement.entityId, agreement);
    }
  }

  return mapped.map((row) => ({
    ...row,
    eSignStatus: latestByLease.get(row.id)?.status ?? "NONE",
  }));
}

export async function createLease(
  ctx: AuthContext,
  input: z.infer<typeof createLeaseSchema>,
  requestId: string
): Promise<LeaseRecord> {
  assertPermission(ctx, "tenants:write");

  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);
  assertLeaseDateOrder(input.startDate, input.endDate);

  const created = await withTransaction(async (tx) => {
    let tenant = input.tenantId
      ? await tx.tenant.findFirst({
          where: { id: input.tenantId, companyId: ctx.companyId, deletedAt: null },
        })
      : null;

    if (!tenant && input.tenantName) {
      tenant = await tx.tenant.findFirst({
        where: {
          companyId: ctx.companyId,
          fullName: { equals: input.tenantName, mode: "insensitive" },
          deletedAt: null,
        },
      });
    }

    if (!tenant) {
      if (!input.tenantName) {
        throw new NotFoundError("Tenant");
      }
      const tCount = await tx.tenant.count({ where: { companyId: ctx.companyId } });
      const parts = input.tenantName.trim().split(/\s+/);
      tenant = await tx.tenant.create({
        data: {
          companyId: ctx.companyId,
          branchId: property.branchId,
          propertyId: property.id,
          unitCode: input.unitCode ?? "",
          code: `T-${String(101 + tCount).padStart(6, "0")}`,
          firstName: parts[0] || input.tenantName,
          lastName: parts.slice(1).join(" ") || "-",
          fullName: input.tenantName,
          type:
            input.tenancyType === "COUNCIL_TA"
              ? TenantType.COUNCIL_HOUSING
              : input.tenancyType === "CORPORATE"
              ? TenantType.CORPORATE
              : TenantType.PRIVATE,
          email: `${input.tenantName.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@tenant.local`,
          phone: "07700 000000",
          monthlyRent: input.monthlyRent,
        },
      });
    }

    let unit = input.unitId
      ? await tx.unit.findFirst({
          where: { id: input.unitId, propertyId: property.id, deletedAt: null },
        })
      : await tx.unit.findFirst({
          where: {
            propertyId: property.id,
            ...(input.unitCode ? { code: input.unitCode } : {}),
            deletedAt: null,
          },
        });

    if (!unit) {
      unit = await tx.unit.findFirst({
        where: { propertyId: property.id, deletedAt: null },
      });
    }

    if (!unit) {
      unit = await tx.unit.create({
        data: {
          companyId: ctx.companyId,
          propertyId: property.id,
          branchId: property.branchId,
          code: input.unitCode || `U-${property.code}-01`,
          unitNumber: input.unitCode || "Whole Property",
          bedrooms: property.bedrooms,
          bathrooms: property.bathrooms,
          monthlyRent: input.monthlyRent,
          targetRent: input.monthlyRent,
          depositAmount: input.depositAmount,
          status: UnitStatus.AVAILABLE,
        },
      });
    }

    const overlapping = await tx.lease.findMany({
      where: { unitId: unit.id, companyId: ctx.companyId, deletedAt: null },
      select: { id: true, startDate: true, endDate: true, status: true },
    });
    assertNoLeaseOverlap(
      {
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        status: toPrismaLeaseStatus(input.status),
      },
      overlapping
    );

    const count = await tx.lease.count({ where: { companyId: ctx.companyId } });
    const leaseNumber = `LSE-2026-${String(201 + count)}`;

    const lease = await tx.lease.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        propertyId: property.id,
        unitId: unit.id,
        landlordId: input.landlordId ?? property.landlordId,
        primaryTenantId: tenant.id,
        leaseNumber,
        tenancyType: input.tenancyType as TenancyType,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        rentAmount: input.monthlyRent,
        depositAmount: input.depositAmount,
        depositScheme: toPrismaDepositScheme(input.depositScheme),
        status: toPrismaLeaseStatus(input.status),
        eSignStatus: ESignStatus.NONE,
      },
      include: {
        property: true,
        unit: true,
        primaryTenant: true,
        landlord: true,
      },
    });

    await tx.leaseTenant.create({
      data: {
        leaseId: lease.id,
        tenantId: tenant.id,
        tenantRole: "Primary",
        isPrimary: true,
      },
    });

    await tx.unit.update({
      where: { id: unit.id },
      data: {
        status: UnitStatus.OCCUPIED,
        currentRent: input.monthlyRent,
        voidSince: null,
      },
    });

    await tx.property.update({
      where: { id: property.id },
      data: { occupancyStatus: PropertyOccupancyStatus.BOOKED },
    });

    await tx.tenant.update({
      where: { id: tenant.id },
      data: {
        propertyId: property.id,
        unitCode: unit.code,
        monthlyRent: input.monthlyRent,
        moveInDate: new Date(input.startDate),
      },
    });

    await tx.occupancyHistory.updateMany({
      where: { unitId: unit.id, endDate: null },
      data: { endDate: new Date(input.startDate) },
    });

    await tx.occupancyHistory.create({
      data: {
        unitId: unit.id,
        propertyId: property.id,
        leaseId: lease.id,
        tenantId: tenant.id,
        status: "Occupied",
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        notes: `Lease ${leaseNumber} started`,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "lease.create",
        entityType: "Lease",
        entityId: lease.id,
        afterJson: {
          leaseNumber: lease.leaseNumber,
          propertyId: property.id,
          unitId: unit.id,
          tenantId: tenant.id,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return lease;
  });

  return mapLeaseDto(created);
}

export async function getTenant(ctx: AuthContext, id: string): Promise<Tenant> {
  assertPermission(ctx, "tenants:view");
  const tenant = await prisma.tenant.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: { branch: true, property: true },
  });
  if (!tenant) throw new NotFoundError("Tenant");
  assertBranchAccess(ctx, tenant.branchId);
  return mapTenantDto(tenant);
}

export async function updateTenant(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateTenantSchema>,
  requestId: string
): Promise<Tenant> {
  assertPermission(ctx, "tenants:write");
  const existing = await prisma.tenant.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: { branch: true, property: true },
  });
  if (!existing) throw new NotFoundError("Tenant");
  assertBranchAccess(ctx, existing.branchId);

  const name = input.name?.trim();
  const parts = name ? name.split(/\s+/) : null;
  const updated = await withTransaction(async (tx) => {
    const tenant = await tx.tenant.update({
      where: { id: existing.id },
      data: {
        ...(name
          ? {
              fullName: name,
              firstName: parts?.[0] || name,
              lastName: parts && parts.length > 1 ? parts.slice(1).join(" ") : existing.lastName,
            }
          : {}),
        ...(input.email ? { email: input.email.toLowerCase() } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
        ...(input.emergencyContactName !== undefined
          ? { emergencyContactName: input.emergencyContactName }
          : {}),
        ...(input.emergencyContactPhone !== undefined
          ? { emergencyContactPhone: input.emergencyContactPhone }
          : {}),
        ...(input.dateOfBirth !== undefined
          ? { dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null }
          : {}),
        ...(input.status ? { status: toPrismaTenantStatus(input.status) } : {}),
        ...(input.rightToRentVerified !== undefined
          ? { rightToRentVerified: input.rightToRentVerified }
          : {}),
      },
      include: { branch: true, property: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: tenant.branchId,
        actorUserId: ctx.userId,
        action: "tenant.update",
        entityType: "Tenant",
        entityId: tenant.id,
        beforeJson: {
          fullName: existing.fullName,
          email: existing.email,
          phone: existing.phone,
          status: existing.status,
        },
        afterJson: {
          fullName: tenant.fullName,
          email: tenant.email,
          phone: tenant.phone,
          status: tenant.status,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return tenant;
  });

  return mapTenantDto(updated);
}

export async function getLease(ctx: AuthContext, id: string): Promise<LeaseRecord> {
  assertPermission(ctx, "tenants:view");
  const lease = await prisma.lease.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: { property: true, unit: true, primaryTenant: true, landlord: true },
  });
  if (!lease) throw new NotFoundError("Lease");
  assertBranchAccess(ctx, lease.branchId);
  return mapLeaseDto(lease);
}

export async function updateLease(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateLeaseSchema>,
  requestId: string
): Promise<LeaseRecord> {
  assertPermission(ctx, "tenants:write");
  const existing = await prisma.lease.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Lease");
  assertBranchAccess(ctx, existing.branchId);

  const nextStart = input.startDate ? new Date(input.startDate) : existing.startDate;
  const nextEnd = input.endDate ? new Date(input.endDate) : existing.endDate;
  const nextStatus = input.status ? toPrismaLeaseStatus(input.status) : existing.status;
  assertLeaseDateOrder(nextStart, nextEnd);

  const overlapping = await prisma.lease.findMany({
    where: {
      unitId: existing.unitId,
      companyId: ctx.companyId,
      deletedAt: null,
    },
    select: { id: true, startDate: true, endDate: true, status: true },
  });
  assertNoLeaseOverlap(
    { startDate: nextStart, endDate: nextEnd, status: nextStatus },
    overlapping,
    existing.id
  );

  const updated = await withTransaction(async (tx) => {
    const lease = await tx.lease.update({
      where: { id: existing.id },
      data: {
        ...(input.startDate ? { startDate: nextStart } : {}),
        ...(input.endDate ? { endDate: nextEnd } : {}),
        ...(input.monthlyRent !== undefined ? { rentAmount: input.monthlyRent } : {}),
        ...(input.depositAmount !== undefined ? { depositAmount: input.depositAmount } : {}),
        ...(input.status ? { status: nextStatus } : {}),
      },
      include: { property: true, unit: true, primaryTenant: true, landlord: true },
    });

    if (input.monthlyRent !== undefined) {
      await tx.tenant.update({
        where: { id: existing.primaryTenantId },
        data: { monthlyRent: input.monthlyRent },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: lease.branchId,
        actorUserId: ctx.userId,
        action: "lease.update",
        entityType: "Lease",
        entityId: lease.id,
        beforeJson: {
          startDate: existing.startDate,
          endDate: existing.endDate,
          rentAmount: existing.rentAmount,
          depositAmount: existing.depositAmount,
          status: existing.status,
        },
        afterJson: {
          startDate: lease.startDate,
          endDate: lease.endDate,
          rentAmount: lease.rentAmount,
          depositAmount: lease.depositAmount,
          status: lease.status,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return lease;
  });

  return mapLeaseDto(updated);
}

export async function renewLease(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof renewLeaseSchema>,
  requestId: string
): Promise<LeaseRecord> {
  return updateLease(
    ctx,
    id,
    {
      startDate: input.startDate,
      endDate: input.endDate,
      monthlyRent: input.monthlyRent,
      status: "Active",
    },
    requestId
  );
}

export async function recordTenantNotice(
  ctx: AuthContext,
  tenantId: string,
  input: z.infer<typeof recordNoticeSchema>,
  requestId: string
): Promise<Tenant> {
  assertPermission(ctx, "tenants:write");
  const existing = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId: ctx.companyId, deletedAt: null },
    include: { branch: true, property: true },
  });
  if (!existing) throw new NotFoundError("Tenant");
  assertBranchAccess(ctx, existing.branchId);

  const updated = await withTransaction(async (tx) => {
    const tenant = await tx.tenant.update({
      where: { id: existing.id },
      data: { status: toPrismaTenantStatus("Notice Given") },
      include: { branch: true, property: true },
    });
    await tx.lease.updateMany({
      where: { primaryTenantId: tenantId, companyId: ctx.companyId, deletedAt: null },
      data: { status: LeaseStatus.PENDING_RENEWAL },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: tenant.branchId,
        actorUserId: ctx.userId,
        action: "tenant.notice",
        entityType: "Tenant",
        entityId: tenant.id,
        beforeJson: { status: existing.status },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return tenant;
  });

  return mapTenantDto(updated);
}

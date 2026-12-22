import { z } from "zod";
import { Prisma, UnitRoomType, UnitStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { NotFoundError } from "@/server/http/errors";
import { formatDateOnly, toNullableNumber, toNumber } from "@/server/modules/common/mappers";
import type {
  Unit,
  UnitRoomType as FrontendRoomType,
  UnitStatus as FrontendUnitStatus,
} from "@/types/entities";

export const createUnitSchema = z.object({
  propertyId: z.string().uuid(),
  unitNumber: z.string().trim().min(1).max(80),
  code: z.string().trim().max(40).optional(),
  floor: z.string().trim().default("Ground"),
  type: z
    .enum([
      "Studio",
      "1 Bedroom",
      "2 Bedroom",
      "3 Bedroom",
      "1 Bed Flat",
      "2 Bed Flat",
      "3 Bed Flat",
      "En-suite Room",
      "Whole House",
    ])
    .default("1 Bed Flat"),
  bedrooms: z.coerce.number().int().min(0).max(20).default(1),
  bathrooms: z.coerce.number().int().min(0).max(20).default(1),
  monthlyRent: z.coerce.number().min(0),
  targetRent: z.coerce.number().min(0).optional(),
  depositAmount: z.coerce.number().min(0).default(0),
  status: z
    .enum(["Occupied", "Available", "Vacant", "Under Maintenance", "On Hold", "Reserved"])
    .default("Available"),
});

export const updateUnitSchema = createUnitSchema.partial();

function toPrismaRoomType(val: FrontendRoomType): UnitRoomType {
  const map: Record<FrontendRoomType, UnitRoomType> = {
    Studio: UnitRoomType.STUDIO,
    "1 Bedroom": UnitRoomType.ONE_BEDROOM,
    "2 Bedroom": UnitRoomType.TWO_BEDROOM,
    "3 Bedroom": UnitRoomType.THREE_BEDROOM,
    "1 Bed Flat": UnitRoomType.ONE_BED_FLAT,
    "2 Bed Flat": UnitRoomType.TWO_BED_FLAT,
    "3 Bed Flat": UnitRoomType.THREE_BED_FLAT,
    "En-suite Room": UnitRoomType.EN_SUITE_ROOM,
    "Whole House": UnitRoomType.WHOLE_HOUSE,
  };
  return map[val];
}

function fromPrismaRoomType(val: UnitRoomType): FrontendRoomType {
  const map: Record<UnitRoomType, FrontendRoomType> = {
    STUDIO: "Studio",
    ONE_BEDROOM: "1 Bedroom",
    TWO_BEDROOM: "2 Bedroom",
    THREE_BEDROOM: "3 Bedroom",
    ONE_BED_FLAT: "1 Bed Flat",
    TWO_BED_FLAT: "2 Bed Flat",
    THREE_BED_FLAT: "3 Bed Flat",
    EN_SUITE_ROOM: "En-suite Room",
    WHOLE_HOUSE: "Whole House",
  };
  return map[val];
}

function toPrismaUnitStatus(val: FrontendUnitStatus): UnitStatus {
  const map: Record<FrontendUnitStatus, UnitStatus> = {
    Occupied: UnitStatus.OCCUPIED,
    Available: UnitStatus.AVAILABLE,
    Vacant: UnitStatus.VACANT,
    "Under Maintenance": UnitStatus.UNDER_MAINTENANCE,
    "On Hold": UnitStatus.ON_HOLD,
    Reserved: UnitStatus.RESERVED,
  };
  return map[val];
}

function fromPrismaUnitStatus(val: UnitStatus): FrontendUnitStatus {
  const map: Record<UnitStatus, FrontendUnitStatus> = {
    OCCUPIED: "Occupied",
    AVAILABLE: "Available",
    VACANT: "Vacant",
    UNDER_MAINTENANCE: "Under Maintenance",
    ON_HOLD: "On Hold",
    RESERVED: "Reserved",
  };
  return map[val];
}

type UnitWithRelations = Prisma.UnitGetPayload<{
  include: {
    property: true;
    branch: true;
    leases: {
      where: { status: { in: ["ACTIVE", "EXPIRING_SOON", "PENDING_RENEWAL"] } };
      take: 1;
      include: { primaryTenant: true };
    };
  };
}>;

export function mapUnitDto(u: UnitWithRelations): Unit {
  const activeLease = u.leases[0];
  const voidDays =
    u.status !== UnitStatus.OCCUPIED && u.voidSince
      ? Math.max(0, Math.floor((Date.now() - u.voidSince.getTime()) / 86_400_000))
      : null;

  return {
    id: u.id,
    code: u.code,
    propertyId: u.propertyId,
    propertyTitle: u.property.title,
    branchId: u.branchId,
    branchName: u.branch.name,
    unitNumber: u.unitNumber,
    floor: u.floor,
    type: fromPrismaRoomType(u.type),
    bedrooms: u.bedrooms,
    bathrooms: u.bathrooms,
    monthlyRent: toNumber(u.monthlyRent),
    targetRent: toNumber(u.targetRent),
    currentRent: toNullableNumber(u.currentRent),
    voidDays,
    depositAmount: toNumber(u.depositAmount),
    status: fromPrismaUnitStatus(u.status),
    tenantId: activeLease?.primaryTenantId ?? null,
    tenantName: activeLease?.primaryTenant.fullName ?? null,
    leaseEndDate: activeLease ? formatDateOnly(activeLease.endDate) : null,
  };
}

const UNIT_INCLUDE = {
  property: true,
  branch: true,
  leases: {
    where: {
      status: {
        in: ["ACTIVE" as const, "EXPIRING_SOON" as const, "PENDING_RENEWAL" as const],
      },
    },
    take: 1,
    include: { primaryTenant: true },
  },
} satisfies Prisma.UnitInclude;

export async function listUnits(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<Unit[]> {
  assertPermission(ctx, "units:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const rows = await prisma.unit.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: UNIT_INCLUDE,
    orderBy: [{ propertyId: "asc" }, { unitNumber: "asc" }],
  });
  return rows.map(mapUnitDto);
}

export async function getUnitById(ctx: AuthContext, id: string): Promise<Unit> {
  assertPermission(ctx, "units:view");
  const unit = await prisma.unit.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: UNIT_INCLUDE,
  });
  if (!unit) throw new NotFoundError("Unit");
  assertBranchAccess(ctx, unit.branchId);
  return mapUnitDto(unit);
}

export async function createUnit(
  ctx: AuthContext,
  input: z.infer<typeof createUnitSchema>,
  requestId: string
): Promise<Unit> {
  assertPermission(ctx, "units:write");
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  const count = await prisma.unit.count({ where: { propertyId: property.id } });
  const code = input.code || `U-${property.code}-${String(count + 1).padStart(2, "0")}`;
  const unitStatus = toPrismaUnitStatus(input.status);

  const created = await withTransaction(async (tx) => {
    const unit = await tx.unit.create({
      data: {
        companyId: ctx.companyId,
        propertyId: property.id,
        branchId: property.branchId,
        code,
        unitNumber: input.unitNumber,
        floor: input.floor,
        type: toPrismaRoomType(input.type),
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        monthlyRent: input.monthlyRent,
        targetRent: input.targetRent ?? input.monthlyRent,
        depositAmount: input.depositAmount,
        voidSince: unitStatus !== UnitStatus.OCCUPIED ? new Date() : null,
        status: unitStatus,
      },
      include: UNIT_INCLUDE,
    });

    await tx.occupancyHistory.create({
      data: {
        unitId: unit.id,
        propertyId: property.id,
        status: input.status,
        startDate: new Date(),
        notes: "Initial unit creation",
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "unit.create",
        entityType: "Unit",
        entityId: unit.id,
        afterJson: unit,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return unit;
  });

  return mapUnitDto(created);
}

export async function updateUnit(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateUnitSchema>,
  requestId: string
): Promise<Unit> {
  assertPermission(ctx, "units:write");
  const existing = await prisma.unit.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Unit");
  assertBranchAccess(ctx, existing.branchId);

  const nextStatus = input.status ? toPrismaUnitStatus(input.status) : existing.status;

  const updated = await withTransaction(async (tx) => {
    const unit = await tx.unit.update({
      where: { id },
      data: {
        ...(input.unitNumber !== undefined ? { unitNumber: input.unitNumber } : {}),
        ...(input.floor !== undefined ? { floor: input.floor } : {}),
        ...(input.type ? { type: toPrismaRoomType(input.type) } : {}),
        ...(input.bedrooms !== undefined ? { bedrooms: input.bedrooms } : {}),
        ...(input.bathrooms !== undefined ? { bathrooms: input.bathrooms } : {}),
        ...(input.monthlyRent !== undefined ? { monthlyRent: input.monthlyRent } : {}),
        ...(input.targetRent !== undefined ? { targetRent: input.targetRent } : {}),
        ...(input.depositAmount !== undefined ? { depositAmount: input.depositAmount } : {}),
        ...(input.status
          ? {
              status: nextStatus,
              voidSince:
                nextStatus === UnitStatus.OCCUPIED
                  ? null
                  : existing.voidSince ?? new Date(),
            }
          : {}),
      },
      include: UNIT_INCLUDE,
    });

    if (input.status && nextStatus !== existing.status) {
      await tx.occupancyHistory.updateMany({
        where: { unitId: id, endDate: null },
        data: { endDate: new Date() },
      });
      await tx.occupancyHistory.create({
        data: {
          unitId: id,
          propertyId: existing.propertyId,
          status: input.status,
          startDate: new Date(),
          notes: "Status updated",
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: existing.branchId,
        actorUserId: ctx.userId,
        action: "unit.update",
        entityType: "Unit",
        entityId: id,
        beforeJson: { status: existing.status, monthlyRent: existing.monthlyRent },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return unit;
  });

  return mapUnitDto(updated);
}

import { z } from "zod";
import {
  Prisma,
  PropertyClassification,
  PropertyOccupancyStatus,
  PropertyPortfolioStatus,
  PropertyType as PrismaPropertyType,
  UnitRoomType,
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
import { formatDateOnly, toNumber } from "@/server/modules/common/mappers";
import type {
  Property,
  PropertyOccupancyStatus as FrontendOccupancy,
  PropertyPortfolioTabStatus,
  PropertyType as FrontendPropertyType,
} from "@/types/entities";
import { enqueueEntityFolderTree } from "@/server/modules/documents/folder-tree";

// ============================================================================
// DTOs
// ============================================================================

export const createPropertySchema = z.object({
  title: z.string().trim().min(2).max(200),
  addressLine1: z.string().trim().min(2).max(255),
  addressLine2: z.string().trim().max(255).optional().nullable(),
  city: z.string().trim().min(2).max(120).default("London"),
  postcode: z.string().trim().min(2).max(16),
  uprn: z.string().trim().max(32).default(""),
  udprn: z.string().trim().max(32).optional().nullable(),
  localAuthorityBorough: z.string().trim().max(120).optional().nullable(),
  brmaArea: z.string().trim().max(120).optional().nullable(),
  type: z.enum(["Flat", "House", "HMO", "Studio", "Commercial"]).default("Flat"),
  classification: z.enum(["Private", "Council"]).default("Private"),
  bedrooms: z.coerce.number().int().min(0).max(50).default(1),
  bathrooms: z.coerce.number().int().min(0).max(50).default(1),
  maxOccupancy: z.coerce.number().int().min(1).max(50).default(2),
  receptionRooms: z.coerce.number().int().min(0).max(20).default(1),
  hasGas: z.boolean().default(true),
  branchId: z.string().uuid(),
  branchName: z.string().optional(),
  area: z.string().trim().default(""),
  note: z.string().trim().default(""),
  portfolioStatus: z.enum(["Active", "Incomplete", "Archived"]).default("Active"),
  occupancyStatus: z
    .enum(["Booked", "Unavailable", "Incomplete", "Available"])
    .default("Available"),
  landlordId: z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().uuid().nullable().optional()
  ),
  landlordName: z.string().optional(),
  monthlyRentTarget: z.coerce.number().min(0).default(0),
  guaranteedRentStartDate: z.string().optional().nullable(),
  guaranteedRentEndDate: z.string().optional().nullable(),
  guaranteedRentAmount: z.coerce.number().min(0).optional().nullable(),
  paidDuringVoids: z.boolean().default(false),
  councilBorough: z.string().trim().optional().nullable(),
  councilPlacementRef: z.string().trim().optional().nullable(),
  councilNightlyRate: z.coerce.number().min(0).optional().nullable(),
  heroImage: z.string().trim().default(""),
  documentTypes: z.array(z.string()).default([]),
  units: z
    .array(
      z.object({
        unitNumber: z.string().trim().min(1).max(80),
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
        monthlyRent: z.coerce.number().min(0).default(0),
        depositAmount: z.coerce.number().min(0).default(0),
      })
    )
    .optional(),
});

export const updatePropertySchema = createPropertySchema.partial().extend({
  hasRepair: z.boolean().optional(),
  hasComplaint: z.boolean().optional(),
});

// ============================================================================
// Mappers
// ============================================================================

function toPrismaPropertyType(val: FrontendPropertyType): PrismaPropertyType {
  switch (val) {
    case "House":
      return PrismaPropertyType.HOUSE;
    case "HMO":
      return PrismaPropertyType.HMO;
    case "Studio":
      return PrismaPropertyType.STUDIO;
    case "Commercial":
      return PrismaPropertyType.COMMERCIAL;
    default:
      return PrismaPropertyType.FLAT;
  }
}

function fromPrismaPropertyType(val: PrismaPropertyType): FrontendPropertyType {
  switch (val) {
    case PrismaPropertyType.HOUSE:
      return "House";
    case PrismaPropertyType.HMO:
      return "HMO";
    case PrismaPropertyType.STUDIO:
      return "Studio";
    case PrismaPropertyType.COMMERCIAL:
      return "Commercial";
    default:
      return "Flat";
  }
}

function toPrismaPortfolioStatus(val: PropertyPortfolioTabStatus): PropertyPortfolioStatus {
  if (val === "Incomplete") return PropertyPortfolioStatus.INCOMPLETE;
  if (val === "Archived") return PropertyPortfolioStatus.ARCHIVED;
  return PropertyPortfolioStatus.ACTIVE;
}

function fromPrismaPortfolioStatus(val: PropertyPortfolioStatus): PropertyPortfolioTabStatus {
  if (val === PropertyPortfolioStatus.INCOMPLETE) return "Incomplete";
  if (val === PropertyPortfolioStatus.ARCHIVED) return "Archived";
  return "Active";
}

function toPrismaOccupancyStatus(val: FrontendOccupancy): PropertyOccupancyStatus {
  if (val === "Booked") return PropertyOccupancyStatus.BOOKED;
  if (val === "Unavailable") return PropertyOccupancyStatus.UNAVAILABLE;
  if (val === "Incomplete") return PropertyOccupancyStatus.INCOMPLETE;
  return PropertyOccupancyStatus.AVAILABLE;
}

function fromPrismaOccupancyStatus(val: PropertyOccupancyStatus): FrontendOccupancy {
  if (val === PropertyOccupancyStatus.BOOKED) return "Booked";
  if (val === PropertyOccupancyStatus.UNAVAILABLE) return "Unavailable";
  if (val === PropertyOccupancyStatus.INCOMPLETE) return "Incomplete";
  return "Available";
}

type PropertyWithRelations = Prisma.PropertyGetPayload<{
  include: {
    branch: true;
    landlord: true;
    images: true;
    tenants: { where: { status: "ACTIVE" }; take: 1 };
    complianceRecords: { select: { certificateType: true } };
    _count: {
      select: {
        units: { where: { deletedAt: null } };
        maintenanceJobs: { where: { deletedAt: null; status: { notIn: ["COMPLETED", "CANCELLED"] } } };
      };
    };
  };
}>;

export function mapPropertyDto(p: PropertyWithRelations): Property {
  return {
    id: p.id,
    code: p.code,
    propertyIdNumber: p.propertyIdNumber,
    title: p.title,
    addressLine1: p.addressLine1,
    city: p.city,
    postcode: p.postcode,
    uprn: p.uprn ?? "",
    type: fromPrismaPropertyType(p.type),
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    branchId: p.branchId,
    branchName: p.branch.name,
    area: p.area || p.localAuthorityBorough || "",
    note: p.note,
    portfolioStatus: fromPrismaPortfolioStatus(p.portfolioStatus),
    occupancyStatus: fromPrismaOccupancyStatus(p.occupancyStatus),
    unitCount: p._count.units,
    openMaintenanceCount: p._count.maintenanceJobs,
    activeTenantName: p.tenants[0]?.fullName ?? null,
    landlordId: p.landlordId ?? "",
    landlordName: p.landlord?.name ?? "Unassigned",
    hasRepair: p.hasRepair || p._count.maintenanceJobs > 0,
    hasComplaint: p.hasComplaint,
    documentTypes: Array.from(
      new Set(p.complianceRecords.map((c) => c.certificateType))
    ),
    monthlyRentTarget: toNumber(p.monthlyRentTarget),
    heroImage: p.heroImage || p.images[0]?.url || "",
    images: p.images.map((img) => ({
      id: img.id,
      url: img.url,
      caption: img.caption,
      uploadedAt: formatDateOnly(img.uploadedAt),
    })),
    createdAt: formatDateOnly(p.createdAt),
    updatedAt: formatDateOnly(p.updatedAt),
  };
}

const PROPERTY_INCLUDE = {
  branch: true,
  landlord: true,
  images: true,
  tenants: { where: { status: "ACTIVE" as const }, take: 1 },
  complianceRecords: { select: { certificateType: true } },
  _count: {
    select: {
      units: { where: { deletedAt: null } },
      maintenanceJobs: {
        where: {
          deletedAt: null,
          status: { notIn: ["COMPLETED" as const, "CANCELLED" as const] },
        },
      },
    },
  },
} satisfies Prisma.PropertyInclude;

// ============================================================================
// Service Functions
// ============================================================================

export async function listProperties(
  ctx: AuthContext,
  filters: {
    branchId?: string;
    classification?: string;
    portfolioStatus?: string;
    postcode?: string;
    search?: string;
  } = {}
): Promise<Property[]> {
  assertPermission(ctx, "properties:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.property.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.classification === "Council"
        ? { classification: PropertyClassification.COUNCIL }
        : filters.classification === "Private"
        ? { classification: PropertyClassification.PRIVATE }
        : {}),
      ...(filters.portfolioStatus
        ? { portfolioStatus: toPrismaPortfolioStatus(filters.portfolioStatus as PropertyPortfolioTabStatus) }
        : {}),
      ...(filters.postcode
        ? { postcode: { contains: filters.postcode.trim(), mode: "insensitive" } }
        : {}),
      ...(filters.search
        ? {
            OR: [
              { title: { contains: filters.search, mode: "insensitive" } },
              { addressLine1: { contains: filters.search, mode: "insensitive" } },
              { postcode: { contains: filters.search, mode: "insensitive" } },
              { code: { contains: filters.search, mode: "insensitive" } },
              { propertyIdNumber: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: PROPERTY_INCLUDE,
    orderBy: { createdAt: "desc" },
  });

  return rows.map(mapPropertyDto);
}

export async function getPropertyById(
  ctx: AuthContext,
  id: string
): Promise<Property> {
  assertPermission(ctx, "properties:view");
  const property = await prisma.property.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: PROPERTY_INCLUDE,
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);
  return mapPropertyDto(property);
}

export async function createProperty(
  ctx: AuthContext,
  input: z.infer<typeof createPropertySchema>,
  requestId: string
): Promise<Property> {
  assertPermission(ctx, "properties:write");
  assertBranchAccess(ctx, input.branchId);

  const branch = await prisma.branch.findFirst({
    where: { id: input.branchId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!branch) throw new NotFoundError("Branch");

  const totalCount = await prisma.property.count({ where: { companyId: ctx.companyId } });
  const nextSeq = totalCount + 1;
  const code = `P${String(nextSeq).padStart(3, "0")}`;
  const propertyIdNumber = String(70652 + nextSeq);

  const created = await withTransaction(async (tx) => {
    const property = await tx.property.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        landlordId: input.landlordId || null,
        code,
        propertyIdNumber,
        title: input.title,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        postcode: input.postcode.toUpperCase(),
        uprn: input.uprn || null,
        udprn: input.udprn || null,
        localAuthorityBorough: input.localAuthorityBorough ?? null,
        brmaArea: input.brmaArea ?? null,
        type: toPrismaPropertyType(input.type),
        classification:
          input.classification === "Council"
            ? PropertyClassification.COUNCIL
            : PropertyClassification.PRIVATE,
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        maxOccupancy: input.maxOccupancy,
        receptionRooms: input.receptionRooms,
        hasGas: input.hasGas,
        area: input.area,
        note: input.note,
        portfolioStatus: toPrismaPortfolioStatus(input.portfolioStatus),
        occupancyStatus: toPrismaOccupancyStatus(input.occupancyStatus),
        monthlyRentTarget: input.monthlyRentTarget,
        guaranteedRentStartDate: input.guaranteedRentStartDate
          ? new Date(input.guaranteedRentStartDate)
          : null,
        guaranteedRentEndDate: input.guaranteedRentEndDate
          ? new Date(input.guaranteedRentEndDate)
          : null,
        guaranteedRentAmount: input.guaranteedRentAmount ?? null,
        paidDuringVoids: input.paidDuringVoids,
        councilBorough: input.councilBorough ?? null,
        councilPlacementRef: input.councilPlacementRef ?? null,
        councilNightlyRate: input.councilNightlyRate ?? null,
        heroImage: input.heroImage,
        createdByUserId: ctx.userId,
      },
      include: PROPERTY_INCLUDE,
    });

    if (input.landlordId) {
      await tx.landlordPropertyLink.create({
        data: {
          landlordId: input.landlordId,
          propertyId: property.id,
          ownershipShare: 100.0,
          isPrimary: true,
        },
      });
    }

    const unitsToCreate =
      input.units && input.units.length > 0
        ? input.units
        : [
            {
              unitNumber: input.type === "HMO" ? "Room 1" : "Whole Property",
              floor: "Ground",
              type:
                input.type === "Studio"
                  ? ("Studio" as const)
                  : input.type === "House"
                    ? ("Whole House" as const)
                    : ("1 Bed Flat" as const),
              bedrooms: input.bedrooms,
              bathrooms: input.bathrooms,
              monthlyRent: input.monthlyRentTarget,
              depositAmount: 0,
            },
          ];

    for (let i = 0; i < unitsToCreate.length; i += 1) {
      const unitInput = unitsToCreate[i];
      const unit = await tx.unit.create({
        data: {
          companyId: ctx.companyId,
          propertyId: property.id,
          branchId: property.branchId,
          code: `U-${property.code}-${String(i + 1).padStart(2, "0")}`,
          unitNumber: unitInput.unitNumber,
          floor: unitInput.floor,
          type:
            unitInput.type === "Studio"
              ? UnitRoomType.STUDIO
              : unitInput.type === "Whole House"
                ? UnitRoomType.WHOLE_HOUSE
                : unitInput.type === "1 Bedroom"
                  ? UnitRoomType.ONE_BEDROOM
                  : unitInput.type === "2 Bedroom"
                    ? UnitRoomType.TWO_BEDROOM
                    : unitInput.type === "3 Bedroom"
                      ? UnitRoomType.THREE_BEDROOM
                      : unitInput.type === "2 Bed Flat"
                        ? UnitRoomType.TWO_BED_FLAT
                        : unitInput.type === "3 Bed Flat"
                          ? UnitRoomType.THREE_BED_FLAT
                          : unitInput.type === "En-suite Room"
                            ? UnitRoomType.EN_SUITE_ROOM
                            : UnitRoomType.ONE_BED_FLAT,
          bedrooms: unitInput.bedrooms,
          bathrooms: unitInput.bathrooms,
          monthlyRent: unitInput.monthlyRent,
          targetRent: unitInput.monthlyRent,
          depositAmount: unitInput.depositAmount,
          voidSince: new Date(),
          status: UnitStatus.AVAILABLE,
        },
      });
      await tx.occupancyHistory.create({
        data: {
          unitId: unit.id,
          propertyId: property.id,
          status: "Available",
          startDate: new Date(),
          notes: "Created with property",
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "property.create",
        entityType: "Property",
        entityId: property.id,
        afterJson: { id: property.id, code: property.code, postcode: property.postcode },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return property;
  });

  await enqueueEntityFolderTree({
    companyId: ctx.companyId,
    ownerType: "PROPERTY",
    ownerId: created.id,
    code: created.code,
    name: created.title,
    createdByUserId: ctx.userId,
  });

  return mapPropertyDto(created);
}

export async function updateProperty(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updatePropertySchema>,
  requestId: string
): Promise<Property> {
  assertPermission(ctx, "properties:write");
  const existing = await prisma.property.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Property");
  assertBranchAccess(ctx, existing.branchId);
  if (input.branchId && input.branchId !== existing.branchId) {
    assertBranchAccess(ctx, input.branchId);
  }

  const updated = await withTransaction(async (tx) => {
    const prop = await tx.property.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.addressLine1 !== undefined ? { addressLine1: input.addressLine1 } : {}),
        ...(input.addressLine2 !== undefined ? { addressLine2: input.addressLine2 } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.postcode !== undefined ? { postcode: input.postcode.toUpperCase() } : {}),
        ...(input.uprn !== undefined ? { uprn: input.uprn } : {}),
        ...(input.type ? { type: toPrismaPropertyType(input.type) } : {}),
        ...(input.classification
          ? {
              classification:
                input.classification === "Council"
                  ? PropertyClassification.COUNCIL
                  : PropertyClassification.PRIVATE,
            }
          : {}),
        ...(input.bedrooms !== undefined ? { bedrooms: input.bedrooms } : {}),
        ...(input.bathrooms !== undefined ? { bathrooms: input.bathrooms } : {}),
        ...(input.branchId ? { branchId: input.branchId } : {}),
        ...(input.landlordId !== undefined ? { landlordId: input.landlordId || null } : {}),
        ...(input.area !== undefined ? { area: input.area } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.portfolioStatus
          ? { portfolioStatus: toPrismaPortfolioStatus(input.portfolioStatus) }
          : {}),
        ...(input.occupancyStatus
          ? { occupancyStatus: toPrismaOccupancyStatus(input.occupancyStatus) }
          : {}),
        ...(input.monthlyRentTarget !== undefined
          ? { monthlyRentTarget: input.monthlyRentTarget }
          : {}),
        ...(input.hasRepair !== undefined ? { hasRepair: input.hasRepair } : {}),
        ...(input.hasComplaint !== undefined ? { hasComplaint: input.hasComplaint } : {}),
        ...(input.heroImage !== undefined ? { heroImage: input.heroImage } : {}),
      },
      include: PROPERTY_INCLUDE,
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: prop.branchId,
        actorUserId: ctx.userId,
        action: "property.update",
        entityType: "Property",
        entityId: id,
        beforeJson: {
          portfolioStatus: existing.portfolioStatus,
          occupancyStatus: existing.occupancyStatus,
          branchId: existing.branchId,
        },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return prop;
  });

  return mapPropertyDto(updated);
}

export async function archiveProperty(
  ctx: AuthContext,
  id: string,
  requestId: string
): Promise<Property> {
  assertPermission(ctx, "properties:write");
  const existing = await prisma.property.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Property");
  assertBranchAccess(ctx, existing.branchId);

  const [activeLeases, linkedTenants, linkedDocuments, linkedKeys, openJobs, openInvoices] =
    await Promise.all([
      prisma.lease.count({
        where: {
          propertyId: id,
          deletedAt: null,
          status: { in: ["ACTIVE", "EXPIRING_SOON", "PENDING_RENEWAL"] },
        },
      }),
      prisma.tenant.count({
        where: { propertyId: id, deletedAt: null, status: { not: "FORMER" } },
      }),
      prisma.document.count({ where: { propertyId: id, deletedAt: null } }),
      prisma.keyRecord.count({ where: { propertyId: id } }),
      prisma.maintenanceJob.count({
        where: {
          propertyId: id,
          deletedAt: null,
          status: { notIn: ["COMPLETED", "CANCELLED"] },
        },
      }),
      prisma.invoice.count({
        where: {
          propertyId: id,
          status: { notIn: ["PAID", "VOID"] },
        },
      }),
    ]);
  if (
    activeLeases > 0 ||
    linkedTenants > 0 ||
    linkedDocuments > 0 ||
    linkedKeys > 0 ||
    openJobs > 0 ||
    openInvoices > 0
  ) {
    throw new BusinessRuleError(
      "Property cannot be archived or deleted while linked leases, tenants, documents, keys, jobs, or invoices exist"
    );
  }

  const archived = await withTransaction(async (tx) => {
    await tx.unit.updateMany({
      where: { propertyId: id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    const prop = await tx.property.update({
      where: { id },
      data: {
        portfolioStatus: PropertyPortfolioStatus.ARCHIVED,
        deletedAt: new Date(),
      },
      include: PROPERTY_INCLUDE,
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: prop.branchId,
        actorUserId: ctx.userId,
        action: "property.archive",
        entityType: "Property",
        entityId: id,
        beforeJson: { portfolioStatus: existing.portfolioStatus },
        afterJson: { portfolioStatus: prop.portfolioStatus },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return prop;
  });

  return mapPropertyDto(archived);
}

import { z } from "zod";
import {
  LandlordContractType,
  LandlordStatus,
  PayoutFrequency,
  Prisma,
} from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { NotFoundError } from "@/server/http/errors";
import { formatDateOnly, toNumber } from "@/server/modules/common/mappers";
import { encryptSensitive } from "@/server/utils/crypto";
import { enqueueEntityFolderTree } from "@/server/modules/documents/folder-tree";
import type { Landlord } from "@/types/entities";

export const createLandlordSchema = z.object({
  name: z.string().trim().min(2).max(160),
  companyName: z.string().trim().max(160).nullable().optional(),
  email: z.string().trim().email(),
  phone: z.string().trim().min(3).max(40),
  postalAddress: z.string().trim().default(""),
  branchId: z.string().uuid(),
  managementFeePercent: z.coerce.number().min(0).max(50).default(12),
  contractType: z
    .enum(["Full Management", "Guaranteed Rent", "Let Only"])
    .default("Full Management"),
  contractStartDate: z.string().optional(),
  contractEndDate: z.string(),
  monthlyPayoutEstimate: z.coerce.number().min(0).default(0),
  payoutFrequency: z.enum(["MONTHLY", "WEEKLY", "FORTNIGHTLY"]).default("MONTHLY"),
  paidDuringVoids: z.boolean().default(false),
  bankDetails: z
    .object({
      accountName: z.string().trim(),
      sortCode: z.string().trim(),
      accountNumber: z.string().trim(),
    })
    .optional(),
  status: z.enum(["Active", "Onboarding", "Inactive"]).default("Active"),
});

export const updateLandlordSchema = createLandlordSchema.partial();

function toPrismaContractType(val: Landlord["contractType"]): LandlordContractType {
  if (val === "Guaranteed Rent") return LandlordContractType.GUARANTEED_RENT;
  if (val === "Let Only") return LandlordContractType.LET_ONLY;
  return LandlordContractType.FULL_MANAGEMENT;
}

function fromPrismaContractType(val: LandlordContractType): Landlord["contractType"] {
  if (val === LandlordContractType.GUARANTEED_RENT) return "Guaranteed Rent";
  if (val === LandlordContractType.LET_ONLY) return "Let Only";
  return "Full Management";
}

function toPrismaLandlordStatus(val: Landlord["status"]): LandlordStatus {
  if (val === "Onboarding") return LandlordStatus.ONBOARDING;
  if (val === "Inactive") return LandlordStatus.INACTIVE;
  return LandlordStatus.ACTIVE;
}

function fromPrismaLandlordStatus(val: LandlordStatus): Landlord["status"] {
  if (val === LandlordStatus.ONBOARDING) return "Onboarding";
  if (val === LandlordStatus.INACTIVE) return "Inactive";
  return "Active";
}

type LandlordWithRelations = Prisma.LandlordGetPayload<{
  include: {
    branch: true;
    _count: { select: { properties: { where: { deletedAt: null } } } };
  };
}>;

export function mapLandlordDto(l: LandlordWithRelations): Landlord {
  return {
    id: l.id,
    code: l.code,
    name: l.name,
    companyName: l.companyName,
    email: l.email,
    phone: l.phone,
    postalAddress: l.postalAddress,
    branchId: l.branchId,
    branchName: l.branch.name,
    propertyCount: l._count.properties,
    managementFeePercent: toNumber(l.managementFeePercent),
    contractType: fromPrismaContractType(l.contractType),
    contractEndDate: formatDateOnly(l.contractEndDate),
    monthlyPayoutEstimate: toNumber(l.monthlyPayoutEstimate),
    status: fromPrismaLandlordStatus(l.status),
  };
}

export async function listLandlords(
  ctx: AuthContext,
  filters: { branchId?: string; search?: string } = {}
): Promise<Landlord[]> {
  assertPermission(ctx, "landlords:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const rows = await prisma.landlord.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" } },
              { companyName: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
              { code: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      branch: true,
      _count: { select: { properties: { where: { deletedAt: null } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(mapLandlordDto);
}

export async function createLandlord(
  ctx: AuthContext,
  input: z.infer<typeof createLandlordSchema>,
  requestId: string
): Promise<Landlord> {
  assertPermission(ctx, "landlords:write");
  assertBranchAccess(ctx, input.branchId);

  const count = await prisma.landlord.count({ where: { companyId: ctx.companyId } });
  const code = `LL-${201 + count}`;

  const created = await withTransaction(async (tx) => {
    const ll = await tx.landlord.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        code,
        name: input.name,
        companyName: input.companyName ?? null,
        email: input.email.toLowerCase(),
        phone: input.phone,
        postalAddress: input.postalAddress,
        managementFeePercent: input.managementFeePercent,
        contractType: toPrismaContractType(input.contractType),
        contractStartDate: input.contractStartDate ? new Date(input.contractStartDate) : null,
        contractEndDate: new Date(input.contractEndDate),
        monthlyPayoutEstimate: input.monthlyPayoutEstimate,
        payoutFrequency: input.payoutFrequency as PayoutFrequency,
        paidDuringVoids: input.paidDuringVoids,
        bankDetailsEnc: input.bankDetails
          ? encryptSensitive(JSON.stringify(input.bankDetails))
          : null,
        status: toPrismaLandlordStatus(input.status),
      },
      include: {
        branch: true,
        _count: { select: { properties: { where: { deletedAt: null } } } },
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: ll.branchId,
        actorUserId: ctx.userId,
        action: "landlord.create",
        entityType: "Landlord",
        entityId: ll.id,
        afterJson: { id: ll.id, code: ll.code, name: ll.name },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return ll;
  });

  await enqueueEntityFolderTree({
    companyId: ctx.companyId,
    ownerType: "LANDLORD",
    ownerId: created.id,
    code: created.code,
    name: created.name,
    createdByUserId: ctx.userId,
  });

  return mapLandlordDto(created);
}

export async function updateLandlord(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateLandlordSchema>,
  requestId: string
): Promise<Landlord> {
  assertPermission(ctx, "landlords:write");
  const existing = await prisma.landlord.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Landlord");
  assertBranchAccess(ctx, existing.branchId);

  const updated = await withTransaction(async (tx) => {
    const ll = await tx.landlord.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
        ...(input.email !== undefined ? { email: input.email.toLowerCase() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.postalAddress !== undefined ? { postalAddress: input.postalAddress } : {}),
        ...(input.managementFeePercent !== undefined
          ? { managementFeePercent: input.managementFeePercent }
          : {}),
        ...(input.contractType ? { contractType: toPrismaContractType(input.contractType) } : {}),
        ...(input.contractEndDate ? { contractEndDate: new Date(input.contractEndDate) } : {}),
        ...(input.monthlyPayoutEstimate !== undefined
          ? { monthlyPayoutEstimate: input.monthlyPayoutEstimate }
          : {}),
        ...(input.bankDetails
          ? { bankDetailsEnc: encryptSensitive(JSON.stringify(input.bankDetails)) }
          : {}),
        ...(input.status ? { status: toPrismaLandlordStatus(input.status) } : {}),
      },
      include: {
        branch: true,
        _count: { select: { properties: { where: { deletedAt: null } } } },
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: ll.branchId,
        actorUserId: ctx.userId,
        action: "landlord.update",
        entityType: "Landlord",
        entityId: id,
        beforeJson: { name: existing.name, status: existing.status },
        afterJson: { name: ll.name, status: ll.status },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return ll;
  });

  return mapLandlordDto(updated);
}

export async function getLandlordById(
  ctx: AuthContext,
  id: string
): Promise<Landlord> {
  assertPermission(ctx, "landlords:view");
  const landlord = await prisma.landlord.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: {
      branch: true,
      _count: { select: { properties: { where: { deletedAt: null } } } },
    },
  });
  if (!landlord) throw new NotFoundError("Landlord");
  assertBranchAccess(ctx, landlord.branchId);
  return mapLandlordDto(landlord);
}

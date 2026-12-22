import { z } from "zod";
import {
  InvoiceStatus,
  JobType,
  NotificationCategory,
  NotificationSeverity,
  PropertyClassification,
  PropertyOccupancyStatus,
  PropertyPortfolioStatus,
} from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { toNumber } from "@/server/modules/common/mappers";
import type { DashboardSummary, NotificationItem } from "@/types/entities";

export const queueExportSchema = z.object({
  reportType: z.enum([
    "portfolio_occupancy",
    "rent_arrears",
    "landlord_pnl",
    "compliance_audit",
    "maintenance_spend",
    "inspections",
  ]),
  format: z.enum(["CSV", "XLSX", "PDF"]).default("CSV"),
  branchId: z.string().optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
});

export async function getDashboardSummary(
  ctx: AuthContext,
  branchId?: string
): Promise<DashboardSummary> {
  assertPermission(ctx, "dashboard:view");
  const branchWhere = buildBranchWhereFilter(ctx, branchId);
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 86_400_000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  const [
    overdueRentsCount,
    openMaintenanceCount,
    expiringCertificates30dCount,
    expiringLeasesCount,
    inspectionsDueThisMonthCount,
    incompletePropertiesCount,
    availableVacantCount,
    activePropertiesCount,
    unavailablePropertiesCount,
    councilPlacementsCount,
    privateTenanciesCount,
  ] = await Promise.all([
    prisma.invoice.count({
      where: {
        companyId: ctx.companyId,
        ...branchWhere,
        status: { in: [InvoiceStatus.OVERDUE] },
      },
    }),
    prisma.maintenanceJob.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
    }),
    prisma.complianceRecord.count({
      where: {
        companyId: ctx.companyId,
        ...branchWhere,
        OR: [
          { expiresAt: { lte: in30Days } },
          { status: { in: ["EXPIRING_SOON", "EXPIRED"] } },
        ],
      },
    }),
    prisma.lease.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        endDate: { lte: in30Days, gte: now },
        status: { in: ["ACTIVE", "EXPIRING_SOON", "PENDING_RENEWAL"] },
      },
    }),
    prisma.inspection.count({
      where: {
        companyId: ctx.companyId,
        ...branchWhere,
        scheduledAt: { gte: monthStart, lte: monthEnd },
        status: { not: "COMPLETED" },
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        portfolioStatus: PropertyPortfolioStatus.INCOMPLETE,
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        occupancyStatus: PropertyOccupancyStatus.AVAILABLE,
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        portfolioStatus: PropertyPortfolioStatus.ACTIVE,
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        occupancyStatus: PropertyOccupancyStatus.UNAVAILABLE,
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        classification: PropertyClassification.COUNCIL,
      },
    }),
    prisma.property.count({
      where: {
        companyId: ctx.companyId,
        deletedAt: null,
        ...branchWhere,
        classification: PropertyClassification.PRIVATE,
      },
    }),
  ]);

  return {
    overdueRentsCount,
    openMaintenanceCount,
    expiringCertificates30dCount,
    expiringLeasesCount,
    inspectionsDueThisMonthCount,
    incompletePropertiesCount,
    availableVacantCount,
    activePropertiesCount,
    unavailablePropertiesCount,
    councilPlacementsCount,
    privateTenanciesCount,
  };
}

export async function getPortfolioAndFinancialReport(
  ctx: AuthContext,
  branchId?: string
) {
  assertPermission(ctx, "reports:view");
  const branchWhere = buildBranchWhereFilter(ctx, branchId);

  const [invoices, payouts, expenses, properties] = await Promise.all([
    prisma.invoice.findMany({
      where: { companyId: ctx.companyId, ...branchWhere },
    }),
    prisma.landlordPayout.findMany({
      where: { companyId: ctx.companyId, ...branchWhere },
    }),
    prisma.expense.findMany({
      where: { companyId: ctx.companyId, ...branchWhere },
    }),
    prisma.property.findMany({
      where: { companyId: ctx.companyId, deletedAt: null, ...branchWhere },
      select: { id: true, classification: true, occupancyStatus: true },
    }),
  ]);

  const grossRentBilled = invoices.reduce((acc, i) => acc + toNumber(i.total), 0);
  const grossRentCollected = invoices.reduce((acc, i) => acc + toNumber(i.amountPaid), 0);
  const totalArrears = Math.max(0, grossRentBilled - grossRentCollected);
  const totalLandlordPayouts = payouts.reduce((acc, p) => acc + toNumber(p.netAmount), 0);
  const totalExpenses = expenses.reduce((acc, e) => acc + toNumber(e.amount), 0);

  return {
    portfolioSplit: {
      totalProperties: properties.length,
      council: properties.filter((p) => p.classification === PropertyClassification.COUNCIL).length,
      private: properties.filter((p) => p.classification === PropertyClassification.PRIVATE).length,
      booked: properties.filter((p) => p.occupancyStatus === PropertyOccupancyStatus.BOOKED).length,
      available: properties.filter((p) => p.occupancyStatus === PropertyOccupancyStatus.AVAILABLE).length,
    },
    financeTotals: {
      grossRentBilled,
      grossRentCollected,
      totalArrears,
      totalLandlordPayouts,
      totalExpenses,
      netOperatingMargin: grossRentCollected - totalLandlordPayouts - totalExpenses,
    },
  };
}

export async function listNotifications(ctx: AuthContext): Promise<NotificationItem[]> {
  assertPermission(ctx, "notifications:view");
  const branchWhere = ctx.isAllBranches
    ? {}
    : {
        OR: [{ branchId: null }, { branchId: { in: ctx.allowedBranchIds } }],
      };

  const rows = await prisma.notification.findMany({
    where: {
      companyId: ctx.companyId,
      AND: [
        branchWhere,
        {
          OR: [{ userId: null }, { userId: ctx.userId }],
        },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const catUnmap: Record<NotificationCategory, NotificationItem["category"]> = {
    COMPLIANCE: "Compliance",
    MAINTENANCE: "Maintenance",
    FINANCE: "Finance",
    TENANCY: "Tenancy",
    SYSTEM: "System",
  };
  const sevUnmap: Record<NotificationSeverity, NotificationItem["severity"]> = {
    INFO: "info",
    WARNING: "warning",
    CRITICAL: "critical",
    SUCCESS: "success",
  };

  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    message: n.message,
    category: catUnmap[n.category],
    severity: sevUnmap[n.severity],
    timestamp: n.createdAt.toISOString(),
    read: n.readAt !== null || n.status === "READ",
    href: n.href,
  }));
}

export async function markNotificationRead(
  ctx: AuthContext,
  id: string
): Promise<NotificationItem[]> {
  assertPermission(ctx, "notifications:view");
  await prisma.notification.updateMany({
    where: {
      id,
      companyId: ctx.companyId,
      OR: [{ userId: null }, { userId: ctx.userId }],
    },
    data: { readAt: new Date(), status: "READ" },
  });
  return listNotifications(ctx);
}

export async function markAllNotificationsRead(
  ctx: AuthContext
): Promise<NotificationItem[]> {
  assertPermission(ctx, "notifications:view");
  await prisma.notification.updateMany({
    where: {
      companyId: ctx.companyId,
      readAt: null,
      OR: [{ userId: null }, { userId: ctx.userId }],
    },
    data: { readAt: new Date(), status: "READ" },
  });
  return listNotifications(ctx);
}

export async function queueReportExport(
  ctx: AuthContext,
  input: z.infer<typeof queueExportSchema>
) {
  assertPermission(ctx, "reports:export");
  const jobType =
    input.format === "XLSX"
      ? JobType.EXPORT_XLSX
      : input.format === "PDF"
      ? JobType.EXPORT_PDF
      : JobType.EXPORT_CSV;

  const job = await prisma.backgroundJob.create({
    data: {
      companyId: ctx.companyId,
      jobType,
      payloadJson: {
        reportType: input.reportType,
        format: input.format,
        branchId: input.branchId ?? ctx.primaryBranchId ?? "all",
        fromDate: input.fromDate ?? null,
        toDate: input.toDate ?? null,
      },
      status: "QUEUED",
      createdByUserId: ctx.userId,
    },
  });

  const { enqueueBackgroundJob } = await import("@/server/queue/queues");
  await enqueueBackgroundJob(job.id);

  return {
    jobId: job.id,
    status: job.status,
    jobType: job.jobType,
  };
}

export async function getExportJob(ctx: AuthContext, jobId: string) {
  assertPermission(ctx, "reports:export");
  const job = await prisma.backgroundJob.findFirst({
    where: { id: jobId, companyId: ctx.companyId },
  });
  if (!job) {
    const { NotFoundError } = await import("@/server/http/errors");
    throw new NotFoundError("Export job");
  }
  return {
    jobId: job.id,
    status: job.status,
    jobType: job.jobType,
    result: job.resultJson,
    lastError: job.lastError,
  };
}

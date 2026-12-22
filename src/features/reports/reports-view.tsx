"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  ClipboardCheck,
  Coins,
  Download,
  FileBarChart2,
  Layers,
  PieChart,
  Shield,
  TrendingUp,
  Users,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { RoleGuard } from "@/components/shared/role-guard";
import { Button } from "@/components/ui/button";
import {
  MiniBarIllustration,
  MiniCalendarIllustration,
  MiniClipboardIllustration,
  OccupancyProgressRing,
  ReportsFilterControls,
} from "@/features/reports/components/report-visuals";
import {
  computePortfolioKpis,
  exportExecutiveSummaryIndex,
  exportReportBySlug,
  type ReportFilterState,
  type ReportSlug,
} from "@/features/reports/data/reports-module-data";
import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";

const SLUG_TO_REPORT_TYPE: Record<ReportSlug, string> = {
  "portfolio-occupancy": "portfolio_occupancy",
  "rent-collection": "rent_arrears",
  profitability: "landlord_pnl",
  "compliance-audit": "compliance_audit",
  "maintenance-spend": "maintenance_spend",
  "property-inspection": "inspections",
};

interface ReportCardConfig {
  slug: ReportSlug;
  title: string;
  description: string;
  iconBg: string;
  iconColor: string;
  icon: React.ReactNode;
}

export function ReportsView() {
  const [filter, setFilter] = useState<ReportFilterState>({
    dateRange: "this_month",
    customStart: "2026-10-01",
    customEnd: "2026-12-31",
    branch: "All Branches",
  });

  const portfolio = useMemo(() => computePortfolioKpis(filter), [filter]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("range", filter.dateRange);
    params.set("branch", filter.branch);
    if (filter.dateRange === "custom") {
      params.set("start", filter.customStart);
      params.set("end", filter.customEnd);
    }
    return params.toString();
  }, [filter]);

  const handleExportSummary = () => {
    exportExecutiveSummaryIndex(filter);
    toast.success("Exported Reports Summary CSV");
  };

  const handleExportCard = (slug: ReportSlug, title: string) => {
    if (!IS_MOCK_MODE) {
      void apiRequest<{ jobId: string; status: string }>("/exports", {
        method: "POST",
        body: { reportType: SLUG_TO_REPORT_TYPE[slug], format: "CSV" },
      })
        .then(async (job) => {
          toast.success(`Export queued for ${title}`);
          for (let i = 0; i < 10; i += 1) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            const status = await apiRequest<{
              status: string;
              result?: { downloadUrl?: string };
            }>(`/exports/${job.jobId}`);
            if (status.status === "COMPLETED" && status.result?.downloadUrl) {
              window.open(status.result.downloadUrl, "_blank", "noopener,noreferrer");
              toast.success(`${title} export is ready`);
              return;
            }
            if (status.status === "FAILED") {
              toast.error(`${title} export failed`);
              return;
            }
          }
        })
        .catch((error) => {
          toast.error(error instanceof Error ? error.message : "Could not queue export");
        });
      return;
    }
    const rowCount = exportReportBySlug(slug, filter);
    if (rowCount === 0) {
      toast.info(`Exported ${title} CSV (0 matching records for active filters)`);
    } else {
      toast.success(`Exported ${title} (${rowCount} records)`);
    }
  };

  const reportCards: (ReportCardConfig & { visual: React.ReactNode })[] = [
    {
      slug: "portfolio-occupancy",
      title: "Portfolio & Occupancy Report",
      description:
        "Overview of properties, units, occupancy status and vacancy.",
      iconBg: "bg-[#EBF2FA] border-[#D6E4F5]",
      iconColor: "text-[#295B9A]",
      icon: <Building2 className="h-6 w-6" aria-hidden="true" />,
      visual: <OccupancyProgressRing percentage={portfolio.occupancyRate} />,
    },
    {
      slug: "rent-collection",
      title: "Rent Collection & Arrears Report",
      description:
        "Track rent income, collection rate and outstanding arrears.",
      iconBg: "bg-[#EBF7EE] border-[#CBEBD3]",
      iconColor: "text-[#2E8540]",
      icon: <Coins className="h-6 w-6" aria-hidden="true" />,
      visual: <MiniBarIllustration tone="green" />,
    },
    {
      slug: "profitability",
      title: "Property & Landlord Profitability (P&L)",
      description:
        "Income, expenses and net profit by property and landlord.",
      iconBg: "bg-[#F2ECFA] border-[#DFD1F4]",
      iconColor: "text-[#6D47A6]",
      icon: <TrendingUp className="h-6 w-6" aria-hidden="true" />,
      visual: <MiniBarIllustration tone="green" />,
    },
    {
      slug: "compliance-audit",
      title: "Compliance & Expiry Audit Report",
      description:
        "Overview of compliance records, certificates and upcoming expirations.",
      iconBg: "bg-[#FBF3E4] border-[#F0DEC0]",
      iconColor: "text-[#A67C37]",
      icon: <Shield className="h-6 w-6" aria-hidden="true" />,
      visual: <MiniCalendarIllustration />,
    },
    {
      slug: "maintenance-spend",
      title: "Maintenance & Contractor Spend Report",
      description:
        "Overview of maintenance jobs, contractor activity and expenditure.",
      iconBg: "bg-[#FBECEC] border-[#F2D1D1]",
      iconColor: "text-[#B84A4A]",
      icon: <Wrench className="h-6 w-6" aria-hidden="true" />,
      visual: <MiniBarIllustration tone="rose" />,
    },
    {
      slug: "property-inspection",
      title: "Property Inspection Report",
      description:
        "Overview of property inspections, completed checks and outstanding actions.",
      iconBg: "bg-[#EFF3F8] border-[#D8E1EC]",
      iconColor: "text-[#354E6B]",
      icon: <ClipboardCheck className="h-6 w-6" aria-hidden="true" />,
      visual: <MiniClipboardIllustration />,
    },
  ];

  return (
    <RoleGuard requiredPermission="reports:view">
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center text-[#102541]">
              <FileBarChart2 className="h-7 w-7 stroke-[1.75]" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#252B35]">
                Reports
              </h1>
              <p className="mt-0.5 text-sm text-[#667085]">
                View key performance reports, analyse trends and export data.
              </p>
            </div>
          </div>

          <ReportsFilterControls
            filter={filter}
            onChange={setFilter}
            onExport={handleExportSummary}
          />
        </div>

        {/* 4 KPI Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiSummaryTile
            icon={<Building2 className="h-6 w-6 text-[#102541]" aria-hidden="true" />}
            label="Total Properties"
            value={String(portfolio.totalProperties)}
          />
          <KpiSummaryTile
            icon={<Layers className="h-6 w-6 text-[#102541]" aria-hidden="true" />}
            label="Total Units"
            value={String(portfolio.totalUnits)}
          />
          <KpiSummaryTile
            icon={<Users className="h-6 w-6 text-[#102541]" aria-hidden="true" />}
            label="Occupied Units"
            value={String(portfolio.occupiedUnits)}
          />
          <KpiSummaryTile
            icon={<PieChart className="h-6 w-6 text-[#102541]" aria-hidden="true" />}
            label="Occupancy Rate"
            value={`${portfolio.occupancyRate.toFixed(1)}%`}
          />
        </div>

        {/* 6 Report Cards Grid */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {reportCards.map((card) => (
            <article
              key={card.slug}
              className="flex flex-col justify-between gap-5 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-2xs transition-colors hover:border-[#D5CEC2]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${card.iconBg} ${card.iconColor}`}
                    >
                      {card.icon}
                    </div>
                    <h2 className="pt-0.5 text-[15px] font-bold leading-snug text-[#252B35]">
                      {card.title}
                    </h2>
                  </div>

                  <p className="text-xs leading-relaxed text-[#667085]">
                    {card.description}
                  </p>
                </div>

                <div className="pt-1">{card.visual}</div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  asChild
                  className="h-9 rounded-lg bg-[#102541] px-3 text-xs font-semibold text-white hover:bg-[#19355B]"
                >
                  <Link href={`/reports/${card.slug}?${queryString}`}>
                    <span>View Report</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleExportCard(card.slug, card.title)}
                  className="h-9 rounded-lg border-[#DCD6CC] bg-white px-3 text-xs font-semibold text-[#252B35] hover:bg-[#F5F1E9]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export Report
                </Button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </RoleGuard>
  );
}

function KpiSummaryTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-[#E5E7EB] bg-white px-5 py-4 shadow-2xs">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#F5F1E9]/70">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-[#667085]">{label}</p>
        <p className="mt-0.5 text-2xl font-bold leading-tight tracking-tight text-[#252B35]">
          {value}
        </p>
      </div>
    </div>
  );
}

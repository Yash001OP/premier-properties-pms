"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Coins,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  PieChart,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exportRowsToCsv } from "@/features/properties/shared/download-helper";
import {
  FINANCE_MAIN_TABS,
  FinanceNavTabs,
  FinanceStatusBadge,
  triggerLandlordStatementDownload,
  triggerPnLDownload,
} from "@/features/finance/components/finance-shared";
import { useFinanceStore } from "@/features/finance/context/finance-store-context";
import {
  CreateInvoiceButton,
  CreateInvoiceDialog,
} from "@/features/finance/components/create-invoice-dialog";
import {
  formatInvoiceDateUk,
  formatInvoiceGbp,
  getInvoiceBranchBrand,
} from "@/features/finance/lib/invoice-branding";
import { downloadBrandedInvoicePdf } from "@/features/finance/lib/invoice-pdf-generator";
import {
  DATE_RANGE_PRESET_BOUNDS,
  FINANCE_BRANCHES,
  FINANCE_PROPERTIES,
  calcPayoutTotals,
  calcRentBalance,
  formatGbp,
  formatUkDate,
  isWithinDateRange,
  roundCurrency,
  type DateRangePreset,
  type FinancialStatus,
  type LandlordPayoutRecord,
} from "@/features/finance/data/finance-module-data";
import { cn } from "@/lib/utils";

// Preserved export for compatibility with /finance/contractors
export const FINANCE_TABS = FINANCE_MAIN_TABS.map(({ label, href }) => ({
  label,
  href,
}));

type OverviewTenancyFilter = "Private" | "Council";

interface FinanceOverviewRow {
  id: string;
  tenancyType: OverviewTenancyFilter;
  landlordRentDue: string | null;
  propertyAddress: string;
  rent: number;
  landlordRent: number | null;
  commission: number | null;
  deduction: number | null;
  balance: number;
  status: FinancialStatus;
}

const MONTH_LABELS = [
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
];
const MONTH_KEYS = [
  "2026-04",
  "2026-05",
  "2026-06",
  "2026-07",
  "2026-08",
  "2026-09",
  "2026-10",
  "2026-11",
];

export function FinanceSummaryView() {
  const { rentRecords, payoutRecords, expenseRecords, createdInvoices } =
    useFinanceStore();
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);

  // Filter draft & applied states
  const [datePresetDraft, setDatePresetDraft] =
    useState<DateRangePreset>("apr_nov_2026");
  const [customStartDraft, setCustomStartDraft] = useState("2026-04-01");
  const [customEndDraft, setCustomEndDraft] = useState("2026-11-30");
  const [branchDraft, setBranchDraft] = useState("All");
  const [propertyDraft, setPropertyDraft] = useState("All");

  const [appliedDatePreset, setAppliedDatePreset] =
    useState<DateRangePreset>("apr_nov_2026");
  const [appliedCustomStart, setAppliedCustomStart] = useState("2026-04-01");
  const [appliedCustomEnd, setAppliedCustomEnd] = useState("2026-11-30");
  const [appliedBranch, setAppliedBranch] = useState("All");
  const [appliedProperty, setAppliedProperty] = useState("All");

  const [overviewFilter, setOverviewFilter] = useState<OverviewTenancyFilter>("Private");

  const handleApplyFilters = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (
      datePresetDraft === "custom" &&
      customStartDraft &&
      customEndDraft &&
      customEndDraft < customStartDraft
    ) {
      toast.error("Custom end date cannot be earlier than start date.");
      return;
    }
    setAppliedDatePreset(datePresetDraft);
    setAppliedCustomStart(customStartDraft);
    setAppliedCustomEnd(customEndDraft);
    setAppliedBranch(branchDraft);
    setAppliedProperty(propertyDraft);
  };

  const periodLabel =
    appliedDatePreset === "custom"
      ? `${formatUkDate(appliedCustomStart)} – ${formatUkDate(appliedCustomEnd)}`
      : DATE_RANGE_PRESET_BOUNDS[appliedDatePreset].label;

  // Filtered datasets (all P&L KPIs, breakdown, chart, and transactions derive from this exact dataset)
  const filteredRent = useMemo(
    () =>
      rentRecords.filter((r) => {
        if (appliedBranch !== "All" && r.branch !== appliedBranch) return false;
        if (appliedProperty !== "All" && r.propertyId !== appliedProperty) return false;
        return isWithinDateRange(
          r.dueDate,
          appliedDatePreset,
          appliedCustomStart,
          appliedCustomEnd
        );
      }),
    [
      rentRecords,
      appliedBranch,
      appliedProperty,
      appliedDatePreset,
      appliedCustomStart,
      appliedCustomEnd,
    ]
  );

  const filteredPayouts = useMemo(
    () =>
      payoutRecords.filter((p) => {
        if (appliedBranch !== "All" && p.branch !== appliedBranch) return false;
        if (appliedProperty !== "All" && p.propertyId !== appliedProperty) return false;
        return isWithinDateRange(
          p.periodDate,
          appliedDatePreset,
          appliedCustomStart,
          appliedCustomEnd
        );
      }),
    [
      payoutRecords,
      appliedBranch,
      appliedProperty,
      appliedDatePreset,
      appliedCustomStart,
      appliedCustomEnd,
    ]
  );

  const filteredExpenses = useMemo(
    () =>
      expenseRecords.filter((e) => {
        if (appliedBranch !== "All" && e.branch !== appliedBranch) return false;
        if (appliedProperty !== "All" && e.propertyId !== appliedProperty) return false;
        return isWithinDateRange(
          e.expenseDate,
          appliedDatePreset,
          appliedCustomStart,
          appliedCustomEnd
        );
      }),
    [
      expenseRecords,
      appliedBranch,
      appliedProperty,
      appliedDatePreset,
      appliedCustomStart,
      appliedCustomEnd,
    ]
  );

  // Strict Financial Breakdown & P&L Calculations
  const pnl = useMemo(() => {
    const grossRentCollected = roundCurrency(
      filteredRent.reduce((sum, r) => sum + r.amountPaid, 0)
    );
    const totalLandlordPayouts = roundCurrency(
      filteredPayouts.reduce((sum, p) => sum + calcPayoutTotals(p).netPayable, 0)
    );

    let maintenanceJobs = 0;
    let councilFees = 0;
    let utilities = 0;
    let complianceCerts = 0;
    let otherExpenses = 0;

    for (const exp of filteredExpenses) {
      if (exp.category === "Contractor Repair" || exp.category === "Maintenance") {
        maintenanceJobs += exp.grossAmount;
      } else if (exp.category === "Council / Service Fees") {
        councilFees += exp.grossAmount;
      } else if (exp.category === "Utilities") {
        utilities += exp.grossAmount;
      } else if (exp.category === "Compliance Certificates") {
        complianceCerts += exp.grossAmount;
      } else {
        otherExpenses += exp.grossAmount;
      }
    }

    maintenanceJobs = roundCurrency(maintenanceJobs);
    councilFees = roundCurrency(councilFees);
    utilities = roundCurrency(utilities);
    complianceCerts = roundCurrency(complianceCerts);
    otherExpenses = roundCurrency(otherExpenses);

    const totalExpensesAndMaintenance = roundCurrency(
      maintenanceJobs + councilFees + utilities + complianceCerts + otherExpenses
    );

    // Net Profit = Gross Rent Collected - Landlord Payouts - Maintenance & Expenses - Other Operating Expenses
    const netProfit = roundCurrency(
      grossRentCollected - totalLandlordPayouts - totalExpensesAndMaintenance
    );

    return {
      grossRentCollected,
      totalLandlordPayouts,
      maintenanceJobs,
      councilFees,
      utilities,
      complianceCerts,
      otherExpenses,
      totalExpensesAndMaintenance,
      netProfit,
    };
  }, [filteredRent, filteredPayouts, filteredExpenses]);

  // Monthly Income vs Payouts chart data derived from filtered datasets
  const chartData = useMemo(() => {
    return MONTH_KEYS.map((monthKey, idx) => {
      const rentTotal = roundCurrency(
        filteredRent
          .filter((r) => r.dueDate.startsWith(monthKey))
          .reduce((sum, r) => sum + r.amountPaid, 0)
      );
      const payoutTotal = roundCurrency(
        filteredPayouts
          .filter((p) => p.periodDate.startsWith(monthKey))
          .reduce((sum, p) => sum + calcPayoutTotals(p).netPayable, 0)
      );
      return {
        month: MONTH_LABELS[idx],
        rentIncome: rentTotal,
        landlordPayouts: payoutTotal,
      };
    });
  }, [filteredRent, filteredPayouts]);

  // Finance Overview table rows derived strictly from existing RentIncomeRecord records
  // and unambiguously 1-to-1 matched LandlordPayoutRecord records (exact propertyId + period
  // + rentCollected === amountDue, with only 1 rent record and 1 payout record in that bucket).
  // Missing or ambiguous landlord payout fields are preserved as null ("—") — never fabricated.
  const overviewRows = useMemo<FinanceOverviewRow[]>(() => {
    const rentCountsByKey = new Map<string, number>();
    for (const r of filteredRent) {
      const key = `${r.propertyId}::${r.rentPeriod}`;
      rentCountsByKey.set(key, (rentCountsByKey.get(key) ?? 0) + 1);
    }

    const payoutsByKey = new Map<string, LandlordPayoutRecord[]>();
    for (const p of filteredPayouts) {
      const key = `${p.propertyId}::${p.payoutPeriod}`;
      const list = payoutsByKey.get(key);
      if (list) list.push(p);
      else payoutsByKey.set(key, [p]);
    }

    return [...filteredRent]
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .map((r) => {
        const key = `${r.propertyId}::${r.rentPeriod}`;
        const matchingPayouts = payoutsByKey.get(key) ?? [];
        const unambiguousPayout =
          rentCountsByKey.get(key) === 1 &&
          matchingPayouts.length === 1 &&
          matchingPayouts[0].rentCollected === r.amountDue
            ? matchingPayouts[0]
            : null;

        const payoutTotals = unambiguousPayout ? calcPayoutTotals(unambiguousPayout) : null;
        const deduction = unambiguousPayout
          ? roundCurrency(
              unambiguousPayout.maintenanceDeductions + unambiguousPayout.otherDeductions
            )
          : null;

        return {
          id: r.id,
          tenancyType: r.payerType === "Council" ? "Council" : "Private",
          landlordRentDue: unambiguousPayout ? formatUkDate(unambiguousPayout.periodDate) : null,
          propertyAddress: `${r.propertyName} – ${r.unitName}`,
          rent: r.amountDue,
          landlordRent: payoutTotals ? payoutTotals.netPayable : null,
          commission: unambiguousPayout ? unambiguousPayout.managementFees : null,
          deduction,
          balance: calcRentBalance(r),
          status: r.status,
        };
      });
  }, [filteredRent, filteredPayouts]);

  const overviewCounts = useMemo(() => {
    let privateCount = 0;
    let councilCount = 0;
    for (const row of overviewRows) {
      if (row.tenancyType === "Council") councilCount += 1;
      else privateCount += 1;
    }
    return { privateCount, councilCount };
  }, [overviewRows]);

  const filteredOverviewRows = useMemo(
    () => overviewRows.filter((row) => row.tenancyType === overviewFilter),
    [overviewRows, overviewFilter]
  );

  const handleExportCsv = () => {
    exportRowsToCsv(
      `premier_properties_finance_overview_${overviewFilter.toLowerCase()}.csv`,
      [
        "Landlord Rent Due",
        "Property Address",
        "Rent",
        "Landlord Rent",
        "Commission",
        "Deduction",
        "Balance",
        "Status",
      ],
      filteredOverviewRows.map((row) => [
        row.landlordRentDue ?? "—",
        row.propertyAddress,
        row.rent.toFixed(2),
        row.landlordRent !== null ? row.landlordRent.toFixed(2) : "—",
        row.commission !== null ? row.commission.toFixed(2) : "—",
        row.deduction !== null ? row.deduction.toFixed(2) : "—",
        row.balance.toFixed(2),
        row.status,
      ])
    );
    toast.success(`Exported ${filteredOverviewRows.length} ${overviewFilter} records to CSV`);
  };

  const handleDownloadStatement = () => {
    triggerLandlordStatementDownload({
      landlordName:
        appliedProperty === "All"
          ? "Portfolio Summary"
          : FINANCE_PROPERTIES.find((p) => p.propertyId === appliedProperty)
              ?.landlordName ?? "Landlord",
      periodLabel,
      lines: [
        `Gross Rent Collected:   ${formatGbp(pnl.grossRentCollected, true)}`,
        `Total Landlord Payouts: ${formatGbp(pnl.totalLandlordPayouts, true)}`,
        `Total Expenses & Maint: ${formatGbp(pnl.totalExpensesAndMaintenance, true)}`,
        `Net Agency Position:    ${formatGbp(pnl.netProfit, true)}`,
      ],
    });
  };

  const handleDownloadPnL = () => {
    triggerPnLDownload({
      periodLabel,
      rentCollected: pnl.grossRentCollected,
      landlordPayouts: pnl.totalLandlordPayouts,
      maintenanceJobs: pnl.maintenanceJobs,
      councilFees: pnl.councilFees,
      utilities: pnl.utilities,
      complianceCerts: pnl.complianceCerts,
      otherExpenses: pnl.otherExpenses,
      netProfit: pnl.netProfit,
    });
  };

  const selectClass =
    "h-10 rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] focus:border-[#0D203B] focus:outline-none focus:ring-2 focus:ring-[#0D203B]/15";

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center text-[#0D203B]">
            <Coins className="h-7 w-7 stroke-[1.75]" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#222222]">
              Financial Summary (P&amp;L)
            </h1>
            <p className="mt-0.5 text-sm text-[#666666]">
              Overview of income, payouts, expenses and net profit across your properties.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CreateInvoiceButton onClick={() => setCreateInvoiceOpen(true)} />
          <Button
            type="button"
            variant="outline"
            onClick={handleExportCsv}
            className="h-9 rounded-lg border-[#DCD6CC] bg-white px-3.5 text-xs font-semibold text-[#222222] hover:bg-[#FAF8F4]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadStatement}
            className="h-9 rounded-lg border-[#DCD6CC] bg-white px-3.5 text-xs font-semibold text-[#222222] hover:bg-[#FAF8F4]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Landlord Statement
          </Button>
          <Button
            type="button"
            onClick={handleDownloadPnL}
            className="h-9 rounded-lg bg-[#B89256] px-3.5 text-xs font-semibold text-white hover:bg-[#A47E44]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download P&amp;L
          </Button>
        </div>
      </div>

      {/* Main 4 Finance Module Tabs */}
      <FinanceNavTabs />

      {/* Filters Row */}
      <form
        onSubmit={handleApplyFilters}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E5E0D8] bg-white px-4 py-3.5 shadow-xs"
      >
        <div className="space-y-1">
          <label htmlFor="pnl-date-range" className="block text-xs font-medium text-[#222222]">
            Date Range
          </label>
          <select
            id="pnl-date-range"
            value={datePresetDraft}
            onChange={(e) => setDatePresetDraft(e.target.value as DateRangePreset)}
            className={selectClass}
          >
            <option value="apr_nov_2026">01 Apr 2026 – 30 Nov 2026</option>
            <option value="q4_2026">01 Oct 2026 – 31 Dec 2026</option>
            <option value="nov_2026">01 Nov 2026 – 30 Nov 2026</option>
            <option value="all_2026">Full Year 2026</option>
            <option value="custom">Custom Date Range</option>
          </select>
        </div>

        {datePresetDraft === "custom" && (
          <>
            <div className="space-y-1">
              <label htmlFor="pnl-start" className="block text-xs font-medium text-[#222222]">
                Start Date
              </label>
              <input
                id="pnl-start"
                type="date"
                value={customStartDraft}
                onChange={(e) => setCustomStartDraft(e.target.value)}
                className={selectClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pnl-end" className="block text-xs font-medium text-[#222222]">
                End Date
              </label>
              <input
                id="pnl-end"
                type="date"
                value={customEndDraft}
                onChange={(e) => setCustomEndDraft(e.target.value)}
                className={selectClass}
              />
            </div>
          </>
        )}

        <div className="space-y-1">
          <label htmlFor="pnl-branch" className="block text-xs font-medium text-[#222222]">
            Branch
          </label>
          <select
            id="pnl-branch"
            value={branchDraft}
            onChange={(e) => setBranchDraft(e.target.value)}
            className={selectClass}
          >
            <option value="All">All Branches</option>
            {FINANCE_BRANCHES.map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="pnl-property" className="block text-xs font-medium text-[#222222]">
            Property
          </label>
          <select
            id="pnl-property"
            value={propertyDraft}
            onChange={(e) => setPropertyDraft(e.target.value)}
            className={selectClass}
          >
            <option value="All">All Properties</option>
            {FINANCE_PROPERTIES.map((prop) => (
              <option key={prop.propertyId} value={prop.propertyId}>
                {prop.propertyName}
              </option>
            ))}
          </select>
        </div>

        <Button
          type="submit"
          className="h-10 rounded-lg bg-[#0D203B] px-5 text-sm font-medium text-white hover:bg-[#17335C]"
        >
          Apply
        </Button>
      </form>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PnLKpiCard
          icon={<Coins className="h-6 w-6 text-[#0D203B]" aria-hidden="true" />}
          label="Gross Rent Collected"
          value={formatGbp(pnl.grossRentCollected)}
          change="+4.8%"
          positive
          comparison="vs previous period"
        />
        <PnLKpiCard
          icon={<HandCoins className="h-6 w-6 text-[#0D203B]" aria-hidden="true" />}
          label="Landlord Payouts"
          value={formatGbp(pnl.totalLandlordPayouts)}
          change="+3.1%"
          positive
          comparison="vs previous period"
        />
        <PnLKpiCard
          icon={<Wrench className="h-6 w-6 text-[#0D203B]" aria-hidden="true" />}
          label="Maintenance & Expenses"
          value={formatGbp(pnl.totalExpensesAndMaintenance)}
          change="+13.1%"
          positive={false}
          comparison="vs previous period"
        />
        <PnLKpiCard
          icon={<BarChart3 className="h-6 w-6 text-[#0D203B]" aria-hidden="true" />}
          label="Net Profit"
          value={formatGbp(pnl.netProfit)}
          change={pnl.netProfit >= 0 ? "+6.1%" : "-4.2%"}
          positive={pnl.netProfit >= 0}
          comparison="vs previous period"
        />
      </div>

      {/* Mid 2-Column Section: Income vs Payouts Chart + Income & Expense Breakdown */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Income vs Payouts Chart */}
        <section className="flex flex-col rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#222222]">
              <BarChart3 className="h-5 w-5 text-[#0D203B]" aria-hidden="true" />
              <h2 className="text-base font-bold">Income vs Payouts</h2>
            </div>

            <div className="flex items-center gap-4 text-xs font-medium text-[#666666]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#3A516B]" aria-hidden="true" />
                Rent Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#C5A267]" aria-hidden="true" />
                Landlord Payouts
              </span>
            </div>
          </div>

          <div className="h-[270px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: "#666666", fontSize: 12 }}
                  axisLine={{ stroke: "#E5E7EB" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "#666666", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val: number) => `£${val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}`}
                />
                <Tooltip
                  formatter={(value) => formatGbp(Number(value ?? 0), true)}
                  contentStyle={{
                    borderRadius: "8px",
                    border: "1px solid #E5E7EB",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="rentIncome"
                  name="Rent Income"
                  fill="#3A516B"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
                <Bar
                  dataKey="landlordPayouts"
                  name="Landlord Payouts"
                  fill="#C5A267"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Income & Expense Breakdown */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs lg:col-span-5">
          <div className="mb-3 flex items-center gap-2 text-[#222222]">
            <PieChart className="h-5 w-5 text-[#0D203B]" aria-hidden="true" />
            <h2 className="text-base font-bold">Income &amp; Expense Breakdown</h2>
          </div>

          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <BreakdownRow label="Rent Collected" value={formatGbp(pnl.grossRentCollected)} />
            <BreakdownRow label="Landlord Payouts" value={formatGbp(pnl.totalLandlordPayouts)} />
            <BreakdownRow label="Maintenance & Jobs" value={formatGbp(pnl.maintenanceJobs)} />
            <BreakdownRow label="Council / Service Fees" value={formatGbp(pnl.councilFees)} />
            <BreakdownRow
              label="Utilities (Gas, Electric, Water)"
              value={formatGbp(pnl.utilities)}
            />
            <BreakdownRow
              label="Compliance Certificates"
              value={formatGbp(pnl.complianceCerts)}
            />
            <BreakdownRow label="Other Expenses" value={formatGbp(pnl.otherExpenses)} />
            <div className="flex items-center justify-between gap-4 pt-3.5 text-sm font-bold">
              <dt className="text-[#222222]">Net Profit</dt>
              <dd
                className={cn(
                  pnl.netProfit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                )}
              >
                {formatGbp(pnl.netProfit)}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Finance Overview Table Card */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-[#222222]">
              Finance Overview ({filteredOverviewRows.length})
            </h2>
            <div
              role="group"
              aria-label="Filter Finance Overview by tenancy type"
              className="inline-flex overflow-hidden rounded-lg border border-[#DCD6CC] bg-white text-xs font-medium"
            >
              {(
                [
                  { id: "Private", count: overviewCounts.privateCount },
                  { id: "Council", count: overviewCounts.councilCount },
                ] as const
              ).map((option) => {
                const active = overviewFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOverviewFilter(option.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 border-r border-[#DCD6CC] px-3.5 py-1.5 transition-colors last:border-r-0 cursor-pointer",
                      active
                        ? "bg-[#0D203B] text-white font-semibold"
                        : "bg-white text-[#222222] hover:bg-[#FAF8F4]"
                    )}
                  >
                    <span>{option.id}</span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums",
                        active ? "bg-white/20 text-white" : "bg-[#F3EFE8] text-[#4B5563]"
                      )}
                    >
                      {option.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="h-8 border-[#DCD6CC] text-xs text-[#222222]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F3F4F6] text-[#222222]">
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Landlord Rent Due</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Property Address</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">Rent</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                  Landlord Rent
                </th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                  Commission
                </th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">Deduction</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">Balance</th>
                <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF0F4]">
              {filteredOverviewRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-[#666666]">
                    No {overviewFilter} records match the active filters.
                  </td>
                </tr>
              ) : (
                filteredOverviewRows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-[#FAF8F4]">
                    <td className="px-4 py-3.5 whitespace-nowrap text-[#222222]">
                      {row.landlordRentDue ?? "—"}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-[#222222]">
                      {row.propertyAddress}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#222222] whitespace-nowrap tabular-nums">
                      {formatGbp(row.rent)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#222222] whitespace-nowrap tabular-nums">
                      {row.landlordRent !== null ? formatGbp(row.landlordRent) : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#666666] whitespace-nowrap tabular-nums">
                      {row.commission !== null ? formatGbp(row.commission) : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#666666] whitespace-nowrap tabular-nums">
                      {row.deduction !== null ? formatGbp(row.deduction) : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#222222] whitespace-nowrap tabular-nums">
                      {formatGbp(row.balance)}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <FinanceStatusBadge status={row.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Created Invoices Management Section */}
      <section
        aria-labelledby="created-invoices-heading"
        className="overflow-hidden rounded-xl border border-[#E5E0D8] bg-white shadow-xs"
      >
        <div className="flex flex-col gap-3 border-b border-[#E5E0D8] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="created-invoices-heading"
              className="text-base font-bold text-[#102541]"
            >
              Created Invoices ({createdInvoices.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#666666]">
              Branch-branded invoices generated from Finance. Download PDF copies at any time.
            </p>
          </div>
          <CreateInvoiceButton onClick={() => setCreateInvoiceOpen(true)} />
        </div>

        {createdInvoices.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FAF8F4] text-[#B8955C]">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#102541]">
              No invoices created yet
            </p>
            <p className="mt-1 max-w-md text-xs text-[#666666]">
              Click <strong>+ Create Invoice</strong> to generate a branch-branded PDF invoice for
              Premier Properties Stratford, Premier Properties Woodford, or Aymont Property.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E0D8] bg-[#F8F6F1] text-xs font-semibold text-[#222222]">
                  <th className="px-4 py-3 whitespace-nowrap">Reference</th>
                  <th className="px-4 py-3">Property</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3 whitespace-nowrap">Invoice Date</th>
                  <th className="px-4 py-3 whitespace-nowrap">Due Date</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Total (GBP)</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {createdInvoices.map((inv) => {
                  const brand = getInvoiceBranchBrand(inv.branchId, inv.branchDisplayName);
                  return (
                    <tr key={inv.id} className="transition-colors hover:bg-[#FAF8F4]">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-[#102541]">
                          {inv.reference}
                        </div>
                        {inv.persistenceMode === "session_preview" && (
                          <span className="mt-0.5 inline-block rounded bg-[#FAF8F4] px-1.5 py-0.5 text-[10px] font-medium text-[#8A7148]">
                            Session preview
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#222222]">
                          {inv.propertyCode ? `${inv.propertyCode} — ` : ""}
                          {inv.propertyAddress}
                        </div>
                        <span
                          className="mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                          style={{ backgroundColor: brand.primaryHex }}
                        >
                          {brand.displayName}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#222222]">{inv.recipientName}</div>
                        <div className="max-w-[220px] truncate text-xs text-[#666666]">
                          {inv.recipientAddress}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[#222222]">
                        {formatInvoiceDateUk(inv.invoiceDate)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[#222222]">
                        {formatInvoiceDateUk(inv.dueDate)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-[#102541] whitespace-nowrap tabular-nums">
                        {formatInvoiceGbp(inv.totalPrice)}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const filename = downloadBrandedInvoicePdf(inv);
                            toast.success(`Downloaded ${filename}`);
                          }}
                          className="h-8 border-[#DCD6CC] bg-white px-3 text-xs font-semibold text-[#102541] hover:border-[#B8955C] hover:bg-[#FAF8F4]"
                        >
                          <Download className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                          Download PDF
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CreateInvoiceDialog
        open={createInvoiceOpen}
        onOpenChange={setCreateInvoiceOpen}
      />
    </div>
  );
}

function PnLKpiCard({
  icon,
  label,
  value,
  change,
  positive,
  comparison,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  change: string;
  positive: boolean;
  comparison: string;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-[#E5E0D8] bg-white px-5 py-4 shadow-xs">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F4EFE6]">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-[#666666]">{label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-[#222222]">
            {value}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
              positive
                ? "bg-[#16A34A]/12 text-[#16A34A]"
                : "bg-[#DC2626]/12 text-[#DC2626]"
            )}
          >
            {positive ? (
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
            )}
            {change}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-[#8A8F98]">{comparison}</p>
      </div>
    </div>
  );
}

function BreakdownRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-[#222222]">{label}</dt>
      <dd className="font-medium text-[#222222]">{value}</dd>
    </div>
  );
}

"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Receipt,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/state-views";
import {
  exportRowsToCsv,
  triggerMockPdfDownload,
} from "@/features/properties/shared/download-helper";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  FinanceNavTabs,
  FinanceStatusBadge,
  triggerLandlordStatementDownload,
  triggerPnLDownload,
} from "@/features/finance/components/finance-shared";
import { useFinanceStore } from "@/features/finance/context/finance-store-context";
import {
  DATE_RANGE_PRESET_BOUNDS,
  FINANCE_BRANCHES,
  FINANCE_PROPERTIES,
  PAYMENT_METHODS,
  calcPayoutTotals,
  calcRentBalance,
  formatGbp,
  formatUkDate,
  isWithinDateRange,
  roundCurrency,
  type DateRangePreset,
  type PaymentMethod,
  type RentIncomeRecord,
} from "@/features/finance/data/finance-module-data";
import { cn } from "@/lib/utils";

type RentSubTab = "all" | "unreceipted" | "overdue" | "paid" | "council";

const PAGE_SIZE = 5;

export function RentIncomeView() {
  const { rentRecords, payoutRecords, expenseRecords, recordRentPayment } =
    useFinanceStore();

  const [subTab, setSubTab] = useState<RentSubTab>("all");
  const [datePresetDraft, setDatePresetDraft] =
    useState<DateRangePreset>("apr_nov_2026");
  const [branchDraft, setBranchDraft] = useState("All");
  const [propertyDraft, setPropertyDraft] = useState("All");
  const [statusDraft, setStatusDraft] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  const [appliedDatePreset, setAppliedDatePreset] =
    useState<DateRangePreset>("apr_nov_2026");
  const [appliedBranch, setAppliedBranch] = useState("All");
  const [appliedProperty, setAppliedProperty] = useState("All");
  const [appliedStatus, setAppliedStatus] = useState("All");
  const [page, setPage] = useState(1);

  // Detail & Record Payment modal
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState("2026-12-05");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("Bank Transfer (BACS)");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payError, setPayError] = useState<string | null>(null);

  const activeRecord = useMemo(
    () => rentRecords.find((r) => r.id === activeRecordId) ?? null,
    [rentRecords, activeRecordId]
  );

  const handleApplyFilters = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedDatePreset(datePresetDraft);
    setAppliedBranch(branchDraft);
    setAppliedProperty(propertyDraft);
    setAppliedStatus(statusDraft);
    setPage(1);
  };

  const handleReset = () => {
    setDatePresetDraft("apr_nov_2026");
    setBranchDraft("All");
    setPropertyDraft("All");
    setStatusDraft("All");
    setAppliedDatePreset("apr_nov_2026");
    setAppliedBranch("All");
    setAppliedProperty("All");
    setAppliedStatus("All");
    setSearchQuery("");
    setSubTab("all");
    setPage(1);
  };

  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rentRecords.filter((rec) => {
      if (appliedBranch !== "All" && rec.branch !== appliedBranch) return false;
      if (appliedProperty !== "All" && rec.propertyId !== appliedProperty) return false;
      if (appliedStatus !== "All" && rec.status !== appliedStatus) return false;
      if (!isWithinDateRange(rec.dueDate, appliedDatePreset, "", "")) return false;

      if (q) {
        const hay = [
          rec.invoiceNumber,
          rec.tenantOrCouncilName,
          rec.propertyName,
          rec.unitName,
          rec.rentPeriod,
          rec.status,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    rentRecords,
    appliedBranch,
    appliedProperty,
    appliedStatus,
    appliedDatePreset,
    searchQuery,
  ]);

  const tabFiltered = useMemo(() => {
    return baseFiltered.filter((rec) => {
      if (subTab === "unreceipted") {
        return (
          rec.status === "Unreceipted" ||
          rec.status === "Part-paid" ||
          rec.status === "Awaiting Council Payment"
        );
      }
      if (subTab === "overdue") {
        return rec.status === "Overdue" || rec.status === "Part-paid";
      }
      if (subTab === "paid") {
        return rec.status === "Paid / Receipted";
      }
      if (subTab === "council") {
        return rec.payerType === "Council";
      }
      return true;
    });
  }, [baseFiltered, subTab]);

  // Dynamic KPIs derived from filtered records
  const kpis = useMemo(() => {
    const totalRentDue = roundCurrency(
      tabFiltered.reduce((sum, r) => sum + r.amountDue, 0)
    );
    const totalCollected = roundCurrency(
      tabFiltered.reduce((sum, r) => sum + r.amountPaid, 0)
    );
    const outstandingArrears = roundCurrency(
      tabFiltered.reduce((sum, r) => sum + calcRentBalance(r), 0)
    );
    return { totalRentDue, totalCollected, outstandingArrears };
  }, [tabFiltered]);

  const totalItems = tabFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageItems = tabFiltered.slice(startIdx, startIdx + PAGE_SIZE);

  const openRecordModal = (rec: RentIncomeRecord) => {
    const balance = calcRentBalance(rec);
    setActiveRecordId(rec.id);
    setPayAmount(balance > 0 ? String(balance) : "");
    setPayDate("2026-12-05");
    setPayMethod(rec.payerType === "Council" ? "Council BACS" : "Bank Transfer (BACS)");
    setPayRef("");
    setPayNotes("");
    setPayError(null);
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    setPayError(null);
    const parsed = Number(payAmount);
    if (Number.isNaN(parsed)) {
      setPayError("Enter a valid numeric payment amount.");
      return;
    }

    const result = await recordRentPayment(activeRecord.id, {
      amount: parsed,
      paymentDate: payDate,
      method: payMethod,
      reference: payRef,
      notes: payNotes,
    });

    if (!result.ok) {
      setPayError(result.error ?? "Unable to record payment.");
      return;
    }

    const newBalance = roundCurrency(
      Math.max(0, calcRentBalance(activeRecord) - parsed)
    );
    toast.success(
      newBalance === 0
        ? `Full payment recorded for ${activeRecord.invoiceNumber} — status updated to Paid / Receipted`
        : `Partial payment of ${formatGbp(parsed, true)} recorded — remaining balance ${formatGbp(newBalance, true)} (Part-paid)`
    );
    setPayAmount(newBalance > 0 ? String(newBalance) : "");
    setPayRef("");
    setPayNotes("");
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      "premier_properties_rent_income.csv",
      [
        "Invoice No",
        "Tenant / Council",
        "Type",
        "Property / Unit",
        "Rent Period",
        "Amount Due (GBP)",
        "Amount Paid (GBP)",
        "Balance (GBP)",
        "Status",
      ],
      tabFiltered.map((r) => [
        r.invoiceNumber,
        r.tenantOrCouncilName,
        r.payerType,
        `${r.propertyName} – ${r.unitName}`,
        r.rentPeriod,
        r.amountDue.toFixed(2),
        r.amountPaid.toFixed(2),
        calcRentBalance(r).toFixed(2),
        r.status,
      ])
    );
    toast.success(`Exported ${tabFiltered.length} rent records to CSV`);
  };

  const handleDownloadReceipt = (rec: RentIncomeRecord) => {
    triggerMockPdfDownload(
      `Receipt_${rec.invoiceNumber}.pdf`,
      `Rent Payment Receipt — ${rec.invoiceNumber}`,
      [
        `Payer: ${rec.tenantOrCouncilName} (${rec.payerType})`,
        `Property / Unit: ${rec.propertyName} – ${rec.unitName}`,
        `Rent Period: ${rec.rentPeriod}`,
        `Amount Due: ${formatGbp(rec.amountDue, true)}`,
        `Amount Paid: ${formatGbp(rec.amountPaid, true)}`,
        `Outstanding Balance: ${formatGbp(calcRentBalance(rec), true)}`,
        `Payment Status: ${rec.status}`,
      ]
    );
    toast.success(`Downloaded receipt for ${rec.invoiceNumber} (Mock preview)`);
  };

  const handleDownloadPnL = () => {
    const rentCollected = rentRecords.reduce((s, r) => s + r.amountPaid, 0);
    const payoutsTotal = payoutRecords.reduce(
      (s, p) => s + calcPayoutTotals(p).netPayable,
      0
    );
    const expTotal = expenseRecords.reduce((s, e) => s + e.grossAmount, 0);
    triggerPnLDownload({
      periodLabel: DATE_RANGE_PRESET_BOUNDS[appliedDatePreset === "custom" ? "apr_nov_2026" : appliedDatePreset].label,
      rentCollected,
      landlordPayouts: payoutsTotal,
      maintenanceJobs: expenseRecords
        .filter((e) => e.category === "Contractor Repair" || e.category === "Maintenance")
        .reduce((s, e) => s + e.grossAmount, 0),
      councilFees: expenseRecords
        .filter((e) => e.category === "Council / Service Fees")
        .reduce((s, e) => s + e.grossAmount, 0),
      utilities: expenseRecords
        .filter((e) => e.category === "Utilities")
        .reduce((s, e) => s + e.grossAmount, 0),
      complianceCerts: expenseRecords
        .filter((e) => e.category === "Compliance Certificates")
        .reduce((s, e) => s + e.grossAmount, 0),
      otherExpenses: expenseRecords
        .filter(
          (e) =>
            !["Contractor Repair", "Maintenance", "Council / Service Fees", "Utilities", "Compliance Certificates"].includes(
              e.category
            )
        )
        .reduce((s, e) => s + e.grossAmount, 0),
      netProfit: roundCurrency(rentCollected - payoutsTotal - expTotal),
    });
  };

  const subTabs: { id: RentSubTab; label: string }[] = [
    { id: "all", label: "All Invoices" },
    { id: "unreceipted", label: "Rent Due (Unreceipted)" },
    { id: "overdue", label: "Overdue / Arrears" },
    { id: "paid", label: "Paid / Receipted" },
    { id: "council", label: "Council Invoices" },
  ];

  const selectClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] focus:border-[#0D203B] focus:outline-none focus:ring-2 focus:ring-[#0D203B]/15";

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#222222]">
            Rent Income
          </h1>
          <p className="mt-0.5 text-sm text-[#666666]">
            Manage rent collection, outstanding balances and council invoices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() =>
              triggerLandlordStatementDownload({
                landlordName: "Rent Collection Portfolio",
                periodLabel:
                  DATE_RANGE_PRESET_BOUNDS[
                    appliedDatePreset === "custom" ? "apr_nov_2026" : appliedDatePreset
                  ].label,
                lines: [
                  `Total Rent Due:      ${formatGbp(kpis.totalRentDue, true)}`,
                  `Total Collected:     ${formatGbp(kpis.totalCollected, true)}`,
                  `Outstanding Arrears: ${formatGbp(kpis.outstandingArrears, true)}`,
                ],
              })
            }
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

      {/* Sub-navigation Tabs */}
      <div
        role="tablist"
        aria-label="Rent income categories"
        className="flex flex-wrap items-center gap-2"
      >
        {subTabs.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSubTab(tab.id);
                setPage(1);
              }}
              className={cn(
                "rounded-md border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                active
                  ? "border-[#0D203B] bg-[#0D203B] text-white"
                  : "border-[#E0D9CE] bg-white/80 text-[#222222] hover:bg-white"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filters Card */}
      <form
        onSubmit={handleApplyFilters}
        className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white px-5 py-4 shadow-xs"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="space-y-1 md:col-span-3">
            <label htmlFor="ri-date" className="block text-xs font-medium text-[#222222]">
              Date Range
            </label>
            <select
              id="ri-date"
              value={datePresetDraft}
              onChange={(e) => setDatePresetDraft(e.target.value as DateRangePreset)}
              className={selectClass}
            >
              <option value="apr_nov_2026">01 Apr 2026 – 30 Nov 2026</option>
              <option value="q4_2026">01 Oct 2026 – 31 Dec 2026</option>
              <option value="nov_2026">01 Nov 2026 – 30 Nov 2026</option>
              <option value="all_2026">Full Year 2026</option>
            </select>
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="ri-branch" className="block text-xs font-medium text-[#222222]">
              Branch
            </label>
            <select
              id="ri-branch"
              value={branchDraft}
              onChange={(e) => setBranchDraft(e.target.value)}
              className={selectClass}
            >
              <option value="All">All Branches</option>
              {FINANCE_BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 md:col-span-3">
            <label htmlFor="ri-property" className="block text-xs font-medium text-[#222222]">
              Property
            </label>
            <select
              id="ri-property"
              value={propertyDraft}
              onChange={(e) => setPropertyDraft(e.target.value)}
              className={selectClass}
            >
              <option value="All">All Properties</option>
              {FINANCE_PROPERTIES.map((p) => (
                <option key={p.propertyId} value={p.propertyId}>
                  {p.propertyName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="ri-status" className="block text-xs font-medium text-[#222222]">
              Payment Status
            </label>
            <select
              id="ri-status"
              value={statusDraft}
              onChange={(e) => setStatusDraft(e.target.value)}
              className={selectClass}
            >
              <option value="All">All Statuses</option>
              <option value="Unreceipted">Unreceipted</option>
              <option value="Overdue">Overdue</option>
              <option value="Part-paid">Part-paid</option>
              <option value="Paid / Receipted">Paid / Receipted</option>
              <option value="Awaiting Council Payment">Awaiting Council Payment</option>
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2 md:justify-end">
            <Button
              type="submit"
              className="h-10 rounded-lg bg-[#0D203B] px-4 text-sm font-medium text-white hover:bg-[#17335C]"
            >
              Apply
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              className="h-10 rounded-lg border-[#DCD6CC] bg-white px-4 text-sm font-medium text-[#222222] hover:bg-[#FAF8F4]"
            >
              Reset
            </Button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search rent invoices"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by invoice number, tenant, council, or property..."
            className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#0D203B] focus:outline-none focus:ring-2 focus:ring-[#0D203B]/15"
          />
        </div>
      </form>

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryMetricCard
          icon={<Coins className="h-7 w-7 text-[#0D203B]" aria-hidden="true" />}
          label="Total Rent Due"
          value={formatGbp(kpis.totalRentDue)}
        />
        <SummaryMetricCard
          icon={<CheckCircle2 className="h-7 w-7 text-[#16A34A]" aria-hidden="true" />}
          label="Total Collected"
          value={formatGbp(kpis.totalCollected)}
        />
        <SummaryMetricCard
          icon={<AlertCircle className="h-7 w-7 text-[#B91C1C]" aria-hidden="true" />}
          label="Outstanding Arrears"
          value={formatGbp(kpis.outstandingArrears)}
        />
      </div>

      {/* Rent Income / Council Invoices Table Card */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#222222]">
            {subTab === "council" ? "Council Invoices" : "Rent Income Records"}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportCsv}
              className="h-8 border-[#DCD6CC] text-xs font-semibold text-[#222222]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pageItems.length === 0}
              onClick={() => pageItems[0] && handleDownloadReceipt(pageItems[0])}
              className="h-8 border-[#DCD6CC] text-xs font-semibold text-[#222222]"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              Download Receipt PDF
            </Button>
          </div>
        </div>

        {pageItems.length === 0 ? (
          <EmptyState
            icon={<Coins className="h-6 w-6" />}
            title="No rent records match your filters"
            description="Try switching sub-tabs or resetting the active filters."
            action={
              <Button variant="outline" onClick={handleReset}>
                Reset Filters
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F4F6] text-[#222222]">
                  <th className="px-4 py-3 font-semibold">Invoice No</th>
                  <th className="px-4 py-3 font-semibold">
                    {subTab === "council" ? "Council Name" : "Tenant / Council"}
                  </th>
                  <th className="px-4 py-3 text-center font-semibold">Property / Unit</th>
                  <th className="px-4 py-3 text-center font-semibold">Rent Period</th>
                  <th className="px-4 py-3 text-right font-semibold">Amount Due</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    {subTab === "council" ? "Amount Received" : "Amount Paid"}
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">Balance</th>
                  <th className="px-4 py-3 text-center font-semibold">Status</th>
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {pageItems.map((rec) => {
                  const balance = calcRentBalance(rec);
                  return (
                    <tr key={rec.id} className="transition-colors hover:bg-[#FAF8F4]">
                      <td className="px-4 py-3.5 font-semibold text-[#0D203B] whitespace-nowrap">
                        {rec.invoiceNumber}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-medium text-[#222222]">
                          {rec.tenantOrCouncilName}
                        </span>
                        <span className="block text-xs text-[#666666]">
                          ({rec.payerType})
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center text-[#222222]">
                        {rec.propertyName} – {rec.unitName}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#222222]">
                        {rec.rentPeriod}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-[#222222] whitespace-nowrap">
                        {formatGbp(rec.amountDue)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-[#16A34A] whitespace-nowrap">
                        {formatGbp(rec.amountPaid)}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-3.5 text-right font-semibold whitespace-nowrap",
                          balance > 0 ? "text-[#B91C1C]" : "text-[#666666]"
                        )}
                      >
                        {formatGbp(balance)}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <FinanceStatusBadge status={rec.status} />
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => openRecordModal(rec)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5563] hover:text-[#0D203B] cursor-pointer"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {totalItems > 0 && (
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-semibold text-[#222222]">
              Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, totalItems)} of{" "}
              {totalItems} records
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#4B5563] hover:bg-[#FAF8F4] disabled:opacity-45 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  className={cn(
                    "flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold cursor-pointer",
                    safePage === p
                      ? "border-[#0D203B] bg-[#0D203B] text-white"
                      : "border-[#E5E0D8] bg-white text-[#222222] hover:bg-[#FAF8F4]"
                  )}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#222222] hover:bg-[#FAF8F4] disabled:opacity-45 cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Rent Record Details + Partial/Full Payment Modal */}
      <Dialog
        open={activeRecord !== null}
        onOpenChange={(open) => !open && setActiveRecordId(null)}
      >
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          {activeRecord && (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  <span>{activeRecord.invoiceNumber}</span>
                  <FinanceStatusBadge status={activeRecord.status} />
                </DialogTitle>
                <DialogDescription>
                  {activeRecord.tenantOrCouncilName} ({activeRecord.payerType}) ·{" "}
                  {activeRecord.propertyName} – {activeRecord.unitName} ·{" "}
                  {activeRecord.rentPeriod}
                </DialogDescription>
              </DialogHeader>

              {/* Financial Summary Box */}
              <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-4 text-center">
                <div>
                  <p className="text-xs text-[#666666]">Amount Due</p>
                  <p className="mt-1 text-base font-bold text-[#222222]">
                    {formatGbp(activeRecord.amountDue, true)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#666666]">Amount Paid</p>
                  <p className="mt-1 text-base font-bold text-[#16A34A]">
                    {formatGbp(activeRecord.amountPaid, true)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#666666]">Balance</p>
                  <p className="mt-1 text-base font-bold text-[#B91C1C]">
                    {formatGbp(calcRentBalance(activeRecord), true)}
                  </p>
                </div>
              </div>

              {/* Cross-module Links */}
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#666666]">
                <SafePropertyLink
                  reference={{ propertyName: activeRecord.propertyName }}
                  className="font-semibold text-[#0D203B] underline underline-offset-2"
                  unresolvedFallback={
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                      <span>Property: {activeRecord.propertyName}</span>
                      <span className="inline-flex items-center rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                        Not linked
                      </span>
                    </span>
                  }
                >
                  View Property ({activeRecord.propertyName})
                </SafePropertyLink>
                {activeRecord.tenantId && (
                  <Link
                    href={`/tenants/${activeRecord.tenantId}`}
                    className="font-semibold text-[#0D203B] underline underline-offset-2"
                  >
                    View Tenant Profile
                  </Link>
                )}
              </div>

              {/* Record Full / Partial Payment Form */}
              {calcRentBalance(activeRecord) > 0 && (
                <form
                  onSubmit={handleRecordPaymentSubmit}
                  className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#222222]">
                      Record Payment (Full or Partial)
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPayAmount(
                            String(
                              roundCurrency(calcRentBalance(activeRecord) / 2)
                            )
                          )
                        }
                        className="rounded border border-[#DCD6CC] px-2 py-0.5 text-[11px] font-medium text-[#222222] hover:bg-[#FAF8F4] cursor-pointer"
                      >
                        50% Partial
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPayAmount(String(calcRentBalance(activeRecord)))
                        }
                        className="rounded border border-[#0D203B]/30 px-2 py-0.5 text-[11px] font-medium text-[#0D203B] hover:bg-[#FAF8F4] cursor-pointer"
                      >
                        Full Balance
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="rp-amount">Payment Amount (£) *</Label>
                      <Input
                        id="rp-amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={calcRentBalance(activeRecord)}
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="rp-date">Payment Date *</Label>
                      <Input
                        id="rp-date"
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="rp-method">Payment Method *</Label>
                      <select
                        id="rp-method"
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                        className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="rp-ref">Payment Reference *</Label>
                      <Input
                        id="rp-ref"
                        placeholder="e.g. FP-20261205-01"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="rp-notes">Notes (Optional)</Label>
                      <Input
                        id="rp-notes"
                        placeholder="Optional payment note"
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                    </div>
                  </div>

                  {payError && (
                    <p className="text-xs font-medium text-[#DC2626]">{payError}</p>
                  )}

                  <Button
                    type="submit"
                    className="w-full bg-[#0D203B] text-white hover:bg-[#17335C]"
                  >
                    Record Payment
                  </Button>
                </form>
              )}

              {/* Payment History */}
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-[#222222]">
                  Payment History ({activeRecord.paymentHistory.length})
                </h3>
                {activeRecord.paymentHistory.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-3 py-4 text-center text-xs text-[#666666]">
                    No payments recorded yet for this invoice.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#EEF0F4] rounded-lg border border-[#EEF0F4] text-xs">
                    {activeRecord.paymentHistory.map((ph) => (
                      <li
                        key={ph.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div>
                          <p className="font-semibold text-[#222222]">
                            {formatGbp(ph.amount, true)} · {ph.method}
                          </p>
                          <p className="text-[#666666]">
                            {formatUkDate(ph.paymentDate)} · Ref: {ph.reference} · By{" "}
                            {ph.recordedBy}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownloadReceipt(activeRecord)}
                          className="h-7 text-[11px]"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          Receipt
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setActiveRecordId(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={() => handleDownloadReceipt(activeRecord)}
                  className="bg-[#B89256] text-white hover:bg-[#A47E44]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Receipt PDF
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryMetricCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-center gap-4 rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#F4EFE6]">
        {icon}
      </div>
      <div>
        <p className="text-xs font-semibold text-[#666666]">{label}</p>
        <p className="mt-0.5 text-2xl font-bold tracking-tight text-[#222222]">
          {value}
        </p>
      </div>
    </div>
  );
}

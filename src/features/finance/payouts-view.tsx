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
  FileSpreadsheet,
  FileText,
  Pencil,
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
import { exportRowsToCsv } from "@/features/properties/shared/download-helper";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  FinanceNavTabs,
  FinanceStatusBadge,
  triggerLandlordStatementDownload,
} from "@/features/finance/components/finance-shared";
import { useFinanceStore } from "@/features/finance/context/finance-store-context";
import {
  DATE_RANGE_PRESET_BOUNDS,
  FINANCE_BRANCHES,
  FINANCE_LANDLORDS,
  FINANCE_PROPERTIES,
  PAYMENT_METHODS,
  calcPayoutTotals,
  formatGbp,
  formatUkDate,
  isWithinDateRange,
  roundCurrency,
  type DateRangePreset,
  type LandlordPayoutRecord,
  type PaymentMethod,
} from "@/features/finance/data/finance-module-data";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 5;

export function LandlordPayoutsView() {
  const { payoutRecords, recordPayoutPayment } = useFinanceStore();

  const [datePresetDraft, setDatePresetDraft] =
    useState<DateRangePreset>("apr_nov_2026");
  const [branchDraft, setBranchDraft] = useState("All");
  const [propertyDraft, setPropertyDraft] = useState("All");
  const [landlordDraft, setLandlordDraft] = useState("All");
  const [statusDraft, setStatusDraft] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  const [appliedDatePreset, setAppliedDatePreset] =
    useState<DateRangePreset>("apr_nov_2026");
  const [appliedBranch, setAppliedBranch] = useState("All");
  const [appliedProperty, setAppliedProperty] = useState("All");
  const [appliedLandlord, setAppliedLandlord] = useState("All");
  const [appliedStatus, setAppliedStatus] = useState("All");
  const [page, setPage] = useState(1);

  // Payout Details & Record Payment modal
  const [activePayoutId, setActivePayoutId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState("2026-12-05");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("Bank Transfer (BACS)");
  const [payRef, setPayRef] = useState("");
  const [payError, setPayError] = useState<string | null>(null);

  const activePayout = useMemo(
    () => payoutRecords.find((p) => p.id === activePayoutId) ?? null,
    [payoutRecords, activePayoutId]
  );

  const handleApply = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedDatePreset(datePresetDraft);
    setAppliedBranch(branchDraft);
    setAppliedProperty(propertyDraft);
    setAppliedLandlord(landlordDraft);
    setAppliedStatus(statusDraft);
    setPage(1);
  };

  const handleReset = () => {
    setDatePresetDraft("apr_nov_2026");
    setBranchDraft("All");
    setPropertyDraft("All");
    setLandlordDraft("All");
    setStatusDraft("All");
    setAppliedDatePreset("apr_nov_2026");
    setAppliedBranch("All");
    setAppliedProperty("All");
    setAppliedLandlord("All");
    setAppliedStatus("All");
    setSearchQuery("");
    setPage(1);
  };

  const filteredPayouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payoutRecords.filter((p) => {
      if (appliedBranch !== "All" && p.branch !== appliedBranch) return false;
      if (appliedProperty !== "All" && p.propertyId !== appliedProperty) return false;
      if (appliedLandlord !== "All" && p.landlordName !== appliedLandlord) return false;
      if (appliedStatus !== "All" && p.status !== appliedStatus) return false;
      if (!isWithinDateRange(p.periodDate, appliedDatePreset, "", "")) return false;

      if (q) {
        const hay = `${p.payoutReference} ${p.landlordName} ${p.propertyName} ${p.payoutPeriod}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    payoutRecords,
    appliedBranch,
    appliedProperty,
    appliedLandlord,
    appliedStatus,
    appliedDatePreset,
    searchQuery,
  ]);

  const kpis = useMemo(() => {
    let totalPayouts = 0;
    let paid = 0;
    let unpaid = 0;

    for (const p of filteredPayouts) {
      const { netPayable } = calcPayoutTotals(p);
      totalPayouts += netPayable;
      if (p.status === "Paid / Receipted") paid += netPayable;
      else unpaid += netPayable;
    }

    return {
      totalPayouts: roundCurrency(totalPayouts),
      paid: roundCurrency(paid),
      unpaid: roundCurrency(unpaid),
    };
  }, [filteredPayouts]);

  const totalItems = filteredPayouts.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredPayouts.slice(startIdx, startIdx + PAGE_SIZE);

  const openPayoutModal = (payout: LandlordPayoutRecord) => {
    setActivePayoutId(payout.id);
    setPayDate("2026-12-05");
    setPayMethod("Bank Transfer (BACS)");
    setPayRef("");
    setPayError(null);
  };

  const handleConfirmPayoutPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayout) return;
    setPayError(null);

    const res = recordPayoutPayment(activePayout.id, {
      paymentDate: payDate,
      paymentMethod: payMethod,
      paymentReference: payRef,
    });
    if (!res.ok) {
      setPayError(res.error ?? "Unable to record payout payment.");
      return;
    }

    toast.success(
      `${activePayout.payoutReference} marked Paid / Receipted (Mock preview)`
    );
    setPayRef("");
  };

  const handleDownloadStatementForPayout = (payout: LandlordPayoutRecord) => {
    const { totalDeductions, netPayable } = calcPayoutTotals(payout);
    triggerLandlordStatementDownload({
      landlordName: payout.landlordName,
      periodLabel: payout.payoutPeriod,
      lines: [
        `Payout Reference:       ${payout.payoutReference}`,
        `Property:               ${payout.propertyName}`,
        `Gross Rent Collected:   ${formatGbp(payout.rentCollected, true)}`,
        `Management Fees:       -${formatGbp(payout.managementFees, true)}`,
        `Maintenance Deductions:-${formatGbp(payout.maintenanceDeductions, true)}`,
        `Other Deductions:      -${formatGbp(payout.otherDeductions, true)}`,
        `Total Deductions:      -${formatGbp(totalDeductions, true)}`,
        "------------------------------------------",
        `NET PAYABLE AMOUNT:     ${formatGbp(netPayable, true)}`,
        `Payment Status:         ${payout.status}`,
        `Payment Reference:      ${payout.paymentReference ?? "Pending"}`,
      ],
    });
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      "premier_properties_landlord_payouts.csv",
      [
        "Payout Reference",
        "Landlord",
        "Property",
        "Payout Period",
        "Rent Collected (GBP)",
        "Total Deductions (GBP)",
        "Net Payable (GBP)",
        "Payment Status",
        "Payment Reference",
      ],
      filteredPayouts.map((p) => {
        const { totalDeductions, netPayable } = calcPayoutTotals(p);
        return [
          p.payoutReference,
          p.landlordName,
          p.propertyName,
          p.payoutPeriod,
          p.rentCollected.toFixed(2),
          totalDeductions.toFixed(2),
          netPayable.toFixed(2),
          p.status,
          p.paymentReference ?? "—",
        ];
      })
    );
    toast.success(`Exported ${filteredPayouts.length} landlord payouts to CSV`);
  };

  const selectClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] focus:border-[#0D203B] focus:outline-none focus:ring-2 focus:ring-[#0D203B]/15";

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#222222]">
            Landlord Payouts
          </h1>
          <p className="mt-0.5 text-sm text-[#666666]">
            Track landlord payments, payout periods and outstanding amounts.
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
            onClick={() =>
              triggerLandlordStatementDownload({
                landlordName:
                  appliedLandlord === "All" ? "All Landlords" : appliedLandlord,
                periodLabel:
                  DATE_RANGE_PRESET_BOUNDS[
                    appliedDatePreset === "custom" ? "apr_nov_2026" : appliedDatePreset
                  ].label,
                lines: [
                  `Total Payouts: ${formatGbp(kpis.totalPayouts, true)}`,
                  `Paid:          ${formatGbp(kpis.paid, true)}`,
                  `Unpaid:        ${formatGbp(kpis.unpaid, true)}`,
                ],
              })
            }
            className="h-9 rounded-lg bg-[#B89256] px-3.5 text-xs font-semibold text-white hover:bg-[#A47E44]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Landlord Statement
          </Button>
        </div>
      </div>

      {/* Main 4 Finance Module Tabs */}
      <FinanceNavTabs />

      {/* Filters Card */}
      <form
        onSubmit={handleApply}
        className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white px-5 py-4 shadow-xs"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="space-y-1 md:col-span-2">
            <label htmlFor="lp-date" className="block text-xs font-medium text-[#222222]">
              Date Range
            </label>
            <select
              id="lp-date"
              value={datePresetDraft}
              onChange={(e) => setDatePresetDraft(e.target.value as DateRangePreset)}
              className={selectClass}
            >
              <option value="apr_nov_2026">01 Apr – 30 Nov 2026</option>
              <option value="q4_2026">Q4 2026</option>
              <option value="nov_2026">Nov 2026</option>
              <option value="all_2026">Full Year 2026</option>
            </select>
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="lp-branch" className="block text-xs font-medium text-[#222222]">
              Branch
            </label>
            <select
              id="lp-branch"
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

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="lp-property" className="block text-xs font-medium text-[#222222]">
              Property
            </label>
            <select
              id="lp-property"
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
            <label htmlFor="lp-landlord" className="block text-xs font-medium text-[#222222]">
              Landlord
            </label>
            <select
              id="lp-landlord"
              value={landlordDraft}
              onChange={(e) => setLandlordDraft(e.target.value)}
              className={selectClass}
            >
              <option value="All">All Landlords</option>
              {FINANCE_LANDLORDS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="lp-status" className="block text-xs font-medium text-[#222222]">
              Payment Status
            </label>
            <select
              id="lp-status"
              value={statusDraft}
              onChange={(e) => setStatusDraft(e.target.value)}
              className={selectClass}
            >
              <option value="All">All Statuses</option>
              <option value="Paid / Receipted">Paid / Receipted</option>
              <option value="Pending">Pending</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Failed">Failed</option>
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

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search landlord payouts"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by landlord name, payout reference, or property..."
            className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#0D203B] focus:outline-none focus:ring-2 focus:ring-[#0D203B]/15"
          />
        </div>
      </form>

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <PayoutKpiCard
          icon={<Coins className="h-7 w-7 text-[#0D203B]" aria-hidden="true" />}
          label="Total Payouts"
          value={formatGbp(kpis.totalPayouts)}
        />
        <PayoutKpiCard
          icon={<CheckCircle2 className="h-7 w-7 text-[#16A34A]" aria-hidden="true" />}
          label="Paid"
          value={formatGbp(kpis.paid)}
        />
        <PayoutKpiCard
          icon={<AlertCircle className="h-7 w-7 text-[#DC2626]" aria-hidden="true" />}
          label="Unpaid"
          value={formatGbp(kpis.unpaid)}
        />
      </div>

      {/* Landlord Payouts Table Card */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-[#222222]">Landlord Payouts Table</h2>

        {pageItems.length === 0 ? (
          <EmptyState
            icon={<Coins className="h-6 w-6" />}
            title="No landlord payouts match your filters"
            description="Adjust the date range, landlord, or status filter."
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
                  <th className="px-4 py-3 font-semibold">Payout Reference</th>
                  <th className="px-4 py-3 font-semibold">Landlord</th>
                  <th className="px-4 py-3 text-center font-semibold">Property</th>
                  <th className="px-4 py-3 text-center font-semibold">Payout Period</th>
                  <th className="px-4 py-3 text-right font-semibold">Amount</th>
                  <th className="px-4 py-3 text-center font-semibold">Payment Status</th>
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {pageItems.map((payout) => {
                  const { netPayable } = calcPayoutTotals(payout);
                  return (
                    <tr
                      key={payout.id}
                      className="transition-colors hover:bg-[#FAF8F4]"
                    >
                      <td className="px-4 py-3.5 font-semibold text-[#0D203B] whitespace-nowrap">
                        {payout.payoutReference}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#222222]">
                        {payout.landlordName}
                      </td>
                      <td className="px-4 py-3.5 text-center text-[#222222]">
                        {payout.propertyName}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#222222]">
                        {payout.payoutPeriod}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#222222] whitespace-nowrap">
                        {formatGbp(netPayable)}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <FinanceStatusBadge status={payout.status} />
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => openPayoutModal(payout)}
                          title="Edit payment status"
                          aria-label="Edit payment status"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#1E242E] transition-colors hover:bg-[#F3F4F6] hover:text-[#102541] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C] cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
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

      {/* Payout Details & Record Payment Modal */}
      <Dialog
        open={activePayout !== null}
        onOpenChange={(open) => !open && setActivePayoutId(null)}
      >
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          {activePayout && (() => {
            const { totalDeductions, netPayable } = calcPayoutTotals(activePayout);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex flex-wrap items-center gap-2">
                    <span>{activePayout.payoutReference}</span>
                    <FinanceStatusBadge status={activePayout.status} />
                  </DialogTitle>
                  <DialogDescription>
                    {activePayout.landlordName} · {activePayout.propertyName} ·{" "}
                    {activePayout.payoutPeriod}
                  </DialogDescription>
                </DialogHeader>

                {/* Cross-module Links */}
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <Link
                    href={`/landlords/${activePayout.landlordId}`}
                    className="font-semibold text-[#0D203B] underline underline-offset-2"
                  >
                    View Landlord Profile
                  </Link>
                  <SafePropertyLink
                    reference={{ propertyName: activePayout.propertyName }}
                    className="font-semibold text-[#0D203B] underline underline-offset-2"
                    unresolvedFallback={
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                        <span>Property: {activePayout.propertyName}</span>
                        <span className="inline-flex items-center rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                          Not linked
                        </span>
                      </span>
                    }
                  >
                    View Property ({activePayout.propertyName})
                  </SafePropertyLink>
                </div>

                {/* Gross Rent, Deductions & Net Payable Breakdown */}
                <div className="rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] px-4 py-3">
                  <dl className="divide-y divide-[#E5E0D8] text-sm">
                    <Row label="Rent Collected (Gross)" value={formatGbp(activePayout.rentCollected, true)} bold />
                    <Row label="Management Fees" value={`-${formatGbp(activePayout.managementFees, true)}`} muted />
                    <Row
                      label="Maintenance Deductions"
                      value={`-${formatGbp(activePayout.maintenanceDeductions, true)}`}
                      muted
                    />
                    <Row
                      label="Other Deductions"
                      value={`-${formatGbp(activePayout.otherDeductions, true)}`}
                      muted
                    />
                    <Row
                      label="Total Deductions"
                      value={`-${formatGbp(totalDeductions, true)}`}
                    />
                    <div className="flex items-center justify-between pt-3 text-base font-bold">
                      <dt className="text-[#0D203B]">Net Payable Amount</dt>
                      <dd className="text-[#16A34A]">{formatGbp(netPayable, true)}</dd>
                    </div>
                  </dl>
                </div>

                {/* Payment Metadata */}
                <dl className="divide-y divide-[#EEF0F4] text-sm">
                  <Row label="Payment Date" value={formatUkDate(activePayout.paymentDate)} />
                  <Row label="Payment Method" value={activePayout.paymentMethod ?? "—"} />
                  <Row
                    label="Payment Reference"
                    value={activePayout.paymentReference ?? "Not recorded yet"}
                  />
                </dl>

                {/* Record Payout Payment Form (Requires Payment Details before marking Paid) */}
                {activePayout.status !== "Paid / Receipted" && (
                  <form
                    onSubmit={handleConfirmPayoutPayment}
                    className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4"
                  >
                    <h3 className="text-sm font-bold text-[#222222]">
                      Record Landlord Payout Payment
                    </h3>
                    <p className="text-xs text-[#666666]">
                      Payment Date, Method, and a unique Payment Reference are mandatory before
                      this payout can be marked Paid.
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="pp-date">Payment Date *</Label>
                        <Input
                          id="pp-date"
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pp-method">Payment Method *</Label>
                        <select
                          id="pp-method"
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
                      <div className="space-y-1 sm:col-span-2">
                        <Label htmlFor="pp-ref">Payment Reference *</Label>
                        <Input
                          id="pp-ref"
                          placeholder="e.g. BACS-AP-202612"
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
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
                      Confirm Payout ({formatGbp(netPayable, true)})
                    </Button>
                  </form>
                )}

                {/* Payment History */}
                {activePayout.paymentHistory.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-[#222222]">Payment History</h3>
                    <ul className="divide-y divide-[#EEF0F4] rounded-lg border border-[#EEF0F4] text-xs">
                      {activePayout.paymentHistory.map((h) => (
                        <li key={h.id} className="px-3.5 py-2.5">
                          <p className="font-semibold text-[#222222]">
                            {formatGbp(h.amount, true)} · {h.method}
                          </p>
                          <p className="text-[#666666]">
                            {formatUkDate(h.date)} · Ref: {h.reference} · By {h.recordedBy}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <DialogFooter>
                  <Button variant="outline" onClick={() => setActivePayoutId(null)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleDownloadStatementForPayout(activePayout)}
                    className="bg-[#B89256] text-white hover:bg-[#A47E44]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download Statement
                  </Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PayoutKpiCard({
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

function Row({
  label,
  value,
  bold,
  muted,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className={muted ? "text-[#666666]" : "font-medium text-[#222222]"}>
        {label}
      </dt>
      <dd
        className={cn(
          bold ? "font-bold text-[#222222]" : muted ? "text-[#666666]" : "font-semibold text-[#222222]"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderOpen,
  History,
  MoreVertical,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { EmptyState } from "@/components/shared/state-views";
import { PermissionGate } from "@/components/shared/permission-gate";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { usePermissions } from "@/hooks/use-permissions";
import { useTenantsStore } from "@/features/tenants/context/tenants-store-context";
import {
  TENANT_BRANCHES,
  formatGbpAmount,
  type TenantBookingType,
  type TenantRecord,
  type TenantRecordStatus,
} from "@/features/tenants/data/tenants-module-data";
import { cn } from "@/lib/utils";

type ListingTab = "active" | "private" | "council" | "archived" | "leases";

const LISTING_TABS: { id: ListingTab; label: string }[] = [
  { id: "active", label: "Active Tenants" },
  { id: "private", label: "Private Tenancies" },
  { id: "council", label: "Council Placements" },
  { id: "archived", label: "Past / Archived Tenants" },
  { id: "leases", label: "Leases & Agreements" },
];

const PAGE_SIZE = 5;

export function TenantsView() {
  const router = useRouter();
  const { can } = usePermissions();
  const { tenants, tenantsReady, archiveTenant } = useTenantsStore();

  const canWriteTenants = can("tenants:write");

  const [activeTab, setActiveTab] = useState<ListingTab>("active");

  // Filter draft controls + applied filters
  const [searchDraft, setSearchDraft] = useState("");
  const [bookingTypeDraft, setBookingTypeDraft] = useState<"All" | TenantBookingType>("All");
  const [branchDraft, setBranchDraft] = useState<string>("All");
  const [statusDraft, setStatusDraft] = useState<"All" | TenantRecordStatus>("All");

  const [appliedFilters, setAppliedFilters] = useState({
    search: "",
    bookingType: "All" as "All" | TenantBookingType,
    branch: "All",
    status: "All" as "All" | TenantRecordStatus,
  });

  const [page, setPage] = useState(1);
  const [archiveTarget, setArchiveTarget] = useState<TenantRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);

  const tabCounts = useMemo(
    () => ({
      active: tenants.filter((t) => t.status !== "Archived").length,
      private: tenants.filter(
        (t) => t.placement.tenantType === "Private" && t.status !== "Archived"
      ).length,
      council: tenants.filter(
        (t) => t.placement.tenantType === "Council" && t.status !== "Archived"
      ).length,
      archived: tenants.filter((t) => t.status === "Archived").length,
      leases: tenants.length,
    }),
    [tenants]
  );

  const handleTabChange = (tab: ListingTab) => {
    setActiveTab(tab);
    setPage(1);
  };

  const handleApplySearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedFilters({
      search: searchDraft.trim(),
      bookingType: bookingTypeDraft,
      branch: branchDraft,
      status: statusDraft,
    });
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearchDraft("");
    setBookingTypeDraft("All");
    setBranchDraft("All");
    setStatusDraft("All");
    setAppliedFilters({
      search: "",
      bookingType: "All",
      branch: "All",
      status: "All",
    });
    setPage(1);
  };

  const filteredTenants = useMemo(() => {
    const query = appliedFilters.search.toLowerCase();

    return tenants.filter((tenant) => {
      if (activeTab === "active" && tenant.status === "Archived") return false;
      if (
        activeTab === "private" &&
        (tenant.placement.tenantType !== "Private" || tenant.status === "Archived")
      ) {
        return false;
      }
      if (
        activeTab === "council" &&
        (tenant.placement.tenantType !== "Council" || tenant.status === "Archived")
      ) {
        return false;
      }
      if (activeTab === "archived" && tenant.status !== "Archived") return false;

      if (
        appliedFilters.bookingType !== "All" &&
        tenant.placement.tenantType !== appliedFilters.bookingType
      ) {
        return false;
      }
      if (
        appliedFilters.branch !== "All" &&
        tenant.placement.branch !== appliedFilters.branch
      ) {
        return false;
      }
      if (appliedFilters.status !== "All" && tenant.status !== appliedFilters.status) {
        return false;
      }

      if (query) {
        const haystack = [
          tenant.profile.fullName,
          tenant.tenantCode,
          tenant.placement.propertyName,
          tenant.placement.unitName,
          tenant.placement.postcode,
          tenant.placement.leaseId,
          tenant.placement.branch,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [tenants, activeTab, appliedFilters]);

  const totalItems = filteredTenants.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredTenants.slice(startIdx, startIdx + PAGE_SIZE);

  const visiblePageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push("ellipsis");
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push("ellipsis");
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  const handleConfirmArchive = () => {
    if (!archiveTarget) return;
    archiveTenant(archiveTarget.id);
    toast.success(
      `${archiveTarget.profile.fullName} moved to Past / Archived Tenants (Mock preview)`
    );
    setArchiveTarget(null);
  };

  const getLeaseDocumentName = (tenant: TenantRecord): string | null => {
    const docName = tenant.placement.agreementDocument?.trim();
    return docName ? docName : null;
  };

  const handlePreviewLeaseDocument = (tenant: TenantRecord) => {
    const docName = getLeaseDocumentName(tenant);
    if (!docName) return;
    const matchedDoc = tenant.documents.find(
      (d) => d.name === docName || d.category === "Tenancy"
    );
    setPreviewDoc({
      name: docName,
      category: "Lease Agreement",
      fileSize: matchedDoc?.fileSize ?? "1.8 MB",
      subtitle: `Lease ${tenant.placement.leaseId}`,
      metadata: [
        { label: "Tenant", value: `${tenant.profile.fullName} (${tenant.tenantCode})` },
        {
          label: "Property / Unit",
          value: `${tenant.placement.propertyName} / ${tenant.placement.unitName}`,
        },
        { label: "Lease ID", value: tenant.placement.leaseId },
        {
          label: "Term",
          value: `${tenant.placement.moveInDate} – ${tenant.placement.leaseEndDate}`,
        },
        { label: "Monthly Rent", value: formatGbpAmount(tenant.placement.monthlyRent) },
        { label: "E-Signature Status", value: tenant.placement.eSignatureStatus },
      ],
    });
  };

  const handleDownloadLeaseDocument = (tenant: TenantRecord) => {
    const docName = getLeaseDocumentName(tenant);
    if (!docName) return;
    triggerMockPdfDownload(
      docName,
      `Lease Agreement — ${tenant.profile.fullName}`,
      [
        `Tenant ID: ${tenant.tenantCode}`,
        `Lease ID: ${tenant.placement.leaseId}`,
        `Property: ${tenant.placement.propertyName} / ${tenant.placement.unitName}`,
        `Tenancy Type: ${tenant.placement.tenantType}`,
        `Term: ${tenant.placement.moveInDate} to ${tenant.placement.leaseEndDate}`,
        `Monthly Rent: ${formatGbpAmount(tenant.placement.monthlyRent)} (${tenant.placement.rentFrequency})`,
        `Deposit: ${formatGbpAmount(tenant.placement.depositAmount)} (${tenant.placement.depositSchemeRef})`,
        `E-Signature Status: ${tenant.placement.eSignatureStatus}`,
      ]
    );
    toast.success(`Downloaded ${docName} (Mock preview)`);
  };

  if (!tenantsReady) {
    return <p className="text-sm text-[#6B7280]">Loading tenants...</p>;
  }

  return (
    <div className="space-y-6">
      {/* Page Header: consistent with Properties & Units */}
      <PageHeader
        title="Tenants & Councils"
        subtitle="Manage tenant records and placements."
        icon={<Users className="h-5 w-5" aria-hidden="true" />}
        actions={
          <PermissionGate permission="tenants:write">
            <Button
              variant="gold"
              asChild
              className="h-10 px-4 font-semibold"
            >
              <Link href="/tenants/new">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Tenant
              </Link>
            </Button>
          </PermissionGate>
        }
      />

      {/* Horizontal Category Tabs */}
      <div
        role="tablist"
        aria-label="Tenant directory categories"
        className="tabs-scroll-row gap-2 pb-0.5"
      >
        {LISTING_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count = tabCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
                isActive
                  ? "border-[#102541] bg-[#102541] text-white shadow-xs"
                  : "border-[#E5E7EB] bg-white text-[#252B35] hover:border-[#B8955C]/60 hover:bg-[#FAF8F4]"
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                  isActive
                    ? "bg-white/15 text-white"
                    : "bg-[#F1F3F6] text-[#64748B]"
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Horizontal Filter Card */}
      <Card className="border-[#E5E7EB] bg-white p-5 shadow-xs">
        <form onSubmit={handleApplySearch}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
              <label
                htmlFor="tenant-search"
                className="block text-xs font-semibold text-[#252B35]"
              >
                Search
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="tenant-search"
                  type="text"
                  value={searchDraft}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchDraft(next);
                    setAppliedFilters((prev) => ({ ...prev, search: next.trim() }));
                    setPage(1);
                  }}
                  placeholder="Search by name, Tenant ID, address, postcode..."
                  className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] transition-colors hover:border-[#D1D5DB] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25"
                />
              </div>
            </div>

            <div className="space-y-1.5 lg:col-span-2">
              <label
                htmlFor="tenant-booking-type"
                className="block text-xs font-semibold text-[#252B35]"
              >
                Booking Type
              </label>
              <select
                id="tenant-booking-type"
                value={bookingTypeDraft}
                onChange={(e) => {
                  const next = e.target.value as "All" | TenantBookingType;
                  setBookingTypeDraft(next);
                  setAppliedFilters((prev) => ({ ...prev, bookingType: next }));
                  setPage(1);
                }}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#252B35] transition-colors hover:border-[#D1D5DB] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
              >
                <option value="All">All Types</option>
                <option value="Private">Private</option>
                <option value="Council">Council</option>
              </select>
            </div>

            <div className="space-y-1.5 lg:col-span-2">
              <label
                htmlFor="tenant-branch"
                className="block text-xs font-semibold text-[#252B35]"
              >
                Branch
              </label>
              <select
                id="tenant-branch"
                value={branchDraft}
                onChange={(e) => {
                  const next = e.target.value;
                  setBranchDraft(next);
                  setAppliedFilters((prev) => ({ ...prev, branch: next }));
                  setPage(1);
                }}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#252B35] transition-colors hover:border-[#D1D5DB] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
              >
                <option value="All">All Branches</option>
                {TENANT_BRANCHES.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 lg:col-span-2">
              <label
                htmlFor="tenant-status"
                className="block text-xs font-semibold text-[#252B35]"
              >
                Status
              </label>
              <select
                id="tenant-status"
                value={statusDraft}
                onChange={(e) => {
                  const next = e.target.value as "All" | TenantRecordStatus;
                  setStatusDraft(next);
                  setAppliedFilters((prev) => ({ ...prev, status: next }));
                  setPage(1);
                }}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#252B35] transition-colors hover:border-[#D1D5DB] focus:border-[#B8955C] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/25 cursor-pointer"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Notice">Notice</option>
                <option value="Archived">Archived</option>
              </select>
            </div>

            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-2 lg:justify-end">
              <Button
                type="submit"
                className="h-10 flex-1 lg:flex-none bg-[#102541] px-4 text-sm font-semibold text-white hover:bg-[#19365E]"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                Search
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilters}
                className="h-10 flex-1 lg:flex-none border-[#E5E7EB] bg-white px-3.5 text-sm font-medium text-[#102541] hover:bg-[#FAF8F4]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Tenant Directory / Leases Table Card */}
      <Card className="overflow-hidden border-[#E5E7EB] bg-white shadow-xs">
        {pageItems.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No tenant records match your filters"
              description="Try clearing the search query or switching to another category tab."
              action={
                <Button variant="outline" onClick={handleResetFilters}>
                  Reset Filters
                </Button>
              }
            />
          </div>
        ) : activeTab === "leases" ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Leases and agreements table"
            className="table-scroll-region focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]"
          >
            <table className="w-full min-w-[980px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F1F3F6] text-xs font-semibold uppercase tracking-wide text-[#252B35]">
                  <th scope="col" className="px-5 py-3.5 whitespace-nowrap">
                    Lease ID
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tenant Name
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Property / Unit
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-center whitespace-nowrap">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Term
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right whitespace-nowrap">
                    Rent
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-center whitespace-nowrap">
                    E-Signature
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-center whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {pageItems.map((tenant) => {
                  const fullAddress = `${tenant.placement.propertyName} / ${tenant.placement.unitName} (${tenant.placement.postcode})`;
                  return (
                    <tr
                      key={tenant.id}
                      className="bg-white transition-colors hover:bg-[#FAF8F4]"
                    >
                      <td className="px-5 py-3.5 align-middle font-mono text-xs font-semibold text-[#102541] whitespace-nowrap">
                        <Link
                          href={`/tenants/${tenant.id}/lease`}
                          className="hover:text-[#B8955C] hover:underline"
                        >
                          {tenant.placement.leaseId}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 align-middle font-semibold text-[#102541] whitespace-nowrap">
                        <Link
                          href={`/tenants/${tenant.id}`}
                          className="transition-colors hover:text-[#B8955C] hover:underline"
                        >
                          {tenant.profile.fullName}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 align-middle">
                        <span
                          title={fullAddress}
                          className="block max-w-[210px] truncate font-medium text-[#252B35]"
                        >
                          {tenant.placement.propertyName}
                        </span>
                        <span className="block text-xs text-[#64748B]">
                          {tenant.placement.unitName} · {tenant.placement.postcode}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center align-middle whitespace-nowrap">
                        <TenancyTypePill type={tenant.placement.tenantType} />
                      </td>
                      <td className="px-4 py-3.5 align-middle text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {tenant.placement.moveInDate} – {tenant.placement.leaseEndDate}
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle font-semibold text-[#102541] tabular-nums whitespace-nowrap">
                        {formatGbpAmount(tenant.placement.monthlyRent)}
                      </td>
                      <td className="px-4 py-3.5 text-center align-middle whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                            tenant.placement.eSignatureStatus === "Signed"
                              ? "border-[#BBF7D0] bg-[#ECFDF5] text-[#16A34A]"
                              : tenant.placement.eSignatureStatus === "Sent / Pending"
                                ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                                : "border-[#E5E7EB] bg-[#F3F4F6] text-[#64748B]"
                          )}
                        >
                          {tenant.placement.eSignatureStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center align-middle whitespace-nowrap">
                        <TenantStatusBadge status={tenant.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {getLeaseDocumentName(tenant) ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handlePreviewLeaseDocument(tenant)}
                                aria-label={`View lease document for ${tenant.profile.fullName}`}
                                title={`View ${getLeaseDocumentName(tenant)}`}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#102541] transition-colors hover:border-[#B8955C] hover:bg-[#FAF8F4] cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadLeaseDocument(tenant)}
                                aria-label={`Download lease document for ${tenant.profile.fullName}`}
                                title={`Download ${getLeaseDocumentName(tenant)}`}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#102541] transition-colors hover:border-[#B8955C] hover:bg-[#FAF8F4] cursor-pointer"
                              >
                                <Download
                                  className="h-3.5 w-3.5 text-[#64748B]"
                                  aria-hidden="true"
                                />
                                Download
                              </button>
                            </>
                          ) : (
                            <span
                              className="rounded-md border border-[#E5E7EB] bg-[#F8F9FB] px-2 py-1 text-xs text-[#64748B]"
                              title="No lease agreement document attached to this record"
                            >
                              No document
                            </span>
                          )}
                          <TenantRowActions
                            tenant={tenant}
                            canWrite={canWriteTenants}
                            hasLeaseDocument={Boolean(getLeaseDocumentName(tenant))}
                            onPreviewLease={() => handlePreviewLeaseDocument(tenant)}
                            onDownloadLease={() => handleDownloadLeaseDocument(tenant)}
                            onNavigate={(href) => router.push(href)}
                            onArchive={() => setArchiveTarget(tenant)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tenants and council placements table"
            className="table-scroll-region focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]"
          >
            <table className="w-full min-w-[980px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F1F3F6] text-xs font-semibold uppercase tracking-wide text-[#252B35]">
                  <th scope="col" className="px-5 py-3.5 whitespace-nowrap">
                    Tenant Name
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tenant ID
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Property / Unit
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-center whitespace-nowrap">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Branch
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Lease End
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right whitespace-nowrap">
                    Balance
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-center whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {pageItems.map((tenant) => {
                  const fullAddress = `${tenant.placement.propertyName} / ${tenant.placement.unitName} (${tenant.placement.postcode})`;
                  return (
                    <tr
                      key={tenant.id}
                      className="bg-white transition-colors hover:bg-[#FAF8F4]"
                    >
                      <td className="px-5 py-3.5 align-middle whitespace-nowrap">
                        <Link
                          href={`/tenants/${tenant.id}`}
                          className="font-semibold text-[#102541] transition-colors hover:text-[#B8955C] hover:underline"
                        >
                          {tenant.profile.fullName}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 align-middle font-mono text-xs font-semibold text-[#64748B] whitespace-nowrap">
                        {tenant.tenantCode}
                      </td>
                      <td className="px-4 py-3.5 align-middle">
                        <span
                          title={fullAddress}
                          className="block max-w-[215px] truncate font-medium text-[#252B35]"
                        >
                          {tenant.placement.propertyName}
                        </span>
                        <span className="block text-xs text-[#64748B]">
                          {tenant.placement.unitName} · {tenant.placement.postcode}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center align-middle whitespace-nowrap">
                        <TenancyTypePill type={tenant.placement.tenantType} />
                      </td>
                      <td className="px-4 py-3.5 align-middle text-[#252B35] whitespace-nowrap">
                        {tenant.placement.branch}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-[#252B35] whitespace-nowrap tabular-nums">
                        {tenant.placement.leaseEndDate}
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap tabular-nums">
                        <TenantBalanceDisplay balance={tenant.placement.currentBalance} />
                      </td>
                      <td className="px-4 py-3.5 text-center align-middle whitespace-nowrap">
                        <TenantStatusBadge status={tenant.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <TenantRowActions
                          tenant={tenant}
                          canWrite={canWriteTenants}
                          hasLeaseDocument={Boolean(getLeaseDocumentName(tenant))}
                          onPreviewLease={() => handlePreviewLeaseDocument(tenant)}
                          onDownloadLease={() => handleDownloadLeaseDocument(tenant)}
                          onNavigate={(href) => router.push(href)}
                          onArchive={() => setArchiveTarget(tenant)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Pagination Footer */}
      {totalItems > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 pt-1 sm:flex-row">
          <p className="text-sm text-[#64748B]">
            Showing{" "}
            <strong className="font-semibold text-[#252B35]">
              {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, totalItems)}
            </strong>{" "}
            of <strong className="font-semibold text-[#252B35]">{totalItems}</strong>{" "}
            {activeTab === "leases"
              ? totalItems === 1
                ? "agreement"
                : "agreements"
              : totalItems === 1
                ? "tenant"
                : "tenants"}
          </p>

          <nav
            aria-label="Tenant directory pagination"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#252B35] transition-colors hover:bg-[#FAF8F4] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>

            {visiblePageNumbers.map((item, idx) =>
              item === "ellipsis" ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-1.5 text-xs font-semibold text-[#64748B]"
                >
                  ···
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={safePage === item ? "page" : undefined}
                  onClick={() => setPage(item)}
                  className={cn(
                    "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors cursor-pointer",
                    safePage === item
                      ? "border-[#102541] bg-[#102541] text-white shadow-xs"
                      : "border-[#E5E7EB] bg-white text-[#252B35] hover:border-[#B8955C]/60 hover:bg-[#FAF8F4]"
                  )}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#252B35] transition-colors hover:bg-[#FAF8F4] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </nav>
        </div>
      )}

      {/* Reusable Lease Document Preview Dialog */}
      <DocumentPreviewDialog
        document={previewDoc}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
      />

      {/* Archive Confirmation Dialog */}
      <ConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        title="Archive Tenant Record"
        description={
          archiveTarget
            ? `Move ${archiveTarget.profile.fullName} (${archiveTarget.tenantCode}) to Past / Archived Tenants? Historical tenancy and document records will remain preserved in read-only mode.`
            : ""
        }
        confirmLabel="Archive Tenant"
        destructive
        onConfirm={handleConfirmArchive}
      />
    </div>
  );
}

function TenancyTypePill({ type }: { type: TenantBookingType }) {
  if (type === "Council") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-xs font-semibold text-[#1D4ED8]">
        <Building2 className="h-3 w-3" aria-hidden="true" />
        Council
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F8F9FB] px-2 py-0.5 text-xs font-medium text-[#252B35]">
      Private
    </span>
  );
}

function TenantBalanceDisplay({ balance }: { balance: number }) {
  if (balance === 0) {
    return <span className="font-medium text-[#64748B]">{formatGbpAmount(0)}</span>;
  }
  return (
    <span
      title="Outstanding balance on current tenancy account"
      className="inline-flex items-center rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-xs font-semibold text-[#B45309]"
    >
      {formatGbpAmount(balance)}
    </span>
  );
}

function TenantStatusBadge({ status }: { status: TenantRecordStatus }) {
  const styles: Record<TenantRecordStatus, { pill: string; dot: string }> = {
    Active: {
      pill: "bg-[#ECFDF5] text-[#16A34A] border-[#BBF7D0]",
      dot: "bg-[#16A34A]",
    },
    Notice: {
      pill: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
      dot: "bg-[#D97706]",
    },
    Archived: {
      pill: "bg-[#F3F4F6] text-[#64748B] border-[#E5E7EB]",
      dot: "bg-[#64748B]",
    },
  };

  const s = styles[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        s.pill
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", s.dot)} aria-hidden="true" />
      {status}
    </span>
  );
}

function TenantRowActions({
  tenant,
  canWrite,
  hasLeaseDocument,
  onPreviewLease,
  onDownloadLease,
  onNavigate,
  onArchive,
}: {
  tenant: TenantRecord;
  canWrite: boolean;
  hasLeaseDocument: boolean;
  onPreviewLease: () => void;
  onDownloadLease: () => void;
  onNavigate: (href: string) => void;
  onArchive: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${tenant.profile.fullName}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[#64748B] transition-colors hover:border-[#E5E7EB] hover:bg-white hover:text-[#102541] cursor-pointer"
        >
          <MoreVertical className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}`)}>
          <Eye className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          View Tenant
        </DropdownMenuItem>
        {canWrite && (
          <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}`)}>
            <Edit3 className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            Edit Tenant
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}/lease`)}>
          <FileText className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          View Tenancy
        </DropdownMenuItem>
        {hasLeaseDocument && (
          <>
            <DropdownMenuItem onSelect={onPreviewLease}>
              <Eye className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              View Lease Document
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDownloadLease}>
              <Download className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              Download Lease Document
            </DropdownMenuItem>
          </>
        )}
        {canWrite && tenant.status !== "Archived" && (
          <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}/lease`)}>
            <SlidersHorizontal className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            Edit Placement
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}/documents`)}>
          <FolderOpen className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          View Documents
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onNavigate(`/tenants/${tenant.id}/history`)}>
          <History className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          View History
        </DropdownMenuItem>
        {canWrite && tenant.status !== "Archived" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={onArchive}
              className="text-[#DC2626] focus:text-[#DC2626]"
            >
              <Archive className="h-4 w-4" aria-hidden="true" />
              Archive Tenant
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

"use client";

import React, { useEffect, useMemo, useState } from "react";
import { HardHat, Plus, Star } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { ModuleRouteTabs } from "@/components/navigation/module-tabs";
import { StatusBadge } from "@/components/shared/status-badge";
import { RoleGuard } from "@/components/shared/role-guard";
import { PermissionGate } from "@/components/shared/permission-gate";
import { DataTable, type DataTableColumn } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { FINANCE_TABS } from "@/features/finance/finance-summary-view";
import { financeService } from "@/services/api";
import type { Contractor } from "@/types/entities";
import { formatCurrency, formatDate } from "@/lib/utils";

export function ContractorsView() {
  const [contractors, setContractors] = useState<Contractor[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);

  const [formState, setFormState] = useState({
    companyName: "",
    contactName: "",
    trade: "Plumbing & Gas" as Contractor["trade"],
    email: "",
    phone: "",
    branchCoverage: "All Branches",
    hourlyRate: 70,
    insuranceExpiry: "2027-12-31",
  });

  useEffect(() => {
    financeService
      .listContractors()
      .then(setContractors)
      .finally(() => setLoading(false));
  }, []);

  const handleAddContractor = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await financeService.createContractor({
      companyName: formState.companyName,
      contactName: formState.contactName,
      trade: formState.trade,
      email: formState.email,
      phone: formState.phone,
      branchCoverage: formState.branchCoverage,
      hourlyRate: Number(formState.hourlyRate),
      insuranceExpiry: formState.insuranceExpiry,
      rating: 4.5,
      activeJobs: 0,
      status: "Approved",
    });
    setContractors((prev) => [created, ...prev]);
    setAddOpen(false);
    setFormState((f) => ({ ...f, companyName: "", contactName: "", email: "", phone: "" }));
    toast.success(`${created.companyName} added to approved panel`);
  };

  const columns = useMemo<DataTableColumn<Contractor>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => <span className="font-semibold text-[#0B1F3B]">{row.original.code}</span>,
      },
      {
        accessorKey: "companyName",
        header: "Contractor / Vendor",
        cell: ({ row }) => (
          <div>
            <p className="font-semibold text-[#0B1F3B]">{row.original.companyName}</p>
            <p className="text-xs text-[#8A8F98]">{row.original.contactName} · {row.original.phone}</p>
          </div>
        ),
      },
      { accessorKey: "trade", header: "Trade" },
      { accessorKey: "branchCoverage", header: "Coverage" },
      {
        accessorKey: "hourlyRate",
        header: "Hourly Rate",
        cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.hourlyRate)}/hr</span>,
      },
      {
        accessorKey: "insuranceExpiry",
        header: "Insurance Expiry",
        cell: ({ row }) => <span>{formatDate(row.original.insuranceExpiry)}</span>,
      },
      {
        accessorKey: "rating",
        header: "Rating",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1 font-medium text-[#0B1F3B]">
            <Star className="h-3.5 w-3.5 fill-[#B08D57] text-[#B08D57]" aria-hidden="true" />
            {row.original.rating.toFixed(1)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} showDot />,
      },
    ],
    []
  );

  return (
    <RoleGuard requiredPermission="finance:view">
      <div className="space-y-6">
        <PageHeader
          title="Contractors & Vendors"
          subtitle="Manage approved trades, insurance compliance, hourly rates, and dispatch workloads."
          icon={<HardHat className="h-5 w-5" aria-hidden="true" />}
          actions={
            <PermissionGate permission="finance:write">
              <Button variant="gold" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Contractor
              </Button>
            </PermissionGate>
          }
        />

        <ModuleRouteTabs items={FINANCE_TABS} ariaLabel="Finance module sections" />

        <Card className="p-5">
          <DataTable
            data={contractors}
            columns={columns}
            caption="Approved contractors and vendors"
            showSearch
            searchPlaceholder="Search company, contact, or trade..."
            isLoading={loading}
          />
        </Card>

        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Approved Contractor</DialogTitle>
              <DialogDescription>Register a maintenance contractor or compliance vendor.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddContractor} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cn-co">Company Name</Label>
                  <Input
                    id="cn-co"
                    required
                    value={formState.companyName}
                    onChange={(e) => setFormState((f) => ({ ...f, companyName: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-name">Primary Contact</Label>
                  <Input
                    id="cn-name"
                    required
                    value={formState.contactName}
                    onChange={(e) => setFormState((f) => ({ ...f, contactName: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-trade">Trade</Label>
                  <select
                    id="cn-trade"
                    className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                    value={formState.trade}
                    onChange={(e) =>
                      setFormState((f) => ({ ...f, trade: e.target.value as Contractor["trade"] }))
                    }
                  >
                    <option value="Plumbing & Gas">Plumbing &amp; Gas</option>
                    <option value="Electrical">Electrical</option>
                    <option value="General Maintenance">General Maintenance</option>
                    <option value="Roofing & Structural">Roofing &amp; Structural</option>
                    <option value="Compliance & Fire">Compliance &amp; Fire</option>
                    <option value="Cleaning & Inventory">Cleaning &amp; Inventory</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-email">Email</Label>
                  <Input
                    id="cn-email"
                    type="email"
                    required
                    value={formState.email}
                    onChange={(e) => setFormState((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-phone">Phone</Label>
                  <Input
                    id="cn-phone"
                    type="tel"
                    required
                    value={formState.phone}
                    onChange={(e) => setFormState((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-rate">Hourly Rate (£)</Label>
                  <Input
                    id="cn-rate"
                    type="number"
                    value={formState.hourlyRate}
                    onChange={(e) => setFormState((f) => ({ ...f, hourlyRate: Number(e.target.value) }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-ins">Public Liability Expiry</Label>
                  <Input
                    id="cn-ins"
                    type="date"
                    required
                    value={formState.insuranceExpiry}
                    onChange={(e) => setFormState((f) => ({ ...f, insuranceExpiry: e.target.value }))}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
                <Button type="submit" variant="gold">Save Contractor</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </RoleGuard>
  );
}

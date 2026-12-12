"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Ban,
  ChevronLeft,
  FileText,
  MoreVertical,
  Pause,
  Pencil,
  UserPlus,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { PermissionGate } from "@/components/shared/permission-gate";
import { useUnitDetails } from "@/features/units/context/unit-details-context";
import { cn, formatCurrency } from "@/lib/utils";

const assignUnitTenantSchema = z.object({
  tenantName: z.string().min(2, "Tenant or placement name is required"),
  tenancyType: z.enum(["Private Tenant", "Council Placement"]),
  rentAmount: z.coerce.number().min(1, "Monthly rent is required"),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().min(1, "End date is required"),
});

type AssignUnitTenantInput = z.input<typeof assignUnitTenantSchema>;
type AssignUnitTenantValues = z.output<typeof assignUnitTenantSchema>;

export function UnitDetailsHeader() {
  const router = useRouter();
  const { unit, updateUnit, updateTenancy, addTimelineEvent } = useUnitDetails();
  const [assignOpen, setAssignOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);

  const form = useForm<AssignUnitTenantInput, unknown, AssignUnitTenantValues>({
    resolver: zodResolver(assignUnitTenantSchema),
    defaultValues: {
      tenantName: "",
      tenancyType: "Private Tenant",
      rentAmount: unit.currentRent ?? unit.targetRent,
      startDate: "2026-04-01",
      endDate: "2027-03-31",
    },
  });

  const handleAssignSubmit = (values: AssignUnitTenantValues) => {
    updateTenancy({
      tenantName: values.tenantName.trim(),
      tenancyType: values.tenancyType,
      placementType: values.tenancyType === "Council Placement" ? "Council" : "Private",
      rentAmount: values.rentAmount,
      deposit: values.rentAmount,
      startDate: values.startDate,
      endDate: values.endDate,
      tenancyStatus: "Active",
    });
    updateUnit({
      status: "Occupied",
      voidDays: null,
      currentRent: values.rentAmount,
      currentTenant: values.tenantName.trim(),
      tenancyType: values.tenancyType,
    });
    addTimelineEvent({
      date: new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date()),
      title: "Tenant Assigned",
      description: `Assigned ${values.tenantName.trim()} (${values.tenancyType}).`,
    });
    form.reset();
    setAssignOpen(false);
    toast.success(`${values.tenantName.trim()} assigned to ${unit.unitNumber} (Mock preview)`);
  };

  const handleConfirmVoid = () => {
    updateUnit({
      status: "Available",
      currentTenant: null,
      currentRent: null,
      voidDays: 1,
    });
    updateTenancy({ tenancyStatus: "Ended" });
    setVoidOpen(false);
    toast.success(`${unit.unitNumber} marked as Void / Available (Mock preview)`);
  };

  const handleConfirmHold = () => {
    updateUnit({ status: "On Hold" });
    setHoldOpen(false);
    toast.success(`${unit.unitNumber} placed On Hold (Mock preview)`);
  };

  return (
    <>
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href="/properties"
          className="inline-flex items-center gap-1 font-medium text-[#666666] hover:text-[#0B1F3B]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Properties
        </Link>
        <span className="text-[#8A8F98]">/</span>
        <span className="font-semibold text-[#111111]">Property Details</span>
      </nav>

      {/* Unit Summary Header Card matching screenshots */}
      <Card className="p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Image
              src={unit.heroImage}
              alt={`${unit.unitNumber} – ${unit.parentProperty}`}
              width={176}
              height={112}
              className="h-28 w-full shrink-0 rounded-xl border border-[#E5E0D8] object-cover sm:w-44"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#111111] sm:text-2xl">
                {unit.unitNumber} – {unit.parentProperty}
              </h1>
              <p className="mt-1 text-sm text-[#666666]">
                Property ID: {unit.propertyIdNumber} &nbsp;{unit.floorRoomType}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-[#E8E8E8] px-2.5 py-0.5 text-xs font-medium text-[#111111]">
                  {unit.status}
                </span>
                <span className="inline-flex items-center rounded-md border border-[#E5E0D8] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#111111]">
                  Current Rent:{" "}
                  {unit.currentRent !== null ? formatCurrency(unit.currentRent) : "–"}
                </span>
              </div>
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <PermissionGate permission="units:write">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAssignOpen(true)}
                className="h-9 border-[#E5E0D8] px-3.5 text-xs font-medium text-[#4B5563] sm:text-sm"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Assign Tenant
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVoidOpen(true)}
                className="h-9 border-[#E5E0D8] px-3.5 text-xs font-medium text-[#4B5563] sm:text-sm"
              >
                <Ban className="h-4 w-4" aria-hidden="true" />
                Mark Void
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setHoldOpen(true)}
                className="h-9 border-[#E5E0D8] px-3.5 text-xs font-medium text-[#4B5563] sm:text-sm"
              >
                <Pause className="h-4 w-4" aria-hidden="true" />
                Put on Hold
              </Button>
            </PermissionGate>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="More unit actions"
                  className="h-9 w-9 border-[#E5E0D8] text-[#4B5563]"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => router.push(`/units/${unit.id}/tenancy`)}>
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Edit Tenancy
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(`/units/${unit.id}/maintenance`)}>
                  <Wrench className="h-4 w-4" aria-hidden="true" />
                  View Maintenance
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(`/units/${unit.id}/documents`)}>
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Manage Documents
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </Card>

      {/* Assign Tenant Modal */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign Tenant to {unit.unitNumber}</DialogTitle>
            <DialogDescription>{unit.parentPropertyFull}</DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(handleAssignSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="uh-tenant">Tenant / Placement Name</Label>
              <Input id="uh-tenant" placeholder="e.g. Sarah Jones" {...form.register("tenantName")} />
              {form.formState.errors.tenantName && (
                <p className="text-xs text-red-600">{form.formState.errors.tenantName.message}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="uh-type">Tenancy Type</Label>
                <select
                  id="uh-type"
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  {...form.register("tenancyType")}
                >
                  <option value="Private Tenant">Private Tenant</option>
                  <option value="Council Placement">Council Placement</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="uh-rent">Monthly Rent (£)</Label>
                <Input id="uh-rent" type="number" min={1} {...form.register("rentAmount")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="uh-start">Start Date</Label>
                <Input id="uh-start" type="date" {...form.register("startDate")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="uh-end">End Date</Label>
                <Input id="uh-end" type="date" {...form.register("endDate")} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold">
                Assign Tenant
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        title={`Mark ${unit.unitNumber} as Void?`}
        description="This clears the active tenancy and changes the unit status to Available in mock preview mode."
        confirmLabel="Mark Void"
        onConfirm={handleConfirmVoid}
      />

      <ConfirmDialog
        open={holdOpen}
        onOpenChange={setHoldOpen}
        title={`Put ${unit.unitNumber} on Hold?`}
        description="This temporarily pauses letting activity and sets the unit status to On Hold."
        confirmLabel="Put on Hold"
        onConfirm={handleConfirmHold}
      />
    </>
  );
}

export function UnitDetailsTabs({ unitId }: { unitId: string }) {
  const pathname = usePathname();
  const basePath = `/units/${unitId}`;

  const tabs = [
    { label: "Overview", href: basePath },
    { label: "Tenancy & Placement", href: `${basePath}/tenancy` },
    { label: "Rent & Payments", href: `${basePath}/rent` },
    { label: "Maintenance", href: `${basePath}/maintenance` },
    { label: "Documents", href: `${basePath}/documents` },
  ];

  return (
    <nav aria-label="Unit detail sections" className="tabs-scroll-row gap-2.5 pb-0.5">
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-10 shrink-0 items-center rounded-md border px-4 text-sm font-semibold transition-colors snap-start whitespace-nowrap",
              active
                ? "border-[#0B1F3B] bg-[#0B1F3B] text-white"
                : "border-[#E5E0D8] bg-[#FAF8F4] text-[#111111] hover:bg-white hover:border-[#C9C1B4]"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

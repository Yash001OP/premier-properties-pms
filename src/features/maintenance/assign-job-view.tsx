"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ChevronLeft, Users, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RoleGuard } from "@/components/shared/role-guard";
import { EmptyState } from "@/components/shared/state-views";
import { usePermissions } from "@/hooks/use-permissions";
import {
  AssigneeProfileCard,
  JobStatusBadge,
  PriorityBadge,
} from "@/features/maintenance/components/maintenance-badges";
import { useMaintenanceStore } from "@/features/maintenance/context/maintenance-store-context";
import {
  getAssigneeDisplayName,
  type MaintenanceAssignee,
  type MaintenanceAssigneeType,
} from "@/features/maintenance/data/maintenance-module-data";
import { cn } from "@/lib/utils";

export function AssignJobView({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { can } = usePermissions();
  const { getJobById, assignJob, contractors, staff, jobsReady } = useMaintenanceStore();
  const job = getJobById(jobId);

  const [assignType, setAssignType] = useState<MaintenanceAssigneeType>(
    job?.assignee?.assigneeType ?? "Contractor"
  );
  const [assigneeId, setAssigneeId] = useState<string>(
    job?.assignee?.id ?? contractors[0]?.id ?? ""
  );
  const [estimatedCost, setEstimatedCost] = useState<string>(
    job?.estimatedCost !== null && job?.estimatedCost !== undefined
      ? String(job.estimatedCost)
      : ""
  );
  const [notes, setNotes] = useState<string>(job?.assignmentNotes ?? "");
  const [error, setError] = useState<string | null>(null);

  const options: MaintenanceAssignee[] = useMemo(
    () =>
      assignType === "Contractor"
        ? contractors
        : staff,
    [assignType, contractors, staff]
  );

  const selectedAssignee = useMemo(
    () => options.find((opt) => opt.id === assigneeId) ?? null,
    [options, assigneeId]
  );

  if (!jobsReady) {
    return <p className="text-sm text-[#6B7280]">Loading maintenance job...</p>;
  }

  if (!job) {
    return (
      <RoleGuard requiredPermission="maintenance:write">
        <div className="space-y-5">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
            <Link
              href="/maintenance"
              className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Maintenance &amp; Jobs
            </Link>
            <span className="text-[#9CA3AF]">/</span>
            <span className="font-semibold text-[#1E242E]">Job Not Found</span>
          </nav>

          <div className="rounded-xl border border-[#E5E0D8] bg-white p-8 shadow-xs">
            <EmptyState
              icon={<AlertCircle className="h-6 w-6" aria-hidden="true" />}
              title="Maintenance job not found"
              description={`No maintenance job matching "${jobId}" could be found. It may have been removed or the link may be invalid.`}
              action={
                <Button
                  asChild
                  className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
                >
                  <Link href="/maintenance">Back to Maintenance Jobs</Link>
                </Button>
              }
            />
          </div>
        </div>
      </RoleGuard>
    );
  }

  const handleAssignTypeSwitch = (nextType: MaintenanceAssigneeType) => {
    setAssignType(nextType);
    const first =
      nextType === "Contractor"
        ? contractors[0]?.id ?? ""
        : staff[0]?.id ?? "";
    setAssigneeId(first);
    setError(null);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!can("maintenance:write")) return;
    setError(null);

    if (!selectedAssignee) {
      setError("Please select a contractor or internal staff member.");
      return;
    }

    const parsedCost = estimatedCost.trim() ? Number(estimatedCost) : null;
    if (parsedCost !== null && (Number.isNaN(parsedCost) || parsedCost < 0)) {
      setError("Estimated cost must be a valid non-negative amount.");
      return;
    }

    await assignJob(job.id, {
      assignee: selectedAssignee,
      estimatedCost: parsedCost,
      assignmentNotes: notes,
    });

    toast.success(
      `${job.ticketId} assigned to ${getAssigneeDisplayName(selectedAssignee)}`
    );
    router.push(`/maintenance/${job.id}`);
  };

  return (
    <RoleGuard requiredPermission="maintenance:write">
      <div className="space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm">
        <Link
          href="/maintenance"
          className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Maintenance &amp; Jobs
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <Link
          href={`/maintenance/${job.id}`}
          className="text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          Job Details
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <span className="font-semibold text-[#1E242E]">Assign</span>
      </nav>

      {/* Heading */}
      <div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#1E242E]">
          Assign Contractor / Staff
        </h1>
        <p className="mt-0.5 text-sm text-[#6B7280]">
          Assign this maintenance job to a contractor or internal staff member.
        </p>
      </div>

      {/* Top Job Summary Card */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-4 shadow-xs">
        <div className="grid grid-cols-1 gap-4 divide-y divide-[#EEF0F4] md:grid-cols-12 md:items-center md:divide-x md:divide-y-0">
          <div className="flex items-center gap-3 md:col-span-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#F5EFE4] text-[#102541]">
              <Wrench className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-bold text-[#111827]">
                {job.issueTitle}
              </p>
              <p className="text-sm text-[#6B7280]">
                {job.unitName ? `${job.propertyName}, ${job.unitName}` : job.propertyName}
              </p>
            </div>
          </div>

          <div className="pt-3 text-center md:col-span-2 md:pt-0">
            <p className="text-xs font-semibold text-[#1E242E]">Ticket ID</p>
            <p className="mt-1 text-sm font-medium text-[#4B5563]">{job.ticketId}</p>
          </div>

          <div className="pt-3 text-center md:col-span-2 md:pt-0">
            <p className="text-xs font-semibold text-[#1E242E]">Priority</p>
            <div className="mt-1 flex justify-center">
              <PriorityBadge priority={job.priority} />
            </div>
          </div>

          <div className="pt-3 text-center md:col-span-3 md:pt-0">
            <p className="text-xs font-semibold text-[#1E242E]">Status</p>
            <div className="mt-1 flex justify-center">
              <JobStatusBadge status={job.status} />
            </div>
          </div>
        </div>
      </section>

      {/* Assignment Details Card */}
      <form onSubmit={handleConfirm} className="space-y-5">
        <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-5">
          <div className="flex items-center gap-2.5 text-[#111827]">
            <Users className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-base font-bold">Assignment Details</h2>
          </div>

          <div className="space-y-5">
            {/* Assign Type */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <span className="text-sm font-semibold text-[#1E242E] sm:col-span-3">
                Assign Type *
              </span>
              <div className="flex flex-wrap items-center gap-3 sm:col-span-9">
                {(["Contractor", "Internal Staff"] as const).map((type) => {
                  const active = assignType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleAssignTypeSwitch(type)}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer",
                        active
                          ? "border-[#B8955C] bg-[#B8955C]/15 text-[#1E242E]"
                          : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                      )}
                    >
                      <span
                        className={cn(
                          "h-3.5 w-3.5 rounded-full border-2",
                          active
                            ? "border-[#85622C] bg-[#85622C]"
                            : "border-[#4B5563] bg-white"
                        )}
                        aria-hidden="true"
                      />
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Assign To */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
              <label
                htmlFor="assign-select"
                className="pt-2 text-sm font-semibold text-[#1E242E] sm:col-span-3"
              >
                Assign To *
              </label>
              <div className="space-y-3 sm:col-span-9">
                <select
                  id="assign-select"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="h-10 w-full max-w-md rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
                >
                  <option value="">Select Contractor / Staff</option>
                  {options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.assigneeType === "Contractor"
                        ? `${opt.companyName} (${opt.contractorType})`
                        : `${opt.employeeName} (${opt.jobRole})`}
                    </option>
                  ))}
                </select>

                {/* Smart Contractor / Staff Information Card (Mandatory Req #4) */}
                {selectedAssignee && (
                  <AssigneeProfileCard assignee={selectedAssignee} />
                )}
              </div>
            </div>

            {/* Estimated Cost */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <label
                htmlFor="assign-est-cost"
                className="text-sm font-semibold text-[#1E242E] sm:col-span-3"
              >
                Estimated Cost
              </label>
              <div className="sm:col-span-9">
                <div className="flex h-10 w-full max-w-md overflow-hidden rounded-lg border border-[#DCD6CC] bg-white focus-within:border-[#102541] focus-within:ring-2 focus-within:ring-[#102541]/15">
                  <span className="flex w-12 shrink-0 items-center justify-center border-r border-[#DCD6CC] bg-[#F3F4F6] text-sm font-semibold text-[#252B35]">
                    £
                  </span>
                  <input
                    id="assign-est-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Enter estimated cost"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                    className="h-full flex-1 px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Assignment Notes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
              <label
                htmlFor="assign-notes"
                className="pt-2 text-sm font-semibold text-[#1E242E] sm:col-span-3"
              >
                Assignment Notes{" "}
                <span className="font-normal text-[#6B7280]">(Optional)</span>
              </label>
              <div className="sm:col-span-9">
                <textarea
                  id="assign-notes"
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add any notes for the contractor or staff member."
                  className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
                />
              </div>
            </div>
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        </section>

        {/* Bottom Actions */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push(`/maintenance/${job.id}`)}
            className="h-10 rounded-lg border-[#DCD6CC] bg-white px-5 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            Confirm Assignment
          </Button>
        </div>
      </form>
      </div>
    </RoleGuard>
  );
}

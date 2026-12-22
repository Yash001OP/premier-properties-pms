"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  CloudUpload,
  FileText,
  Info,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RoleGuard } from "@/components/shared/role-guard";
import { EmptyState } from "@/components/shared/state-views";
import { usePermissions } from "@/hooks/use-permissions";
import {
  CostComparisonPanel,
  PaymentResponsibilityBadge,
} from "@/features/maintenance/components/maintenance-badges";
import { useMaintenanceStore } from "@/features/maintenance/context/maintenance-store-context";
import { getAssigneeDisplayName } from "@/features/maintenance/data/maintenance-module-data";

const ACCEPTED_EXTS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachInvoiceView({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { can } = usePermissions();
  const { getJobById, attachInvoice } = useMaintenanceStore();
  const job = getJobById(jobId);

  const [invoiceNumber, setInvoiceNumber] = useState(
    job?.invoice?.invoiceNumber ?? ""
  );
  const [invoiceDate, setInvoiceDate] = useState("2026-12-05");
  const [finalAmount, setFinalAmount] = useState(
    job?.invoice ? String(job.invoice.finalAmount) : ""
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notes, setNotes] = useState(job?.invoice?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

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

  const parsedFinalAmount =
    finalAmount.trim() && !Number.isNaN(Number(finalAmount))
      ? Number(finalAmount)
      : job.invoice?.finalAmount ?? null;

  const handleFilePick = (file: File | null) => {
    setError(null);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_EXTS.some((ext) => lower.endsWith(ext))) {
      setError("Unsupported file type. Upload PDF, JPG, or PNG.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("File exceeds the 20 MB maximum size limit.");
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!can("maintenance:write")) return;
    setError(null);

    if (!invoiceDate) {
      setError("Please select the invoice date.");
      return;
    }
    const amountNum = Number(finalAmount);
    if (!finalAmount.trim() || Number.isNaN(amountNum) || amountNum <= 0) {
      setError("Enter a valid final invoice amount greater than £0.");
      return;
    }
    const docName = selectedFile?.name ?? job.invoice?.documentName;
    if (!docName) {
      setError("Please upload the contractor invoice document (PDF, JPG, or PNG).");
      return;
    }

    const fileSize = selectedFile
      ? formatFileSize(selectedFile.size)
      : job.invoice?.fileSize ?? "512 KB";

    setUploadProgress(40);
    window.setTimeout(() => setUploadProgress(85), 160);
    window.setTimeout(() => {
      void attachInvoice(job.id, {
        invoiceNumber,
        invoiceDate,
        finalAmount: amountNum,
        documentName: docName,
        fileSize,
        notes,
      });
      setUploadProgress(100);
      toast.success(
        `Invoice attached to ${job.ticketId}. Job status remains open until Final Job Completion is confirmed.`
      );
      router.push(`/maintenance/${job.id}`);
    }, 340);
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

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
        <span className="font-semibold text-[#1E242E]">Attach Contractor Invoice</span>
      </nav>

      {/* Heading */}
      <div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#1E242E]">
          Attach Contractor Invoice
        </h1>
        <p className="mt-0.5 text-sm text-[#6B7280]">
          Upload the contractor&apos;s invoice and record the final invoice amount for this job.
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

          <div className="pt-3 text-center md:col-span-3 md:pt-0">
            <p className="text-xs font-semibold text-[#1E242E]">Ticket ID</p>
            <p className="mt-1 text-sm font-medium text-[#4B5563]">{job.ticketId}</p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-3 md:col-span-4 md:pt-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] text-[#102541]">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#111827]">
                {getAssigneeDisplayName(job.assignee)}
              </p>
              <p className="text-xs text-[#6B7280]">
                {job.assignee ? job.assignee.assigneeType : "Unassigned"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Layout */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Card: Invoice Details */}
        <section className="space-y-5 rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs lg:col-span-7">
          <div className="flex items-center gap-2.5 text-[#111827]">
            <FileText className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-base font-bold">Invoice Details</h2>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <label
                htmlFor="inv-number"
                className="text-sm font-semibold text-[#1E242E] sm:col-span-4"
              >
                Invoice Number
              </label>
              <div className="sm:col-span-8">
                <input
                  id="inv-number"
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Enter invoice number (Optional)"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <label
                htmlFor="inv-date"
                className="text-sm font-semibold text-[#1E242E] sm:col-span-4"
              >
                Invoice Date *
              </label>
              <div className="sm:col-span-8">
                <input
                  id="inv-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <label
                htmlFor="inv-amount"
                className="text-sm font-semibold text-[#1E242E] sm:col-span-4"
              >
                Final Invoice Amount *
              </label>
              <div className="sm:col-span-8">
                <div className="flex h-10 w-full overflow-hidden rounded-lg border border-[#DCD6CC] bg-white focus-within:border-[#102541] focus-within:ring-2 focus-within:ring-[#102541]/15">
                  <span className="flex w-11 shrink-0 items-center justify-center border-r border-[#DCD6CC] bg-[#F3F4F6] text-sm font-semibold text-[#252B35]">
                    £
                  </span>
                  <input
                    id="inv-amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={finalAmount}
                    onChange={(e) => setFinalAmount(e.target.value)}
                    placeholder="Enter final invoice amount"
                    className="h-full flex-1 px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
              <span className="pt-2 text-sm font-semibold text-[#1E242E] sm:col-span-4">
                Invoice Document *
              </span>
              <div className="space-y-2 sm:col-span-8">
                <label
                  htmlFor="inv-file-input"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFilePick(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-white px-4 py-7 text-center transition-colors hover:bg-[#FAF8F4] cursor-pointer"
                >
                  <input
                    id="inv-file-input"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                  <div className="flex items-center gap-3">
                    <CloudUpload className="h-6 w-6 text-[#1E242E]" aria-hidden="true" />
                    <div className="text-left">
                      <p className="text-sm font-semibold text-[#1E242E]">
                        Drag &amp; Drop Files or <span className="underline">Browse</span>
                      </p>
                      <p className="text-xs text-[#6B7280]">
                        PDF, JPG or PNG (Max 20 MB)
                      </p>
                    </div>
                  </div>
                </label>

                {(selectedFile || job.invoice?.documentName) && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3 py-2 text-xs text-[#1E242E]">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-[#16A34A]"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium">
                      {selectedFile ? selectedFile.name : job.invoice?.documentName}
                    </span>
                    {selectedFile && (
                      <span className="shrink-0 text-[#6B7280]">
                        ({formatFileSize(selectedFile.size)})
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
              <label
                htmlFor="inv-notes"
                className="pt-2 text-sm font-semibold text-[#1E242E] sm:col-span-4"
              >
                Notes <span className="font-normal text-[#6B7280]">(Optional)</span>
              </label>
              <div className="sm:col-span-8">
                <textarea
                  id="inv-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add any notes about the invoice (e.g. work completed, materials, etc.)."
                  className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
                />
              </div>
            </div>
          </div>

          {uploadProgress !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-[#4B5563]">
                <span>Uploading invoice document...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8EDF3]">
                <div
                  className="h-full rounded-full bg-[#102541] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        </section>

        {/* Right Column: Cost & Payment Summary + Mandatory Rule Note + Actions */}
        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-[#111827]">
              <Info className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-base font-bold">Cost &amp; Payment Summary</h2>
            </div>

            {/* Live Estimated vs Actual Cost Comparison (Mandatory Req #7) */}
            <CostComparisonPanel
              estimatedCost={job.estimatedCost}
              finalInvoiceAmount={parsedFinalAmount}
            />

            <div className="flex items-center justify-between gap-4 border-t border-[#EEF0F4] pt-3 text-sm">
              <span className="font-medium text-[#1E242E]">Who Pays</span>
              <PaymentResponsibilityBadge responsibility={job.paymentResponsibility} />
            </div>
          </section>

          {/* Explicit Business Rule Indicator (Mandatory Req #10) */}
          <div className="flex items-start gap-2.5 rounded-xl border border-[#EA580C]/25 bg-[#FFF7ED] p-4 text-xs text-[#9A3412]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Separate Completion Rule:</strong> Attaching this contractor invoice
              records <strong>Invoice Submitted</strong> and preserves the original
              Estimated Cost. It will <strong>not</strong> automatically mark the job as{" "}
              <strong>Completed</strong>.
            </p>
          </div>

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
              disabled={uploadProgress !== null}
              className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
            >
              Attach Invoice
            </Button>
          </div>
        </div>
      </form>
      </div>
    </RoleGuard>
  );
}

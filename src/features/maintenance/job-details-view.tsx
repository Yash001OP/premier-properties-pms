"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Clock,
  CloudUpload,
  Coins,
  Download,
  Eye,
  FileText,
  Home,
  Image as ImageIcon,
  Play,
  Receipt,
  ShieldCheck,
  Upload,
  UserPlus,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import { EmptyState } from "@/components/shared/state-views";
import { usePermissions } from "@/hooks/use-permissions";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  AssigneeProfileCard,
  CostComparisonPanel,
  JobStatusBadge,
  PaymentResponsibilityBadge,
  PriorityBadge,
} from "@/features/maintenance/components/maintenance-badges";
import { useMaintenanceStore } from "@/features/maintenance/context/maintenance-store-context";
import {
  formatCurrencyGbp,
  getAssigneeDisplayName,
  type MaintenancePhotoItem,
  type PaymentResponsibility,
} from "@/features/maintenance/data/maintenance-module-data";
import { cn } from "@/lib/utils";

interface TimelineStage {
  key: string;
  label: string;
  state: "completed" | "current" | "pending" | "skipped";
  timestamp?: string;
  actor?: string;
  detail: string;
}

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".svg"];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export function JobDetailsView({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { can } = usePermissions();
  const canWrite = can("maintenance:write");
  const {
    getJobById,
    jobsReady,
    startWork,
    markWorkCompleted,
    toggleInvoiceRequired,
    completeJobFinal,
    addJobPhotos,
    updatePaymentResponsibility,
  } = useMaintenanceStore();

  const job = getJobById(jobId);

  const [previewPhoto, setPreviewPhoto] = useState<MaintenancePhotoItem | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<PreviewDocumentData | null>(null);
  const [workCompleteConfirmOpen, setWorkCompleteConfirmOpen] = useState(false);
  const [finalCompleteConfirmOpen, setFinalCompleteConfirmOpen] = useState(false);
  const [whoPaysOverride, setWhoPaysOverride] = useState<{
    jobId: string;
    value: PaymentResponsibility;
  } | null>(null);

  const whoPaysDraft: PaymentResponsibility =
    whoPaysOverride && job && whoPaysOverride.jobId === job.id
      ? whoPaysOverride.value
      : (job?.paymentResponsibility ?? "Landlord Deduction");

  if (!jobsReady) {
    return <p className="text-sm text-[#6B7280]">Loading maintenance job...</p>;
  }

  if (!job) {
    return (
      <RoleGuard requiredPermission="maintenance:view">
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

  const canCompleteFinal =
    job.status !== "Completed" &&
    job.workCompleted &&
    (!job.invoiceRequired || job.invoiceSubmitted);

  // Build strict 7-stage progression timeline (Req #5)
  const buildStages = (): TimelineStage[] => {
    const isAssigned = Boolean(job.assignee);
    const isWorkStarted = Boolean(job.workStartedAt);
    const isWorkDone = job.workCompleted;
    const isInvoiceDone = job.invoiceSubmitted;
    const isFinalCompleted = job.status === "Completed";

    const stages: TimelineStage[] = [
      {
        key: "created",
        label: "Job Created",
        state: "completed",
        timestamp: job.reportedAt,
        actor: job.reportedBy,
        detail: `Maintenance job ${job.ticketId} was created.`,
      },
      {
        key: "awaiting-assignment",
        label: "Awaiting Assignment",
        state: isAssigned ? "completed" : "current",
        timestamp: isAssigned ? job.assignedAt : undefined,
        actor: isAssigned ? job.assignedBy : undefined,
        detail: isAssigned
          ? "Assignment completed."
          : "Job is waiting to be assigned to a contractor or staff member.",
      },
      {
        key: "assigned",
        label: "Assigned",
        state: isAssigned
          ? isWorkStarted
            ? "completed"
            : "current"
          : "pending",
        timestamp: isAssigned ? job.assignedAt : undefined,
        actor: isAssigned ? job.assignedBy : undefined,
        detail: isAssigned
          ? `Assigned to ${getAssigneeDisplayName(job.assignee)}.`
          : "Pending contractor or staff assignment.",
      },
      {
        key: "work-started",
        label: "Work Started",
        state: isWorkStarted
          ? isWorkDone
            ? "completed"
            : "current"
          : "pending",
        timestamp: job.workStartedAt,
        actor: job.workStartedBy,
        detail: isWorkStarted
          ? "Repair work started on site."
          : "Waiting for work to commence.",
      },
      {
        key: "work-completed",
        label: "Work Completed",
        state: isWorkDone
          ? !job.invoiceRequired || isInvoiceDone || isFinalCompleted
            ? "completed"
            : "completed"
          : "pending",
        timestamp: job.workCompletedAt,
        actor: job.workCompletedBy,
        detail: isWorkDone
          ? "Physical repair work confirmed complete."
          : "Awaiting confirmation that physical work is finished.",
      },
      {
        key: "invoice-submitted",
        label: "Invoice Submitted",
        state: !job.invoiceRequired
          ? "skipped"
          : isInvoiceDone
            ? "completed"
            : isWorkDone
              ? "current"
              : "pending",
        timestamp: job.invoice?.submittedAt,
        actor: job.invoice?.submittedBy,
        detail: !job.invoiceRequired
          ? "Invoice not required for this job."
          : isInvoiceDone && job.invoice
            ? `Invoice ${job.invoice.invoiceNumber} submitted (${formatCurrencyGbp(job.invoice.finalAmount)}).`
            : "Awaiting separate contractor invoice submission.",
      },
      {
        key: "final-completion",
        label: "Final Job Completion",
        state: isFinalCompleted
          ? "completed"
          : canCompleteFinal
            ? "current"
            : "pending",
        timestamp: job.finalCompletedAt,
        actor: job.finalCompletedBy,
        detail: isFinalCompleted
          ? "All completion checks verified and job closed."
          : canCompleteFinal
            ? "Ready for final completion sign-off."
            : "Requires work completion and required invoice submission.",
      },
    ];

    return stages;
  };

  const timelineStages = buildStages();

  const handlePhotoUpload = (
    category: "before" | "after",
    files: FileList | null
  ) => {
    if (!canWrite) return;
    if (!files || files.length === 0) return;
    const validPhotos: { name: string; url: string }[] = [];

    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (!IMAGE_EXTS.some((ext) => lower.endsWith(ext))) {
        toast.error(`"${file.name}" is not a supported image format (JPG, PNG, WEBP).`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(`"${file.name}" exceeds the 10 MB image size limit.`);
        continue;
      }
      validPhotos.push({
        name: file.name,
        url: URL.createObjectURL(file),
      });
    }

    if (validPhotos.length > 0) {
      addJobPhotos(job.id, category, validPhotos);
      toast.success(
        `Added ${validPhotos.length} ${category === "before" ? "Before" : "After"} photo${validPhotos.length > 1 ? "s" : ""} (Mock preview)`
      );
    }
  };

  const handleSaveChanges = () => {
    if (!canWrite) return;
    if (whoPaysDraft !== job.paymentResponsibility) {
      updatePaymentResponsibility(job.id, whoPaysDraft);
    }
    toast.success(`Saved updates for ${job.ticketId} (Mock preview)`);
  };

  const handleConfirmWorkCompleted = () => {
    if (!canWrite) return;
    void markWorkCompleted(job.id);
    setWorkCompleteConfirmOpen(false);
    toast.success(
      job.invoiceRequired && !job.invoiceSubmitted
        ? "Work marked completed. Job moved to Awaiting Invoice."
        : "Work marked completed. Ready for Final Job Completion sign-off."
    );
  };

  const handleConfirmFinalComplete = () => {
    if (!canWrite) return;
    void completeJobFinal(job.id);
    setFinalCompleteConfirmOpen(false);
    toast.success(`Maintenance job ${job.ticketId} marked Completed`);
  };

  return (
    <RoleGuard requiredPermission="maintenance:view">
      <div className="space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href="/maintenance"
          className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Maintenance &amp; Jobs
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <span className="font-semibold text-[#1E242E]">Job Details</span>
      </nav>

      {/* Header Row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-2">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-[#1E242E]">
            {job.issueTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2.5 text-sm text-[#4B5563]">
            <span className="font-medium text-[#252B35]">
              Ticket ID: {job.ticketId}
            </span>
            <span className="h-4 w-px bg-[#C9C1B4]" aria-hidden="true" />
            <JobStatusBadge status={job.status} />
            <span className="h-4 w-px bg-[#C9C1B4]" aria-hidden="true" />
            <PriorityBadge priority={job.priority} />
            <span className="h-4 w-px bg-[#C9C1B4]" aria-hidden="true" />
            <span className="text-[#252B35]">{job.propertyName}</span>
            {job.unitName && (
              <>
                <span className="h-4 w-px bg-[#C9C1B4]" aria-hidden="true" />
                <span className="text-[#252B35]">{job.unitName}</span>
              </>
            )}
          </div>
        </div>

        <PermissionGate permission="maintenance:write">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              asChild
              variant="outline"
              className="h-10 rounded-lg border-[#DCD6CC] bg-white px-4 text-sm font-medium text-[#102541] hover:bg-[#FAF8F4]"
            >
              <Link href={`/maintenance/${job.id}/assign`}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {job.assignee ? "Reassign" : "Assign Contractor / Staff"}
              </Link>
            </Button>
            {job.invoiceRequired && (
              <Button
                asChild
                className="h-10 rounded-lg bg-[#B8955C] px-4 text-sm font-medium text-white hover:bg-[#A6834B]"
              >
                <Link href={`/maintenance/${job.id}/invoice`}>
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                  {job.invoiceSubmitted ? "Update Invoice" : "Attach Contractor Invoice"}
                </Link>
              </Button>
            )}
          </div>
        </PermissionGate>
      </div>

      {/* Mandatory Separated Workflow Milestones Card (Req #10) */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#111827]">
            <ShieldCheck className="h-5 w-5 text-[#102541]" aria-hidden="true" />
            <h2 className="text-sm font-bold">
              Work Completion, Invoice Submission &amp; Final Sign-Off
            </h2>
          </div>
          {job.status !== "Completed" && (
            <PermissionGate permission="maintenance:write">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4B5563] cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.invoiceRequired}
                  onChange={(e) => toggleInvoiceRequired(job.id, e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#102541] cursor-pointer"
                />
                Invoice required for this job
              </label>
            </PermissionGate>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Step A: Work Completion */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                  A. Work Completion
                </span>
                {job.workCompleted ? (
                  <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                    Work Completed
                  </span>
                ) : job.workStartedAt ? (
                  <span className="rounded-full bg-[#D97706]/15 px-2 py-0.5 text-[11px] font-semibold text-[#D97706]">
                    In Progress
                  </span>
                ) : (
                  <span className="rounded-full bg-[#E5E7EB] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563]">
                    Not Finished
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4B5563]">
                {job.workCompleted
                  ? `Confirmed on ${job.workCompletedAt} by ${job.workCompletedBy}.`
                  : "Confirm when physical repair work has been finished on site."}
              </p>
            </div>

            {job.status !== "Completed" && !job.workCompleted && (
              <PermissionGate permission="maintenance:write">
                <div className="flex flex-wrap items-center gap-2">
                  {!job.workStartedAt && job.assignee && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void startWork(job.id);
                        toast.success("Work started — job moved to In Progress");
                      }}
                      className="h-8 border-[#D97706]/40 bg-white text-xs text-[#D97706] hover:bg-[#FEF3C7]"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Start Work
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={!job.assignee}
                    onClick={() => setWorkCompleteConfirmOpen(true)}
                    className="h-8 bg-[#102541] text-xs text-white hover:bg-[#19355B]"
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark Work Completed
                  </Button>
                </div>
              </PermissionGate>
            )}
          </div>

          {/* Step B: Invoice Submission (Separate from Work Completion & Final Completion) */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                  B. Invoice Submission
                </span>
                {!job.invoiceRequired ? (
                  <span className="rounded-full bg-[#E5E7EB] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563]">
                    Not Required
                  </span>
                ) : job.invoiceSubmitted ? (
                  <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                    Invoice Submitted
                  </span>
                ) : (
                  <span className="rounded-full bg-[#EA580C]/15 px-2 py-0.5 text-[11px] font-semibold text-[#EA580C]">
                    Awaiting Invoice
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4B5563]">
                {!job.invoiceRequired
                  ? "No external contractor invoice is required for this job."
                  : job.invoiceSubmitted && job.invoice
                    ? `Invoice ${job.invoice.invoiceNumber} (${formatCurrencyGbp(job.invoice.finalAmount)}) submitted ${job.invoice.submittedAt}. Does not auto-complete job.`
                    : "Upload contractor invoice separately. Uploading an invoice will not automatically mark the job Completed."}
              </p>
            </div>

            {job.invoiceRequired && job.status !== "Completed" && (
              <PermissionGate permission="maintenance:write">
                <div>
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="h-8 border-[#102541]/30 bg-white text-xs text-[#102541] hover:bg-[#F3F4F6]"
                  >
                    <Link href={`/maintenance/${job.id}/invoice`}>
                      <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                      {job.invoiceSubmitted ? "Replace Invoice" : "Submit Invoice"}
                    </Link>
                  </Button>
                </div>
              </PermissionGate>
            )}
          </div>

          {/* Step C: Final Job Completion */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAF8F4] p-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                  C. Final Completion
                </span>
                {job.status === "Completed" ? (
                  <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                    Completed
                  </span>
                ) : (
                  <span className="rounded-full bg-[#2563EB]/10 px-2 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                    {canCompleteFinal ? "Ready to Close" : "Checks Pending"}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4B5563]">
                {job.status === "Completed"
                  ? `Closed on ${job.finalCompletedAt} by ${job.finalCompletedBy}.`
                  : !job.workCompleted
                    ? "Confirm work completion first."
                    : job.invoiceRequired && !job.invoiceSubmitted
                      ? "Submit the required contractor invoice before marking Completed."
                      : "All required checks satisfied. Confirm final closure."}
              </p>
            </div>

            {job.status !== "Completed" && (
              <PermissionGate permission="maintenance:write">
                <div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canCompleteFinal}
                    onClick={() => setFinalCompleteConfirmOpen(true)}
                    className="h-8 bg-[#16A34A] text-xs text-white hover:bg-[#15803D] disabled:bg-[#CBD5E1]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark Job Completed
                  </Button>
                </div>
              </PermissionGate>
            )}
          </div>
        </div>
      </section>

      {/* Main 2-Column Content Grid matching Screenshot 3 */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column: Job Details + Photos & Documents */}
        <div className="space-y-5 lg:col-span-7">
          {/* Job Details Card */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2.5 text-[#111827]">
              <FileText className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-sm font-bold">Job Details</h2>
            </div>
            <dl className="divide-y divide-[#EEF0F4] text-sm">
              <DetailRow label="Issue Title" value={job.issueTitle} />
              <div className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-start">
                <dt className="shrink-0 font-medium text-[#1E242E]">Issue Description</dt>
                <dd className="max-w-md text-[#4B5563] sm:text-right">
                  {job.issueDescription}
                </dd>
              </div>
              <DetailRow label="Source" value={job.source} />
              <DetailRow label="Reported Date" value={job.reportedAt} />
            </dl>
          </section>

          {/* Separate Before Photos & After Photos + Contractor Invoice Card (Req #6) */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 text-[#111827]">
              <ImageIcon className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-sm font-bold">Photos &amp; Documents</h2>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:divide-x md:divide-[#EEF0F4]">
              {/* Before Photos */}
              <PhotoCategorySection
                title="Before Photos"
                inputId="upload-before-photos"
                emptyLabel="No before photos yet"
                photos={job.beforePhotos}
                canUpload={canWrite}
                onUpload={(files) => handlePhotoUpload("before", files)}
                onPreview={setPreviewPhoto}
              />

              {/* After Photos */}
              <div className="md:pl-5">
                <PhotoCategorySection
                  title="After Photos"
                  inputId="upload-after-photos"
                  emptyLabel="No after photos yet"
                  photos={job.afterPhotos}
                  canUpload={canWrite}
                  onUpload={(files) => handlePhotoUpload("after", files)}
                  onPreview={setPreviewPhoto}
                />
              </div>
            </div>

            {/* Contractor Invoice Attachment Box */}
            <div className="space-y-2.5 border-t border-[#EEF0F4] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#1E242E]">
                  Contractor Invoice
                </h3>
                {job.invoiceSubmitted && (
                  <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#16A34A]">
                    Invoice Submitted
                  </span>
                )}
              </div>

              {job.invoice ? (
                <div className="flex flex-col gap-3 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-0.5 text-xs">
                    <p className="text-sm font-semibold text-[#111827]">
                      {job.invoice.documentName}
                    </p>
                    <p className="text-[#4B5563]">
                      Invoice #{job.invoice.invoiceNumber} · Date: {job.invoice.invoiceDate}{" "}
                      · Final Amount:{" "}
                      <strong className="text-[#111827]">
                        {formatCurrencyGbp(job.invoice.finalAmount)}
                      </strong>
                    </p>
                    <p className="text-[#6B7280]">
                      Submitted {job.invoice.submittedAt} by {job.invoice.submittedBy}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        job.invoice &&
                        setPreviewInvoice({
                          name: job.invoice.documentName,
                          category: "Contractor Invoice",
                          fileSize: job.invoice.fileSize,
                          subtitle: `${job.ticketId} · ${job.invoice.invoiceNumber}`,
                          metadata: [
                            { label: "Ticket ID", value: job.ticketId },
                            { label: "Invoice Number", value: job.invoice.invoiceNumber },
                            { label: "Invoice Date", value: job.invoice.invoiceDate },
                            {
                              label: "Final Amount",
                              value: formatCurrencyGbp(job.invoice.finalAmount),
                            },
                            {
                              label: "Estimated Cost",
                              value: formatCurrencyGbp(job.estimatedCost),
                            },
                            { label: "Who Pays", value: job.paymentResponsibility },
                          ],
                        })
                      }
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (!job.invoice) return;
                        triggerMockPdfDownload(
                          job.invoice.documentName,
                          `Contractor Invoice ${job.invoice.invoiceNumber}`,
                          [
                            `Ticket ID: ${job.ticketId}`,
                            `Property: ${job.unitName ? `${job.propertyName} / ${job.unitName}` : job.propertyName}`,
                            `Invoice Date: ${job.invoice.invoiceDate}`,
                            `Estimated Cost: ${formatCurrencyGbp(job.estimatedCost)}`,
                            `Final Invoice Amount: ${formatCurrencyGbp(job.invoice.finalAmount)}`,
                            `Who Pays: ${job.paymentResponsibility}`,
                          ]
                        );
                        toast.success(`Downloaded ${job.invoice.documentName} (Mock preview)`);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download
                    </Button>
                  </div>
                </div>
              ) : (
                <PermissionGate
                  permission="maintenance:write"
                  fallback={
                    <div className="rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-5 text-center text-xs text-[#64748B]">
                      No contractor invoice attached yet.
                    </div>
                  }
                >
                  <Link
                    href={`/maintenance/${job.id}/invoice`}
                    className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-white px-4 py-6 text-center transition-colors hover:bg-[#FAF8F4]"
                  >
                    <div className="flex items-center gap-3">
                      <CloudUpload className="h-6 w-6 text-[#1E242E]" aria-hidden="true" />
                      <div className="text-left">
                        <p className="text-sm font-semibold text-[#1E242E]">
                          Attach Contractor Invoice or{" "}
                          <span className="underline">Upload</span>
                        </p>
                        <p className="text-xs text-[#6B7280]">
                          PDF, JPG or PNG (Max 20 MB) — opens invoice attachment form
                        </p>
                      </div>
                    </div>
                  </Link>
                </PermissionGate>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Property & Assignment + Cost & Payment + 7-Stage Timeline + Activity History */}
        <div className="space-y-5 lg:col-span-5">
          {/* Property & Assignment Card */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Home className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-sm font-bold">Property &amp; Assignment</h2>
              </div>
              <PermissionGate permission="maintenance:write">
                <Link
                  href={`/maintenance/${job.id}/assign`}
                  className="text-xs font-semibold text-[#102541] underline underline-offset-4 hover:text-[#B8955C]"
                >
                  {job.assignee ? "Reassign" : "Assign"}
                </Link>
              </PermissionGate>
            </div>

            <dl className="divide-y divide-[#EEF0F4] text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="font-medium text-[#1E242E]">Property</dt>
                <dd className="text-right">
                  <SafePropertyLink
                    reference={{
                      propertyName: job.propertyName,
                      postcode: job.postcode,
                    }}
                    showUnlinkedBadge
                    className="font-medium text-[#102541] hover:underline"
                    unresolvedClassName="justify-end font-medium text-[#252B35]"
                  >
                    {job.propertyName}
                  </SafePropertyLink>
                </dd>
              </div>
              {job.unitName && <DetailRow label="Unit" value={job.unitName} />}
              <DetailRow label="Branch" value={job.branch} />
              <DetailRow
                label="Assigned To"
                value={getAssigneeDisplayName(job.assignee)}
              />
              <DetailRow
                label="Estimated Cost"
                value={formatCurrencyGbp(job.estimatedCost)}
              />
            </dl>

            {job.assignee && (
              <div className="pt-1">
                <AssigneeProfileCard assignee={job.assignee} compact />
              </div>
            )}
          </section>

          {/* Cost & Payment Comparison Card (Mandatory Req #7 & #8) */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5 text-[#111827]">
              <Coins className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-sm font-bold">Cost &amp; Payment</h2>
            </div>

            <CostComparisonPanel
              estimatedCost={job.estimatedCost}
              finalInvoiceAmount={job.invoice ? job.invoice.finalAmount : null}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF0F4] pt-3 text-sm">
              <label htmlFor="jd-who-pays" className="font-medium text-[#1E242E]">
                Who Pays
              </label>
              <div className="flex items-center gap-2">
                <PaymentResponsibilityBadge responsibility={whoPaysDraft} />
                <PermissionGate permission="maintenance:write">
                  <select
                    id="jd-who-pays"
                    value={whoPaysDraft}
                    onChange={(e) =>
                      setWhoPaysOverride({
                        jobId: job.id,
                        value: e.target.value as PaymentResponsibility,
                      })
                    }
                    className="h-8 rounded-md border border-[#DCD6CC] bg-white px-2 text-xs text-[#252B35] focus:border-[#102541] focus:outline-none"
                  >
                    <option value="Agency">Agency</option>
                    <option value="Landlord Deduction">Landlord Deduction</option>
                    <option value="Tenant">Tenant</option>
                  </select>
                </PermissionGate>
              </div>
            </div>
          </section>

          {/* 7-Stage Status Progression Timeline (Mandatory Req #5) */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 text-[#111827]">
              <Clock className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-sm font-bold">Status Progression Timeline</h2>
            </div>

            <ol className="relative space-y-0">
              {timelineStages.map((stage, idx) => {
                const isLast = idx === timelineStages.length - 1;
                return (
                  <li
                    key={stage.key}
                    className={cn(
                      "relative pb-4 pl-7",
                      isLast && "pb-0"
                    )}
                  >
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute left-[5px] top-4 bottom-0 w-px",
                          stage.state === "completed" ? "bg-[#16A34A]" : "bg-[#CBD5E1]"
                        )}
                      />
                    )}

                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute left-0 top-1 h-3 w-3 rounded-full",
                        stage.state === "completed" && "bg-[#16A34A]",
                        stage.state === "current" &&
                          "border-2 border-[#2563EB] bg-white ring-2 ring-[#2563EB]/20",
                        stage.state === "pending" &&
                          "border-2 border-[#94A3B8] bg-white",
                        stage.state === "skipped" &&
                          "border-2 border-dashed border-[#94A3B8] bg-[#F1F5F9]"
                      )}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p
                        className={cn(
                          "text-sm font-semibold",
                          stage.state === "pending" || stage.state === "skipped"
                            ? "text-[#6B7280]"
                            : "text-[#111827]"
                        )}
                      >
                        {stage.label}
                      </p>
                      {stage.state === "current" && (
                        <span className="rounded bg-[#2563EB]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#2563EB]">
                          Current Stage
                        </span>
                      )}
                      {stage.state === "skipped" && (
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                          Not Required
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 text-xs text-[#6B7280]">{stage.detail}</p>

                    {stage.state === "completed" && stage.timestamp && (
                      <p className="mt-0.5 text-[11px] font-medium text-[#4B5563]">
                        {stage.timestamp}
                        {stage.actor ? ` · ${stage.actor}` : ""}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          {/* Chronological Activity History */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-[#111827]">Activity History</h2>
            <ul className="divide-y divide-[#EEF0F4] text-xs">
              {[...job.activityHistory].reverse().map((event) => (
                <li key={event.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1E242E]">{event.title}</span>
                    <span className="shrink-0 text-[#6B7280]">{event.timestamp}</span>
                  </div>
                  <p className="mt-0.5 text-[#4B5563]">{event.description}</p>
                  <p className="mt-0.5 text-[11px] text-[#8A8F98]">By {event.actor}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Bottom Footer Actions */}
      <div className="flex items-center justify-end gap-3 pt-1">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/maintenance")}
          className="h-10 rounded-lg border-[#DCD6CC] bg-white px-5 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
        >
          Back to Maintenance Jobs
        </Button>
        <PermissionGate permission="maintenance:write">
          <Button
            type="button"
            onClick={handleSaveChanges}
            className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            Save Changes
          </Button>
        </PermissionGate>
      </div>

      {/* Photo Preview Lightbox Dialog */}
      <Dialog
        open={previewPhoto !== null}
        onOpenChange={(open) => !open && setPreviewPhoto(null)}
      >
        <DialogContent className="max-w-lg">
          {previewPhoto && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="rounded bg-[#102541]/10 px-2 py-0.5 text-xs font-semibold uppercase text-[#102541]">
                    {previewPhoto.category === "before" ? "Before Photo" : "After Photo"}
                  </span>
                  <span className="truncate">{previewPhoto.name}</span>
                </DialogTitle>
                <DialogDescription>
                  Uploaded {previewPhoto.uploadedAt} by {previewPhoto.uploadedBy}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-xl border border-[#E5E0D8] bg-[#F7F8FA]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewPhoto.url}
                  alt={previewPhoto.name}
                  className="max-h-[360px] w-full object-contain"
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPreviewPhoto(null)}>
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Invoice Document Preview */}
      <DocumentPreviewDialog
        document={previewInvoice}
        onOpenChange={(open) => !open && setPreviewInvoice(null)}
      />

      {/* Confirm Work Completion Dialog */}
      <ConfirmDialog
        open={workCompleteConfirmOpen}
        onOpenChange={setWorkCompleteConfirmOpen}
        title="Confirm Maintenance Work Completed"
        description={
          job.invoiceRequired && !job.invoiceSubmitted
            ? `Confirm physical repair work for ${job.ticketId} is finished? Because an invoice is required, the job will move to Awaiting Invoice and will NOT be marked Completed until the invoice is submitted and verified.`
            : `Confirm physical repair work for ${job.ticketId} is finished? You can then perform Final Job Completion sign-off.`
        }
        confirmLabel="Confirm Work Completed"
        onConfirm={handleConfirmWorkCompleted}
      />

      {/* Confirm Final Job Completion Dialog */}
      <ConfirmDialog
        open={finalCompleteConfirmOpen}
        onOpenChange={setFinalCompleteConfirmOpen}
        title="Confirm Final Job Completion"
        description={`Mark maintenance job ${job.ticketId} (${job.issueTitle}) as Completed? All required work completion and invoice checks have been verified.`}
        confirmLabel="Mark Completed"
        onConfirm={handleConfirmFinalComplete}
      />
      </div>
    </RoleGuard>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="font-medium text-[#1E242E]">{label}</dt>
      <dd className="text-right text-[#4B5563]">{value}</dd>
    </div>
  );
}

function PhotoCategorySection({
  title,
  inputId,
  emptyLabel,
  photos,
  canUpload,
  onUpload,
  onPreview,
}: {
  title: string;
  inputId: string;
  emptyLabel: string;
  photos: MaintenancePhotoItem[];
  canUpload: boolean;
  onUpload: (files: FileList | null) => void;
  onPreview: (photo: MaintenancePhotoItem) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#1E242E]">
          {title} ({photos.length})
        </h3>
        {canUpload && (
          <label
            htmlFor={inputId}
            className="inline-flex items-center gap-1 rounded-md border border-[#DCD6CC] bg-white px-2.5 py-1 text-xs font-medium text-[#102541] transition-colors hover:bg-[#FAF8F4] cursor-pointer"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            Upload
            <input
              id={inputId}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                onUpload(e.target.files);
                e.target.value = "";
              }}
              className="sr-only"
            />
          </label>
        )}
      </div>

      {photos.length === 0 ? (
        canUpload ? (
          <label
            htmlFor={inputId}
            className="flex min-h-[126px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-6 text-center transition-colors hover:bg-[#F4EFE6] cursor-pointer"
          >
            <ImageIcon className="h-6 w-6 text-[#8A8F98]" aria-hidden="true" />
            <p className="mt-1.5 text-xs font-medium text-[#4B5563]">{emptyLabel}</p>
            <p className="mt-0.5 text-[11px] text-[#8A8F98]">Click to upload images</p>
          </label>
        ) : (
          <div className="flex min-h-[126px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-6 text-center">
            <ImageIcon className="h-6 w-6 text-[#8A8F98]" aria-hidden="true" />
            <p className="mt-1.5 text-xs font-medium text-[#4B5563]">{emptyLabel}</p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {photos.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => onPreview(photo)}
              className="group relative overflow-hidden rounded-lg border border-[#E5E0D8] bg-[#F7F8FA] text-left transition-shadow hover:shadow-sm cursor-pointer"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.url}
                alt={photo.name}
                className="h-24 w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <div className="border-t border-[#EEF0F4] bg-white px-2 py-1.5">
                <p className="truncate text-[11px] font-medium text-[#1E242E]">
                  {photo.name}
                </p>
                <p className="truncate text-[10px] text-[#6B7280]">{photo.uploadedAt}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  LandlordDocumentRecord,
  LandlordVerificationDocSlot,
} from "@/features/landlords/data/landlords-module-data";

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export interface StagedVerificationFile {
  file: File;
  previewUrl: string;
  fileSize: string;
}

export type VerificationDocumentsDraftMap = Partial<
  Record<LandlordVerificationDocSlot, StagedVerificationFile>
>;

function formatVerificationFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function validateVerificationFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasValidMime = !file.type || ACCEPTED_MIME_TYPES.has(file.type);
  if (!hasValidExt || !hasValidMime) {
    return "Unsupported file format. Please upload a PDF, JPG, PNG, or WEBP file.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "File exceeds the 20 MB maximum size limit.";
  }
  return null;
}

const SLOT_DESCRIPTIONS: Record<LandlordVerificationDocSlot, string> = {
  "Landlord ID": "Passport, UK driving licence, or approved photo ID.",
  "Proof of Ownership": "Land Registry title deed, mortgage statement, or transfer deed.",
  "PEP Search": "Politically Exposed Person screening check result.",
  "Sanctions Search": "UK / HM Treasury sanctions screening check result.",
};

interface VerificationDocumentsSectionProps {
  title: string;
  subtitle?: string;
  slots: readonly LandlordVerificationDocSlot[];
  mode: "add" | "edit";
  stagedFiles: VerificationDocumentsDraftMap;
  existingBySlot?: Partial<Record<LandlordVerificationDocSlot, LandlordDocumentRecord>>;
  removedSlots?: Partial<Record<LandlordVerificationDocSlot, boolean>>;
  canUpload?: boolean;
  canRemove?: boolean;
  onSelectFile: (slot: LandlordVerificationDocSlot, staged: StagedVerificationFile) => void;
  onClearStagedFile: (slot: LandlordVerificationDocSlot) => void;
  onMarkRemoveExisting?: (slot: LandlordVerificationDocSlot) => void;
  onUndoRemoveExisting?: (slot: LandlordVerificationDocSlot) => void;
  onViewExisting?: (doc: LandlordDocumentRecord) => void;
  onDownloadExisting?: (doc: LandlordDocumentRecord) => void;
  /** Optional header extra content (e.g. Linked Landlord selector in Private Tenancies). */
  headerExtra?: React.ReactNode;
  className?: string;
}

export function VerificationDocumentsSection({
  title,
  subtitle = "Supported formats: PDF, JPG, PNG, WEBP (max 20 MB). Uploads are optional unless required by branch policy.",
  slots,
  mode,
  stagedFiles,
  existingBySlot = {},
  removedSlots = {},
  canUpload = true,
  canRemove = true,
  onSelectFile,
  onClearStagedFile,
  onMarkRemoveExisting,
  onUndoRemoveExisting,
  onViewExisting,
  onDownloadExisting,
  headerExtra,
  className,
}: VerificationDocumentsSectionProps) {
  const inputRefs = useRef<
    Partial<Record<LandlordVerificationDocSlot, HTMLInputElement | null>>
  >({});
  const [slotErrors, setSlotErrors] = useState<
    Partial<Record<LandlordVerificationDocSlot, string>>
  >({});

  const completedCount = slots.filter((slot) => {
    const staged = stagedFiles[slot];
    const existing = existingBySlot[slot];
    const isRemoved = Boolean(removedSlots[slot]);
    return Boolean(staged || (existing && !isRemoved));
  }).length;

  const handleFileChange = (slot: LandlordVerificationDocSlot, file: File | null) => {
    if (!file) return;
    const error = validateVerificationFile(file);
    if (error) {
      setSlotErrors((prev) => ({ ...prev, [slot]: error }));
      return;
    }
    setSlotErrors((prev) => ({ ...prev, [slot]: undefined }));

    const previous = stagedFiles[slot];
    if (previous?.previewUrl) {
      URL.revokeObjectURL(previous.previewUrl);
    }

    const previewUrl = URL.createObjectURL(file);
    onSelectFile(slot, {
      file,
      previewUrl,
      fileSize: formatVerificationFileSize(file.size),
    });
  };

  const triggerFileInput = (slot: LandlordVerificationDocSlot) => {
    const el = inputRefs.current[slot];
    if (!el) return;
    el.value = "";
    el.click();
  };

  const handleDownloadStaged = (staged: StagedVerificationFile) => {
    const link = document.createElement("a");
    link.href = staged.previewUrl;
    link.download = staged.file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleViewStaged = (staged: StagedVerificationFile) => {
    window.open(staged.previewUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section
      className={cn(
        "space-y-4 rounded-xl border border-[#E5E0D8] bg-white p-5 shadow-xs",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <ShieldCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-[#B8955C]"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-bold text-[#102541]">{title}</h2>
            <p className="mt-0.5 text-xs text-[#6B7280]">{subtitle}</p>
          </div>
        </div>
        <span className="inline-flex items-center rounded-full border border-[#E5E0D8] bg-[#FAF8F4] px-2.5 py-0.5 text-xs font-semibold text-[#102541]">
          {completedCount} of {slots.length} uploaded
        </span>
      </div>

      {headerExtra}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {slots.map((slot) => {
          const staged = stagedFiles[slot];
          const existing = existingBySlot[slot];
          const isRemoved = Boolean(removedSlots[slot]);
          const slotError = slotErrors[slot];
          const hasActiveDocument = Boolean(staged || (existing && !isRemoved));

          let statusBadge: React.ReactNode;
          if (staged && existing && !isRemoved) {
            statusBadge = (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                Replacing on save
              </span>
            );
          } else if (staged) {
            statusBadge = (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
                <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                {mode === "add" ? "Ready to upload" : "Uploading on save"}
              </span>
            );
          } else if (existing && isRemoved) {
            statusBadge = (
              <span className="inline-flex items-center rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                Will be removed on save
              </span>
            );
          } else if (existing) {
            statusBadge = (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
                <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                Uploaded
              </span>
            );
          } else {
            statusBadge = (
              <span className="inline-flex items-center rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-medium text-[#64748B]">
                Not uploaded
              </span>
            );
          }

          return (
            <div
              key={slot}
              className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4]/50 p-3.5"
            >
              <input
                ref={(el) => {
                  inputRefs.current[slot] = el;
                }}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label={`Upload ${slot}`}
                onChange={(e) => handleFileChange(slot, e.target.files?.[0] ?? null)}
              />

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-sm font-bold text-[#102541]">{slot}</span>
                  {statusBadge}
                </div>
                <p className="text-[11px] text-[#6B7280]">{SLOT_DESCRIPTIONS[slot]}</p>

                {staged ? (
                  <div className="flex items-center gap-1.5 rounded-md border border-[#E5E0D8] bg-white px-2.5 py-1.5 text-xs text-[#252B35]">
                    <FileText
                      className="h-3.5 w-3.5 shrink-0 text-[#B8955C]"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium" title={staged.file.name}>
                      {staged.file.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#6B7280]">
                      ({staged.fileSize})
                    </span>
                  </div>
                ) : existing && !isRemoved ? (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-[#E5E0D8] bg-white px-2.5 py-1.5 text-xs text-[#252B35]">
                    <FileText
                      className="h-3.5 w-3.5 shrink-0 text-[#B8955C]"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium" title={existing.name}>
                      {existing.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#6B7280]">
                      · {existing.fileSize ?? "PDF"} · {existing.uploadedDate}
                    </span>
                  </div>
                ) : existing && isRemoved ? (
                  <p className="text-xs text-[#991B1B] line-through">{existing.name}</p>
                ) : (
                  <p className="text-xs italic text-[#8A8F98]">No document uploaded yet</p>
                )}

                {slotError && <p className="text-xs font-medium text-red-600">{slotError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {/* View / Download */}
                {staged && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleViewStaged(staged)}
                      className="h-7 px-2 text-[11px]"
                      title={`View ${slot}`}
                    >
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      View
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadStaged(staged)}
                      className="h-7 px-2 text-[11px]"
                      title={`Download ${slot}`}
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      Download
                    </Button>
                  </>
                )}

                {!staged && existing && !isRemoved && (
                  <>
                    {onViewExisting && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onViewExisting(existing)}
                        className="h-7 px-2 text-[11px]"
                        title={`View ${existing.name}`}
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        View
                      </Button>
                    )}
                    {onDownloadExisting && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onDownloadExisting(existing)}
                        className="h-7 px-2 text-[11px]"
                        title={`Download ${existing.name}`}
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        Download
                      </Button>
                    )}
                  </>
                )}

                {/* Upload / Replace */}
                {canUpload && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => triggerFileInput(slot)}
                    className={cn(
                      "h-7 px-2.5 text-[11px] font-semibold",
                      !hasActiveDocument &&
                        "border-[#DCD6CC] bg-white text-[#102541] hover:border-[#B8955C] hover:bg-[#FAF8F4]"
                    )}
                  >
                    {hasActiveDocument ? (
                      <>
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Replace
                      </>
                    ) : (
                      <>
                        <Upload className="h-3 w-3 text-[#B8955C]" aria-hidden="true" />
                        Upload
                      </>
                    )}
                  </Button>
                )}

                {/* Remove / Undo */}
                {staged && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      URL.revokeObjectURL(staged.previewUrl);
                      onClearStagedFile(slot);
                    }}
                    className="h-7 border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50"
                    aria-label={`Remove ${slot}`}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Remove
                  </Button>
                )}

                {!staged && existing && !isRemoved && canRemove && onMarkRemoveExisting && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onMarkRemoveExisting(slot)}
                    className="h-7 border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50"
                    aria-label={`Remove ${slot}`}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Remove
                  </Button>
                )}

                {!staged && existing && isRemoved && onUndoRemoveExisting && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onUndoRemoveExisting(slot)}
                    className="h-7 px-2 text-[11px]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Undo
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {IS_MOCK_MODE && (
        <p className="text-[11px] text-[#6B7280]">
          Frontend session mode: uploaded verification documents remain linked to the landlord and
          associated tenancies during this session. Permanent file storage connects via{" "}
          <code>/api/v1/files</code> in API mode.
        </p>
      )}
    </section>
  );
}

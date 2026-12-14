"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/utils";
import type { DocumentFile } from "@/types/entities";
import {
  PROPERTY_DOCUMENT_SLOTS,
  type CanonicalDocumentRecord,
  type PropertyDocumentSlot,
} from "@/types/property-architecture";

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB (matches /api/v1/files MAX_PDF_BYTES)

export interface StagedSlotFile {
  file: File;
  previewUrl: string;
  fileSize: string;
  fileType: DocumentFile["fileType"];
}

export type PropertyDocumentsDraftMap = Partial<Record<PropertyDocumentSlot, StagedSlotFile>>;

export function formatSlotFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function inferSlotFileType(fileName: string): DocumentFile["fileType"] {
  const ext = fileName.split(".").pop()?.toUpperCase();
  if (ext === "JPG" || ext === "JPEG" || ext === "PNG" || ext === "WEBP") {
    return "JPG";
  }
  return "PDF";
}

function validatePropertyDocFile(file: File): string | null {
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

interface PropertyDocumentsSectionProps {
  mode: "add" | "edit";
  /** Newly staged uploads keyed by document slot. */
  stagedFiles: PropertyDocumentsDraftMap;
  /** Existing saved documents on the property keyed by slot (Edit mode). */
  existingBySlot?: Partial<Record<PropertyDocumentSlot, CanonicalDocumentRecord>>;
  /** Slots whose existing document is marked for removal on save (Edit mode). */
  removedSlots?: Partial<Record<PropertyDocumentSlot, boolean>>;
  /** Whether the user can upload/replace documents. Defaults to true. */
  canUpload?: boolean;
  /** Whether the user can remove existing documents. Defaults to true. */
  canRemove?: boolean;
  onSelectFile: (slot: PropertyDocumentSlot, staged: StagedSlotFile) => void;
  onClearStagedFile: (slot: PropertyDocumentSlot) => void;
  onMarkRemoveExisting?: (slot: PropertyDocumentSlot) => void;
  onUndoRemoveExisting?: (slot: PropertyDocumentSlot) => void;
  onViewExisting?: (doc: CanonicalDocumentRecord) => void;
  onDownloadExisting?: (doc: CanonicalDocumentRecord) => void;
}

export function PropertyDocumentsSection({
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
}: PropertyDocumentsSectionProps) {
  const inputRefs = useRef<Partial<Record<PropertyDocumentSlot, HTMLInputElement | null>>>({});
  const [slotErrors, setSlotErrors] = useState<Partial<Record<PropertyDocumentSlot, string>>>({});

  const uploadedCount = PROPERTY_DOCUMENT_SLOTS.filter((slot) => {
    const staged = stagedFiles[slot];
    const existing = existingBySlot[slot];
    const isRemoved = Boolean(removedSlots[slot]);
    return Boolean(staged || (existing && !isRemoved));
  }).length;

  const handleFileChange = (slot: PropertyDocumentSlot, file: File | null) => {
    if (!file) return;
    const error = validatePropertyDocFile(file);
    if (error) {
      setSlotErrors((prev) => ({ ...prev, [slot]: error }));
      return;
    }
    setSlotErrors((prev) => ({ ...prev, [slot]: undefined }));

    // Revoke previous object URL if replacing a staged file
    const previous = stagedFiles[slot];
    if (previous?.previewUrl) {
      URL.revokeObjectURL(previous.previewUrl);
    }

    const previewUrl = URL.createObjectURL(file);
    onSelectFile(slot, {
      file,
      previewUrl,
      fileSize: formatSlotFileSize(file.size),
      fileType: inferSlotFileType(file.name),
    });
  };

  const triggerFileInput = (slot: PropertyDocumentSlot) => {
    const el = inputRefs.current[slot];
    if (!el) return;
    el.value = "";
    el.click();
  };

  const handleDownloadStaged = (staged: StagedSlotFile) => {
    const link = document.createElement("a");
    link.href = staged.previewUrl;
    link.download = staged.file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleViewStaged = (staged: StagedSlotFile) => {
    window.open(staged.previewUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section
      aria-labelledby="property-documents-section-heading"
      className="space-y-3 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4]/70 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3
            id="property-documents-section-heading"
            className="text-sm font-bold text-[#102541]"
          >
            Property Documents
          </h3>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            All four certificates are optional — you can save the property without uploading any
            documents. Supported formats: PDF, JPG, PNG, WEBP (max 20 MB).
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-[#E5E0D8] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#102541]">
          {uploadedCount} of {PROPERTY_DOCUMENT_SLOTS.length} attached
        </span>
      </div>

      <div className="space-y-2.5">
        {PROPERTY_DOCUMENT_SLOTS.map((slot) => {
          const staged = stagedFiles[slot];
          const existing = existingBySlot[slot];
          const isRemoved = Boolean(removedSlots[slot]);
          const slotError = slotErrors[slot];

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
                Not uploaded (Optional)
              </span>
            );
          }

          const hasActiveDocument = Boolean(staged || (existing && !isRemoved));

          return (
            <div
              key={slot}
              className="rounded-lg border border-[#E5E0D8] bg-white px-3.5 py-3 shadow-2xs"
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

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#102541]">{slot}</span>
                    {statusBadge}
                  </div>

                  {staged ? (
                    <div className="flex items-center gap-1.5 text-xs text-[#252B35]">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#B8955C]" aria-hidden="true" />
                      <span className="truncate font-medium" title={staged.file.name}>
                        {staged.file.name}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#6B7280]">
                        ({staged.fileSize})
                      </span>
                    </div>
                  ) : existing && !isRemoved ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#252B35]">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#B8955C]" aria-hidden="true" />
                      <span className="truncate font-medium" title={existing.name}>
                        {existing.name}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#6B7280]">
                        · {existing.fileSize} · Uploaded {formatDate(existing.uploadedAt)}
                      </span>
                    </div>
                  ) : existing && isRemoved ? (
                    <p className="text-xs text-[#991B1B] line-through">{existing.name}</p>
                  ) : (
                    <p className="text-[11px] text-[#6B7280]">No file attached</p>
                  )}

                  {slotError && <p className="text-xs font-medium text-red-600">{slotError}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {/* View / Download for existing or staged documents */}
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

                  {/* Upload or Replace control */}
                  {canUpload && (
                    <Button
                      type="button"
                      variant={hasActiveDocument ? "outline" : "secondary"}
                      size="sm"
                      onClick={() => triggerFileInput(slot)}
                      className={cn(
                        "h-7 px-2.5 text-[11px] font-semibold",
                        !hasActiveDocument &&
                          "border border-[#DCD6CC] bg-[#FAF8F4] text-[#102541] hover:border-[#B8955C] hover:bg-[#F5EFE4]"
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

                  {/* Remove / Undo Remove controls */}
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
            </div>
          );
        })}
      </div>

      {IS_MOCK_MODE && (
        <p className="text-[11px] text-[#6B7280]">
          Frontend session mode: documents remain associated with this property across views during
          the active session. Permanent file storage activates via <code>/api/v1/files</code> when
          connected to the backend API.
        </p>
      )}
    </section>
  );
}

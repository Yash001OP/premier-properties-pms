"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  CloudUpload,
  Download,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { TenantDocumentRecord } from "@/features/tenants/data/tenants-module-data";

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export interface StagedTenancyAgreementFile {
  file: File;
  previewUrl: string;
  fileSize: string;
}

function formatAgreementSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateAgreementFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasValidMime = !file.type || ACCEPTED_MIME_TYPES.has(file.type);
  if (!hasValidExt || !hasValidMime) {
    return "Unsupported file format. Upload a PDF, JPG, PNG, or WEBP file.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "File exceeds the 20 MB maximum upload size.";
  }
  return null;
}

interface TenancyAgreementUploadProps {
  mode: "add" | "edit";
  inputId?: string;
  stagedFile: StagedTenancyAgreementFile | null;
  existingDoc?: TenantDocumentRecord | null;
  markedForRemoval?: boolean;
  canUpload?: boolean;
  canRemove?: boolean;
  onSelectFile: (staged: StagedTenancyAgreementFile) => void;
  onClearStagedFile: () => void;
  onMarkRemoveExisting?: () => void;
  onUndoRemoveExisting?: () => void;
  onPreviewExisting?: (doc: TenantDocumentRecord) => void;
  onDownloadExisting?: (doc: TenantDocumentRecord) => void;
}

export function TenancyAgreementUpload({
  mode,
  inputId = "upload-tenancy-agreement",
  stagedFile,
  existingDoc = null,
  markedForRemoval = false,
  canUpload = true,
  canRemove = true,
  onSelectFile,
  onClearStagedFile,
  onMarkRemoveExisting,
  onUndoRemoveExisting,
  onPreviewExisting,
  onDownloadExisting,
}: TenancyAgreementUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasActiveFile = Boolean(stagedFile || (existingDoc && !markedForRemoval));

  const processFile = (file: File | null) => {
    if (!file) return;
    const validationError = validateAgreementFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    if (stagedFile?.previewUrl) {
      URL.revokeObjectURL(stagedFile.previewUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    onSelectFile({
      file,
      previewUrl,
      fileSize: formatAgreementSize(file.size),
    });
  };

  const triggerBrowse = () => {
    if (!inputRef.current) return;
    inputRef.current.value = "";
    inputRef.current.click();
  };

  const handlePreviewStaged = (staged: StagedTenancyAgreementFile) => {
    window.open(staged.previewUrl, "_blank", "noopener,noreferrer");
  };

  const handleDownloadStaged = (staged: StagedTenancyAgreementFile) => {
    const link = document.createElement("a");
    link.href = staged.previewUrl;
    link.download = staged.file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  let statusBadge: React.ReactNode;
  if (stagedFile && existingDoc && !markedForRemoval) {
    statusBadge = (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
        <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
        Replacing on save
      </span>
    );
  } else if (stagedFile) {
    statusBadge = (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
        {mode === "add" ? "Tenancy Agreement attached" : "Uploading on save"}
      </span>
    );
  } else if (existingDoc && markedForRemoval) {
    statusBadge = (
      <span className="inline-flex items-center rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
        Will be removed on save
      </span>
    );
  } else if (existingDoc) {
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-[#1E242E]">Tenancy Agreement</h3>
          <span className="rounded bg-[#102541]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#102541]">
            Agreement
          </span>
        </div>
        {statusBadge}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Upload Tenancy Agreement"
        onChange={(e) => {
          processFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />

      {canUpload && !hasActiveFile && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            processFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className={cn(
            "flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
            dragging
              ? "border-[#102541] bg-[#F4F6F9]"
              : "border-[#C9C1B4] bg-white hover:bg-[#FAF8F4]"
          )}
        >
          <CloudUpload
            className="mb-2 h-8 w-8 text-[#B8955C]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className="text-xs font-medium text-[#252B35]">
            Drag and drop the signed or draft Tenancy Agreement here
          </p>
          <p className="mt-1 text-[11px] text-[#8A8F98]">
            PDF, JPG, PNG, or WEBP (Max 20 MB)
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={triggerBrowse}
            className="mt-3 h-8 border-[#102541]/25 bg-[#FAF8F4] px-4 text-xs font-semibold text-[#102541] hover:border-[#B8955C] hover:bg-[#F5EFE4]"
          >
            Browse
          </Button>
        </div>
      )}

      {/* Active Staged or Existing Agreement Card */}
      {stagedFile && (
        <div className="space-y-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-3.5">
          <div className="flex items-start gap-2.5">
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-[#B8955C]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-[#102541]" title={stagedFile.file.name}>
                {stagedFile.file.name}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                Tenancy Agreement · {stagedFile.fileSize}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handlePreviewStaged(stagedFile)}
              className="h-7 bg-white px-2.5 text-[11px]"
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              Preview
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleDownloadStaged(stagedFile)}
              className="h-7 bg-white px-2.5 text-[11px]"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Download
            </Button>
            {canUpload && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={triggerBrowse}
                className="h-7 bg-white px-2.5 text-[11px]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Replace
              </Button>
            )}
            {canRemove && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  URL.revokeObjectURL(stagedFile.previewUrl);
                  onClearStagedFile();
                }}
                className="h-7 border-red-200 bg-white px-2.5 text-[11px] text-red-700 hover:bg-red-50"
                aria-label="Remove Tenancy Agreement"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Remove
              </Button>
            )}
          </div>
        </div>
      )}

      {!stagedFile && existingDoc && !markedForRemoval && (
        <div className="space-y-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-3.5">
          <div className="flex items-start gap-2.5">
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-[#B8955C]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-[#102541]" title={existingDoc.name}>
                {existingDoc.name}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                Tenancy Agreement · {existingDoc.fileSize ?? "PDF"} · Uploaded{" "}
                {existingDoc.uploadedDate}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onPreviewExisting && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPreviewExisting(existingDoc)}
                className="h-7 bg-white px-2.5 text-[11px]"
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                Preview
              </Button>
            )}
            {onDownloadExisting && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onDownloadExisting(existingDoc)}
                className="h-7 bg-white px-2.5 text-[11px]"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Download
              </Button>
            )}
            {canUpload && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={triggerBrowse}
                className="h-7 bg-white px-2.5 text-[11px]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Replace
              </Button>
            )}
            {canRemove && onMarkRemoveExisting && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onMarkRemoveExisting}
                className="h-7 border-red-200 bg-white px-2.5 text-[11px] text-red-700 hover:bg-red-50"
                aria-label="Remove Tenancy Agreement"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Remove
              </Button>
            )}
          </div>
        </div>
      )}

      {!stagedFile && existingDoc && markedForRemoval && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs">
          <span className="truncate text-red-700 line-through">{existingDoc.name}</span>
          {onUndoRemoveExisting && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onUndoRemoveExisting}
              className="h-7 bg-white px-2.5 text-[11px]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Undo
            </Button>
          )}
        </div>
      )}

      {error && <p className="text-xs font-medium text-red-600">{error}</p>}

      {IS_MOCK_MODE && (
        <p className="text-[11px] text-[#6B7280]">
          Frontend session mode: agreement persists across views in this session; backend storage
          connects via <code>/api/v1/files</code> in API mode.
        </p>
      )}
    </div>
  );
}

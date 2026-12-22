"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Download,
  Eye,
  FileText,
  Lock,
  Paperclip,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/state-views";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { useLandlordsStore } from "@/features/landlords/context/landlords-store-context";
import {
  LANDLORD_DOCUMENT_CATEGORIES,
  type LandlordDocumentCategory,
  type LandlordDocumentRecord,
} from "@/features/landlords/data/landlords-module-data";

const ACCEPTED_EXTS = [".pdf", ".jpg", ".jpeg", ".png", ".docx", ".csv"];
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LandlordDocumentsView({ landlordId }: { landlordId: string }) {
  const { getLandlordById, uploadLandlordDocument } = useLandlordsStore();
  const landlord = getLandlordById(landlordId);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);

  // Upload panel state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadCategory, setUploadCategory] = useState<"" | LandlordDocumentCategory>("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const documents = useMemo(() => landlord?.documents ?? [], [landlord?.documents]);

  const filteredDocuments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter !== "All" && doc.category !== categoryFilter) {
        return false;
      }
      if (query) {
        const hay = `${doc.name} ${doc.category} ${doc.uploadedBy} ${doc.notes ?? ""}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [documents, searchQuery, categoryFilter]);

  if (!landlord) return null;

  const handleOpenPreview = (doc: LandlordDocumentRecord) => {
    if (doc.previewUrl) {
      window.open(doc.previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: doc.name,
      category: doc.category,
      fileSize: doc.fileSize,
      subtitle: `${landlord.profile.fullName} (${landlord.landlordCode})`,
      metadata: [
        { label: "Document Name", value: doc.name },
        { label: "Category", value: doc.category },
        { label: "Uploaded Date", value: doc.uploadedDate },
        { label: "Uploaded By", value: doc.uploadedBy },
        { label: "Access Level", value: doc.access },
        ...(doc.notes ? [{ label: "Notes", value: doc.notes }] : []),
      ],
    });
  };

  const handleDownload = (doc: LandlordDocumentRecord) => {
    if (doc.previewUrl) {
      const link = document.createElement("a");
      link.href = doc.previewUrl;
      link.download = doc.name;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloaded ${doc.name}`);
      return;
    }
    triggerMockPdfDownload(doc.name, doc.name, [
      `Landlord: ${landlord.profile.fullName} (${landlord.landlordCode})`,
      `Category: ${doc.category}`,
      `Uploaded Date: ${doc.uploadedDate}`,
      `Uploaded By: ${doc.uploadedBy}`,
      `Access: ${doc.access}`,
      ...(doc.notes ? [`Notes: ${doc.notes}`] : []),
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const handleFilePicked = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_EXTS.some((ext) => lower.endsWith(ext))) {
      setUploadError("Unsupported format. Accepted formats: PDF, JPG, PNG, DOCX, CSV.");
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("File exceeds the 20 MB maximum size limit.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);

    if (!uploadCategory) {
      setUploadError("Please select a document category.");
      return;
    }
    if (!selectedFile) {
      setUploadError("Please choose a file to upload.");
      return;
    }

    const fileToUpload = selectedFile;
    const categoryToUpload = uploadCategory;
    const notesToSave = notes;

    setUploadProgress(35);
    window.setTimeout(() => setUploadProgress(80), 180);
    window.setTimeout(() => {
      uploadLandlordDocument(landlord.id, {
        name: fileToUpload.name,
        category: categoryToUpload,
        fileSize: formatFileSize(fileToUpload.size),
        notes: notesToSave,
        file: fileToUpload,
        previewUrl: fileToUpload.type.startsWith("image/")
          ? URL.createObjectURL(fileToUpload)
          : null,
      });
      setUploadProgress(100);
      toast.success(`Uploaded ${fileToUpload.name}`);
      window.setTimeout(() => {
        setUploadProgress(null);
        setSelectedFile(null);
        setUploadCategory("");
        setNotes("");
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }, 220);
    }, 360);
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
      {/* Left Card: Documents Table */}
      <section className="space-y-4 rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs xl:col-span-8">
        <div>
          <div className="flex items-center gap-2.5 text-[#111827]">
            <FileText className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-base font-bold">Documents</h2>
          </div>
          <p className="mt-1 text-sm text-[#6B7280]">
            Files linked to this landlord record.
          </p>
        </div>

        {/* Search & Category Filter Row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search documents by name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Documents by name"
              className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
            />
          </div>

          <select
            aria-label="Filter documents by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] sm:w-[200px] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
          >
            <option value="All">Filter by Category</option>
            {LANDLORD_DOCUMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {/* Table */}
        {filteredDocuments.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="No documents found"
            description="Upload a document using the panel on the right or clear your active filters."
            action={
              searchQuery || categoryFilter !== "All" ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("All");
                  }}
                >
                  Clear Filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#EEF0F4]">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#E8EDF3] bg-[#F7F8FA] text-[#111827]">
                  <th className="px-3.5 py-3 font-semibold">Document Name</th>
                  <th className="px-3 py-3 text-center font-semibold">Category</th>
                  <th className="px-3 py-3 text-center font-semibold">Uploaded Date</th>
                  <th className="px-3 py-3 text-center font-semibold">Uploaded By</th>
                  <th className="px-3 py-3 text-center font-semibold">Access</th>
                  <th className="px-3 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {filteredDocuments.map((doc) => (
                  <tr key={doc.id} className="transition-colors hover:bg-[#FAF8F4]">
                    <td className="px-3.5 py-3.5 font-medium text-[#1E242E] break-all sm:break-normal">
                      {doc.name}
                    </td>
                    <td className="px-3 py-3.5 text-center text-[#252B35]">
                      {doc.category}
                    </td>
                    <td className="px-3 py-3.5 text-center whitespace-nowrap text-[#252B35]">
                      {doc.uploadedDate}
                    </td>
                    <td className="px-3 py-3.5 text-center whitespace-nowrap text-[#252B35]">
                      {doc.uploadedBy}
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <span className="inline-flex items-center gap-1 font-medium text-[#252B35]">
                        {doc.access === "Confidential" && (
                          <Lock
                            className="h-3 w-3 text-[#92400E]"
                            aria-hidden="true"
                          />
                        )}
                        {doc.access}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center justify-center gap-2 whitespace-nowrap text-xs font-medium text-[#4B5563]">
                        <button
                          type="button"
                          onClick={() => handleOpenPreview(doc)}
                          className="inline-flex items-center gap-1 transition-colors hover:text-[#102541] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </button>
                        <span className="text-[#CBD5E1]" aria-hidden="true">
                          |
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDownload(doc)}
                          className="inline-flex items-center gap-1 transition-colors hover:text-[#102541] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Right Card: Upload Document Panel */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs xl:col-span-4">
        <div className="mb-4 flex items-center gap-2.5 text-[#111827]">
          <Upload className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
          <h2 className="text-base font-bold">Upload Document</h2>
        </div>

        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="ll-upload-category"
              className="block text-sm font-semibold text-[#1E242E]"
            >
              Document Category
            </label>
            <select
              id="ll-upload-category"
              value={uploadCategory}
              onChange={(e) =>
                setUploadCategory(e.target.value as "" | LandlordDocumentCategory)
              }
              className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
            >
              <option value="">Select Category</option>
              {LANDLORD_DOCUMENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-sm font-semibold text-[#1E242E]">
              Choose File
            </span>
            <div className="flex h-10 w-full overflow-hidden rounded-lg border border-[#DCD6CC] bg-white">
              <input
                ref={fileInputRef}
                id="ll-upload-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.docx,.csv"
                onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <label
                htmlFor="ll-upload-file"
                className="inline-flex shrink-0 items-center gap-1.5 border-r border-[#DCD6CC] bg-[#E8EDF3] px-3 text-xs font-medium text-[#252B35] transition-colors hover:bg-[#DCE3EC] cursor-pointer"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                Choose File
              </label>
              <span className="flex flex-1 items-center truncate px-3 text-xs text-[#6B7280]">
                {selectedFile ? selectedFile.name : "No file chosen"}
              </span>
            </div>
            <p className="text-[11px] italic leading-relaxed text-[#6B7280]">
              Accepted Formats: PDF, JPG, PNG, DOCX, CSV.
              <br />
              Maximum Size: 20 MB per file
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="ll-upload-notes"
              className="block text-sm font-semibold text-[#1E242E]"
            >
              Notes <span className="font-normal text-[#6B7280]">(optional)</span>
            </label>
            <textarea
              id="ll-upload-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Enter note about this document...."
              className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
            />
          </div>

          {uploadProgress !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-[#4B5563]">
                <span>Uploading document...</span>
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

          {uploadError && (
            <p className="text-xs font-medium text-red-600">{uploadError}</p>
          )}

          <Button
            type="submit"
            disabled={uploadProgress !== null}
            className="h-11 w-full rounded-lg bg-[#102541] text-sm font-medium text-white hover:bg-[#19355B]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload Document
          </Button>
        </form>
      </section>

      {/* Reusable Document Preview Modal */}
      <DocumentPreviewDialog
        document={previewDoc}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
      />
    </div>
  );
}

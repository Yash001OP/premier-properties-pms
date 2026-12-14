"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Building2,
  ChevronLeft,
  ClipboardList,
  CloudUpload,
  Coins,
  FileText,
  Home,
  Paperclip,
  Tag,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RoleGuard } from "@/components/shared/role-guard";
import { usePermissions } from "@/hooks/use-permissions";
import { AssigneeProfileCard } from "@/features/maintenance/components/maintenance-badges";
import { useMaintenanceStore } from "@/features/maintenance/context/maintenance-store-context";
import {
  CONTRACTORS_DIRECTORY,
  INTERNAL_STAFF_DIRECTORY,
  MAINTENANCE_PROPERTIES,
  type MaintenanceAssignee,
  type MaintenanceAssigneeType,
  type MaintenancePriority,
  type MaintenanceSource,
  type PaymentResponsibility,
} from "@/features/maintenance/data/maintenance-module-data";
import { cn } from "@/lib/utils";

const createJobSchema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  issueTitle: z.string().trim().min(3, "Issue title must be at least 3 characters"),
  issueDescription: z
    .string()
    .trim()
    .min(10, "Please describe the maintenance issue (min 10 characters)"),
  priority: z.enum(["Emergency", "Urgent", "Routine"]),
  source: z.enum(["Tenant Portal", "Inspection", "Staff"]),
  assignType: z.enum(["Contractor", "Internal Staff"]),
  assigneeId: z.string().optional(),
  estimatedCost: z
    .string()
    .optional()
    .refine(
      (val) => !val || (!Number.isNaN(Number(val)) && Number(val) >= 0),
      "Enter a valid non-negative estimated cost"
    ),
  paymentResponsibility: z.enum(["Agency", "Landlord Deduction", "Tenant"]),
  invoiceRequired: z.boolean(),
});

type CreateJobFormValues = z.infer<typeof createJobSchema>;

interface StagedBeforeFile {
  id: string;
  name: string;
  url: string;
  isImage: boolean;
}

const ACCEPTED_EXTS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function CreateJobView() {
  const router = useRouter();
  const { can } = usePermissions();
  const { createJob } = useMaintenanceStore();
  const [stagedFiles, setStagedFiles] = useState<StagedBeforeFile[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileCounterRef = useRef(0);

  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateJobFormValues>({
    resolver: zodResolver(createJobSchema),
    defaultValues: {
      propertyId: "",
      issueTitle: "",
      issueDescription: "",
      priority: "Urgent",
      source: "Staff",
      assignType: "Contractor",
      assigneeId: "",
      estimatedCost: "",
      paymentResponsibility: "Landlord Deduction",
      invoiceRequired: true,
    },
  });

  const selectedPropertyId = useWatch({ control, name: "propertyId" }) ?? "";
  const selectedPriority = useWatch({ control, name: "priority" }) ?? "Urgent";
  const selectedSource = useWatch({ control, name: "source" }) ?? "Staff";
  const selectedAssignType = useWatch({ control, name: "assignType" }) ?? "Contractor";
  const selectedAssigneeId = useWatch({ control, name: "assigneeId" }) ?? "";
  const selectedWhoPays =
    useWatch({ control, name: "paymentResponsibility" }) ?? "Landlord Deduction";
  const invoiceRequired = useWatch({ control, name: "invoiceRequired" }) ?? true;

  const selectedProperty = useMemo(
    () => MAINTENANCE_PROPERTIES.find((p) => p.propertyId === selectedPropertyId) ?? null,
    [selectedPropertyId]
  );

  const assigneeOptions: MaintenanceAssignee[] = useMemo(
    () =>
      selectedAssignType === "Contractor"
        ? CONTRACTORS_DIRECTORY
        : INTERNAL_STAFF_DIRECTORY,
    [selectedAssignType]
  );

  const selectedAssignee = useMemo(
    () => assigneeOptions.find((a) => a.id === selectedAssigneeId) ?? null,
    [assigneeOptions, selectedAssigneeId]
  );

  const handlePropertyChange = (nextPropertyId: string) => {
    setValue("propertyId", nextPropertyId, { shouldValidate: true });
  };

  const handleAssignTypeChange = (nextType: MaintenanceAssigneeType) => {
    setValue("assignType", nextType);
    setValue("assigneeId", "");
    setValue("invoiceRequired", nextType === "Contractor");
  };

  const handleFilesAdded = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const added: StagedBeforeFile[] = [];

    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (!ACCEPTED_EXTS.some((ext) => lower.endsWith(ext))) {
        setUploadError(`Unsupported file "${file.name}". Use PDF, JPG, or PNG.`);
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setUploadError(`"${file.name}" exceeds the 10 MB upload limit.`);
        continue;
      }
      fileCounterRef.current += 1;
      const isImage = lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png");
      added.push({
        id: `create-file-${fileCounterRef.current}`,
        name: file.name,
        url: isImage ? URL.createObjectURL(file) : "/images/maintenance-before-1.svg",
        isImage,
      });
    }

    if (added.length > 0) {
      setStagedFiles((prev) => [...prev, ...added]);
    }
  };

  const onSubmit = (values: CreateJobFormValues) => {
    if (!can("maintenance:write")) return;
    const created = createJob({
      propertyId: values.propertyId,
      issueTitle: values.issueTitle,
      issueDescription: values.issueDescription,
      priority: values.priority as MaintenancePriority,
      source: values.source as MaintenanceSource,
      assignee: selectedAssignee,
      estimatedCost: values.estimatedCost ? Number(values.estimatedCost) : null,
      paymentResponsibility: values.paymentResponsibility as PaymentResponsibility,
      invoiceRequired: values.invoiceRequired,
      beforePhotos: stagedFiles.map((f) => ({ name: f.name, url: f.url })),
    });

    toast.success(`Maintenance job ${created.ticketId} created (Mock preview)`);
    router.push(`/maintenance/${created.id}`);
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

  return (
    <RoleGuard requiredPermission="maintenance:write">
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
        <span className="font-semibold text-[#1E242E]">Create Job</span>
      </nav>

      {/* Heading */}
      <div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#1E242E]">
          Create Maintenance Job
        </h1>
        <p className="mt-0.5 text-sm text-[#6B7280]">
          Log a new maintenance job for a property.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left Column */}
          <div className="space-y-5 lg:col-span-7">
            {/* Card 1: Job Details */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Home className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Job Details</h2>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cj-property"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Property *
                </label>
                <select
                  id="cj-property"
                  value={selectedPropertyId}
                  onChange={(e) => handlePropertyChange(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select Property</option>
                  {MAINTENANCE_PROPERTIES.map((prop) => (
                    <option key={prop.propertyId} value={prop.propertyId}>
                      {prop.propertyName}, {prop.postcode} ({prop.branch})
                    </option>
                  ))}
                </select>
                {errors.propertyId && (
                  <p className="text-xs text-red-600">{errors.propertyId.message}</p>
                )}
              </div>

              {/* Selected Property Address & Summary Strip */}
              {selectedProperty && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-2.5 text-xs text-[#252B35]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#102541]">
                    <Building2 className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
                    {selectedProperty.propertyName}, {selectedProperty.postcode}
                  </span>
                  <span>Branch: {selectedProperty.branch}</span>
                  <span>Type: {selectedProperty.propertyType}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="cj-title"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Issue Title *
                </label>
                <input
                  id="cj-title"
                  type="text"
                  placeholder="Enter a short title"
                  {...register("issueTitle")}
                  className={inputClass}
                />
                {errors.issueTitle && (
                  <p className="text-xs text-red-600">{errors.issueTitle.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cj-description"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Issue Description *
                </label>
                <textarea
                  id="cj-description"
                  rows={3}
                  placeholder="Describe the maintenance issue"
                  {...register("issueDescription")}
                  className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
                />
                {errors.issueDescription && (
                  <p className="text-xs text-red-600">
                    {errors.issueDescription.message}
                  </p>
                )}
              </div>
            </section>

            {/* Card 2: Classification (Consistent Priority Hex Colours) */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <ClipboardList className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Classification</h2>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:divide-x md:divide-[#EEF0F4]">
                {/* Priority */}
                <div className="space-y-2">
                  <span className="block text-sm font-semibold text-[#1E242E]">
                    Priority *
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        {
                          value: "Emergency",
                          active:
                            "border-[#DC2626] bg-[#DC2626]/12 text-[#DC2626] ring-1 ring-[#DC2626]/30",
                          idle: "border-[#DC2626]/25 bg-[#DC2626]/5 text-[#DC2626]",
                          dot: "border-[#DC2626] bg-[#DC2626]",
                        },
                        {
                          value: "Urgent",
                          active:
                            "border-[#D97706] bg-[#D97706]/12 text-[#D97706] ring-1 ring-[#D97706]/30",
                          idle: "border-[#D97706]/25 bg-[#D97706]/5 text-[#D97706]",
                          dot: "border-[#D97706] bg-[#D97706]",
                        },
                        {
                          value: "Routine",
                          active:
                            "border-[#16A34A] bg-[#16A34A]/12 text-[#16A34A] ring-1 ring-[#16A34A]/30",
                          idle: "border-[#16A34A]/25 bg-[#16A34A]/5 text-[#16A34A]",
                          dot: "border-[#16A34A] bg-[#16A34A]",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = selectedPriority === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setValue("priority", opt.value, { shouldValidate: true })
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer",
                            active ? opt.active : opt.idle
                          )}
                        >
                          <span
                            className={cn(
                              "h-2.5 w-2.5 rounded-full border-2",
                              active ? opt.dot : "border-current bg-white"
                            )}
                            aria-hidden="true"
                          />
                          {opt.value}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Source */}
                <div className="space-y-2 md:pl-5">
                  <span className="block text-sm font-semibold text-[#1E242E]">
                    Source *
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {(["Tenant Portal", "Inspection", "Staff"] as const).map((src) => {
                      const active = selectedSource === src;
                      return (
                        <button
                          key={src}
                          type="button"
                          onClick={() =>
                            setValue("source", src, { shouldValidate: true })
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                            active
                              ? "border-[#102541] bg-[#102541]/8 text-[#102541] font-semibold"
                              : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                          )}
                        >
                          <span
                            className={cn(
                              "h-2.5 w-2.5 rounded-full border-2",
                              active
                                ? "border-[#102541] bg-[#102541]"
                                : "border-[#6B7280] bg-white"
                            )}
                            aria-hidden="true"
                          />
                          {src}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Card 3: Media & References (Before Photos) */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-3">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Paperclip className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Media &amp; References</h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:divide-x sm:divide-[#EEF0F4]">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#252B35]">
                    Before Photos / Supporting Files
                  </p>
                  <label
                    htmlFor="cj-media-upload"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFilesAdded(e.dataTransfer.files);
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-white px-4 py-6 text-center transition-colors hover:bg-[#FAF8F4] cursor-pointer"
                  >
                    <input
                      id="cj-media-upload"
                      type="file"
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => {
                        handleFilesAdded(e.target.files);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                    <div className="flex items-center gap-2.5">
                      <CloudUpload className="h-6 w-6 text-[#1E242E]" aria-hidden="true" />
                      <div className="text-left">
                        <p className="text-xs font-semibold text-[#1E242E]">
                          Drag &amp; Drop Files or <span className="underline">Browse</span>
                        </p>
                        <p className="text-[11px] text-[#6B7280]">
                          PDF, JPG or PNG (Max 10 MB)
                        </p>
                      </div>
                    </div>
                  </label>
                  {uploadError && (
                    <p className="text-xs font-medium text-red-600">{uploadError}</p>
                  )}
                </div>

                <div className="space-y-2 sm:pl-4">
                  <p className="text-xs font-semibold text-[#252B35]">
                    Attached Files ({stagedFiles.length})
                  </p>
                  {stagedFiles.length === 0 ? (
                    <p className="rounded-lg border border-[#EEF0F4] bg-[#FAF8F4] px-3 py-4 text-center text-xs text-[#6B7280]">
                      Uploaded images will be categorised as Before Photos on the job.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {stagedFiles.map((file) => (
                        <li
                          key={file.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText
                              className="h-4 w-4 shrink-0 text-[#DC2626]"
                              aria-hidden="true"
                            />
                            <span className="truncate font-medium text-[#1E242E]">
                              {file.name}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${file.name}`}
                            onClick={() =>
                              setStagedFiles((prev) =>
                                prev.filter((item) => item.id !== file.id)
                              )
                            }
                            className="text-[#6B7280] hover:text-red-600 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Right Column */}
          <div className="space-y-5 lg:col-span-5">
            {/* Ticket Information */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-3">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Tag className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Ticket Information</h2>
              </div>
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-[#1E242E]">
                  Ticket ID
                </span>
                <div className="flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] px-3 text-sm text-[#6B7280]">
                  Auto-generated after saving
                </div>
              </div>
            </section>

            {/* Assignment */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Users className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Assignment</h2>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#1E242E]">
                  Assign Type
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {(["Contractor", "Internal Staff"] as const).map((type) => {
                    const active = selectedAssignType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => handleAssignTypeChange(type)}
                        className={cn(
                          "inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer",
                          active
                            ? "border-[#B8955C] bg-[#B8955C]/15 text-[#1E242E]"
                            : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                        )}
                      >
                        <span
                          className={cn(
                            "h-3 w-3 rounded-full border-2",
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

              <div className="space-y-1.5">
                <label
                  htmlFor="cj-assign-to"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Assign To
                </label>
                <select
                  id="cj-assign-to"
                  {...register("assigneeId")}
                  className={inputClass}
                >
                  <option value="">Leave Unassigned (New / Reported)</option>
                  {assigneeOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.assigneeType === "Contractor"
                        ? `${item.companyName} — ${item.contractorType}`
                        : `${item.employeeName} — ${item.jobRole}`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Smart Assignee Info Card (Mandatory Req #4) */}
              {selectedAssignee && (
                <AssigneeProfileCard assignee={selectedAssignee} compact />
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="cj-est-cost"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Estimated Cost
                </label>
                <div className="flex h-10 w-full overflow-hidden rounded-lg border border-[#DCD6CC] bg-white focus-within:border-[#102541] focus-within:ring-2 focus-within:ring-[#102541]/15">
                  <span className="flex w-11 shrink-0 items-center justify-center border-r border-[#DCD6CC] bg-[#F3F4F6] text-sm font-semibold text-[#252B35]">
                    £
                  </span>
                  <input
                    id="cj-est-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Enter estimated cost"
                    {...register("estimatedCost")}
                    className="h-full flex-1 px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:outline-none"
                  />
                </div>
                {errors.estimatedCost && (
                  <p className="text-xs text-red-600">{errors.estimatedCost.message}</p>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#EEF0F4] bg-[#FAF8F4] px-3 py-2.5 text-xs text-[#252B35] cursor-pointer">
                <input
                  type="checkbox"
                  checked={invoiceRequired}
                  onChange={(e) => setValue("invoiceRequired", e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#102541] cursor-pointer"
                />
                <span>
                  <strong className="block text-[#1E242E]">
                    Contractor invoice required before final completion
                  </strong>
                  Uncheck for internal staff jobs that do not require an external invoice.
                </span>
              </label>
            </section>

            {/* Cost & Payment (Who Pays?) */}
            <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-3">
              <div className="flex items-center gap-2.5 text-[#111827]">
                <Coins className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
                <h2 className="text-base font-bold">Cost &amp; Payment</h2>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#1E242E]">
                  Who Pays? *
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(["Agency", "Landlord Deduction", "Tenant"] as const).map((payer) => {
                    const active = selectedWhoPays === payer;
                    return (
                      <button
                        key={payer}
                        type="button"
                        onClick={() =>
                          setValue("paymentResponsibility", payer, {
                            shouldValidate: true,
                          })
                        }
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer",
                          active
                            ? "border-[#102541] bg-[#102541]/8 text-[#102541] font-semibold"
                            : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                        )}
                      >
                        <span
                          className={cn(
                            "h-2.5 w-2.5 rounded-full border-2",
                            active
                              ? "border-[#102541] bg-[#102541]"
                              : "border-[#6B7280] bg-white"
                          )}
                          aria-hidden="true"
                        />
                        {payer}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/maintenance")}
            className="h-10 rounded-lg border-[#DCD6CC] bg-white px-5 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            {isSubmitting ? "Creating..." : "Create Job"}
          </Button>
        </div>
      </form>
      </div>
    </RoleGuard>
  );
}

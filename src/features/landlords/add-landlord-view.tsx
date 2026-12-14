"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ChevronLeft,
  Eye,
  EyeOff,
  Landmark,
  Lock,
  MapPin,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLandlordsStore } from "@/features/landlords/context/landlords-store-context";
import {
  VerificationDocumentsSection,
  type VerificationDocumentsDraftMap,
} from "@/features/landlords/components/verification-documents-section";
import { LANDLORD_VERIFICATION_SLOTS } from "@/features/landlords/data/landlords-module-data";

const addLandlordSchema = z
  .object({
    landlordType: z.enum(["Individual", "Company"]),
    fullName: z.string().trim().min(2, "Enter full name or company name"),
    companyRegistrationNumber: z.string().optional(),
    primaryContactName: z.string().optional(),
    email: z.string().trim().email("Enter a valid email address"),
    phone: z
      .string()
      .trim()
      .min(8, "Enter a valid UK phone number")
      .max(20, "Phone number is too long"),
    addressLine1: z.string().trim().min(3, "Address Line 1 is required"),
    addressLine2: z.string().optional(),
    townCity: z.string().trim().min(2, "Town / City is required"),
    postcode: z
      .string()
      .trim()
      .min(4, "Enter a valid postcode")
      .max(10, "Postcode is too long"),
    accountName: z.string().trim().min(2, "Account name is required"),
    bankName: z.string().trim().min(2, "Bank name is required"),
    sortCode: z
      .string()
      .trim()
      .refine(
        (val) => val.replace(/\D/g, "").length === 6,
        "Sort code must contain 6 digits (e.g. 20-45-12)"
      ),
    accountNumber: z
      .string()
      .trim()
      .refine(
        (val) => /^\d{8}$/.test(val.replace(/\s/g, "")),
        "Account number must be 8 digits"
      ),
  })
  .superRefine((data, ctx) => {
    if (data.landlordType === "Company") {
      if (!data.companyRegistrationNumber?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["companyRegistrationNumber"],
          message: "Company registration number is required",
        });
      }
      if (!data.primaryContactName?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["primaryContactName"],
          message: "Primary contact person is required",
        });
      }
    }
  });

type AddLandlordFormValues = z.infer<typeof addLandlordSchema>;

export function AddLandlordView() {
  const router = useRouter();
  const { addLandlord } = useLandlordsStore();
  const [showSortCode, setShowSortCode] = useState(false);
  const [showAccountNumber, setShowAccountNumber] = useState(false);
  const [verificationDrafts, setVerificationDrafts] =
    useState<VerificationDocumentsDraftMap>({});

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AddLandlordFormValues>({
    resolver: zodResolver(addLandlordSchema),
    defaultValues: {
      landlordType: "Individual",
      fullName: "",
      companyRegistrationNumber: "",
      primaryContactName: "",
      email: "",
      phone: "",
      addressLine1: "",
      addressLine2: "",
      townCity: "",
      postcode: "",
      accountName: "",
      bankName: "",
      sortCode: "",
      accountNumber: "",
    },
  });

  const landlordType = useWatch({ control, name: "landlordType" }) ?? "Individual";

  const onSubmit = (values: AddLandlordFormValues) => {
    const verificationDocuments = LANDLORD_VERIFICATION_SLOTS.flatMap((slot) => {
      const staged = verificationDrafts[slot];
      if (!staged) return [];
      return [
        {
          slot,
          name: staged.file.name,
          fileSize: staged.fileSize,
          previewUrl: staged.previewUrl,
          file: staged.file,
        },
      ];
    });

    const created = addLandlord({
      landlordType: values.landlordType,
      fullName: values.fullName,
      companyRegistrationNumber:
        values.landlordType === "Company"
          ? values.companyRegistrationNumber
          : undefined,
      primaryContactName:
        values.landlordType === "Company" ? values.primaryContactName : undefined,
      email: values.email,
      phone: values.phone,
      addressLine1: values.addressLine1,
      addressLine2: values.addressLine2,
      townCity: values.townCity,
      postcode: values.postcode,
      accountName: values.accountName,
      bankName: values.bankName,
      sortCode: values.sortCode,
      accountNumber: values.accountNumber,
      verificationDocuments,
    });

    const docSuffix =
      verificationDocuments.length > 0
        ? ` with ${verificationDocuments.length} verification document${verificationDocuments.length > 1 ? "s" : ""}`
        : "";
    toast.success(
      `Landlord ${created.profile.fullName} (${created.landlordCode}) saved${docSuffix}`
    );
    router.push(`/landlords/${created.id}`);
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href="/landlords"
          className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Landlords
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <span className="font-semibold text-[#1E242E]">Add Landlord</span>
      </nav>

      {/* Page Header */}
      <div className="flex items-start gap-3">
        <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center text-[#102541]">
          <User className="h-7 w-7 stroke-[1.75]" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#1E242E]">
            Landlords
          </h1>
          <p className="mt-0.5 text-sm text-[#6B7280]">
            Create a landlord record and link properties.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {/* Top 2-Column Row: Landlord Information + Address */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Card 1: Landlord Information */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center gap-2.5 text-[#111827]">
              <User className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-base font-bold">Landlord Information</h2>
            </div>

            <div className="space-y-4">
              {/* Landlord Type Radio Group */}
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#1E242E]">
                  Landlord Type <span className="text-[#1E242E]">*</span>
                </span>
                <div className="flex items-center gap-5">
                  <label className="inline-flex items-center gap-2 text-sm text-[#252B35] cursor-pointer">
                    <input
                      type="radio"
                      value="Individual"
                      {...register("landlordType")}
                      className="h-4 w-4 accent-[#102541] cursor-pointer"
                    />
                    Individual
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm text-[#252B35] cursor-pointer">
                    <input
                      type="radio"
                      value="Company"
                      {...register("landlordType")}
                      className="h-4 w-4 accent-[#102541] cursor-pointer"
                    />
                    Company
                  </label>
                </div>
              </div>

              {/* Full Name / Company Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="ll-full-name"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  {landlordType === "Company"
                    ? "Company Name *"
                    : "Full Name / Company Name *"}
                </label>
                <input
                  id="ll-full-name"
                  type="text"
                  placeholder={
                    landlordType === "Company"
                      ? "Enter registered company name"
                      : "Enter full name or company name"
                  }
                  {...register("fullName")}
                  className={inputClass}
                />
                {errors.fullName && (
                  <p className="text-xs text-red-600">{errors.fullName.message}</p>
                )}
              </div>

              {/* Conditional Company Fields */}
              {landlordType === "Company" && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ll-company-reg"
                      className="block text-sm font-semibold text-[#1E242E]"
                    >
                      Company Reg. Number *
                    </label>
                    <input
                      id="ll-company-reg"
                      type="text"
                      placeholder="e.g. 10849211"
                      {...register("companyRegistrationNumber")}
                      className={inputClass}
                    />
                    {errors.companyRegistrationNumber && (
                      <p className="text-xs text-red-600">
                        {errors.companyRegistrationNumber.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="ll-primary-contact"
                      className="block text-sm font-semibold text-[#1E242E]"
                    >
                      Primary Contact Person *
                    </label>
                    <input
                      id="ll-primary-contact"
                      type="text"
                      placeholder="Enter director or contact name"
                      {...register("primaryContactName")}
                      className={inputClass}
                    />
                    {errors.primaryContactName && (
                      <p className="text-xs text-red-600">
                        {errors.primaryContactName.message}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Email & Phone */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ll-email"
                    className="block text-sm font-semibold text-[#1E242E]"
                  >
                    Email Address *
                  </label>
                  <input
                    id="ll-email"
                    type="email"
                    placeholder="Enter email address"
                    {...register("email")}
                    className={inputClass}
                  />
                  {errors.email && (
                    <p className="text-xs text-red-600">{errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ll-phone"
                    className="block text-sm font-semibold text-[#1E242E]"
                  >
                    Phone Number *
                  </label>
                  <input
                    id="ll-phone"
                    type="tel"
                    placeholder="Enter phone number"
                    {...register("phone")}
                    className={inputClass}
                  />
                  {errors.phone && (
                    <p className="text-xs text-red-600">{errors.phone.message}</p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Address */}
          <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center gap-2.5 text-[#111827]">
              <MapPin className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-base font-bold">Address</h2>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="ll-addr-1"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Address Line 1 *
                </label>
                <input
                  id="ll-addr-1"
                  type="text"
                  placeholder="Enter address line 1"
                  {...register("addressLine1")}
                  className={inputClass}
                />
                {errors.addressLine1 && (
                  <p className="text-xs text-red-600">{errors.addressLine1.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ll-addr-2"
                  className="block text-sm font-semibold text-[#1E242E]"
                >
                  Address Line 2{" "}
                  <span className="font-normal text-[#6B7280]">Optional</span>
                </label>
                <input
                  id="ll-addr-2"
                  type="text"
                  placeholder="Enter address line 2"
                  {...register("addressLine2")}
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ll-town"
                    className="block text-sm font-semibold text-[#1E242E]"
                  >
                    Town / City
                  </label>
                  <input
                    id="ll-town"
                    type="text"
                    placeholder="Enter town or city"
                    {...register("townCity")}
                    className={inputClass}
                  />
                  {errors.townCity && (
                    <p className="text-xs text-red-600">{errors.townCity.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ll-postcode"
                    className="block text-sm font-semibold text-[#1E242E]"
                  >
                    Postcode
                  </label>
                  <input
                    id="ll-postcode"
                    type="text"
                    placeholder="Enter postcode"
                    {...register("postcode")}
                    className={inputClass}
                  />
                  {errors.postcode && (
                    <p className="text-xs text-red-600">{errors.postcode.message}</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Card 3: Bank Details */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[#111827]">
              <Landmark className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-base font-bold">Bank Details (Can be added later)</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FEF3C7] px-2.5 py-1 text-xs font-medium text-[#92400E]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Masked automatically after saving
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="ll-account-name"
                className="block text-sm font-semibold text-[#1E242E]"
              >
                Account Name *
              </label>
              <input
                id="ll-account-name"
                type="text"
                placeholder="Enter account name"
                {...register("accountName")}
                className={inputClass}
              />
              {errors.accountName && (
                <p className="text-xs text-red-600">{errors.accountName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ll-bank-name"
                className="block text-sm font-semibold text-[#1E242E]"
              >
                Bank Name *
              </label>
              <input
                id="ll-bank-name"
                type="text"
                placeholder="Enter bank name"
                {...register("bankName")}
                className={inputClass}
              />
              {errors.bankName && (
                <p className="text-xs text-red-600">{errors.bankName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ll-sort-code"
                className="block text-sm font-semibold text-[#1E242E]"
              >
                Sort Code *
              </label>
              <div className="relative">
                <input
                  id="ll-sort-code"
                  type={showSortCode ? "text" : "password"}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Enter sort code"
                  {...register("sortCode")}
                  className={`${inputClass} pr-9`}
                />
                <button
                  type="button"
                  aria-label={showSortCode ? "Hide sort code" : "Show sort code"}
                  onClick={() => setShowSortCode((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#102541] cursor-pointer"
                >
                  {showSortCode ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.sortCode && (
                <p className="text-xs text-red-600">{errors.sortCode.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ll-account-number"
                className="block text-sm font-semibold text-[#1E242E]"
              >
                Account Number *
              </label>
              <div className="relative">
                <input
                  id="ll-account-number"
                  type={showAccountNumber ? "text" : "password"}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Enter account number"
                  {...register("accountNumber")}
                  className={`${inputClass} pr-9`}
                />
                <button
                  type="button"
                  aria-label={
                    showAccountNumber ? "Hide account number" : "Show account number"
                  }
                  onClick={() => setShowAccountNumber((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#102541] cursor-pointer"
                >
                  {showAccountNumber ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.accountNumber && (
                <p className="text-xs text-red-600">{errors.accountNumber.message}</p>
              )}
            </div>
          </div>
        </section>

        {/* Card 4: Landlord Verification Documents */}
        <VerificationDocumentsSection
          title="Landlord Verification Documents"
          subtitle="Upload KYC, ownership, PEP, and sanctions screening documents (PDF, JPG, PNG, WEBP — max 20 MB). Uploads are optional."
          slots={LANDLORD_VERIFICATION_SLOTS}
          mode="add"
          stagedFiles={verificationDrafts}
          onSelectFile={(slot, staged) =>
            setVerificationDrafts((prev) => ({ ...prev, [slot]: staged }))
          }
          onClearStagedFile={(slot) =>
            setVerificationDrafts((prev) => {
              const next = { ...prev };
              delete next[slot];
              return next;
            })
          }
        />

        {/* Bottom Actions */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/landlords")}
            className="h-10 rounded-lg border-[#DCD6CC] bg-white px-5 text-sm font-medium text-[#252B35] hover:bg-[#FAF8F4]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="h-10 rounded-lg bg-[#102541] px-5 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            {isSubmitting ? "Saving..." : "Save Landlord"}
          </Button>
        </div>
      </form>
    </div>
  );
}

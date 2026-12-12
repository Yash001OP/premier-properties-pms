"use client";

import React from "react";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  Building2,
  ExternalLink,
  FileText,
  Landmark,
  Lock,
  User,
} from "lucide-react";
import { useLandlordsStore } from "@/features/landlords/context/landlords-store-context";
import {
  formatGbp,
  formatLandlordAddress,
} from "@/features/landlords/data/landlords-module-data";

export function LandlordOverviewView({ landlordId }: { landlordId: string }) {
  const { getLandlordById } = useLandlordsStore();
  const landlord = getLandlordById(landlordId);

  if (!landlord) return null;

  const formattedAddress = formatLandlordAddress(landlord.profile.address);

  return (
    <div className="space-y-5">
      {/* Top 2-Column Cards: Landlord Information + Bank Details */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Landlord Information */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2.5 text-[#111827]">
            <User className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Landlord Information</h2>
          </div>
          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <KeyValueRow
              label={
                landlord.profile.landlordType === "Company"
                  ? "Company Name"
                  : "Full Name"
              }
              value={landlord.profile.fullName}
            />
            {landlord.profile.landlordType === "Company" &&
              landlord.profile.companyRegistrationNumber && (
                <KeyValueRow
                  label="Company Reg. No."
                  value={landlord.profile.companyRegistrationNumber}
                />
              )}
            {landlord.profile.landlordType === "Company" &&
              landlord.profile.primaryContactName && (
                <KeyValueRow
                  label="Primary Contact"
                  value={landlord.profile.primaryContactName}
                />
              )}
            <KeyValueRow label="Email" value={landlord.profile.email} />
            <KeyValueRow label="Phone" value={landlord.profile.phone} />
            <KeyValueRow label="Address" value={formattedAddress} />
          </dl>
        </section>

        {/* Bank Details */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 text-[#111827]">
              <Landmark className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
              <h2 className="text-sm font-bold">Bank Details (Can be added later)</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-medium text-[#92400E]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Confidential
            </span>
          </div>
          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <KeyValueRow label="Bank Name" value={landlord.bankDetails.bankName} />
            <KeyValueRow
              label="Account Holder"
              value={landlord.bankDetails.accountHolder}
            />
            <KeyValueRow
              label="Account Number"
              value={landlord.bankDetails.maskedAccountNumber}
            />
            <KeyValueRow
              label="Sort Code"
              value={landlord.bankDetails.maskedSortCode}
            />
          </dl>
        </section>
      </div>

      {/* Middle Full-Width Card: Linked Properties */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2.5 text-[#111827]">
          <Building2 className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
          <h2 className="text-sm font-bold">Linked Properties</h2>
        </div>

        {landlord.linkedProperties.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#DCD6CC] bg-[#FAF8F4] px-4 py-6 text-center text-sm text-[#6B7280]">
            No properties are currently linked to this landlord record.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#EEF0F4]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E8EDF3] bg-[#F7F8FA] text-[#111827]">
                  <th className="px-4 py-3 font-semibold">Property Address</th>
                  <th className="px-4 py-3 text-center font-semibold">Type</th>
                  <th className="px-4 py-3 text-center font-semibold">Branch</th>
                  <th className="px-4 py-3 text-center font-semibold">
                    Guaranteed Rent Agreement
                  </th>
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {landlord.linkedProperties.map((prop) => (
                  <tr
                    key={`${prop.propertyId}-${prop.propertyAddress}`}
                    className="transition-colors hover:bg-[#FAF8F4]"
                  >
                    <td className="px-4 py-3.5 font-medium text-[#1E242E]">
                      {prop.propertyAddress}
                    </td>
                    <td className="px-4 py-3.5 text-center text-[#252B35]">
                      {prop.propertyType}
                    </td>
                    <td className="px-4 py-3.5 text-center text-[#252B35]">
                      {prop.branch}
                    </td>
                    <td className="px-4 py-3.5 text-center font-medium text-[#252B35]">
                      {prop.guaranteedRentStatus}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <SafePropertyLink
                        reference={{ propertyName: prop.propertyAddress }}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] transition-colors hover:text-[#102541]"
                        unresolvedFallback={
                          <span className="inline-flex items-center rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
                            Not linked
                          </span>
                        }
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        View Property
                      </SafePropertyLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom Full-Width Card: Guaranteed Rent Agreement */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2.5 text-[#111827]">
          <FileText className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
          <h2 className="text-sm font-bold">Guaranteed Rent Agreement</h2>
        </div>

        {landlord.guaranteedRentAgreement ? (
          <div className="grid grid-cols-1 gap-4 divide-y divide-[#E5E7EB] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
            <AgreementMetric
              label="Contract Start Date"
              value={landlord.guaranteedRentAgreement.contractStartDate}
              first
            />
            <AgreementMetric
              label="Contract End Date"
              value={landlord.guaranteedRentAgreement.contractEndDate}
            />
            <AgreementMetric
              label="Payout Amount"
              value={formatGbp(landlord.guaranteedRentAgreement.payoutAmount)}
            />
            <AgreementMetric
              label="Payout Frequency"
              value={landlord.guaranteedRentAgreement.payoutFrequency}
            />
            <AgreementMetric
              label="Paid During Void Periods"
              value={landlord.guaranteedRentAgreement.paidDuringVoidPeriods}
            />
          </div>
        ) : (
          <p className="text-sm text-[#6B7280]">
            No active Guaranteed Rent Agreement is linked to this landlord record.
          </p>
        )}
      </section>
    </div>
  );
}

function KeyValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="font-medium text-[#1E242E]">{label}</dt>
      <dd className="text-right text-[#4B5563]">{value}</dd>
    </div>
  );
}

function AgreementMetric({
  label,
  value,
  first = false,
}: {
  label: string;
  value: string;
  first?: boolean;
}) {
  return (
    <div className={first ? "pt-2 lg:pt-0 lg:pr-4" : "pt-3 lg:pt-0 lg:px-5"}>
      <p className="text-xs text-[#6B7280]">{label}</p>
      <p className="mt-1.5 text-sm font-bold text-[#111827]">{value}</p>
    </div>
  );
}

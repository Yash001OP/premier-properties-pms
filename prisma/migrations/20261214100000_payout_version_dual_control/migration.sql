ALTER TABLE "public"."landlord_payouts" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "public"."landlord_payouts" ADD COLUMN "prepared_by_user_id" UUID;

ALTER TABLE "public"."landlord_payouts" ADD CONSTRAINT "landlord_payouts_prepared_by_user_id_fkey" FOREIGN KEY ("prepared_by_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

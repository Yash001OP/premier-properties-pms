ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "drive_folder_id" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "drive_folder_id" TEXT;
ALTER TABLE "landlords" ADD COLUMN IF NOT EXISTS "drive_folder_id" TEXT;

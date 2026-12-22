-- Task 37: SD#8 property_code / unit_ref names, unique keys, and indexes
ALTER TABLE "public"."properties" RENAME COLUMN "code" TO "property_code";
ALTER TABLE "public"."units" RENAME COLUMN "unit_number" TO "unit_ref";

CREATE INDEX "properties_portfolio_status_idx" ON "public"."properties"("portfolio_status");
CREATE INDEX "properties_landlord_id_idx" ON "public"."properties"("landlord_id");
CREATE INDEX "units_property_id_idx" ON "public"."units"("property_id");

-- Task 27: unique (external_source, external_item_id)
DROP INDEX "public"."maintenance_jobs_external_item_id_key";
CREATE UNIQUE INDEX "maintenance_jobs_external_source_external_item_id_key" ON "public"."maintenance_jobs"("external_source", "external_item_id");

-- Task 89: workbook import audit + staging tables
CREATE TYPE "public"."WorkbookImportStatus" AS ENUM ('STAGED', 'PROMOTED', 'FAILED');

CREATE TABLE "public"."workbook_import_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "source_filename" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "imported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "board_row_count" INTEGER NOT NULL DEFAULT 0,
    "update_row_count" INTEGER NOT NULL DEFAULT 0,
    "status" "public"."WorkbookImportStatus" NOT NULL DEFAULT 'STAGED',
    "notes" TEXT,

    CONSTRAINT "workbook_import_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "workbook_import_runs_file_hash_key" ON "public"."workbook_import_runs"("file_hash");
CREATE INDEX "workbook_import_runs_imported_at_idx" ON "public"."workbook_import_runs"("imported_at" DESC);

CREATE TABLE "public"."staging_maintenance_board_rows" (
    "id" UUID NOT NULL,
    "import_run_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "is_header" BOOLEAN NOT NULL DEFAULT false,
    "item_id" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL DEFAULT '',
    "reported_raw" TEXT NOT NULL DEFAULT '',
    "property_addr" TEXT NOT NULL DEFAULT '',
    "landlord_name" TEXT NOT NULL DEFAULT '',
    "contact_email" TEXT NOT NULL DEFAULT '',
    "contact_email_norm" TEXT NOT NULL DEFAULT '',
    "priority_raw" TEXT NOT NULL DEFAULT '',
    "reported_to_ll_raw" TEXT NOT NULL DEFAULT '',
    "quote_raw" TEXT NOT NULL DEFAULT '',
    "signoff_raw" TEXT NOT NULL DEFAULT '',
    "repair_raw" TEXT NOT NULL DEFAULT '',
    "scheduled_raw" TEXT NOT NULL DEFAULT '',
    "organised_raw" TEXT NOT NULL DEFAULT '',
    "completion_date_raw" TEXT NOT NULL DEFAULT '',
    "payment_resp_raw" TEXT NOT NULL DEFAULT '',
    "completion_status_raw" TEXT NOT NULL DEFAULT '',
    "raw_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staging_maintenance_board_rows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "staging_maintenance_board_rows_import_run_id_row_number_key" ON "public"."staging_maintenance_board_rows"("import_run_id", "row_number");
CREATE INDEX "staging_maintenance_board_rows_import_run_id_item_id_idx" ON "public"."staging_maintenance_board_rows"("import_run_id", "item_id");

CREATE TABLE "public"."staging_maintenance_update_rows" (
    "id" UUID NOT NULL,
    "import_run_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "is_header" BOOLEAN NOT NULL DEFAULT false,
    "item_id" TEXT NOT NULL DEFAULT '',
    "post_id" TEXT NOT NULL DEFAULT '',
    "parent_post_id" TEXT NOT NULL DEFAULT '',
    "content_type" TEXT NOT NULL DEFAULT '',
    "author_name" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "likes_count" INTEGER NOT NULL DEFAULT 0,
    "raw_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staging_maintenance_update_rows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "staging_maintenance_update_rows_import_run_id_row_number_key" ON "public"."staging_maintenance_update_rows"("import_run_id", "row_number");
CREATE INDEX "staging_maintenance_update_rows_import_run_id_item_id_idx" ON "public"."staging_maintenance_update_rows"("import_run_id", "item_id");

ALTER TABLE "public"."workbook_import_runs" ADD CONSTRAINT "workbook_import_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."staging_maintenance_board_rows" ADD CONSTRAINT "staging_maintenance_board_rows_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "public"."workbook_import_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."staging_maintenance_update_rows" ADD CONSTRAINT "staging_maintenance_update_rows_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "public"."workbook_import_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "ignored_prefixes" (
    "id" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ignored_prefixes_pkey" PRIMARY KEY ("id"),
    -- Every EPC starts with an empty prefix, so a blank row would silence every gate. This holds for manual SQL too.
    CONSTRAINT "ignored_prefixes_prefix_check" CHECK ("prefix" ~ '^[0-9A-F]+$')
);

-- CreateIndex
CREATE UNIQUE INDEX "ignored_prefixes_prefix_key" ON "ignored_prefixes"("prefix");

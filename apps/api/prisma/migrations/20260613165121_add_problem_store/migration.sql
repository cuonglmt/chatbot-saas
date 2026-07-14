-- CreateTable
CREATE TABLE "problems" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "customer_id" UUID,
    "conversation_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "system" TEXT NOT NULL DEFAULT 'default',
    "category" TEXT NOT NULL DEFAULT 'support',
    "sub_category" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "reference_codes" TEXT[],
    "embedding" vector(768),
    "status" TEXT NOT NULL DEFAULT 'open',
    "ticket_id" UUID,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "occurrence_count" INTEGER NOT NULL DEFAULT 1,
    "reopen_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "problems_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "problems_organization_id_idx" ON "problems"("organization_id");

-- CreateIndex
CREATE INDEX "problems_customer_id_idx" ON "problems"("customer_id");

-- CreateIndex
CREATE INDEX "problems_conversation_id_idx" ON "problems"("conversation_id");

-- CreateIndex
CREATE INDEX "problems_status_idx" ON "problems"("status");

-- CreateIndex
CREATE INDEX "problems_last_seen_at_idx" ON "problems"("last_seen_at");

-- AddForeignKey
ALTER TABLE "problems" ADD CONSTRAINT "problems_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problems" ADD CONSTRAINT "problems_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problems" ADD CONSTRAINT "problems_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "jira_tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

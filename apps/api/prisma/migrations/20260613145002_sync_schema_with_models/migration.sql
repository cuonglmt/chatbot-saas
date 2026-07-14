-- AlterTable
ALTER TABLE "chatwoot_contacts" ADD COLUMN     "customer_id" UUID;

-- AlterTable
ALTER TABLE "chatwoot_conversations" ADD COLUMN     "jira_issue_key" TEXT,
ADD COLUMN     "ticket_created" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ticket_created_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "jira_tickets" ADD COLUMN     "asm_id" UUID,
ADD COLUMN     "customer_id" UUID,
ADD COLUMN     "is_paused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "issue_category" TEXT,
ADD COLUMN     "issue_sub_category" TEXT,
ADD COLUMN     "module" TEXT,
ADD COLUMN     "pending_at" TIMESTAMPTZ,
ADD COLUMN     "sla_breach_at" TIMESTAMPTZ,
ADD COLUMN     "sla_risk" TEXT,
ADD COLUMN     "total_paused_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "knowledge_base" ADD COLUMN     "customer_id" UUID,
ALTER COLUMN "content_type" DROP DEFAULT;

-- AlterTable
ALTER TABLE "knowledge_chunks" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "asm_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "tier" TEXT NOT NULL DEFAULT 'medium',
    "is_vip" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escalations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "escalated_by" UUID,
    "escalated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "reason_detail" TEXT,
    "from_status" TEXT NOT NULL,
    "to_status" TEXT NOT NULL DEFAULT 'escalated',
    "resolved_at" TIMESTAMPTZ,
    "resolved_by" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "escalations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_request_log" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "conversation_id" UUID,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_request_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kb_query_log" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "kb_id" UUID,
    "query" TEXT NOT NULL,
    "results_count" INTEGER NOT NULL DEFAULT 0,
    "top_score" DOUBLE PRECISION,
    "user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kb_query_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_pauses" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "ticket_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "paused_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resumed_at" TIMESTAMPTZ,
    "paused_by" TEXT,

    CONSTRAINT "sla_pauses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customers_organization_id_idx" ON "customers"("organization_id");

-- CreateIndex
CREATE INDEX "customers_asm_id_idx" ON "customers"("asm_id");

-- CreateIndex
CREATE INDEX "customers_tier_idx" ON "customers"("tier");

-- CreateIndex
CREATE INDEX "customers_is_vip_idx" ON "customers"("is_vip");

-- CreateIndex
CREATE UNIQUE INDEX "customers_organization_id_code_key" ON "customers"("organization_id", "code");

-- CreateIndex
CREATE INDEX "escalations_organization_id_idx" ON "escalations"("organization_id");

-- CreateIndex
CREATE INDEX "escalations_ticket_id_idx" ON "escalations"("ticket_id");

-- CreateIndex
CREATE INDEX "escalations_escalated_at_idx" ON "escalations"("escalated_at" DESC);

-- CreateIndex
CREATE INDEX "escalations_reason_idx" ON "escalations"("reason");

-- CreateIndex
CREATE INDEX "ai_request_log_organization_id_idx" ON "ai_request_log"("organization_id");

-- CreateIndex
CREATE INDEX "ai_request_log_conversation_id_idx" ON "ai_request_log"("conversation_id");

-- CreateIndex
CREATE INDEX "ai_request_log_created_at_idx" ON "ai_request_log"("created_at");

-- CreateIndex
CREATE INDEX "kb_query_log_organization_id_idx" ON "kb_query_log"("organization_id");

-- CreateIndex
CREATE INDEX "kb_query_log_user_id_idx" ON "kb_query_log"("user_id");

-- CreateIndex
CREATE INDEX "kb_query_log_created_at_idx" ON "kb_query_log"("created_at");

-- CreateIndex
CREATE INDEX "sla_pauses_ticket_id_resumed_at_idx" ON "sla_pauses"("ticket_id", "resumed_at");

-- CreateIndex
CREATE INDEX "chatwoot_contacts_customer_id_idx" ON "chatwoot_contacts"("customer_id");

-- CreateIndex
CREATE INDEX "chatwoot_conversations_ticket_created_idx" ON "chatwoot_conversations"("ticket_created");

-- CreateIndex
CREATE INDEX "jira_tickets_customer_id_idx" ON "jira_tickets"("customer_id");

-- CreateIndex
CREATE INDEX "jira_tickets_asm_id_idx" ON "jira_tickets"("asm_id");

-- CreateIndex
CREATE INDEX "jira_tickets_module_idx" ON "jira_tickets"("module");

-- CreateIndex
CREATE INDEX "jira_tickets_issue_category_idx" ON "jira_tickets"("issue_category");

-- CreateIndex
CREATE INDEX "jira_tickets_sla_risk_idx" ON "jira_tickets"("sla_risk");

-- CreateIndex
CREATE INDEX "jira_tickets_status_idx" ON "jira_tickets"("status");

-- CreateIndex
CREATE INDEX "knowledge_base_customer_id_idx" ON "knowledge_base"("customer_id");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_asm_id_fkey" FOREIGN KEY ("asm_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base" ADD CONSTRAINT "knowledge_base_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chatwoot_contacts" ADD CONSTRAINT "chatwoot_contacts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "jira_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_escalated_by_fkey" FOREIGN KEY ("escalated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jira_tickets" ADD CONSTRAINT "jira_tickets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jira_tickets" ADD CONSTRAINT "jira_tickets_asm_id_fkey" FOREIGN KEY ("asm_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_pauses" ADD CONSTRAINT "sla_pauses_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "jira_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "unique_org_conversation" RENAME TO "jira_tickets_organization_id_conversation_id_key";

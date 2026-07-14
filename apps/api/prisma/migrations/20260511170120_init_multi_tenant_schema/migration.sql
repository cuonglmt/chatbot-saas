-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "group_pattern" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "subscription_tier" TEXT NOT NULL DEFAULT 'basic',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "can_access_shared_kb" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "email" TEXT NOT NULL,
    "full_name" TEXT,
    "role" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "chatwoot_agent_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active" TIMESTAMPTZ,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_base" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "content_chunks" TEXT[],
    "embedding" vector(768),
    "category" TEXT,
    "tags" TEXT[],
    "source_type" TEXT NOT NULL,
    "notion_page_id" TEXT,
    "notion_database_id" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'organization',
    "allowed_roles" TEXT[],
    "notion_updated_at" TIMESTAMPTZ,
    "synced_at" TIMESTAMPTZ,
    "created_by" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "knowledge_base_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "customer_phone" TEXT,
    "customer_name" TEXT,
    "customer_id" TEXT,
    "chatwoot_conversation_id" TEXT,
    "chatwoot_inbox_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "assigned_to" UUID,
    "ai_handled_count" INTEGER NOT NULL DEFAULT 0,
    "human_handled_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "last_message_at" TIMESTAMPTZ,
    "resolved_at" TIMESTAMPTZ,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "conversation_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "message_type" TEXT NOT NULL,
    "sender_type" TEXT NOT NULL,
    "sender_id" UUID,
    "ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "ai_confidence" DOUBLE PRECISION,
    "kb_sources" UUID[],
    "chatwoot_message_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learned_responses" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "original_question" TEXT,
    "original_answer" TEXT,
    "embedding" vector(768),
    "conversation_id" UUID,
    "customer_message_id" UUID,
    "agent_message_id" UUID,
    "agent_id" UUID,
    "ai_response" TEXT,
    "ai_confidence" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "added_to_kb" BOOLEAN NOT NULL DEFAULT false,
    "kb_entry_id" UUID,
    "quality_score" INTEGER,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learned_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "frt_critical" INTEGER NOT NULL DEFAULT 5,
    "frt_high" INTEGER NOT NULL DEFAULT 15,
    "frt_medium" INTEGER NOT NULL DEFAULT 60,
    "frt_low" INTEGER NOT NULL DEFAULT 240,
    "rt_critical" INTEGER NOT NULL DEFAULT 120,
    "rt_high" INTEGER NOT NULL DEFAULT 240,
    "rt_medium" INTEGER NOT NULL DEFAULT 1440,
    "rt_low" INTEGER NOT NULL DEFAULT 2880,
    "agent_response_time" INTEGER NOT NULL DEFAULT 10,
    "business_hours" JSONB NOT NULL DEFAULT '{}',
    "auto_escalate_before_breach" BOOLEAN NOT NULL DEFAULT true,
    "escalate_buffer_minutes" INTEGER NOT NULL DEFAULT 30,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_tracking" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "conversation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "sla_policy_id" UUID NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "created_at" TIMESTAMPTZ NOT NULL,
    "first_response_at" TIMESTAMPTZ,
    "assigned_at" TIMESTAMPTZ,
    "agent_first_response_at" TIMESTAMPTZ,
    "resolved_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,
    "reopened_at" TIMESTAMPTZ,
    "frt_duration" INTEGER,
    "rt_duration" INTEGER,
    "agent_response_duration" INTEGER,
    "time_to_assignment" INTEGER,
    "total_customer_wait_time" INTEGER,
    "avg_customer_wait_time" INTEGER,
    "total_handle_time" INTEGER,
    "total_idle_time" INTEGER,
    "frt_status" TEXT,
    "rt_status" TEXT,
    "frt_target" INTEGER,
    "rt_target" INTEGER,
    "frt_breach_time" TIMESTAMPTZ,
    "rt_breach_time" TIMESTAMPTZ,
    "escalated" BOOLEAN NOT NULL DEFAULT false,
    "escalated_at" TIMESTAMPTZ,
    "escalation_reason" TEXT,
    "reopen_count" INTEGER NOT NULL DEFAULT 0,
    "csat_score" INTEGER,
    "csat_feedback" TEXT,
    "ai_attempted" BOOLEAN NOT NULL DEFAULT false,
    "ai_resolved" BOOLEAN NOT NULL DEFAULT false,
    "ai_confidence_avg" DOUBLE PRECISION,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sla_tracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notion_sync_logs" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "notion_database_id" TEXT NOT NULL,
    "notion_page_id" TEXT,
    "sync_type" TEXT NOT NULL,
    "sync_status" TEXT NOT NULL,
    "pages_synced" INTEGER NOT NULL DEFAULT 0,
    "pages_updated" INTEGER NOT NULL DEFAULT 0,
    "pages_failed" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "notion_sync_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "departments_organization_id_idx" ON "departments"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_organization_id_slug_key" ON "departments"("organization_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_organization_id_idx" ON "users"("organization_id");

-- CreateIndex
CREATE INDEX "users_department_id_idx" ON "users"("department_id");

-- CreateIndex
CREATE INDEX "knowledge_base_organization_id_idx" ON "knowledge_base"("organization_id");

-- CreateIndex
CREATE INDEX "knowledge_base_department_id_idx" ON "knowledge_base"("department_id");

-- CreateIndex
CREATE INDEX "knowledge_base_category_idx" ON "knowledge_base"("category");

-- CreateIndex
CREATE INDEX "knowledge_base_tags_idx" ON "knowledge_base" USING GIN ("tags");

-- CreateIndex
CREATE INDEX "knowledge_base_source_type_idx" ON "knowledge_base"("source_type");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_chatwoot_conversation_id_key" ON "conversations"("chatwoot_conversation_id");

-- CreateIndex
CREATE INDEX "conversations_organization_id_idx" ON "conversations"("organization_id");

-- CreateIndex
CREATE INDEX "conversations_chatwoot_conversation_id_idx" ON "conversations"("chatwoot_conversation_id");

-- CreateIndex
CREATE INDEX "conversations_status_idx" ON "conversations"("status");

-- CreateIndex
CREATE INDEX "messages_conversation_id_idx" ON "messages"("conversation_id");

-- CreateIndex
CREATE INDEX "messages_created_at_idx" ON "messages"("created_at" DESC);

-- CreateIndex
CREATE INDEX "messages_sender_type_idx" ON "messages"("sender_type");

-- CreateIndex
CREATE INDEX "learned_responses_organization_id_idx" ON "learned_responses"("organization_id");

-- CreateIndex
CREATE INDEX "learned_responses_status_idx" ON "learned_responses"("status");

-- CreateIndex
CREATE INDEX "sla_policies_organization_id_idx" ON "sla_policies"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "sla_tracking_conversation_id_key" ON "sla_tracking"("conversation_id");

-- CreateIndex
CREATE INDEX "sla_tracking_organization_id_idx" ON "sla_tracking"("organization_id");

-- CreateIndex
CREATE INDEX "sla_tracking_priority_idx" ON "sla_tracking"("priority");

-- CreateIndex
CREATE INDEX "sla_tracking_frt_status_idx" ON "sla_tracking"("frt_status");

-- CreateIndex
CREATE INDEX "sla_tracking_rt_status_idx" ON "sla_tracking"("rt_status");

-- CreateIndex
CREATE INDEX "sla_tracking_created_at_idx" ON "sla_tracking"("created_at" DESC);

-- CreateIndex
CREATE INDEX "notion_sync_logs_organization_id_idx" ON "notion_sync_logs"("organization_id");

-- CreateIndex
CREATE INDEX "notion_sync_logs_sync_status_idx" ON "notion_sync_logs"("sync_status");

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base" ADD CONSTRAINT "knowledge_base_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base" ADD CONSTRAINT "knowledge_base_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learned_responses" ADD CONSTRAINT "learned_responses_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learned_responses" ADD CONSTRAINT "learned_responses_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learned_responses" ADD CONSTRAINT "learned_responses_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_tracking" ADD CONSTRAINT "sla_tracking_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_tracking" ADD CONSTRAINT "sla_tracking_sla_policy_id_fkey" FOREIGN KEY ("sla_policy_id") REFERENCES "sla_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notion_sync_logs" ADD CONSTRAINT "notion_sync_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

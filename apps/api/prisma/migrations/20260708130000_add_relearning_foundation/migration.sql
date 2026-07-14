-- Relearning foundation.
-- (1) zalo_group_messages: durable copy of every Zalo group message (customer AND ASM/OA
--     replies). The oa_send_group_* answer stream was only kept in a 15-min Redis buffer and
--     never persisted, so the knowledge source for relearning was being dropped.
-- (2) knowledge_gaps: one row per RAG miss (orchestrator escalated → needs-agent), snapshotting
--     the group id + reporter so a later scheduler can pair the ASM's answer into a KB draft.

-- CreateTable
CREATE TABLE "zalo_group_messages" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "zalo_group_id" TEXT NOT NULL,
    "sender_zalo_id" TEXT NOT NULL,
    "is_oa" BOOLEAN NOT NULL,
    "sender_name" TEXT,
    "text" TEXT NOT NULL,
    "img_url" TEXT,
    "system" TEXT,
    "event_ts" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zalo_group_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "zalo_group_messages_organization_id_zalo_group_id_event_ts_idx" ON "zalo_group_messages"("organization_id", "zalo_group_id", "event_ts");

-- CreateIndex
CREATE INDEX "zalo_group_messages_is_oa_idx" ON "zalo_group_messages"("is_oa");

-- AddForeignKey
ALTER TABLE "zalo_group_messages" ADD CONSTRAINT "zalo_group_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "knowledge_gaps" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL,
    "chatwoot_conversation_id" INTEGER,
    "zalo_group_id" TEXT,
    "reporter_zalo_id" TEXT,
    "question" TEXT NOT NULL,
    "system" TEXT,
    "detected_by" TEXT NOT NULL,
    "top_score" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolved_kb_id" UUID,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "detected_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_gaps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "knowledge_gaps_organization_id_status_idx" ON "knowledge_gaps"("organization_id", "status");

-- CreateIndex
CREATE INDEX "knowledge_gaps_zalo_group_id_detected_at_idx" ON "knowledge_gaps"("zalo_group_id", "detected_at");

-- AddForeignKey
ALTER TABLE "knowledge_gaps" ADD CONSTRAINT "knowledge_gaps_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

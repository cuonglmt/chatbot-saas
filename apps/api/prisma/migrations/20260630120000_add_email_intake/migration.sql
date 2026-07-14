-- Email "missing-info" clarification loop state, 1-1 with a Chatwoot (email-channel) conversation.
-- The orchestrator opens a row when a customer email lacks required fields (asks once, rounds=1)
-- and closes it (completed/escalated) on the customer's reply. Cascade-deleted with the conversation.

-- CreateTable
CREATE TABLE "email_intakes" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "conversation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'awaiting_info',
    "rounds" INTEGER NOT NULL DEFAULT 0,
    "missing_fields" JSONB NOT NULL DEFAULT '[]',
    "issue_draft" JSONB NOT NULL,
    "source_context" TEXT,
    "collected" JSONB,
    "asked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "email_intakes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_intakes_conversation_id_key" ON "email_intakes"("conversation_id");

-- CreateIndex
CREATE INDEX "email_intakes_status_idx" ON "email_intakes"("status");

-- AddForeignKey
ALTER TABLE "email_intakes" ADD CONSTRAINT "email_intakes_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chatwoot_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

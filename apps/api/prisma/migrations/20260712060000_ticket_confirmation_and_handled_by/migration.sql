-- Agent vs Staff marker on tickets (AI-handled vs human-handled, for SLA).
ALTER TABLE "jira_tickets" ADD COLUMN "handled_by" TEXT;

-- Pending "do you want a ticket?" asks per conversation (RAG-can't-answer branch).
CREATE TABLE "ticket_confirmations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "conversation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'awaiting',
    "issues" JSONB NOT NULL,
    "source_context" TEXT,
    "asked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ticket_confirmations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ticket_confirmations_conversation_id_status_idx" ON "ticket_confirmations"("conversation_id", "status");
